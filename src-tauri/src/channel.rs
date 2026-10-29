//! The single WebSocket to eria-ui-server (PLAN §2.2), owned by the Rust side:
//! the session token never reaches the interface (AUTH-DESIGN §3.4). The
//! interface sends requests through the `request` command and receives the
//! pushes as events; this side keeps the token and the local copy.

use crate::store::Store;
use crate::themes::Themes;
use futures_util::{SinkExt, StreamExt};
use serde_json::{Value, json};
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter};
use tokio::sync::{Notify, mpsc, oneshot};
use tokio_tungstenite::tungstenite::{self, Message, client::IntoClientRequest, http::HeaderValue};

/// Longest wait for a reply before answering `timeout` to the interface.
const REPLY_TIMEOUT: Duration = Duration::from_secs(20);
const RETRY_MAX: Duration = Duration::from_secs(30);

pub struct Channel {
    app: AppHandle,
    store: Arc<Store>,
    themes: Arc<Themes>,
    out: Mutex<Option<mpsc::UnboundedSender<String>>>,
    pending: Mutex<HashMap<u64, oneshot::Sender<Value>>>,
    next_id: AtomicU64,
    connected: AtomicBool,
    /// Reconnect now: the server address changed.
    restart: Notify,
}

impl Channel {
    pub fn new(app: AppHandle, store: Arc<Store>, themes: Arc<Themes>) -> Arc<Channel> {
        Arc::new(Channel {
            app,
            store,
            themes,
            out: Mutex::new(None),
            pending: Mutex::new(HashMap::new()),
            next_id: AtomicU64::new(1),
            connected: AtomicBool::new(false),
            restart: Notify::new(),
        })
    }

    pub fn start(self: &Arc<Self>) {
        let ch = self.clone();
        tauri::async_runtime::spawn(async move { ch.run().await });
    }

    pub fn restart(&self) {
        self.restart.notify_one();
    }

    pub fn connected(&self) -> bool {
        self.connected.load(Ordering::SeqCst)
    }

    async fn run(self: Arc<Self>) {
        let mut wait = Duration::from_secs(1);
        loop {
            let Some(server) = self.store.server() else {
                self.restart.notified().await; // no server chosen yet
                continue;
            };
            let restarted = match self.connect(&server).await {
                Ok(restarted) => {
                    wait = Duration::from_secs(1);
                    restarted
                }
                Err(e) => {
                    log::warn!("channel to {server}: {e}");
                    false
                }
            };
            self.set_connected(false);
            self.fail_pending();
            if !restarted {
                tokio::select! {
                    _ = tokio::time::sleep(wait) => {}
                    _ = self.restart.notified() => {}
                }
                wait = (wait * 2).min(RETRY_MAX);
            }
        }
    }

    /// One connection, until it drops (Err), or the server changes (Ok(true)).
    async fn connect(self: &Arc<Self>, server: &str) -> Result<bool, String> {
        let mut request = ws_url(server)?
            .as_str()
            .into_client_request()
            .map_err(|e| e.to_string())?;
        let headers = request.headers_mut();
        headers.insert("X-Eria-Terminal", header(&self.store.secret())?);
        if let Some(token) = self.store.token() {
            headers.insert("Authorization", header(&format!("Bearer {token}"))?);
        }
        let (ws, _) = tokio::select! {
            r = tokio_tungstenite::connect_async(request) => r.map_err(|e| {
                // Reached a web server that refused the channel: not an
                // eria-ui-server (or an old one). Tell the interface.
                if let tungstenite::Error::Http(response) = &e {
                    let _ = self.app.emit("eria://refused", response.status().as_u16());
                }
                e.to_string()
            })?,
            _ = self.restart.notified() => return Ok(true),
        };
        let (mut write, mut read) = ws.split();
        let (tx, mut rx) = mpsc::unbounded_channel::<String>();
        *self.out.lock().unwrap() = Some(tx);
        self.set_connected(true);
        let result = loop {
            tokio::select! {
                msg = rx.recv() => match msg {
                    Some(text) => if let Err(e) = write.send(Message::Text(text.into())).await {
                        break Err(e.to_string());
                    },
                    None => break Ok(false),
                },
                frame = read.next() => match frame {
                    Some(Ok(Message::Text(text))) => self.receive(&text),
                    Some(Ok(Message::Close(_))) | None => break Err("closed by the server".into()),
                    Some(Err(e)) => break Err(e.to_string()),
                    Some(Ok(_)) => {} // pings are answered by tungstenite
                },
                _ = self.restart.notified() => break Ok(true),
            }
        };
        *self.out.lock().unwrap() = None;
        result
    }

