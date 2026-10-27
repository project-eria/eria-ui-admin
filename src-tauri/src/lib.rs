//! eria-ui-app, Rust side: the channel to eria-ui-server, the servers added
//! on this terminal (each with its session token, terminal secret and local
//! copy), and the server discovery. The interface only reaches the network
//! through the commands below.

mod channel;
mod discovery;
mod store;
mod themes;

use channel::Channel;
use discovery::{Discovery, Found};
use serde_json::{Value, json};
use std::sync::Arc;
use store::{ServerView, Store};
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
            saved_servers,
            add_server,
            edit_server,
            remove_server,
            use_server,
            servers,
            cached,
            connected,
            set_master_token,
            has_master_token
        ])
        .run(tauri::generate_context!())
        .expect("error while running the ERIA app");
}
