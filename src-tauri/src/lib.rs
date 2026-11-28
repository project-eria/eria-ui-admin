//! eria-ui-admin, Rust side: what eria-ui-core shares with eria-ui-app (the channel to
//! eria-ui-server and, through it, to auth; the servers, the discovery), plus the
//! admin's own: the admin session (passphrase, then YubiKey), the eria-coordinator
//! coordinator reached directly on the LAN (never through eria-ui-server), and the
//! Things read there (Devices). The interface only reaches the network through the
//! commands; keys and tokens never reach it.

mod coordinator;
mod things;

use base64::Engine;
use base64::engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD};
use coordinator::{Coordinator, FoundCoordinator};
use eria_ui_core::channel::{self, Channel};
use eria_ui_core::commands as shared;
use eria_ui_core::discovery::Discovery;
use eria_ui_core::store::{ServerView, Store};
use eria_ui_core::{auth, yubikey};
use serde_json::{Value, json};
use std::sync::Arc;
use tauri::{Emitter, Manager, State};

/// The local copy, shown at start before the server answers: services, resources
/// and this terminal.
#[tauri::command]
fn cached(store: State<'_, Arc<Store>>) -> Value {
    json!({
        "services": store.read_cache("services"),
        "resources": store.read_cache("resources"),
        "profile": store.read_cache("profile"),
        "terminal": store.read_cache("terminal"),
    })
}

/// the coordinators on the LAN, on every ERIA network (a few seconds).
#[tauri::command]
async fn find_coordinators() -> Result<Vec<FoundCoordinator>, ()> {
    Ok(tokio::task::spawn_blocking(coordinator::find_coordinators)
        .await
        .unwrap_or_default())
}

/// adds a coordinator (its server is found afterwards).
#[tauri::command]
fn add_coordinator(
    url: String,
    name: String,
    color: String,
    store: State<'_, Arc<Store>>,
) -> Result<ServerView, String> {
    check_http(&url)?;
    store.add_coordinator(&url, &name, &color)
}

/// looks for the eria-ui-server of the coordinator in use and
/// connects to it when found; answers its address (null: not found).
#[tauri::command]
async fn locate_server(
    coordinator: State<'_, Arc<Coordinator>>,
    store: State<'_, Arc<Store>>,
    discovery: State<'_, Arc<Discovery>>,
    channel: State<'_, Arc<Channel>>,
) -> Result<Option<String>, ()> {
    // An address already known is changed only by a coordinator given
    // explicitly: one found on a guessed network (a server typed by address,
    // e.g. a test house in Docker) may be another house's.
    if (store.server().is_none() || store.coordinator_url().is_some())
        && let Some(base) = coordinator.base(&store, &discovery).await
        && let Some(url) = coordinator.server_of(&base, &discovery).await
        && store.set_server_url(&url)
    {
        channel.restart();
    }
    Ok(store.server())
}

/// the coordinator's eria-ui-server, typed when it can't be found.
#[tauri::command]
fn set_server_url(
    url: String,
    store: State<'_, Arc<Store>>,
    channel: State<'_, Arc<Channel>>,
) -> Result<(), String> {
    channel::ws_url(&url)?;
    if store.set_server_url(&url) {
        channel.restart();
    }
    Ok(())
}

/// eria-ui-admin's Devices: the Things of the coordinator's network, from mDNS and
/// added by hand, each read from its TD (a few seconds).
#[tauri::command]
async fn admin_things(
    coordinator: State<'_, Arc<Coordinator>>,
    store: State<'_, Arc<Store>>,
    discovery: State<'_, Arc<Discovery>>,
    channel: State<'_, Arc<Channel>>,
) -> Result<Vec<things::ThingInfo>, String> {
    let ty = coordinator.service_type(&store, &discovery).await?;
    let mut inventory = vec![];
    if let Some(base) = coordinator.base(&store, &discovery).await {
        let admin = channel.inner().clone().admin_token().await.ok();
        inventory = coordinator.refresh_inventory(&base, admin.as_deref()).await;
    }
    let c = coordinator.inner().clone();
    Ok(things::list(c.http(), channel.thing_token().as_deref(), |u| c.in_inventory(u), inventory, ty, store.things()).await)
}

