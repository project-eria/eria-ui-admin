//! The single WebSocket to the relay, eria-ui-server (PLAN §2.2, AUTH-DESIGN
//! §3.6), owned by the Rust side: keys and tokens never reach the interface
//! (§3.4). The interface sends requests through the `request` command and
//! receives the pushes as events; this side keeps the tokens, renews them
//! with auth through the relay's tunnel, and keeps the local copy.

use crate::auth::{self, Bio, Identity};
use crate::pki;
use crate::store::Store;
use crate::themes::Themes;
use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use futures_util::{SinkExt, StreamExt};
use serde_json::{Value, json};
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::sync::{Notify, Semaphore, mpsc, oneshot};
use tokio_tungstenite::tungstenite::{self, Message, client::IntoClientRequest};

/// Longest wait for a reply before answering `timeout` to the interface.
const REPLY_TIMEOUT: Duration = Duration::from_secs(20);
const RETRY_MAX: Duration = Duration::from_secs(30);
/// An eria-ui-server out of reach (the inner one, from the VPN) is given up after this.
const CONNECT_WAIT: Duration = Duration::from_secs(10);
/// The inner eria-ui-server out of reach this long: the terminal is out of
/// the house, the outer one is tried (a restart of the inner one is shorter).
const OUTSIDE_AFTER: Duration = Duration::from_secs(60);
/// While on the outer eria-ui-server, how often the inner one is looked for.
const INSIDE_PROBE: Duration = Duration::from_secs(30);
/// A person's token lives 5 min: renewed every minute, which also carries the
/// gestures that keep the session open (§3.2).
const SESSION_RENEW: Duration = Duration::from_secs(60);
/// A terminal token lives 72 h: renewed every 6 h (§3.4).
const TERMINAL_RENEW: Duration = Duration::from_secs(6 * 3600);

/// The person signed in on this terminal (kept in memory only: a restart
/// signs out).
#[derive(Clone)]
pub struct Session {
    pub id: String,
    pub profile: Value,
}

/// The admin session of eria-ui-admin: its token goes to auth only, never to
/// the relay.
struct AdminSession {
    id: String,
    token: String,
    at: std::time::Instant,     // token issued
    opened: std::time::Instant, // session opened: 2 h at most (§3.5)
}

/// Why an admin session ended, told to the interface.
const ADMIN_IDLE: &str = "idle";
const ADMIN_MAX: &str = "max";
const ADMIN_SIGNED_OUT: &str = "signed-out";
const ADMIN_MAX_LIFE: Duration = Duration::from_secs(2 * 3600);

type Tunnels = HashMap<u64, mpsc::UnboundedSender<Option<Vec<u8>>>>;

