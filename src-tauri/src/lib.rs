//! eria-ui-app, Rust side: the channel to eria-ui-server, the session token,
//! the terminal secret, the local copy and the server discovery. The
//! interface only reaches the network through the commands below.

mod channel;
mod discovery;
mod store;
mod themes;

use channel::Channel;
use discovery::{Discovery, Found};
use serde_json::{Value, json};
use std::sync::Arc;
use store::Store;
use tauri::{Manager, State};
use themes::Themes;

/// Sends one request on the channel; answers {result} or {error: {type, message}}.
#[tauri::command]
async fn request(req: Value, channel: State<'_, Arc<Channel>>) -> Result<Value, ()> {
    Ok(channel.inner().clone().request(req).await)
}

#[tauri::command]
fn server(store: State<'_, Arc<Store>>) -> Option<String> {
    store.server()
}

/// Chooses the server (discovered or typed) and connects to it.
#[tauri::command]
fn set_server(
    url: String,
    store: State<'_, Arc<Store>>,
    channel: State<'_, Arc<Channel>>,
) -> Result<(), String> {
    channel::ws_url(&url)?;
    store.set_server(url.trim().trim_end_matches('/').to_string());
    channel.restart();
    Ok(())
}

#[tauri::command]
fn servers(discovery: State<'_, Arc<Discovery>>) -> Vec<Found> {
    discovery.list()
}

/// The local copy, shown at start before the server answers: services,
/// resources, the profile last signed in (null: nobody) and this terminal.
#[tauri::command]
fn cached(store: State<'_, Arc<Store>>) -> Value {
    json!({
        "services": store.read_cache("services"),
        "resources": store.read_cache("resources"),
        "profile": store.read_cache("profile"),
        "terminal": store.read_cache("terminal"),
    })
}

/// Stores the master's admin token (empty = forget it).
#[tauri::command]
fn set_master_token(token: String, store: State<'_, Arc<Store>>) {
    let token = token.trim();
    store.set_master_token((!token.is_empty()).then(|| token.to_string()));
}

#[tauri::command]
fn has_master_token(store: State<'_, Arc<Store>>) -> bool {
    store.master_token().is_some()
}

#[tauri::command]
fn connected(channel: State<'_, Arc<Channel>>) -> bool {
    channel.connected()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    env_logger::Builder::from_env(env_logger::Env::default().default_filter_or("info")).init();
    tauri::Builder::default()
        .setup(|app| {
            let data = app.path().app_data_dir()?;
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
            channel.start();
            discovery.start(app.handle().clone());
            Ok(())
        })
        // Files of the checked theme, and the SDK it imports.
        .register_uri_scheme_protocol("theme", |ctx, request| {
            let path = request.uri().path().to_string();
            let themes = ctx.app_handle().state::<Arc<Themes>>();
            let builder =
                tauri::http::Response::builder().header("Access-Control-Allow-Origin", "*");
            match themes.file(&path) {
                Some(body) => builder
                    .header("Content-Type", themes::mime(&path))
                    .body(body)
                    .unwrap(),
                None => builder.status(404).body(vec![]).unwrap(),
            }
        })
        .invoke_handler(tauri::generate_handler![
            request,
            server,
            set_server,
            servers,
            cached,
            connected,
            set_master_token,
            has_master_token
        ])
        .run(tauri::generate_context!())
        .expect("error while running the ERIA app");
}