#[tauri::command]
async fn admin_td(url: String, coordinator: State<'_, Arc<Coordinator>>, channel: State<'_, Arc<Channel>>) -> Result<Value, String> {
    let token = channel.thing_token().filter(|_| coordinator.in_inventory(&url));
    things::fetch_td(coordinator.http(), token.as_deref(), &url).await
}

/// Adds a Thing by its TD's address or its host; answers the TD's address.
#[tauri::command]
async fn admin_add_thing(
    address: String,
    coordinator: State<'_, Arc<Coordinator>>,
    store: State<'_, Arc<Store>>,
) -> Result<String, String> {
    // A typed address is outside the inventory: no token (F037).
    let url = things::find_td(coordinator.http(), None, &address).await?;
    store.keep_thing(&url, true);
    Ok(url)
}

#[tauri::command]
fn admin_forget_thing(url: String, store: State<'_, Arc<Store>>) {
    store.keep_thing(&url, false);
}

/// A property read or write, or an action, sent to the Thing directly.
#[tauri::command]
async fn thing_call(
    method: String,
    url: String,
    body: Option<Value>,
    coordinator: State<'_, Arc<Coordinator>>,
    channel: State<'_, Arc<Channel>>,
) -> Result<Value, String> {
    let token = channel.thing_token().filter(|_| coordinator.in_inventory(&url));
    things::call(coordinator.http(), token.as_deref(), &method, &url, body).await
}

/// Stores the coordinator's address, when mDNS can't find it (empty = search).
#[tauri::command]
fn set_coordinator_url(url: String, store: State<'_, Arc<Store>>) -> Result<(), String> {
    let url = url.trim();
    if !url.is_empty() {
        check_http(url)?;
    }
    store.set_coordinator_url((!url.is_empty()).then(|| url.to_string()));
    Ok(())
}

/// Where the coordinator is: {url} (null: not found), {typed} when given by hand.
#[tauri::command]
async fn coordinator_info(
    coordinator: State<'_, Arc<Coordinator>>,
    store: State<'_, Arc<Store>>,
    discovery: State<'_, Arc<Discovery>>,
) -> Result<Value, ()> {
    let url = coordinator.base(&store, &discovery).await;
    Ok(json!({ "url": url, "typed": store.coordinator_url().is_some() }))
}

/// Reads a property of the coordinator, with the admin token.
#[tauri::command]
async fn coordinator_read(
    name: String,
    coordinator: State<'_, Arc<Coordinator>>,
    store: State<'_, Arc<Store>>,
    discovery: State<'_, Arc<Discovery>>,
    channel: State<'_, Arc<Channel>>,
) -> Result<Value, String> {
    let token = channel.inner().clone().admin_token().await?;
    let base = coordinator.base(&store, &discovery).await.ok_or("coordinator not found")?;
    coordinator.read(&base, &name, Some(&token)).await
}

/// Invokes an action of the coordinator with the admin token, never shown. An
/// order answers {order: {id, verb, facts, phone}}: it runs once the YubiKey
/// signs it (`coordinator_validate`), or the admin's phone (`coordinator_phone`), to
/// which auth carries it (`phone`: its request there, null when auth
/// refused).
#[tauri::command]
async fn coordinator_action(
    name: String,
    value: Value,
    coordinator: State<'_, Arc<Coordinator>>,
    store: State<'_, Arc<Store>>,
    discovery: State<'_, Arc<Discovery>>,
    channel: State<'_, Arc<Channel>>,
) -> Result<Value, String> {
    let token = channel.inner().clone().admin_token().await?;
    let base = coordinator.base(&store, &discovery).await.ok_or("coordinator not found")?;
    let o = match coordinator.act(&base, &name, value, &token).await? {
        Ok(out) => return Ok(out),
        Err(o) => o,
    };
    let phone = channel
        .inner()
        .clone()
        .admin_call("POST", "/v1/orders", Some(json!({"challenge": o.challenge, "verb": o.verb, "facts": o.facts})))
        .await
        .ok()
        .map(|v| v["request"].clone());
    let facts: Value = serde_json::from_str(&o.facts).unwrap_or(Value::Null);
    Ok(json!({"order": {"id": o.challenge, "verb": o.verb, "facts": facts, "phone": phone}}))
}

