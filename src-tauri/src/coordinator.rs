//! The eria-coordinator coordinator, reached directly on the LAN, never through
//! eria-ui-server (which only serves the interfaces): over HTTPS, only with
//! a certificate of the house for the role `coordinateur` (AUTH-DESIGN §4.7 step
//! 5d); plain HTTP while the coordinator has none. eria-ui-admin
//! connects to coordinators: found over mDNS on every ERIA network, or typed; the
//! eria-ui-server of a coordinator is then found from its deployments over mDNS.

use eria_ui_core::discovery::{Discovery, Found};
use eria_ui_core::store::Store;
use serde::Serialize;
use serde_json::{Value, json};
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

/// mDNS instance of `urn:eria:coordinator:1` (go-wot drops the `urn:`).
const INSTANCE: &str = "eria:coordinator:1";
const SEARCH: Duration = Duration::from_secs(3);
/// Long enough for `refreshCatalog`, which asks GitHub for every app.
const TIMEOUT: Duration = Duration::from_secs(90);

pub struct Coordinator {
    http: reqwest::Client,
    /// Base URL found per mDNS service type, forgotten when it stops answering.
    found: Mutex<HashMap<String, String>>,
    /// Orders waiting for a validator (the admin's phone or the YubiKey), by
    /// challenge: the coordinator's base and the message to sign, challenge ‖
    /// verb ‖ facts (AUTH-DESIGN §3.5).
    orders: Mutex<HashMap<String, (String, String)>>,
    /// The coordinator's inventory, read with Devices: what it lists, and
    /// the only TD URLs a Thing is sent a token at (F037, as eria-ui-server).
    inventory: Mutex<Vec<crate::things::Seen>>,
}

/// An order the coordinator asks to validate, as the interface shows it.
pub struct Order {
    pub challenge: String,
    pub verb: String,
    /// The canonical JSON, as signed.
    pub facts: String,
}

impl Coordinator {
    pub fn new() -> Self {
        Self {
            http: reqwest::Client::builder()
                .timeout(TIMEOUT)
                .use_preconfigured_tls((*eria_ui_core::pki::client_config(eria_ui_core::pki::ROLE_COORDINATOR).expect("deployment roots")).clone())
                .build()
                .expect("HTTP client"),
            found: Mutex::default(),
            orders: Mutex::default(),
            inventory: Mutex::default(),
        }
    }

