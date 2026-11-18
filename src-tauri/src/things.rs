//! eria-ui-admin's Devices, straight from the LAN: the Things announced over
//! mDNS on the network of the coordinator in use, plus those added by hand on this
//! computer, each read from its own Thing Description. Reads, writes and
//! actions then go to the Thing directly, at the addresses of its TD forms.

use serde::Serialize;
use serde_json::Value;
use std::time::{Duration, Instant};

const SEARCH: Duration = Duration::from_secs(3);
const TIMEOUT: Duration = Duration::from_secs(10);

/// A Thing as the explorer lists it.
#[derive(Clone, Serialize)]
pub struct ThingInfo {
    pub id: String,
    pub title: String,
    /// Its TD's address.
    pub url: String,
    /// Machine announcing it (TXT `node`); none when added by hand.
    pub node: Option<String>,
    /// Its TD answered.
    pub online: bool,
    pub manual: bool,
}

/// A Thing announced on the network: its TD's address and machine.
#[derive(Clone)]
pub struct Seen {
    pub id: String,
    pub url: String,
    pub node: Option<String>,
}

/// Every Thing of the network (the coordinator's), from its inventory, else
/// browsed here (a few seconds, which may miss some on a busy network), and
/// those added by hand. `token` goes only to the Things `known` accepts (the
/// coordinator's inventory): any host may announce itself on the LAN.
pub async fn list(
    http: &reqwest::Client,
    token: Option<&str>,
    known: impl Fn(&str) -> bool + Copy,
    inventory: Vec<Seen>,
    ty: String,
    manual: Vec<String>,
) -> Vec<ThingInfo> {
    let seen = if inventory.is_empty() {
        tokio::task::spawn_blocking(move || scan(&ty)).await.unwrap_or_default()
    } else {
        inventory
    };
    let mut todo: Vec<(String, Option<String>, Option<String>, bool)> = seen
        .into_iter()
        .map(|s| (s.url, Some(s.id), s.node, false))
        .collect();
    for url in manual {
        if !todo.iter().any(|t| t.0 == url) {
            todo.push((url, None, None, true));
        }
    }
    let reads = todo.into_iter().map(|(url, id, node, manual)| async move {
        let td = fetch_td(http, token.filter(|_| known(&url)), &url).await.ok();
        ThingInfo {
            id: td
                .as_ref()
                .and_then(|td| td["id"].as_str().map(String::from))
                .or(id)
                .unwrap_or_else(|| url.clone()),
            title: td
                .as_ref()
                .and_then(|td| td["title"].as_str().map(String::from))
                .unwrap_or_default(),
            online: td.is_some(),
            url,
            node,
            manual,
        }
    });
    let mut things = futures_util::future::join_all(reads).await;
    things.sort_by_key(|t| t.title.to_lowercase());
    things
}

/// A request to a Thing, with the token when there is one: since auth's
/// activation, a Thing answers nothing, not even its TD, without one.
fn with_token(req: reqwest::RequestBuilder, token: Option<&str>) -> reqwest::RequestBuilder {
    match token {
        Some(t) => req.bearer_auth(t),
        None => req,
    }
}

/// The TD at `url`.
pub async fn fetch_td(http: &reqwest::Client, token: Option<&str>, url: &str) -> Result<Value, String> {
    let reply = with_token(http.get(url), token)
        .timeout(TIMEOUT)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !reply.status().is_success() {
        return Err(reply.status().to_string());
    }
    reply.json().await.map_err(|e| e.to_string())
}

/// The TD of an address typed by hand: a TD's URL, else a host whose
/// `/.well-known/wot` gives it. Answers the TD's URL.
pub async fn find_td(http: &reqwest::Client, token: Option<&str>, address: &str) -> Result<String, String> {
    let address = address.trim();
    let url = if address.contains("://") { address.to_string() } else { format!("http://{address}") };
    let parsed = url::Url::parse(&url).map_err(|_| "invalid address".to_string())?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err("the address must start with http:// or https://".into());
    }
    if fetch_td(http, token, parsed.as_str()).await.is_ok_and(|td| td["id"].is_string()) {
        return Ok(parsed.to_string());
    }
    let known = parsed.join("/.well-known/wot").map_err(|e| e.to_string())?;
    match fetch_td(http, token, known.as_str()).await {
        Ok(td) if td["id"].is_string() => Ok(known.to_string()),
        _ => Err("no Thing Description at this address".into()),
    }
}

/// One interaction with a Thing at an address of its TD: a property read
/// (GET), write (PUT) or an action (POST). Answers the JSON reply, if any.
pub async fn call(
    http: &reqwest::Client,
    token: Option<&str>,
    method: &str,
    url: &str,
    body: Option<Value>,
) -> Result<Value, String> {
    let method = match method {
        "GET" => reqwest::Method::GET,
        "PUT" => reqwest::Method::PUT,
        "POST" => reqwest::Method::POST,
        _ => return Err(format!("unsupported method {method}")),
    };
    if !matches!(url::Url::parse(url).map(|u| u.scheme().to_string()).as_deref(), Ok("http" | "https")) {
        return Err("the address must start with http:// or https://".into());
    }
    let mut request = with_token(http.request(method, url), token).timeout(TIMEOUT);
    if let Some(body) = body {
        request = request.json(&body);
    }
    let reply = request.send().await.map_err(|e| e.to_string())?;
    let status = reply.status();
    let text = reply.text().await.map_err(|e| e.to_string())?;
    let value: Value = serde_json::from_str(&text).unwrap_or(Value::Null);
    if status.is_success() {
        return Ok(value);
    }
    Err(value["error"]
        .as_str()
        .map(String::from)
        .unwrap_or_else(|| format!("{status}: {text}")))
}

/// Browses `ty` a few seconds for every Thing's announce.
fn scan(ty: &str) -> Vec<Seen> {
    let Ok(daemon) = mdns_sd::ServiceDaemon::new() else {
        return vec![];
    };
    let Ok(events) = daemon.browse(ty) else {
        return vec![];
    };
    let deadline = Instant::now() + SEARCH;
    let mut seen: Vec<Seen> = vec![];
    while let Some(left) = deadline.checked_duration_since(Instant::now()) {
        let Ok(event) = events.recv_timeout(left) else { break };
        if let mdns_sd::ServiceEvent::ServiceResolved(info) = event
            && let Some(ip) = info.get_addresses_v4().into_iter().next()
        {
            let instance = info.get_fullname().trim_end_matches(ty).trim_end_matches('.');
            let scheme = info.get_property_val_str("scheme").unwrap_or("http");
            let td = info.get_property_val_str("td").unwrap_or("/");
            let td = if td.starts_with('/') { td.to_string() } else { format!("/{td}") };
            let url = format!("{scheme}://{ip}:{}{td}", info.get_port());
            if !seen.iter().any(|s| s.url == url) {
                seen.push(Seen {
                    id: format!("urn:{instance}"), // go-wot drops the `urn:` of the TD id
                    url,
                    node: info.get_property_val_str("node").map(String::from),
                });
            }
        }
    }
    let _ = daemon.shutdown();
    seen
}