/// Whether the admin's phone signed the order (its request at auth): the
/// coordinator then runs it and this answers its result; null while it waits.
#[tauri::command]
async fn coordinator_phone(
    id: String,
    phone: String,
    coordinator: State<'_, Arc<Coordinator>>,
    channel: State<'_, Arc<Channel>>,
) -> Result<Value, String> {
    let signed = channel.inner().clone().admin_call("GET", &format!("/v1/orders/{phone}"), None).await?;
    let (Some(kid), Some(sig)) = (signed["kid"].as_str(), signed["sig"].as_str()) else {
        return Ok(Value::Null);
    };
    let sig = STANDARD.decode(sig).map_err(|e| e.to_string())?;
    let token = channel.inner().clone().admin_token().await?;
    coordinator.validate(&id, kid, &URL_SAFE_NO_PAD.encode(sig), &token).await
}

/// Signs an order with the YubiKey (its PIV PIN, then a touch) and sends it:
/// the coordinator runs it. A wrong PIN keeps the order for another try.
#[tauri::command]
async fn coordinator_validate(
    id: String,
    pin: String,
    coordinator: State<'_, Arc<Coordinator>>,
    store: State<'_, Arc<Store>>,
    channel: State<'_, Arc<Channel>>,
    app: tauri::AppHandle,
) -> Result<Value, String> {
    let (_, msg) = coordinator.order(&id).ok_or("no such order")?;
    let pem = store.validator().ok_or("no YubiKey registered on this computer")?;
    let kid = auth::kid("p256", &auth::validator_key(&pem)?);
    let app = app.clone();
    let sig = tauri::async_runtime::spawn_blocking(move || {
        yubikey::sign(&pin, msg.as_bytes(), || {
            let _ = app.emit("eria://yubikey", "touch");
        })
    })
        .await
        .map_err(|e| e.to_string())??;
    let token = channel.inner().clone().admin_token().await?;
    coordinator.validate(&id, &kid, &URL_SAFE_NO_PAD.encode(sig), &token).await
}

/// The admin gave up an order: forgotten here, it expires at the coordinator.
#[tauri::command]
fn coordinator_forget(id: String, coordinator: State<'_, Arc<Coordinator>>) {
    coordinator.forget_order(&id);
}

/// the level 0 passphrase; answers {request, terminal}.
#[tauri::command]
async fn admin_open(passphrase: String, channel: State<'_, Arc<Channel>>) -> Result<Value, String> {
    channel.inner().clone().admin_open(&passphrase).await
}

/// the YubiKey validates the request (PIV PIN, then touch).
#[tauri::command]
async fn admin_validate(request: String, pin: String, channel: State<'_, Arc<Channel>>) -> Result<(), String> {
    channel.inner().clone().admin_validate(&request, &pin).await
}

#[tauri::command]
fn admin_session(channel: State<'_, Arc<Channel>>) -> bool {
    channel.admin_open_now()
}

#[tauri::command]
fn admin_close(channel: State<'_, Arc<Channel>>) {
    channel.admin_close();
}

/// « Rester connecté »: the admin session is renewed at once.
#[tauri::command]
async fn admin_keep_alive(channel: State<'_, Arc<Channel>>) -> Result<(), String> {
    channel.inner().clone().admin_keep_alive().await
}

/// Seconds since the admin session opened (2 h at most), none without one.
#[tauri::command]
fn admin_opened(channel: State<'_, Arc<Channel>>) -> Option<u64> {
    channel.admin_opened()
}