pub struct Channel {
    app: AppHandle,
    store: Arc<Store>,
    themes: Arc<Themes>,
    out: Mutex<Option<mpsc::UnboundedSender<String>>>,
    pending: Mutex<HashMap<u64, oneshot::Sender<Value>>>,
    next_id: AtomicU64,
    connected: AtomicBool,
    /// Since when the inner eria-ui-server has been out of reach (none: it answers).
    inner_down_since: Mutex<Option<std::time::Instant>>,
    /// Reconnect now: the server address changed.
    restart: Notify,
    /// Bumped at each connection: the token loop of an old one stops.
    generation: AtomicU64,
    /// Get a token now: enrolled, signed in or out.
    wake: Notify,
    tunnels: Mutex<Tunnels>,
    /// The relay's limit of tunnels at once (maxTunnels): a call waits for a
    /// free one instead of being refused, the admin's pages ask in parallel.
    tunnel_slots: Arc<Semaphore>,
    session: Mutex<Option<Session>>,
    /// The token last given to the relay (the person's, else the
    /// terminal's): eria-ui-admin's Devices shows it to the Things it reads
    /// directly on the LAN. Never the admin session's.
    token: Mutex<Option<String>>,
    admin: Mutex<Option<AdminSession>>,
    gesture: AtomicBool,
    // A gesture not yet told to auth for the admin session: kept apart from
    // the person's session, which consumes its own flag.
    admin_gesture: AtomicBool,
    /// The last enrollment state told, for an interface that starts after it.
    enrollment: Mutex<Option<String>>,
    /// This terminal's open enrollment request: its id, and {code, expires}
    /// shown until the admin types the code (§1.2).
    request: Mutex<Option<(String, Value)>>,
    /// One bio state at a time: two screens asking at launch must not each
    /// make a key (only the last would stay in the keychain).
    bio: tokio::sync::Mutex<()>,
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
            inner_down_since: Mutex::new(None),
            restart: Notify::new(),
            generation: AtomicU64::new(0),
            wake: Notify::new(),
            tunnels: Mutex::new(HashMap::new()),
            tunnel_slots: Arc::new(Semaphore::new(4)),
            session: Mutex::new(None),
            token: Mutex::new(None),
            admin: Mutex::new(None),
            gesture: AtomicBool::new(false),
            admin_gesture: AtomicBool::new(false),
            enrollment: Mutex::default(),
            request: Mutex::default(),
            bio: tokio::sync::Mutex::default(),
        })
    }

    pub fn start(self: &Arc<Self>) {
        let ch = self.clone();
        tauri::async_runtime::spawn(async move { ch.run().await });
        let ch = self.clone();
        tauri::async_runtime::spawn(async move { ch.keep_admin().await });
    }

    /// Keeps the admin session open while the person works: every 30 s, a
    /// gesture since the last renewal is told to auth (at most once a
    /// minute), whatever the screen calls. Without one, auth closes the
    /// session after 5 min, as designed (§3.5).
    async fn keep_admin(self: Arc<Self>) {
        let mut tick = tokio::time::interval(Duration::from_secs(30));
        loop {
            tick.tick().await;
            let due = matches!(self.admin.lock().unwrap().as_ref(), Some(a) if a.at.elapsed() > Duration::from_secs(60));
            if due && self.admin_gesture.load(Ordering::SeqCst) {
                let _ = self.renew_admin().await;
            }
        }
    }

    /// Renews the admin token now, telling auth of a gesture since the last
    /// renewal; a refusal closes the session with its reason.
    async fn renew_admin(self: &Arc<Self>) -> Result<String, String> {
        let (session, opened) = {
            let guard = self.admin.lock().unwrap();
            let a = guard.as_ref().ok_or("no admin session")?;
            (a.id.clone(), a.opened)
        };
        let id = Identity::load(&self.server_id()?).ok_or("this computer is not enrolled")?;
        let gesture = self.admin_gesture.swap(false, Ordering::SeqCst);
        // A renewal that did not reach auth keeps the gesture for the next try.
        let keep = |e: String| {
            if gesture {
                self.admin_gesture.store(true, Ordering::SeqCst);
            }
            e
        };
        let proof = auth::proof(self, &id.kid(), auth::DOMAIN_RENEW, &session, |m| Ok(id.sign(m))).await.map_err(keep)?;
        let reply = auth::call(self, "POST", "/v1/sessions/renew", None,
            Some(&json!({"session": session, "proof": proof, "gesture": gesture})))
            .await
            .map_err(keep)?;
        if reply.status == 401 || reply.status == 403 {
            // auth does not say why; the 2 h are known here, the rest is inactivity.
            let max = opened.elapsed() + Duration::from_secs(60) >= ADMIN_MAX_LIFE;
            self.admin_end(if max { ADMIN_MAX } else { ADMIN_IDLE });
            return Err("admin session ended".into());
        }
        if !reply.ok() {
            // auth busy or down: the session is still open there, the next tick retries.
            return Err(keep(reply.error()));
        }
        let token: String = reply.body["token"].as_str().unwrap_or_default().into();
        if let Some(a) = self.admin.lock().unwrap().as_mut() {
            a.token = token.clone();
            a.at = std::time::Instant::now();
        }
        Ok(token)
    }

    /// « Rester connecté »: the click is a gesture, told to auth at once.
    pub async fn admin_keep_alive(self: &Arc<Self>) -> Result<(), String> {
        self.admin_gesture.store(true, Ordering::SeqCst);
        self.renew_admin().await.map(|_| ())
    }

    /// Seconds since the admin session opened, none without one.
    pub fn admin_opened(&self) -> Option<u64> {
        self.admin.lock().unwrap().as_ref().map(|a| a.opened.elapsed().as_secs())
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
            let restarted = match self.connect_either(&server).await {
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

    /// One connection to the inner eria-ui-server, or to the outer one (from
    /// the VPN, AUTH-DESIGN §2.3) only once the inner one has been out of reach
    /// for OUTSIDE_AFTER; on the outer one, back to the inner one as soon as it
    /// answers.
    async fn connect_either(self: &Arc<Self>, inner: &str) -> Result<bool, String> {
        let Some(outer) = self.store.outer().filter(|o| o != inner) else {
            return self.connect(inner).await;
        };
        let since = *self.inner_down_since.lock().unwrap();
        if since.is_none_or(|t| t.elapsed() < OUTSIDE_AFTER) {
            let done = self.connect(inner).await;
            // Connected (then dropped or restarted): the inner one is reachable.
            *self.inner_down_since.lock().unwrap() = if self.connected() { None } else { Some(since.unwrap_or_else(std::time::Instant::now)) };
            return done;
        }
        log::info!("channel: {inner} out of reach for {}s, trying {outer}", OUTSIDE_AFTER.as_secs());
        tokio::select! {
            done = self.connect(&outer) => done,
            _ = reachable(inner) => {
                log::info!("channel: {inner} answers again, leaving {outer}");
                *self.inner_down_since.lock().unwrap() = None;
                Ok(true) // reconnect at once, to the inner one
            }
        }
    }

    /// One connection, until it drops (Err), or the server changes (Ok(true)).
    async fn connect(self: &Arc<Self>, server: &str) -> Result<bool, String> {
        let request = ws_url(server)?
            .as_str()
            .into_client_request()
            .map_err(|e| e.to_string())?;
        // The relay's certificate is checked against the house's roots and
        // its role name, whatever its address.
        let tls = tokio_tungstenite::Connector::Rustls(pki::client_config_for(&[pki::ROLE_RELAY, pki::ROLE_RELAY_OUT])?);
        let (ws, _) = tokio::select! {
            r = tokio::time::timeout(CONNECT_WAIT, tokio_tungstenite::connect_async_tls_with_config(request, None, false, Some(tls))) => r.map_err(|_| "no answer".to_string())?.map_err(|e| {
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
        // Without a token, only the tunnel is open: get one through it. The
        // interface hears « connected » once the token is given (or none can
        // be had): it observes everything again then, and an observation sent
        // before the token would be refused for good.
        let generation = self.generation.fetch_add(1, Ordering::SeqCst) + 1;
        let ch = self.clone();
        tauri::async_runtime::spawn(async move { ch.keep_token(generation).await });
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
        self.generation.fetch_add(1, Ordering::SeqCst);
        self.tunnels.lock().unwrap().clear(); // their readers end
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
                // A version the admin published (AUTH-DESIGN §3.4): only the
                // inner eria-ui-server tells one, at the server's address.
                #[cfg(desktop)]
                if let (Some(server), false) = (self.store.server(), msg["release"].is_null()) {
                    let (app, release) = (self.app.clone(), msg["release"].clone());
                    tauri::async_runtime::spawn(crate::update::consider(app, server, release));
                }
                let ch = self.clone();
                tauri::async_runtime::spawn(async move { ch.sync_resources(msg).await });
            }
            Some("tunnel") => {
                let id = msg["tunnel"].as_u64().unwrap_or_default();
                let data = STANDARD.decode(msg["data"].as_str().unwrap_or_default()).unwrap_or_default();
                if let Some(tx) = self.tunnels.lock().unwrap().get(&id) {
                    let _ = tx.send(Some(data));
                }
            }
            Some("tunnel-closed") => {
                let id = msg["tunnel"].as_u64().unwrap_or_default();
                if let Some(tx) = self.tunnels.lock().unwrap().remove(&id) {
                    let _ = tx.send(None);
                }
            }
            Some("welcome") => {
                // The inner eria-ui-server tells where the outer one is.
                if let Some(outer) = msg["outerUrl"].as_str().filter(|u| ws_url(u).is_ok()) {
                    self.store.set_outer(outer);
                }
                if msg["terminal"].is_null() {
                    return; // before the token: nothing for the interface yet
                }
                let mut msg = msg;
                msg["profile"] = self.profile();
                if msg["profile"].is_object() {
                    msg["profile"]["level"] = msg["level"].clone(); // level of the token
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
        if op == "services" && reply["result"].is_array() {
            self.store.write_cache("services", &reply["result"])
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
            // terminal profiles: sets of pages, the admin gives each terminal one
            "terminalProfiles": manifest["terminalProfiles"],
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

// --- Tunnel to auth, and the tokens (AUTH-DESIGN §3.1, §3.4, §3.6) ---

impl Channel {
    /// A tunnel to auth through the relay: the bytes of a TLS session of this
    /// side's own, which the relay passes on without reading them.
    pub async fn tunnel(self: &Arc<Self>) -> Result<tokio::io::DuplexStream, String> {
        // Held until the relay has closed the tunnel.
        let slot = self.tunnel_slots.clone().acquire_owned().await.map_err(|e| e.to_string())?;
        let reply = self.request(json!({"op": "tunnelOpen"})).await;
        let id = reply["result"]["tunnel"]
            .as_u64()
            .ok_or_else(|| format!("no tunnel to auth: {}", reply["error"]["message"]))?;
        let (tx, mut rx) = mpsc::unbounded_channel();
        self.tunnels.lock().unwrap().insert(id, tx);
        let (local, pump) = tokio::io::duplex(64 << 10);
        let (mut from_tls, mut to_tls) = tokio::io::split(pump);
        let ch = self.clone();
        tauri::async_runtime::spawn(async move {
            let mut buf = vec![0u8; 16 << 10];
            loop {
                match from_tls.read(&mut buf).await {
                    Ok(0) | Err(_) => break,
                    Ok(n) => {
                        let data = STANDARD.encode(&buf[..n]);
                        let r = ch
                            .request(json!({"op": "tunnelData", "tunnel": id, "value": data}))
                            .await;
                        if !r["error"].is_null() {
                            break;
                        }
                    }
                }
            }
            ch.request(json!({"op": "tunnelClose", "tunnel": id})).await;
            ch.tunnels.lock().unwrap().remove(&id);
            drop(slot);
        });
        tauri::async_runtime::spawn(async move {
            while let Some(Some(data)) = rx.recv().await {
                if to_tls.write_all(&data).await.is_err() {
                    break;
                }
            }
            let _ = to_tls.shutdown().await;
        });
        Ok(local)
    }

    /// Gives the relay a token, then keeps it fresh: the person's session
    /// when someone is signed in, else the terminal's own. Stops with its
    /// connection.
    async fn keep_token(self: Arc<Self>, generation: u64) {
        let mut first = true;
        while self.generation.load(Ordering::SeqCst) == generation {
            let next = self.next_token().await;
            let wait = match next {
                Ok((token, every)) => {
                    let r = self.give_token(&token).await;
                    self.emit_enrollment("enrolled");
                    if r["error"].is_null() {
                        every
                    } else {
                        // A new auth key (restore) makes every token fall: a
                        // fresh one in 15 s, not at the next renewal (6 h).
                        log::warn!("token refused by the relay: {}", r["error"]);
                        Duration::from_secs(15)
                    }
                }
                Err(Enrollment::None) => {
                    self.emit_enrollment("none");
                    TERMINAL_RENEW
                }
                Err(Enrollment::Pending) => {
                    self.emit_enrollment("pending");
                    Duration::from_secs(3)
                }
                Err(Enrollment::Expired) => {
                    self.emit_enrollment("expired");
                    TERMINAL_RENEW
                }
                Err(Enrollment::Failed(e)) => {
                    log::warn!("no token: {e}");
                    Duration::from_secs(15)
                }
            };
            if std::mem::take(&mut first) && self.generation.load(Ordering::SeqCst) == generation {
                self.set_connected(true);
            }
            tokio::select! {
                _ = tokio::time::sleep(wait) => {}
                _ = self.wake.notified() => {}
            }
        }
    }

    async fn next_token(self: &Arc<Self>) -> Result<(String, Duration), Enrollment> {
        let server = self.store.current_id().ok_or(Enrollment::Failed("no server".into()))?;
        let Some(id) = Identity::load(&server) else {
            return Err(Enrollment::None);
        };
        let current = self.session.lock().unwrap().clone();
        if let Some(s) = current {
            let gesture = self.gesture.swap(false, Ordering::SeqCst);
            let proof = auth::proof(self, &id.kid(), auth::DOMAIN_RENEW, &s.id, |m| Ok(id.sign(m)))
                .await
                .map_err(Enrollment::Failed)?;
            let reply = auth::call(self, "POST", "/v1/sessions/renew", None,
                Some(&json!({"session": s.id, "proof": proof, "gesture": gesture})))
                .await
                .map_err(Enrollment::Failed)?;
            if reply.ok() {
                return Ok((reply.body["token"].as_str().unwrap_or_default().into(), SESSION_RENEW));
            }
            // Ended (inactivity, 2 h, revoked): back to the terminal's token.
            self.set_session(None);
        }
        let mut proof = auth::proof(self, &id.kid(), auth::DOMAIN_TERMINAL, "", |m| Ok(id.sign(m))).await;
        if matches!(&proof, Err(e) if e == auth::DENIED) {
            // Key not bound yet: still waiting, or the request is gone. Gone
            // is expired, or consumed by the admin's code between the two
            // calls: the key is then bound, so try once more before saying so.
            match self.request_state().await {
                Enrollment::Expired => {
                    proof = auth::proof(self, &id.kid(), auth::DOMAIN_TERMINAL, "", |m| Ok(id.sign(m))).await;
                    if matches!(&proof, Err(e) if e == auth::DENIED) {
                        return Err(Enrollment::Expired);
                    }
                }
                other => return Err(other),
            }
        }
        let proof = proof.map_err(Enrollment::Failed)?;
        let body = json!({"proof": proof, "profileExpires": profile_expires()});
        let reply = auth::call(self, "POST", "/v1/terminal-token", None, Some(&body))
            .await
            .map_err(Enrollment::Failed)?;
        match reply.status {
            200 => Ok((reply.body["token"].as_str().unwrap_or_default().into(), TERMINAL_RENEW)),
            403 => Err(Enrollment::Pending), // waits for the admin, or blocked
            _ => Err(Enrollment::Failed(reply.error())),
        }
    }

    fn emit_enrollment(&self, state: &str) {
        *self.enrollment.lock().unwrap() = Some(state.to_string());
        let _ = self.app.emit("eria://enrollment", state);
    }

    /// The enrollment state told last (null: not known yet).
    pub fn enrollment(&self) -> Option<String> {
        self.enrollment.lock().unwrap().clone()
    }

    /// The person signed in, for the interface (null: nobody).
    pub fn profile(&self) -> Value {
        self.session
            .lock()
            .unwrap()
            .as_ref()
            .map(|s| s.profile.clone())
            .unwrap_or(Value::Null)
    }

    fn set_session(&self, session: Option<Session>) {
        let profile = session.as_ref().map(|s| s.profile.clone()).unwrap_or(Value::Null);
        *self.session.lock().unwrap() = session;
        self.store.write_cache("profile", &profile);
        let _ = self.app.emit("eria://profile", profile);
    }

    /// A gesture in the interface: it keeps the session open (§3.2).
    pub fn gesture(&self) {
        self.admin_gesture.store(true, Ordering::SeqCst);
        self.gesture.store(true, Ordering::SeqCst);
    }

    fn server_id(&self) -> Result<String, String> {
        self.store.current_id().ok_or_else(|| "no server".to_string())
    }

    /// Asks auth to enroll this terminal (§1.2): its identity key (made when
    /// it has none), and a code to show, which the admin types to bind it.
    /// Answers {code, expires}.
    pub async fn ask_enrollment(self: &Arc<Self>) -> Result<Value, String> {
        // One open request at a time: asking again (a reloaded screen) shows it.
        if let Some((_, shown)) = self.request.lock().unwrap().clone() {
            return Ok(shown);
        }
        let server = self.server_id()?;
        // Never replace a key: one auth still knows would be lost with its
        // terminal (and an admin computer locked out). A new one only when none.
        let id = match Identity::load(&server) {
            Some(id) => id,
            None => Identity::create(&server)?,
        };
        // A phone with Face ID or Touch ID set up sends its bio key too.
        let bio = Bio::load(&server).or_else(|| Bio::create(&server).ok());
        let mut request = json!({"identity": id.key_in(), "device": device()});
        if let Some(bio) = &bio {
            request["bio"] = bio.key_in();
        }
        let reply = auth::call(self, "POST", "/v1/requests", None, Some(&request)).await?;
        if !reply.ok() {
            return Err(reply.error());
        }
        let shown = json!({"code": reply.body["code"], "expires": reply.body["expires"]});
        let request = reply.body["id"].as_str().unwrap_or_default().to_string();
        *self.request.lock().unwrap() = Some((request, shown.clone()));
        self.set_session(None);
        self.wake.notify_one();
        Ok(shown)
    }

    /// The open request's {code, expires}, for an interface started after it.
    pub fn enrollment_request(&self) -> Option<Value> {
        self.request.lock().unwrap().as_ref().map(|(_, shown)| shown.clone())
    }

    /// The identity key is not bound yet: the request still waits, or fell.
    async fn request_state(self: &Arc<Self>) -> Enrollment {
        let Some((id, _)) = self.request.lock().unwrap().clone() else {
            return Enrollment::None;
        };
        match auth::call(self, "GET", &format!("/v1/requests/{id}"), None, None).await {
            Ok(r) if r.ok() => Enrollment::Pending,
            Ok(r) if r.status == 404 => {
                *self.request.lock().unwrap() = None;
                Enrollment::Expired
            }
            Ok(r) => Enrollment::Failed(r.error()),
            Err(e) => Enrollment::Failed(e),
        }
    }

    /// The names for the sign-in screen.
    pub async fn sign_in_names(self: &Arc<Self>) -> Result<Value, String> {
        let reply = auth::call(self, "GET", "/v1/profiles/names", None, None).await?;
        reply.ok().then_some(reply.body).ok_or_else(|| "auth unreachable".into())
    }

    /// Signs a person in with the PIN; the terminal waits after a wrong one.
    pub async fn login(self: &Arc<Self>, profile: i64, pin: &str) -> Result<Value, Value> {
        let fail = |kind: &str, msg: String, retry: Option<u64>| {
            json!({"type": kind, "message": msg, "retryAfter": retry.unwrap_or(0)})
        };
        let server = self.server_id().map_err(|e| fail("failed", e, None))?;
        let id = Identity::load(&server).ok_or_else(|| fail("refused", "terminal not enrolled".into(), None))?;
        let proof = auth::proof(self, &id.kid(), auth::DOMAIN_SESSION, &profile.to_string(), |m| Ok(id.sign(m)))
            .await
            .map_err(|e| fail("offline", e, None))?;
        let reply = auth::call(self, "POST", "/v1/sessions", None,
            Some(&json!({"proof": proof, "profile": profile, "pin": pin})))
            .await
            .map_err(|e| fail("offline", e, None))?;
        match reply.status {
            200 => {}
            429 => return Err(fail("refused", "wrong PIN: wait before trying again".into(), reply.retry_after)),
            _ => return Err(fail("refused", "wrong PIN".into(), None)),
        }
        let names = self.sign_in_names().await.unwrap_or(Value::Null);
        let name = names
            .as_array()
            .and_then(|l| l.iter().find(|p| p["id"] == profile))
            .map(|p| p["name"].clone())
            .unwrap_or(Value::Null);
        let profile = json!({"id": profile, "name": name});
        self.set_session(Some(Session {
            id: reply.body["session"].as_str().unwrap_or_default().into(),
            profile: profile.clone(),
        }));
        let token = reply.body["token"].as_str().unwrap_or_default();
        self.give_token(&token).await;
        self.wake.notify_one(); // renewals from now on
        Ok(profile)
    }

    /// The phone's bio key as auth knows it (AUTH-DESIGN §1.2 « nouvelle clé
    /// biométrique »): active, pending (waiting for the admin), refused (the
    /// admin said no) or none (no biometry). A key iOS voided after a
    /// biometric change is not found: a new one goes to auth at once, signed
    /// by the identity key, and waits for the admin. `print` is what the
    /// admin compares, 8 hex characters of the key's sha256.
    /// ponytail: detection relies on iOS no longer finding the voided key;
    /// compare LAContext's domain state if it ever still finds it.
    pub async fn bio_state(self: &Arc<Self>) -> Result<Value, String> {
        let _one = self.bio.lock().await;
        let server = self.server_id()?;
        let id = Identity::load(&server).ok_or("not enrolled")?;
        let (bio, fresh) = match Bio::load(&server) {
            Some(bio) => (bio, false),
            None => match Bio::create(&server) {
                Ok(bio) => (bio, true),
                Err(_) => return Ok(json!({"state": "none"})), // no biometry: an ordinary terminal
            },
        };
        let print = {
            use sha2::{Digest, Sha256};
            let raw = STANDARD.decode(bio.key_in()["key"].as_str().unwrap_or_default()).unwrap_or_default();
            Sha256::digest(&raw)[..4].iter().map(|b| format!("{b:02X}")).collect::<String>()
        };
        let reply = if fresh {
            let proof = auth::proof(self, &id.kid(), auth::DOMAIN_NEW_BIO, &bio.kid(), |m| Ok(id.sign(m))).await;
            let reply = match proof {
                Ok(proof) => auth::call(self, "POST", "/v1/bio", None, Some(&json!({"proof": proof, "key": bio.key_in()}))).await,
                Err(e) => Err(e),
            };
            if !reply.as_ref().is_ok_and(|r| r.ok()) {
                Bio::forget(&server); // not sent: made again next time
            }
            reply?
        } else {
            let proof = auth::proof(self, &id.kid(), auth::DOMAIN_BIO_STATE, "", |m| Ok(id.sign(m))).await?;
            auth::call(self, "POST", "/v1/bio/state", None, Some(&json!({"proof": proof}))).await?
        };
        if !reply.ok() {
            return Err(reply.error());
        }
        let known = reply.body["print"].as_str() == Some(print.as_str());
        let state = match reply.body["state"].as_str() {
            Some(s @ ("active" | "pending")) if known => s,
            _ => "refused", // auth has none, or another one: this key is void
        };
        Ok(json!({"state": state, "since": reply.body["since"], "print": print, "validator": reply.body["validator"]}))
    }

    /// Asks again for a bio key the admin refused: a fresh one waits.
    pub async fn bio_renew(self: &Arc<Self>) -> Result<Value, String> {
        {
            let _one = self.bio.lock().await;
            Bio::forget(&self.server_id()?);
        }
        self.bio_state().await
    }

    /// Signs the phone's owner in with the bio key: iOS shows its Face ID or
    /// Touch ID prompt (§2.5).
    pub async fn login_bio(self: &Arc<Self>) -> Result<Value, Value> {
        let fail = |kind: &str, msg: String| json!({"type": kind, "message": msg, "retryAfter": 0});
        let server = self.server_id().map_err(|e| fail("failed", e))?;
        let bio = Bio::load(&server).ok_or_else(|| fail("refused", "no bio key: Face ID changed or not set up".into()))?;
        let proof = auth::proof(self, &bio.kid(), auth::DOMAIN_SESSION, "", |m| {
            tokio::task::block_in_place(|| bio.sign(m, "Ouvrir votre session ERIA"))
        })
        .await
        .map_err(|e| fail("refused", e))?;
        let reply = auth::call(self, "POST", "/v1/sessions", None, Some(&json!({"proof": proof, "bio": true})))
            .await
            .map_err(|e| fail("offline", e))?;
        if !reply.ok() {
            return Err(fail("refused", reply.error()));
        }
        let token = reply.body["token"].as_str().unwrap_or_default().to_string();
        let id = token_profile(&token).ok_or_else(|| fail("failed", "no profile in the token".into()))?;
        let names = self.sign_in_names().await.unwrap_or(Value::Null);
        let name = names
            .as_array()
            .and_then(|l| l.iter().find(|p| p["id"] == id))
            .map(|p| p["name"].clone())
            .unwrap_or(Value::Null);
        let profile = json!({"id": id, "name": name});
        self.set_session(Some(Session {
            id: reply.body["session"].as_str().unwrap_or_default().into(),
            profile: profile.clone(),
        }));
        self.give_token(&token).await;
        self.wake.notify_one(); // renewals from now on
        Ok(profile)
    }

    /// Gives the relay a token, kept for the Things read directly.
    async fn give_token(&self, token: &str) -> Value {
        *self.token.lock().unwrap() = Some(token.to_string());
        self.request(json!({"op": "token", "value": token})).await
    }

    /// The token last given to the relay, for a Thing read directly.
    pub fn thing_token(&self) -> Option<String> {
        self.token.lock().unwrap().clone()
    }

    pub async fn logout(self: &Arc<Self>) {
        *self.token.lock().unwrap() = None; // the terminal's comes at once
        let ended = self.session.lock().unwrap().take();
        if let Some(s) = ended {
            let ch = self.clone();
            tauri::async_runtime::spawn(async move {
                let _ = auth::call(&ch, "POST", "/v1/sessions/end", None, Some(&json!({"session": s.id}))).await;
            });
        }
        self.set_session(None);
        self.wake.notify_one(); // the terminal's token again
    }

    // --- eria-ui-admin: the admin session (§3.5) ---

    /// The level 0 passphrase: auth opens a request a validator must sign.
    pub async fn admin_open(self: &Arc<Self>, passphrase: &str) -> Result<Value, String> {
        let id = Identity::load(&self.server_id()?).ok_or("this computer is not enrolled")?;
        let proof = auth::proof(self, &id.kid(), auth::DOMAIN_ADMIN_OPEN, "", |m| Ok(id.sign(m))).await?;
        let reply = auth::call(self, "POST", "/v1/admin/open", None,
            Some(&json!({"proof": proof, "passphrase": passphrase})))
            .await?;
        match reply.status {
            200 => Ok(reply.body),
            429 => Err(format!("wrong passphrase: wait {} s", reply.retry_after.unwrap_or(60))),
            _ => Err("refused".into()),
        }
    }

    /// The YubiKey signs the request (PIV PIN, then touch), then the session
    /// opens on this computer's proof.
    pub async fn admin_validate(self: &Arc<Self>, request: &str, pin: &str) -> Result<(), String> {
        let pem = self.store.validator().ok_or("no YubiKey registered on this computer")?;
        let raw = auth::validator_key(&pem)?;
        let kid = auth::kid("p256", &raw);
        let pin = pin.to_string();
        let proof = auth::proof(self, &kid, auth::DOMAIN_VALIDATE, request, |m| {
            tokio::task::block_in_place(|| {
                crate::yubikey::sign(&pin, m, || {
                    let _ = self.app.emit("eria://yubikey", "touch");
                })
            })
        })
        .await?;
        let reply = auth::call(self, "POST", "/v1/admin/validate", None,
            Some(&json!({"request": request, "proof": proof})))
            .await?;
        if !reply.ok() {
            return Err("validation refused".into());
        }
        let id = Identity::load(&self.server_id()?).ok_or("this computer is not enrolled")?;
        let proof = auth::proof(self, &id.kid(), auth::DOMAIN_ADMIN_OPEN, request, |m| Ok(id.sign(m))).await?;
        let reply = auth::call(self, "POST", "/v1/admin/session", None,
            Some(&json!({"request": request, "proof": proof})))
            .await?;
        if !reply.ok() {
            return Err("admin session refused".into());
        }
        *self.admin.lock().unwrap() = Some(AdminSession {
            id: reply.body["session"].as_str().unwrap_or_default().into(),
            token: reply.body["token"].as_str().unwrap_or_default().into(),
            at: std::time::Instant::now(),
            opened: std::time::Instant::now(),
        });
        Ok(())
    }

    pub fn admin_open_now(&self) -> bool {
        self.admin.lock().unwrap().is_some()
    }

    /// Ends the admin session here, signed out by the person.
    pub fn admin_close(&self) {
        self.admin_end(ADMIN_SIGNED_OUT);
    }

    /// Ends the admin session here and tells the interface why (signed out,
    /// 5 min without a gesture, 2 h reached): it says so and offers to open
    /// it again.
    fn admin_end(&self, reason: &str) {
        if self.admin.lock().unwrap().take().is_some() {
            let _ = self.app.emit("eria://admin", reason);
        }
    }

    /// The admin token, renewed when old. A gesture of the person keeps the
    /// session open, a request never does: screens poll (§3.2). It goes to
    /// auth and to the coordinator (§3.5), never to the relay.
    pub async fn admin_token(self: &Arc<Self>) -> Result<String, String> {
        let (token, old) = {
            let guard = self.admin.lock().unwrap();
            let a = guard.as_ref().ok_or("no admin session")?;
            (a.token.clone(), a.at.elapsed() > Duration::from_secs(180))
        };
        if old {
            return self.renew_admin().await;
        }
        Ok(token)
    }

    /// A request of the administration to auth, with the admin token.
    pub async fn admin_call(self: &Arc<Self>, method: &str, path: &str, body: Option<Value>) -> Result<Value, String> {
        let token = self.admin_token().await?;
        let reply = auth::call(self, method, path, Some(&token), body.as_ref()).await?;
        if reply.status == 403 {
            let max = self.admin_opened().is_some_and(|t| t + 60 >= ADMIN_MAX_LIFE.as_secs());
            self.admin_end(if max { ADMIN_MAX } else { ADMIN_IDLE });
            return Err("admin session ended".into());
        }
        if !reply.ok() {
            return Err(reply.error());
        }
        Ok(reply.body)
    }

    /// The admin's phone: the admin requests it may validate (its identity
    /// proof; auth refuses a phone that is no validator).
    pub async fn validations(self: &Arc<Self>) -> Result<Value, String> {
        let id = Identity::load(&self.server_id()?).ok_or("not enrolled")?;
        let proof = auth::proof(self, &id.kid(), auth::DOMAIN_PENDING, "", |m| Ok(id.sign(m))).await?;
        let reply = auth::call(self, "POST", "/v1/validations", None, Some(&json!({"proof": proof}))).await?;
        reply.ok().then_some(reply.body.clone()).ok_or_else(|| reply.error())
    }

    /// The admin's phone validates a request with Face ID: the prompt says
    /// what, from auth's own list (never from the interface). An order to the
    /// coordinator is signed as the coordinator checks it, challenge ‖ verb ‖ facts.
    pub async fn validate_admin(self: &Arc<Self>, request: &str) -> Result<(), String> {
        let list = self.validations().await?;
        let v = list
            .as_array()
            .and_then(|l| l.iter().find(|v| v["request"] == request))
            .ok_or("no such request, or expired")?;
        let bio = Bio::load(&self.server_id()?).ok_or("no bio key: Face ID changed or not set up")?;
        if v["kind"] == "order" {
            let field = |k: &str| v[k].as_str().unwrap_or_default();
            let (challenge, verb, facts) = (field("challenge"), field("verb"), field("facts"));
            let reason = order_reason(verb, &serde_json::from_str(facts).unwrap_or(Value::Null));
            let msg = format!("{challenge}{verb}{facts}");
            let sig = tokio::task::block_in_place(|| bio.sign(msg.as_bytes(), &reason))?;
            let reply = auth::call(self, "POST", &format!("/v1/orders/{request}/sign"), None,
                Some(&json!({"kid": bio.kid(), "sig": STANDARD.encode(sig)})))
                .await?;
            return reply.ok().then_some(()).ok_or_else(|| "validation refused".into());
        }
        let reason = format!("Ouvrir une session admin sur {}", v["origin"].as_str().unwrap_or("?"));
        let proof = auth::proof(self, &bio.kid(), auth::DOMAIN_VALIDATE, request, |m| {
            tokio::task::block_in_place(|| bio.sign(m, &reason))
        })
        .await?;
        let reply = auth::call(self, "POST", "/v1/admin/validate", None,
            Some(&json!({"request": request, "proof": proof})))
            .await?;
        reply.ok().then_some(()).ok_or_else(|| "validation refused".into())
    }

    /// A confirmation (AUTH-DESIGN §2.8): Face ID shows the command itself,
    /// the Thing and the affordance act binds, never a page's label; auth
    /// answers a confirm token (60 s, single use) for the command.
    pub async fn confirm(self: &Arc<Self>, thing: &str, kind: &str, name: &str, input: &Value) -> Result<String, String> {
        let bio = Bio::load(&self.server_id()?).ok_or("no bio key: Face ID changed or not set up")?;
        let act = auth::act(thing, kind, name, input);
        let reason = format!("Confirmer « {name} » sur {thing}");
        let proof = auth::proof(self, &bio.kid(), auth::DOMAIN_CONFIRM, &act, |m| {
            tokio::task::block_in_place(|| bio.sign(m, &reason))
        })
        .await?;
        let reply = auth::call(self, "POST", "/v1/confirm", None, Some(&json!({"proof": proof, "act": act}))).await?;
        if !reply.ok() {
            return Err(reply.error());
        }
        Ok(reply.body["token"].as_str().unwrap_or_default().to_string())
    }

    /// eria-ui-admin waits for the phone: the session opens once the request
    /// is validated (false: not yet).
    pub async fn admin_session_ready(self: &Arc<Self>, request: &str) -> Result<bool, String> {
        let id = Identity::load(&self.server_id()?).ok_or("this computer is not enrolled")?;
        let proof = auth::proof(self, &id.kid(), auth::DOMAIN_ADMIN_OPEN, request, |m| Ok(id.sign(m))).await?;
        let reply = auth::call(self, "POST", "/v1/admin/session", None,
            Some(&json!({"request": request, "proof": proof})))
            .await?;
        if !reply.ok() {
            return Ok(false);
        }
        *self.admin.lock().unwrap() = Some(AdminSession {
            id: reply.body["session"].as_str().unwrap_or_default().into(),
            token: reply.body["token"].as_str().unwrap_or_default().into(),
            at: std::time::Instant::now(),
            opened: std::time::Instant::now(),
        });
        Ok(true)
    }

    /// Makes a phone a validator of the admin's requests, signed by the
    /// YubiKey (§3.5).
    pub async fn admin_set_validator(self: &Arc<Self>, terminal: &str, pin: &str) -> Result<Value, String> {
        let pem = self.store.validator().ok_or("no YubiKey registered on this computer")?;
        let kid = auth::kid("p256", &auth::validator_key(&pem)?);
        let pin = pin.to_string();
        let proof = auth::proof(self, &kid, auth::DOMAIN_ADD_VALIDATOR, terminal, |m| {
            tokio::task::block_in_place(|| {
                crate::yubikey::sign(&pin, m, || {
                    let _ = self.app.emit("eria://yubikey", "touch");
                })
            })
        })
        .await?;
        self.admin_call("POST", &format!("/v1/terminals/{terminal}/validator"), Some(json!({"proof": proof}))).await
    }

    /// Confirms the new bio key of the admin's phone, signed by the YubiKey
    /// (§1.2): that key opens the administration.
    pub async fn admin_confirm_bio(self: &Arc<Self>, terminal: &str, pin: &str) -> Result<Value, String> {
        let pem = self.store.validator().ok_or("no YubiKey registered on this computer")?;
        let kid = auth::kid("p256", &auth::validator_key(&pem)?);
        let pin = pin.to_string();
        let proof = auth::proof(self, &kid, auth::DOMAIN_CONFIRM_BIO, terminal, |m| {
            tokio::task::block_in_place(|| {
                crate::yubikey::sign(&pin, m, || {
                    let _ = self.app.emit("eria://yubikey", "touch");
                })
            })
        })
        .await?;
        self.admin_call("POST", &format!("/v1/terminals/{terminal}/bio"), Some(json!({"proof": proof}))).await
    }

    /// Revokes every terminal but this computer (§1.2), signed by the
    /// YubiKey (PIV PIN, then touch).
    pub async fn admin_revoke_all(self: &Arc<Self>, pin: &str) -> Result<Value, String> {
        let pem = self.store.validator().ok_or("no YubiKey registered on this computer")?;
        let kid = auth::kid("p256", &auth::validator_key(&pem)?);
        let pin = pin.to_string();
        let proof = auth::proof(self, &kid, auth::DOMAIN_REVOKE_ALL, "", |m| {
            tokio::task::block_in_place(|| {
                crate::yubikey::sign(&pin, m, || {
                    let _ = self.app.emit("eria://yubikey", "touch");
                })
            })
        })
        .await?;
        self.admin_call("POST", "/v1/terminals/revoke-all", Some(json!({"proof": proof}))).await
    }

    /// The first admin of a house (§3.5): the one-time code printed by
    /// eria-auth bootstrap, the level 0 passphrase, the YubiKey's public key
    /// (ykman piv keys export 9c); this computer is enrolled at once.
    pub async fn bootstrap(self: &Arc<Self>, code: &str, passphrase: &str, yubikey_pem: &str, computer: &str) -> Result<(), String> {
        let server = self.server_id()?;
        let raw = auth::validator_key(yubikey_pem)?;
        let id = Identity::create(&server)?;
        let reply = auth::call(self, "POST", "/v1/bootstrap", None, Some(&json!({
            "code": code.trim(), "passphrase": passphrase,
            "validator": {"alg": "p256", "key": STANDARD.encode(&raw)}, "validatorName": "yubikey",
            "computer": computer.trim(), "identity": id.key_in(),
        })))
        .await?;
        if !reply.ok() {
            Identity::forget(&server);
            return Err(if reply.status == 403 { "code refused or expired".into() } else { reply.error() });
        }
        self.store.set_validator(Some(yubikey_pem.trim().to_string()));
        self.wake.notify_one();
        Ok(())
    }
}

/// Why there is no token yet.
enum Enrollment {
    /// No identity key, or auth no longer knows it: ask to enroll.
    None,
    /// The request waits for the admin to type its code (or the terminal is blocked).
    Pending,
    /// The request fell (10 min, cancelled): ask again.
    Expired,
    Failed(String),
}

fn error(kind: &str, message: &str) -> Value {
    json!({"error": {"type": kind, "message": message}})
}

/// The channel's address: always TLS, with the relay's role certificate
/// (AUTH-DESIGN §3.6); an address typed in http:// is reached in wss:// too.
/// Returns once the server's port takes a TCP connection (checked every INSIDE_PROBE).
async fn reachable(server: &str) {
    let Some(addr) = ws_url(server).ok().and_then(|u| Some(format!("{}:{}", u.host_str()?, u.port_or_known_default()?))) else {
        return std::future::pending().await;
    };
    loop {
        tokio::time::sleep(INSIDE_PROBE).await;
        if let Ok(Ok(_)) = tokio::time::timeout(CONNECT_WAIT, tokio::net::TcpStream::connect(&addr)).await {
            return;
        }
    }
}

pub fn ws_url(server: &str) -> Result<url::Url, String> {
    let mut url =
        url::Url::parse(server.trim()).map_err(|_| "invalid server address".to_string())?;
    let scheme = match url.scheme() {
        "https" | "http" => "wss",
        _ => return Err("the address must start with http:// or https://".into()),
    };
    url.set_scheme(scheme)
        .map_err(|_| "invalid server address".to_string())?;
    url.set_path("/api/ws");
    url.set_query(None);
    Ok(url)
}


/// What Face ID shows for an order to the coordinator: what it does, and the
/// first fingerprint shortened (to recognise it; the full one is signed).
fn order_reason(verb: &str, facts: &Value) -> String {
    let f = |k: &str| facts[k].as_str().unwrap_or("?");
    let what = match verb {
        "deployApp" => format!("Déployer {} {}", f("app"), f("version")),
        "setAppVersion" => format!("Passer {} en version {}", f("app"), f("version")),
        // Every app and its version: Face ID shows the whole list it signs.
        "setAppVersions" => {
            let apps: Vec<String> = facts["apps"].as_array().map(|l| l.iter()
                .map(|a| format!("{} {}", a["app"].as_str().unwrap_or("?"), a["version"].as_str().unwrap_or("?")))
                .collect()).unwrap_or_default();
            format!("Mettre à jour {} apps : {}", apps.len(), apps.join(", "))
        }
        "setAppConfig" => format!("Écrire la configuration de {}", f("app")),
        "setAppPlacement" => format!("Déplacer {}", f("app")),
        "deployDevice" => format!("Installer {} {} sur l'appareil {}", f("app"), f("version"), f("device")),
        "undeployDevice" => format!("Remettre le firmware de base sur l'appareil {}", f("device")),
        "acceptDevice" => format!("Accepter l'appareil {}", f("device")),
        "acceptNode" => format!("Accepter le nœud {}", f("node")),
        "activateNode" => format!("Activer le nœud {}", f("node")),
        "activateDevice" => format!("Activer l'appareil {}", f("device")),
        // The time sent, which Face ID validates (UTC: no time zone here).
        "setNodeTime" => format!("Remettre le nœud {} à {}", f("node"), utc(facts["time"].as_i64().unwrap_or(0))),
        "setDeviceTime" => format!("Remettre l'appareil {} à {}", f("device"), utc(facts["time"].as_i64().unwrap_or(0))),
        _ => format!("Ordre {verb}"),
    };
    // serde_json keeps keys sorted: the same platform as the computer's first row.
    let print = facts["assets"]
        .as_object()
        .and_then(|a| a.values().next())
        .and_then(|a| a["sha256"].as_str())
        .or(facts["sha256"].as_str())
        .or(facts["configHash"].as_str());
    match print {
        Some(p) if p.len() >= 8 => format!("{what} ({} {})", &p[..4], &p[4..8]),
        _ => what,
    }
}

/// Unix seconds as "2026-11-05 12:31 UTC" (civil date from days, H. Hinnant).
fn utc(secs: i64) -> String {
    let (days, rest) = (secs.div_euclid(86400), secs.rem_euclid(86400));
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    format!("{year}-{month:02}-{day:02} {:02}:{:02} UTC", rest / 3600, rest % 3600 / 60)
}

/// The expiry of the iOS provisioning profile (ad hoc, one year, AUTH-DESIGN
/// §1.2): sent with each terminal token request, auth announces it in the
/// daily summary 30 days before. None elsewhere.
fn profile_expires() -> Option<String> {
    if !cfg!(target_os = "ios") {
        return None;
    }
    let path = std::env::current_exe().ok()?.with_file_name("embedded.mobileprovision");
    expiration(&std::fs::read(path).ok()?)
}

/// The ExpirationDate of a profile: a plain XML plist in a CMS envelope.
fn expiration(profile: &[u8]) -> Option<String> {
    let text = String::from_utf8_lossy(profile);
    let after = text.split_once("<key>ExpirationDate</key>")?.1;
    let date = after.split_once("<date>")?.1.split_once("</date>")?.0;
    Some(date.trim().to_string())
}

#[cfg(test)]
mod tests {
    use super::{expiration, order_reason, ws_url};

    #[test]
    fn order_prompt() {
        let facts = serde_json::json!({"app": "weather", "version": "1.2.0",
            "assets": {"linux/amd64": {"sha256": "aaaa1111"}, "linux/arm64": {"sha256": "bbbb2222"}}});
        assert_eq!(order_reason("deployApp", &facts), "Déployer weather 1.2.0 (aaaa 1111)");
        assert_eq!(order_reason("acceptNode", &serde_json::json!({"node": "core1"})), "Accepter le nœud core1");
        assert_eq!(order_reason("setDeviceTime", &serde_json::json!({"device": "eria-a37e7c", "time": 1_793_881_860})),
            "Remettre l'appareil eria-a37e7c à 2026-11-05 12:31 UTC");
        assert_eq!(super::utc(951_782_400), "2000-02-29 00:00 UTC");
    }

    #[test]
    fn profile_expiration() {
        let profile = b"\x30\x80junk<plist><dict><key>CreationDate</key><date>2026-11-05T10:00:00Z</date>\
            <key>ExpirationDate</key>\n\t<date>2027-11-05T10:00:00Z</date></dict></plist>junk";
        assert_eq!(expiration(profile).as_deref(), Some("2027-11-05T10:00:00Z"));
        assert_eq!(expiration(b"no profile"), None);
    }

    #[test]
    fn channel_address() {
        assert_eq!(
            ws_url("http://192.168.1.215:8090").unwrap().as_str(),
            "wss://192.168.1.215:8090/api/ws"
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

/// What this app tells auth at enrollment, shown to the admin before
/// confirming: its version and system.
fn device() -> String {
    format!("eria-ui-app {} · {}", env!("CARGO_PKG_VERSION"), std::env::consts::OS)
}

/// The profile a session token is for: its `sub`, « profil:<id> ». The
/// token is auth's, just received; this reads it, never trusts it.
fn token_profile(token: &str) -> Option<i64> {
    use base64::Engine;
    let payload = token.split('.').nth(1)?;
    let json = base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(payload).ok()?;
    let claims: Value = serde_json::from_slice(&json).ok()?;
    claims["sub"].as_str()?.strip_prefix("profil:")?.parse().ok()
}
