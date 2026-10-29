//! The eria-manager master, reached directly over HTTP on the LAN, never
//! through eria-ui-server (which only serves the interfaces): found over mDNS
//! on the network of the server in use, else at the address typed with its
//! token. Used by eria-ui-admin's Orchestrator and Catalog.

use crate::discovery::Discovery;
use crate::store::Store;
use serde_json::{Value, json};
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

/// mDNS instance of `urn:eria:manager:1` (go-wot drops the `urn:`).
const INSTANCE: &str = "eria:manager:1";
const SEARCH: Duration = Duration::from_secs(3);
/// Long enough for `refreshCatalog`, which asks GitHub for every app.
const TIMEOUT: Duration = Duration::from_secs(90);

pub struct Master {
    http: reqwest::Client,
    /// Base URL found per mDNS service type, forgotten when it stops answering.
    found: Mutex<HashMap<String, String>>,
}

impl Master {
    pub fn new() -> Self {
        Self {
            http: reqwest::Client::builder()
                .timeout(TIMEOUT)
                .build()
                .expect("HTTP client"),
            found: Mutex::default(),
        }
    }

    /// The master's base URL (ends with `/`): the typed one, else mDNS.
    pub async fn base(&self, store: &Store, discovery: &Discovery) -> Option<String> {
        if let Some(url) = store.master_url() {
            return Some(format!("{}/", url.trim_end_matches('/')));
        }
        let ty = service_type(network_of(store, discovery).as_deref());
        if let Some(url) = self.found.lock().unwrap().get(&ty) {
            return Some(url.clone());
        }
        let url = tokio::task::spawn_blocking({
            let ty = ty.clone();
            move || browse(&ty)
        })
        .await
        .ok()??;
        self.found.lock().unwrap().insert(ty, url.clone());
        Some(url)
    }

    /// Reads a property of the master.
    pub async fn read(&self, base: &str, name: &str) -> Result<Value, String> {
        let reply = self.http.get(format!("{base}{name}")).send().await;
        self.answer(reply).await
    }

    /// Invokes an action of the master, with the admin's token in its input.
    pub async fn act(
        &self,
        base: &str,
        name: &str,
        mut input: Value,
        token: &str,
    ) -> Result<Value, String> {
        if !input.is_object() {
            input = json!({});
        }
        input["token"] = json!(token);
        let reply = self
            .http
            .post(format!("{base}{name}"))
            .json(&input)
            .send()
            .await;
        self.answer(reply).await
    }

    async fn answer(&self, reply: reqwest::Result<reqwest::Response>) -> Result<Value, String> {
        let reply = match reply {
            Ok(r) => r,
            Err(e) => {
                self.found.lock().unwrap().clear(); // it may have moved: search again
                return Err(if e.is_timeout() {
                    "the master did not answer in time".into()
                } else {
                    format!("master unreachable: {e}")
                });
            }
        };
        let status = reply.status();
        let text = reply.text().await.map_err(|e| e.to_string())?;
        let body: Value = serde_json::from_str(&text).unwrap_or(Value::Null);
        if status.is_success() {
            return Ok(body);
        }
        // go-wot answers a failed action with {"error": "..."}
        Err(body["error"]
            .as_str()
            .map(String::from)
            .unwrap_or_else(|| format!("{status}: {text}")))
    }
}

/// The ERIA network of the server in use, as it announces it.
// ponytail: matched on the discovered URL; a server typed by host name falls
// back to the default network (type the master's address then).
fn network_of(store: &Store, discovery: &Discovery) -> Option<String> {
    let url = store.server()?;
    discovery
        .list()
        .into_iter()
        .find(|f| f.url == url)
        .and_then(|f| f.network)
}

/// The Things of a named network announce `_wot-<network>._tcp`, the default
/// network `_wot._tcp` (go-wot ServiceType).
fn service_type(network: Option<&str>) -> String {
    match network {
        Some(n) if !n.is_empty() => format!("_wot-{n}._tcp.local."),
        _ => "_wot._tcp.local.".into(),
    }
}

/// Browses `ty` for a few seconds for the master's announce.
fn browse(ty: &str) -> Option<String> {
    let daemon = mdns_sd::ServiceDaemon::new().ok()?;
    let events = daemon.browse(ty).ok()?;
    let deadline = Instant::now() + SEARCH;
    let mut url = None;
    while let Some(left) = deadline.checked_duration_since(Instant::now()) {
        let Ok(event) = events.recv_timeout(left) else {
            break;
        };
        if let mdns_sd::ServiceEvent::ServiceResolved(info) = event
            && info.get_fullname().starts_with(&format!("{INSTANCE}."))
            && let Some(ip) = info.get_addresses_v4().into_iter().next()
        {
            let scheme = info.get_property_val_str("scheme").unwrap_or("http");
            let td = info.get_property_val_str("td").unwrap_or("/");
            url = Some(base_url(scheme, &ip.to_string(), info.get_port(), td));
            break;
        }
    }
    let _ = daemon.shutdown();
    url
}

/// Where the properties and actions are: next to the TD (`td=/` → `/<name>`).
fn base_url(scheme: &str, host: &str, port: u16, td: &str) -> String {
    let dir = &td[..td.rfind('/').map_or(0, |i| i + 1)];
    let dir = if dir.starts_with('/') { dir.to_string() } else { format!("/{dir}") };
    format!("{scheme}://{host}:{port}{dir}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn master_address() {
        assert_eq!(service_type(None), "_wot._tcp.local.");
        assert_eq!(service_type(Some("")), "_wot._tcp.local.");
        assert_eq!(service_type(Some("banc")), "_wot-banc._tcp.local.");
        assert_eq!(base_url("http", "192.168.1.11", 2021, "/"), "http://192.168.1.11:2021/");
        assert_eq!(base_url("http", "h", 80, "/manager/td"), "http://h:80/manager/");
        assert_eq!(base_url("http", "h", 80, ""), "http://h:80/");
    }
}
