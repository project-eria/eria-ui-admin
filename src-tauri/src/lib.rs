//! eria-ui-app, Rust side: the channel to the relay (eria-ui-server) and,
//! through it, to auth; the servers added on this terminal (each with its
//! identity key and local copy), the server discovery, and the eria-coordinator
//! coordinator (reached directly, eria-ui-admin). The interface only reaches the
//! network through the commands below; keys and tokens never reach it.

mod auth;
mod channel;
mod discovery;
mod identity;
mod coordinator;
mod things;
mod store;
mod pki;
mod themes;
#[cfg(desktop)]
mod update;
mod yubikey;

use base64::Engine;
use base64::engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD};
use channel::Channel;
use discovery::{Discovery, Found};
use coordinator::{FoundCoordinator, Coordinator};
use serde_json::{Value, json};
use std::sync::Arc;
use store::{ServerView, Store};
use tauri::{Emitter, Manager, State};
use themes::Themes;

/// Sends one request on the channel; answers {result} or {error: {type, message}}.
/// The app version ready to install (AUTH-DESIGN §3.4), none on a phone.
#[tauri::command]
fn update_ready(app: tauri::AppHandle) -> Option<String> {
    #[cfg(desktop)]
    return app.state::<Arc<update::Updates>>().ready();
    #[cfg(mobile)]
    return {
        let _ = app;
        None
    };
}

/// Installs the ready version, then restarts.
#[tauri::command]
fn install_update(app: tauri::AppHandle) -> Result<(), String> {
    #[cfg(desktop)]
    return app.state::<Arc<update::Updates>>().install(&app);
    #[cfg(mobile)]
    return {
        let _ = app;
        Err("updates come from the store on a phone".into())
    };
}

/// « Rechercher une mise à jour »: eria-ui-server reads the coordinator now, then the
/// release goes through the usual checks (signed descriptor, higher version, the
/// package's sha256). The version ready to install, none when up to date.
#[tauri::command]
async fn check_update(app: tauri::AppHandle, channel: State<'_, Arc<Channel>>, store: State<'_, Arc<Store>>) -> Result<Option<String>, String> {
    let reply = channel.inner().clone().request(json!({ "op": "checkRelease" })).await;
    if let Some(message) = reply["error"]["message"].as_str() {
        return Err(message.to_string());
    }
    #[cfg(desktop)]
    {
        let release = reply["result"].clone();
        if let (false, Some(server)) = (release.is_null(), store.server()) {
            update::consider(app.clone(), server, release).await;
        }
        Ok(app.state::<Arc<update::Updates>>().ready())
    }
    #[cfg(mobile)]
    {
        let _ = (app, store);
        Ok(None)
    }
}

#[tauri::command]
async fn request(req: Value, channel: State<'_, Arc<Channel>>) -> Result<Value, ()> {
    Ok(channel.inner().clone().request(req).await)
}

#[tauri::command]
fn server(store: State<'_, Arc<Store>>) -> Option<String> {
    store.server()
}

/// Uses a server (discovered or typed): the saved one with this address,
/// else a new one, named `name` (default: its host) in a free color. For the
/// first server; the next ones go through `add_server`.
#[tauri::command]
fn set_server(
    url: String,
    name: Option<String>,
    color: Option<String>,
    store: State<'_, Arc<Store>>,
    channel: State<'_, Arc<Channel>>,
) -> Result<(), String> {
    channel::ws_url(&url)?;
    let url = url.trim().trim_end_matches('/');
    let id = match store.list().into_iter().find(|s| s.url == url) {
        Some(saved) => saved.id,
        None => {
            let name = name.unwrap_or_else(|| store::default_name(url));
            let color = color.unwrap_or_else(|| store.free_color().to_string());
            store.add(url, &name, &color)?.id
        }
    };
    store.use_server(&id)?;
    channel.restart();
    Ok(())
}

/// The servers added on this terminal.
#[tauri::command]
fn saved_servers(store: State<'_, Arc<Store>>) -> Vec<ServerView> {
    store.list()
}

/// Adds a server without leaving the one in use.
#[tauri::command]
fn add_server(
    url: String,
    name: String,
    color: String,
    store: State<'_, Arc<Store>>,
) -> Result<ServerView, String> {
    channel::ws_url(&url)?;
    store.add(&url, &name, &color)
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

/// Switches to another saved server; its session and local copy come back.
#[tauri::command]
fn use_server(
    id: String,
    store: State<'_, Arc<Store>>,
    channel: State<'_, Arc<Channel>>,
) -> Result<(), String> {
    store.use_server(&id)?;
    channel.restart();
    Ok(())
}

/// eria-ui-admin: the coordinators on the LAN, on every ERIA network (a few seconds).
#[tauri::command]
async fn find_coordinators() -> Result<Vec<FoundCoordinator>, ()> {
    Ok(tokio::task::spawn_blocking(coordinator::find_coordinators)
        .await
        .unwrap_or_default())
}

/// eria-ui-admin: adds a coordinator (its server is found afterwards).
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

/// eria-ui-admin: looks for the eria-ui-server of the coordinator in use and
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

/// eria-ui-admin: the coordinator's eria-ui-server, typed when it can't be found.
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

fn check_http(url: &str) -> Result<(), String> {
    let parsed = url::Url::parse(url.trim()).map_err(|_| "invalid address".to_string())?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err("the address must start with http:// or https://".into());
    }
    Ok(())
}