    fn receive(self: &Arc<Self>, text: &str) {
        let Ok(msg) = serde_json::from_str::<Value>(text) else {
            log::warn!("unreadable message from the server");
            return;
        };
        if let Some(id) = msg.get("id").and_then(Value::as_u64) {
            if let Some(reply) = self.pending.lock().unwrap().remove(&id) {
                let _ = reply.send(msg);
            }
            return;
        }
        match msg.get("push").and_then(Value::as_str) {
            Some("resources") => {
                let ch = self.clone();
                tauri::async_runtime::spawn(async move { ch.sync_resources(msg).await });
            }
            Some("welcome") => {
                if msg["profile"].is_null() && self.store.token().is_some() {
                    self.store.set_token(None); // the session expired or was revoked
                }
                self.store.write_cache("profile", &msg["profile"]);
                self.store.write_cache("terminal", &msg["terminal"]);
                self.emit_push(msg);
            }
            Some("terminal") => {
                self.store.write_cache("terminal", &msg["terminal"]);
                self.emit_push(msg);
            }
            _ => self.emit_push(msg),
        }
    }

    fn emit_push(&self, msg: Value) {
        if let Err(e) = self.app.emit("eria://push", msg) {
            log::warn!("can't pass a push to the interface: {e}");
        }
    }

    /// Sends a request and waits for its reply ({result} or {error}). The
    /// token of a sign-in is kept here and removed from the reply.
    pub async fn request(&self, mut req: Value) -> Value {
        let op = req["op"].as_str().unwrap_or_default().to_string();
        let id = self.next_id.fetch_add(1, Ordering::SeqCst);
        req["id"] = json!(id);
        if op == "masterAction"
            && let Some(token) = self.store.master_token()
        {
            req["token"] = json!(token); // the server relays it to the master, never keeps it
        }
        let (tx, rx) = oneshot::channel();
        self.pending.lock().unwrap().insert(id, tx);
        let sent = match &*self.out.lock().unwrap() {
            Some(out) => out.send(req.to_string()).is_ok(),
            None => false,
        };
        if !sent {
            self.pending.lock().unwrap().remove(&id);
            return error("offline", "not connected to the server");
        }
        let mut reply = match tokio::time::timeout(REPLY_TIMEOUT, rx).await {
            Ok(Ok(reply)) => reply,
            Ok(Err(_)) => return error("offline", "connection lost"),
            Err(_) => {
                self.pending.lock().unwrap().remove(&id);
                return error("timeout", "the server did not answer in time");
            }
        };
        if let Some(obj) = reply.as_object_mut() {
            obj.remove("id");
        }
        match op.as_str() {
            "login" => {
                if let Some(token) = reply["result"]
                    .as_object_mut()
                    .and_then(|r| r.remove("token"))
                {
                    self.store.set_token(token.as_str().map(String::from));
                    self.store
                        .write_cache("profile", &reply["result"]["profile"]);
                }
            }
            "logout" => {
                self.store.set_token(None);
                self.store.write_cache("profile", &Value::Null);
            }
            "services" if reply["result"].is_array() => {
                self.store.write_cache("services", &reply["result"])
            }
            _ => {}
        }
        reply
    }

    /// Updates the local copy of the pages from a resource manifest, then
    /// gives the interface the full resources.
    async fn sync_resources(&self, manifest: Value) {
        let cached = self.store.read_cache("resources").unwrap_or(Value::Null);
        let cached_page = |id: &str, version: &Value| {
            cached["pages"]
                .as_array()?
                .iter()
                .find(|p| p["id"] == id && &p["version"] == version)
                .cloned()
        };
        let mut pages = vec![];
        for r in manifest["pages"].as_array().into_iter().flatten() {
            let id = r["id"].as_str().unwrap_or_default();
            if let Some(page) = cached_page(id, &r["version"]) {
                pages.push(page);
                continue;
            }
            let reply = self.request(json!({"op": "page", "value": id})).await;
            if reply["result"].is_object() {
                pages.push(reply["result"].clone());
            } else {
                log::warn!("page {id} not loaded: {}", reply["error"]);
            }
        }
        let (themes, errors) = self.sync_themes(&manifest).await;
        let resources = json!({
            "pages": pages,
            // id + hash, to check the local copies again at the next start
            "themeRefs": manifest["themes"],
            "themes": themes,
            "themeErrors": errors,
            // the house's start page (each terminal may have its own)
            "homePage": manifest["homePage"],
        });
        self.store.write_cache("resources", &resources);
        if let Err(e) = self.app.emit("eria://resources", resources) {
            log::warn!("can't pass the resources to the interface: {e}");
        }
    }