/// a request to auth's administration, the admin token added here.
#[tauri::command]
async fn admin_call(
    method: String,
    path: String,
    body: Option<Value>,
    channel: State<'_, Arc<Channel>>,
) -> Result<Value, String> {
    if !path.starts_with("/v1/") || !matches!(method.as_str(), "GET" | "POST" | "PUT" | "PATCH" | "DELETE") {
        return Err("bad request".into());
    }
    channel.inner().clone().admin_call(&method, &path, body).await
}

/// whether the phone validated the request (the session is then open).
#[tauri::command]
async fn admin_session_ready(request: String, channel: State<'_, Arc<Channel>>) -> Result<bool, String> {
    channel.inner().clone().admin_session_ready(&request).await
}

/// makes a phone a validator, with the YubiKey.
#[tauri::command]
async fn admin_set_validator(terminal: String, pin: String, channel: State<'_, Arc<Channel>>) -> Result<Value, String> {
    channel.inner().clone().admin_set_validator(&terminal, &pin).await
}

/// confirms the new bio key of the admin's phone, with the YubiKey.
#[tauri::command]
async fn admin_confirm_bio(terminal: String, pin: String, channel: State<'_, Arc<Channel>>) -> Result<Value, String> {
    channel.inner().clone().admin_confirm_bio(&terminal, &pin).await
}

/// revokes every terminal but this computer, with the YubiKey.
#[tauri::command]
async fn admin_revoke_all(pin: String, channel: State<'_, Arc<Channel>>) -> Result<Value, String> {
    channel.inner().clone().admin_revoke_all(&pin).await
}

/// the first admin of a house.
#[tauri::command]
async fn bootstrap(
    code: String,
    passphrase: String,
    yubikey: String,
    computer: String,
    channel: State<'_, Arc<Channel>>,
) -> Result<(), String> {
    channel.inner().clone().bootstrap(&code, &passphrase, &yubikey, &computer).await
}

/// the YubiKey's public key (PEM) on another computer.
#[tauri::command]
fn set_yubikey(pem: String, store: State<'_, Arc<Store>>) -> Result<(), String> {
    auth::validator_key(&pem)?;
    store.set_validator(Some(pem.trim().to_string()));
    Ok(())
}

#[tauri::command]
fn edit_server(
    id: String,
    name: String,
    color: String,
    store: State<'_, Arc<Store>>,
) -> Result<(), String> {
    store.edit(&id, &name, &color)
}

#[tauri::command]
fn remove_server(id: String, store: State<'_, Arc<Store>>) -> Result<(), String> {
    store.remove(&id)
}

fn check_http(url: &str) -> Result<(), String> {
    let parsed = url::Url::parse(url.trim()).map_err(|_| "invalid address".to_string())?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err("the address must start with http:// or https://".into());
    }
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    eria_ui_core::init_log();
    tauri::Builder::default()
        .setup(|app| {
            let store = Arc::new(Store::open(eria_ui_core::data_dir(app)?));
            app.manage(Arc::new(Coordinator::new()));
            eria_ui_core::start(app, store, Arc::new(()));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            shared::request,
            shared::server,
            shared::saved_servers,
            shared::use_server,
            shared::connected,
            shared::enrollment,
            shared::ask_enrollment,
            shared::enrollment_request,
            shared::gesture,
            cached,
            find_coordinators,
            add_coordinator,
            locate_server,
            set_server_url,
            admin_things,
            admin_td,
            admin_add_thing,
            admin_forget_thing,
            thing_call,
            set_coordinator_url,
            coordinator_info,
            coordinator_read,
            coordinator_action,
            coordinator_phone,
            coordinator_validate,
            coordinator_forget,
            admin_open,
            admin_validate,
            admin_session,
            admin_close,
            admin_keep_alive,
            admin_opened,
            admin_call,
            admin_session_ready,
            admin_set_validator,
            admin_confirm_bio,
            admin_revoke_all,
            bootstrap,
            set_yubikey,
            edit_server,
            remove_server
        ])
        .run(tauri::generate_context!())
        .expect("error while running ERIA Admin");
}