#[tauri::command]
fn servers(discovery: State<'_, Arc<Discovery>>) -> Vec<Found> {
    discovery.list()
}

/// The local copy, shown at start before the server answers: services,
/// resources, the profile last signed in (null: nobody) and this terminal.
#[tauri::command]
fn cached(store: State<'_, Arc<Store>>, themes: State<'_, Arc<Themes>>) -> Value {
    // Only the themes loaded again from their local copy: the interface would
    // ask for another one's module before it is installed (a 404 the webview
    // keeps for the session); it comes with the server's resources instead.
    let mut resources = store.read_cache("resources");
    if let Some(r) = resources.as_mut() {
        let refs = r["themeRefs"].as_array().cloned().unwrap_or_default();
        if let Some(list) = r["themes"].as_object_mut() {
            list.retain(|id, _| {
                refs.iter()
                    .any(|t| t["id"] == id.as_str() && t["hash"].as_str().is_some_and(|h| themes.manifest(id, h).is_some()))
            });
        }
    }
    json!({
        "services": store.read_cache("services"),
        "resources": resources,
        "profile": store.read_cache("profile"),
        "terminal": store.read_cache("terminal"),
    })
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

#[tauri::command]
fn connected(channel: State<'_, Arc<Channel>>) -> bool {
    channel.connected()
}

/// The enrollment state, for an interface that started after it was told.
#[tauri::command]
fn enrollment(channel: State<'_, Arc<Channel>>) -> Option<String> {
    channel.enrollment()
}

// --- auth (AUTH-DESIGN §3), through the relay's tunnel ---

/// Asks auth to enroll this terminal; answers the code to show.
#[tauri::command]
async fn ask_enrollment(channel: State<'_, Arc<Channel>>) -> Result<Value, String> {
    channel.inner().clone().ask_enrollment().await
}

/// The open enrollment request's {code, expires} (null: none).
#[tauri::command]
fn enrollment_request(channel: State<'_, Arc<Channel>>) -> Option<Value> {
    channel.enrollment_request()
}

/// Names for the sign-in screen.
#[tauri::command]
async fn sign_in_names(channel: State<'_, Arc<Channel>>) -> Result<Value, String> {
    channel.inner().clone().sign_in_names().await
}

/// Signs a person in; error {type, message, retryAfter}.
#[tauri::command]
async fn login(profile: i64, pin: String, channel: State<'_, Arc<Channel>>) -> Result<Value, Value> {
    channel.inner().clone().login(profile, &pin).await
}

/// The phone's bio key as auth knows it; a voided one is replaced at once.
#[tauri::command]
async fn bio_state(channel: State<'_, Arc<Channel>>) -> Result<Value, String> {
    channel.inner().clone().bio_state().await
}

/// Asks again for a bio key the admin refused.
#[tauri::command]
async fn bio_renew(channel: State<'_, Arc<Channel>>) -> Result<Value, String> {
    channel.inner().clone().bio_renew().await
}

/// Signs the phone's owner in with Face ID or Touch ID.
#[tauri::command]
async fn login_bio(channel: State<'_, Arc<Channel>>) -> Result<Value, Value> {
    channel.inner().clone().login_bio().await
}

#[tauri::command]
async fn logout(channel: State<'_, Arc<Channel>>) -> Result<(), ()> {
    channel.inner().clone().logout().await;
    Ok(())
}

/// The person signed in (null: nobody).
#[tauri::command]
fn profile(channel: State<'_, Arc<Channel>>) -> Value {
    channel.profile()
}

/// A gesture in the interface: keeps the session open.
#[tauri::command]
fn gesture(channel: State<'_, Arc<Channel>>) {
    channel.gesture();
}

/// eria-ui-admin: the level 0 passphrase; answers {request, terminal}.
#[tauri::command]
async fn admin_open(passphrase: String, channel: State<'_, Arc<Channel>>) -> Result<Value, String> {
    channel.inner().clone().admin_open(&passphrase).await
}

/// eria-ui-admin: the YubiKey validates the request (PIV PIN, then touch).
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

/// eria-ui-admin: a request to auth's administration, the admin token added here.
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

/// The admin's phone: the admin requests it may validate.
#[tauri::command]
async fn validations(channel: State<'_, Arc<Channel>>) -> Result<Value, String> {
    channel.inner().clone().validations().await
}

/// The admin's phone validates a request with Face ID.
#[tauri::command]
async fn validate_admin(request: String, channel: State<'_, Arc<Channel>>) -> Result<(), String> {
    channel.inner().clone().validate_admin(&request).await
}

/// A confirm token for a command (Face ID, AUTH-DESIGN §2.8).
#[tauri::command]
async fn confirm(thing: String, kind: String, name: String, input: Value, channel: State<'_, Arc<Channel>>) -> Result<String, String> {
    channel.inner().clone().confirm(&thing, &kind, &name, &input).await
}

/// eria-ui-admin: whether the phone validated the request (the session is then open).
#[tauri::command]
async fn admin_session_ready(request: String, channel: State<'_, Arc<Channel>>) -> Result<bool, String> {
    channel.inner().clone().admin_session_ready(&request).await
}

/// eria-ui-admin: makes a phone a validator, with the YubiKey.
#[tauri::command]
async fn admin_set_validator(terminal: String, pin: String, channel: State<'_, Arc<Channel>>) -> Result<Value, String> {
    channel.inner().clone().admin_set_validator(&terminal, &pin).await
}

/// eria-ui-admin: confirms the new bio key of the admin's phone, with the YubiKey.
#[tauri::command]
async fn admin_confirm_bio(terminal: String, pin: String, channel: State<'_, Arc<Channel>>) -> Result<Value, String> {
    channel.inner().clone().admin_confirm_bio(&terminal, &pin).await
}

/// eria-ui-admin: revokes every terminal but this computer, with the YubiKey.
#[tauri::command]
async fn admin_revoke_all(pin: String, channel: State<'_, Arc<Channel>>) -> Result<Value, String> {
    channel.inner().clone().admin_revoke_all(&pin).await
}

/// eria-ui-admin: the first admin of a house.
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

/// eria-ui-admin: the YubiKey's public key (PEM) on another computer.
#[tauri::command]
fn set_yubikey(pem: String, store: State<'_, Arc<Store>>) -> Result<(), String> {
    auth::validator_key(&pem)?;
    store.set_validator(Some(pem.trim().to_string()));
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    env_logger::Builder::from_env(env_logger::Env::default().default_filter_or("info")).init();
    let builder = tauri::Builder::default();
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_updater::Builder::new().build());
    builder
        .setup(|app| {
            #[cfg(desktop)]
            app.manage(Arc::new(update::Updates::default()));
            // A development build keeps its own servers and caches (the test
            // houses), apart from the installed app's (the real house).
            let data = app.path().app_data_dir()?;
            let data = if cfg!(debug_assertions) { data.join("dev") } else { data };
            let store = Arc::new(Store::open(data.clone()));
            let themes = Arc::new(Themes::new(data.join("cache")));
            // The themes of the last session, checked again, so pages show at once.
            if let Some(refs) = store
                .read_cache("resources")
                .and_then(|r| r["themeRefs"].as_array().cloned())
            {
                for r in refs {
                    if let (Some(id), Some(hash)) = (r["id"].as_str(), r["hash"].as_str())
                        && let Err(e) = themes.load_cached(id, hash)
                    {
                        log::warn!("cached theme {id} refused: {e}");
                    }
                }
            }
            let channel = Channel::new(app.handle().clone(), store.clone(), themes.clone());
            let discovery = Arc::new(Discovery::default());
            app.manage(store);
            app.manage(channel.clone());
            app.manage(discovery.clone());
            app.manage(themes);
            app.manage(Arc::new(Coordinator::new()));
            channel.start();
            discovery.start(app.handle().clone());
            Ok(())
        })
        // Files of the checked theme, and the SDK it imports.
        .register_uri_scheme_protocol("theme", |ctx, request| {
            let path = request.uri().path().to_string();
            let themes = ctx.app_handle().state::<Arc<Themes>>();
            // No cache: a new version of a theme keeps the same URLs, and the
            // webview would otherwise serve the old module again, even on reload.
            let builder = tauri::http::Response::builder()
                .header("Access-Control-Allow-Origin", "*")
                .header("Cache-Control", "no-store");
            match themes.file(&path) {
                Some(body) => builder
                    .header("Content-Type", themes::mime(&path))
                    .body(body)
                    .unwrap(),
                None => builder.status(404).body(vec![]).unwrap(),
            }
        })
        .invoke_handler(tauri::generate_handler![
            update_ready,
            install_update,
            check_update,
            request,
            server,
            set_server,
            saved_servers,
            add_server,
            edit_server,
            remove_server,
            use_server,
            servers,
            cached,
            connected,
            enrollment,
            set_coordinator_url,
            coordinator_info,
            coordinator_read,
            coordinator_action,
            coordinator_validate,
            coordinator_phone,
            admin_revoke_all,
            validations,
            validate_admin,
            confirm,
            admin_session_ready,
            admin_set_validator,
            admin_confirm_bio,
            coordinator_forget,
            find_coordinators,
            add_coordinator,
            locate_server,
            set_server_url,
            admin_things,
            admin_td,
            admin_add_thing,
            admin_forget_thing,
            thing_call,
            ask_enrollment,
            enrollment_request,
            sign_in_names,
            login,
            logout,
            bio_state,
            bio_renew,
            login_bio,
            profile,
            gesture,
            admin_open,
            admin_validate,
            admin_session,
            admin_close,
            admin_keep_alive,
            admin_opened,
            admin_call,
            bootstrap,
            set_yubikey
        ])
        .run(tauri::generate_context!())
        .expect("error while running the ERIA app");
}