    /// The themes the pages use, checked: their manifests, and why some were
    /// refused (their pages then show with Base).
    async fn sync_themes(&self, manifest: &Value) -> (Value, Value) {
        let mut themes = serde_json::Map::new();
        let mut errors = serde_json::Map::new();
        let refs = manifest["themes"].as_array().cloned().unwrap_or_default();
        for r in &refs {
            let id = r["id"].as_str().unwrap_or_default();
            let hash = r["hash"].as_str().unwrap_or_default();
            if id.is_empty() {
                continue;
            }
            let loaded = if hash.is_empty() {
                Err("theme missing on the server".to_string())
            } else if let Some(m) = self.themes.manifest(id, hash) {
                Ok(m)
            } else {
                match self.themes.load_cached(id, hash) {
                    Ok(m) => Ok(m),
                    Err(_) => {
                        let reply = self.request(json!({"op": "theme", "value": id})).await;
                        let r = &reply["result"];
                        match (r["archive"].as_str(), r["signature"].as_str()) {
                            (Some(archive), Some(sig)) => self.themes.load(id, hash, archive, sig),
                            _ => Err(format!("not received: {}", reply["error"])),
                        }
                    }
                }
            };
            match loaded {
                Ok(m) => {
                    themes.insert(id.into(), m);
                }
                Err(e) => {
                    log::warn!("theme {id} refused: {e}");
                    errors.insert(id.into(), json!(e));
                }
            }
        }
        let used: Vec<&str> = themes.keys().map(String::as_str).collect();
        self.themes.retain(&used);
        (Value::Object(themes), Value::Object(errors))
    }

    fn set_connected(&self, connected: bool) {
        if self.connected.swap(connected, Ordering::SeqCst) != connected {
            let _ = self.app.emit("eria://connection", connected);
        }
    }

    fn fail_pending(&self) {
        self.pending.lock().unwrap().clear(); // dropped senders: "connection lost"
    }
}

fn error(kind: &str, message: &str) -> Value {
    json!({"error": {"type": kind, "message": message}})
}

fn header(value: &str) -> Result<HeaderValue, String> {
    HeaderValue::from_str(value).map_err(|e| e.to_string())
}

/// The channel's address. Release builds require TLS; plain HTTP is for
/// development on the LAN only (PLAN §10).
pub fn ws_url(server: &str) -> Result<url::Url, String> {
    let mut url =
        url::Url::parse(server.trim()).map_err(|_| "invalid server address".to_string())?;
    let scheme = match url.scheme() {
        "https" => "wss",
        "http" if cfg!(debug_assertions) => "ws",
        "http" => return Err("this build requires a secure (https) server".into()),
        _ => return Err("the address must start with http:// or https://".into()),
    };
    url.set_scheme(scheme)
        .map_err(|_| "invalid server address".to_string())?;
    url.set_path("/api/ws");
    url.set_query(None);
    Ok(url)
}

#[cfg(test)]
mod tests {
    use super::ws_url;

    #[test]
    fn channel_address() {
        assert_eq!(
            ws_url("http://192.168.1.215:8090").unwrap().as_str(),
            "ws://192.168.1.215:8090/api/ws"
        );
        assert_eq!(
            ws_url(" https://ui.lan/x?y ").unwrap().as_str(),
            "wss://ui.lan/api/ws"
        );
        assert!(ws_url("ftp://ui.lan").is_err());
        assert!(ws_url("ui.lan").is_err());
    }

    /// wss:// needs a process-level crypto provider, else the channel task panics.
    #[test]
    fn tls_provider() {
        let _ = rustls::ClientConfig::builder(); // panics without one
    }
}