    /// The coordinator's base URL (ends with `/`): the typed one, else mDNS.
    pub async fn base(&self, store: &Store, discovery: &Discovery) -> Option<String> {
        if let Some(url) = store.coordinator_url() {
            // The coordinator answers TLS only (role coordinateur): an address saved
            // before that never reaches it.
            let url = url.strip_prefix("http://").map_or(url.clone(), |rest| format!("https://{rest}"));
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

    /// Reads a property of the coordinator; without a token, only its network.
    pub async fn read(&self, base: &str, name: &str, token: Option<&str>) -> Result<Value, String> {
        let mut req = self.http.get(format!("{base}{name}"));
        if let Some(token) = token {
            req = req.bearer_auth(token);
        }
        self.answer(req.send().await).await
    }

    /// Invokes an action of the coordinator with the admin token. An order is not
    /// run yet: the coordinator answers what an admin key must sign, kept here
    /// for `validate`.
    pub async fn act(
        &self,
        base: &str,
        name: &str,
        input: Value,
        token: &str,
    ) -> Result<Result<Value, Order>, String> {
        let input = if input.is_object() { input } else { json!({}) };
        let reply = self
            .http
            .post(format!("{base}{name}"))
            .bearer_auth(token)
            .json(&input)
            .send()
            .await;
        let body = self.answer(reply).await?;
        let order = &body["order"];
        let (Some(challenge), Some(verb), Some(facts)) =
            (order["challenge"].as_str(), order["verb"].as_str(), order["facts"].as_str())
        else {
            return Ok(Ok(body));
        };
        self.orders.lock().unwrap().insert(
            challenge.to_string(),
            (base.to_string(), format!("{challenge}{verb}{facts}")),
        );
        Ok(Err(Order {
            challenge: challenge.into(),
            verb: verb.into(),
            facts: facts.into(),
        }))
    }

    /// The message an order's validator signs, and the coordinator it goes to.
    pub fn order(&self, challenge: &str) -> Option<(String, String)> {
        self.orders.lock().unwrap().get(challenge).cloned()
    }

    /// Sends the signature of an order by the admin key `kid`: the coordinator runs it.
    pub async fn validate(&self, challenge: &str, kid: &str, sig: &str, token: &str) -> Result<Value, String> {
        let (base, _) = self.order(challenge).ok_or("no such order")?;
        let reply = self
            .http
            .post(format!("{base}validateOrder"))
            .bearer_auth(token)
            .json(&json!({"challenge": challenge, "kid": kid, "sig": sig}))
            .send()
            .await;
        self.orders.lock().unwrap().remove(challenge); // one try per signature
        self.answer(reply).await
    }

    pub fn forget_order(&self, challenge: &str) {
        self.orders.lock().unwrap().remove(challenge);
    }

    async fn answer(&self, reply: reqwest::Result<reqwest::Response>) -> Result<Value, String> {
        let reply = match reply {
            Ok(r) => r,
            Err(e) => {
                self.found.lock().unwrap().clear(); // it may have moved: search again
                return Err(if e.is_timeout() {
                    "the coordinator did not answer in time".into()
                } else {
                    format!("coordinator unreachable: {e}")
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

impl Coordinator {
    pub fn http(&self) -> &reqwest::Client {
        &self.http
    }

    /// Reads the coordinator's inventory again, and gives it; on failure the
    /// last one stays.
    pub async fn refresh_inventory(&self, base: &str, token: Option<&str>) -> Vec<crate::things::Seen> {
        match self.read(base, "inventory", token).await {
            Ok(list) => {
                let seen = list
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter_map(|e| {
                        Some(crate::things::Seen {
                            id: format!("urn:{}", e["id"].as_str()?), // the DNS-SD instance: the TD id without `urn:`
                            url: e["url"].as_str()?.to_string(),
                            node: e["node"].as_str().filter(|n| !n.is_empty()).map(String::from),
                        })
                    })
                    .collect();
                *self.inventory.lock().unwrap() = seen;
            }
            Err(e) => log::warn!("inventory unreadable, the last one kept: {e}"),
        }
        self.inventory.lock().unwrap().clone()
    }

    /// `url` belongs to a Thing of the inventory: same origin as its TD, and
    /// under its TD path (an app serves its Things under /<ref>).
    pub fn in_inventory(&self, url: &str) -> bool {
        let Some((origin, path)) = origin_path(url) else { return false };
        self.inventory.lock().unwrap().iter().any(|t| {
            origin_path(&t.url).is_some_and(|(o, p)| o == origin && (path == p || path.starts_with(&format!("{p}/"))))
        })
    }

    /// The mDNS service type of the coordinator's network (its `network`
    /// property), else of the server in use's. A coordinator that does not tell
    /// its network is an error: the default network may be another house's.
    pub async fn service_type(&self, store: &Store, discovery: &Discovery) -> Result<String, String> {
        if let Some(base) = self.base(store, discovery).await {
            let network = self.read(&base, "network", None).await.map_err(|e| format!("the coordinator's network is unknown: {e}"))?;
            return Ok(service_type(network.as_str()));
        }
        Ok(service_type(network_of(store, discovery).as_deref()))
    }

    /// The eria-ui-server of the coordinator at `base`: announced on the coordinator's
    /// network, by the node the coordinator deployed it on when there are several.
    pub async fn server_of(&self, base: &str, discovery: &Discovery) -> Option<String> {
        let network = self.read(base, "network", None).await.ok()?;
        // ponytail: deployments need the admin token, before any session the
        // first server of the network is taken.
        let deployments = self.read(base, "deployments", None).await.unwrap_or_default();
        let node = deployments["eria-ui-server"]["placement"]["node"].as_str();
        pick_server(&discovery.list(), network.as_str().unwrap_or_default(), node)
    }
}

/// eria-ui-server announces itself as `ERIA <host name>`, the node's name.
fn pick_server(found: &[Found], network: &str, node: Option<&str>) -> Option<String> {
    let same: Vec<&Found> = found
        .iter()
        .filter(|f| f.network.as_deref().unwrap_or_default() == network)
        .collect();
    if let Some(f) = node.and_then(|n| same.iter().find(|f| f.name == format!("ERIA {n}"))) {
        return Some(f.url.clone());
    }
    (same.len() == 1).then(|| same[0].url.clone())
}

/// A coordinator found on the LAN, whatever its ERIA network.
#[derive(Clone, Serialize)]
pub struct FoundCoordinator {
    pub url: String,
    /// Its machine (TXT `node`), to name it.
    pub node: Option<String>,
    pub network: Option<String>,
}

/// Every coordinator on the LAN: the WoT service types seen (`_wot._tcp`,
/// `_wot-<network>._tcp`), each browsed for the coordinator's announce.
pub fn find_coordinators() -> Vec<FoundCoordinator> {
    let mut types = vec!["_wot._tcp.local.".to_string()];
    if let Ok(daemon) = mdns_sd::ServiceDaemon::new()
        && let Ok(events) = daemon.browse("_services._dns-sd._udp.local.")
    {
        let deadline = Instant::now() + SEARCH;
        while let Some(left) = deadline.checked_duration_since(Instant::now()) {
            let Ok(event) = events.recv_timeout(left) else { break };
            if let mdns_sd::ServiceEvent::ServiceFound(_, ty) = event
                && network_of_type(&ty).is_some()
                && !types.contains(&ty)
            {
                types.push(ty);
            }
        }
        let _ = daemon.shutdown();
    }
    let searches: Vec<_> = types
        .into_iter()
        .map(|ty| std::thread::spawn(move || resolve(&ty).map(|(url, node)| (url, node, ty))))
        .collect();
    searches
        .into_iter()
        .filter_map(|s| s.join().ok().flatten())
        .map(|(url, node, ty)| FoundCoordinator {
            url,
            node,
            network: network_of_type(&ty).flatten(),
        })
        .collect()
}

/// `_wot._tcp.local.` → Some(None), `_wot-banc._tcp.local.` → Some(Some("banc")),
/// any other type → None.
fn network_of_type(ty: &str) -> Option<Option<String>> {
    let name = ty.strip_suffix("._tcp.local.")?;
    match name.strip_prefix("_wot") {
        Some("") => Some(None),
        Some(n) => n.strip_prefix('-').filter(|n| !n.is_empty()).map(|n| Some(n.to_string())),
        None => None,
    }
}

/// The ERIA network of the server in use, as it announces it.
// ponytail: matched on the discovered URL; a server typed by host name falls
// back to the default network (type the coordinator's address then).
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

/// Browses `ty` for a few seconds for the coordinator's announce.
fn browse(ty: &str) -> Option<String> {
    resolve(ty).map(|(url, _)| url)
}

/// The coordinator's base URL on `ty`, and its node (TXT `node`).
fn resolve(ty: &str) -> Option<(String, Option<String>)> {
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
            let node = info.get_property_val_str("node").map(String::from);
            url = Some((base_url(scheme, &ip.to_string(), info.get_port(), td), node));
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
    fn coordinator_address() {
        assert_eq!(service_type(None), "_wot._tcp.local.");
        assert_eq!(service_type(Some("")), "_wot._tcp.local.");
        assert_eq!(service_type(Some("banc")), "_wot-banc._tcp.local.");
        assert_eq!(base_url("http", "192.168.1.11", 2021, "/"), "http://192.168.1.11:2021/");
        assert_eq!(base_url("http", "h", 80, "/manager/td"), "http://h:80/manager/");
        assert_eq!(base_url("http", "h", 80, ""), "http://h:80/");
        assert_eq!(network_of_type("_wot._tcp.local."), Some(None));
        assert_eq!(network_of_type("_wot-banc._tcp.local."), Some(Some("banc".into())));
        assert_eq!(network_of_type("_wot-._tcp.local."), None);
        assert_eq!(network_of_type("_eria-ui._tcp.local."), None);
    }

    #[test]
    fn server_of_a_coordinator() {
        let f = |name: &str, url: &str, net: Option<&str>| Found {
            name: name.into(),
            url: url.into(),
            network: net.map(String::from),
        };
        let found = [
            f("ERIA Core1", "http://192.168.1.11:8090", None),
            f("ERIA testbench-a7e2", "http://192.168.1.215:8090", Some("banc")),
            f("ERIA MacBook", "http://192.168.1.201:8090", None),
        ];
        // Two on the default network: the coordinator's node decides.
        assert_eq!(pick_server(&found, "", Some("Core1")).as_deref(), Some("http://192.168.1.11:8090"));
        assert_eq!(pick_server(&found, "", None), None);
        // Alone on its network: no need of the node.
        assert_eq!(pick_server(&found, "banc", None).as_deref(), Some("http://192.168.1.215:8090"));
        assert_eq!(pick_server(&found, "dummy", Some("x")), None);
    }
}

/// scheme://host:port of a URL (ws as http, wss as https) and its path
/// without a trailing /, as go-wot's inventory.Origin.
fn origin_path(u: &str) -> Option<(String, String)> {
    let p = url::Url::parse(u).ok()?;
    let scheme = match p.scheme() {
        "ws" => "http",
        "wss" => "https",
        s => s,
    };
    let port = p.port_or_known_default()?;
    let origin = format!("{scheme}://{}:{port}", p.host_str()?.to_lowercase());
    Some((origin, p.path().trim_end_matches('/').to_string()))
}

#[cfg(test)]
mod inventory_tests {
    use super::*;

    #[test]
    fn token_only_under_an_inventory_td() {
        let c = Coordinator::new();
        let seen = |url: &str| crate::things::Seen { id: String::new(), url: url.into(), node: None };
        *c.inventory.lock().unwrap() = vec![seen("http://192.168.1.33:20001/lampeGAR"), seen("http://192.168.1.11:8101/")];
        assert!(c.in_inventory("http://192.168.1.33:20001/lampeGAR"));
        assert!(c.in_inventory("http://192.168.1.33:20001/lampeGAR/properties/on"));
        assert!(c.in_inventory("ws://192.168.1.11:8101/today/sunrise"));
        assert!(!c.in_inventory("http://192.168.1.33:20001/lampeGARAGE"));
        assert!(!c.in_inventory("http://192.168.1.33:20001/other"));
        assert!(!c.in_inventory("http://192.168.1.99:20001/lampeGAR"));
        assert!(!c.in_inventory("https://192.168.1.11:8101/"));
    }
}
