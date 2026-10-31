//! The terminal's side of auth (AUTH-DESIGN §1.2, §3.1, §3.4): its identity
//! key (identity.rs), and requests to auth in a TLS session
//! of its own inside the relay's tunnel, which the relay cannot read. Keys
//! and tokens stay on this side; the interface never sees them.

use crate::channel::Channel;
use crate::pki;
use base64::Engine;
use base64::engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD};
use bytes::Bytes;
use http_body_util::{BodyExt, Full, Limited};
use hyper_util::rt::TokioIo;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::sync::Arc;
use std::time::Duration;
use tokio_rustls::TlsConnector;

/// Signing domains of the proofs (eria-auth service.go): one signature never
/// serves another purpose.
pub const DOMAIN_TERMINAL: &str = "eria-terminal-v1";
pub const DOMAIN_SESSION: &str = "eria-session-v1";
pub const DOMAIN_RENEW: &str = "eria-renew-v1";
pub const DOMAIN_ADMIN_OPEN: &str = "eria-admin-open-v1";
pub const DOMAIN_VALIDATE: &str = "eria-admin-validate-v1";
pub const DOMAIN_REVOKE_ALL: &str = "eria-revoke-all-v1";
pub const DOMAIN_ADD_VALIDATOR: &str = "eria-add-validator-v1";
pub const DOMAIN_PENDING: &str = "eria-validations-v1";
pub const DOMAIN_NEW_BIO: &str = "eria-new-bio-v1";
pub const DOMAIN_BIO_STATE: &str = "eria-bio-state-v1";
pub const DOMAIN_CONFIRM_BIO: &str = "eria-confirm-bio-v1";
pub const DOMAIN_CONFIRM: &str = "eria-confirm-v1";

const MAX_REPLY: usize = 4 << 20;
const CALL_TIMEOUT: Duration = Duration::from_secs(20);

/// The fingerprint of a public key: sha256(alg ‖ key), base64url.
pub fn kid(alg: &str, raw: &[u8]) -> String {
    let mut h = Sha256::new();
    h.update(alg.as_bytes());
    h.update(raw);
    URL_SAFE_NO_PAD.encode(h.finalize())
}

pub use crate::identity::{Bio, Identity};

/// auth's answer: its status, its JSON body, and the wait it asks for (429).
pub struct Reply {
    pub status: u16,
    pub body: Value,
    pub retry_after: Option<u64>,
}

impl Reply {
    pub fn ok(&self) -> bool {
        self.status == 200
    }

    /// The reason auth gives, for the interface.
    pub fn error(&self) -> String {
        self.body["error"].as_str().unwrap_or("refused").to_string()
    }
}

/// One request to auth: a new tunnel, a TLS session checked against the
/// house's roots and the role "auth", then one HTTP/1.1 exchange.
pub async fn call(
    ch: &Arc<Channel>,
    method: &str,
    path: &str,
    token: Option<&str>,
    body: Option<&Value>,
) -> Result<Reply, String> {
    tokio::time::timeout(CALL_TIMEOUT, exchange(ch, method, path, token, body))
        .await
        .map_err(|_| "auth did not answer in time".to_string())?
}

async fn exchange(
    ch: &Arc<Channel>,
    method: &str,
    path: &str,
    token: Option<&str>,
    body: Option<&Value>,
) -> Result<Reply, String> {
    let stream = ch.tunnel().await?;
    let name = rustls::pki_types::ServerName::try_from(pki::ROLE_AUTH).map_err(|e| e.to_string())?;
    let tls = TlsConnector::from(pki::client_config(pki::ROLE_AUTH)?)
        .connect(name, stream)
        .await
        .map_err(|e| format!("TLS with auth: {e}"))?;
    let (mut sender, conn) = hyper::client::conn::http1::handshake(TokioIo::new(tls))
        .await
        .map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn(async move {
        let _ = conn.await;
    });
    let mut req = hyper::Request::builder()
        .method(method)
        .uri(path)
        .header("host", "auth")
        .header("content-type", "application/json");
    if let Some(token) = token {
        req = req.header("authorization", format!("Bearer {token}"));
    }
    let data = body.map(|b| b.to_string()).unwrap_or_default();
    let resp = sender
        .send_request(req.body(Full::new(Bytes::from(data))).map_err(|e| e.to_string())?)
        .await
        .map_err(|e| e.to_string())?;
    let status = resp.status().as_u16();
    let retry_after = resp
        .headers()
        .get("retry-after")
        .and_then(|v| v.to_str().ok()?.parse().ok());
    let bytes = Limited::new(resp.into_body(), MAX_REPLY)
        .collect()
        .await
        .map_err(|e| e.to_string())?
        .to_bytes();
    let body = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
    Ok(Reply { status, body, retry_after })
}

/// A challenge for the key `kid`, signed over challenge ‖ domain ‖ data.
pub async fn proof(
    ch: &Arc<Channel>,
    kid: &str,
    domain: &str,
    data: &str,
    sign: impl FnOnce(&[u8]) -> Result<Vec<u8>, String>,
) -> Result<Value, String> {
    let reply = call(ch, "POST", "/v1/challenge", None, Some(&json!({"kid": kid}))).await?;
    if !reply.ok() {
        return Err(Denied.into());
    }
    let challenge = reply.body["challenge"].as_str().unwrap_or_default().to_string();
    let sig = sign(format!("{challenge}{domain}{data}").as_bytes())?;
    Ok(json!({"kid": kid, "challenge": challenge, "sig": STANDARD.encode(sig)}))
}

/// auth refused a key, a proof or a session: a known answer, not a failure
/// of the network.
pub struct Denied;

impl From<Denied> for String {
    fn from(_: Denied) -> String {
        DENIED.to_string()
    }
}

pub const DENIED: &str = "denied";

/// The fingerprint of an admin's validator key from its PEM export (ykman
/// piv keys export 9c): the uncompressed P-256 point.
pub fn validator_key(pem: &str) -> Result<Vec<u8>, String> {
    use p256::pkcs8::DecodePublicKey;
    let key = p256::PublicKey::from_public_key_pem(pem.trim()).map_err(|_| "not a P-256 public key (PEM)".to_string())?;
    let raw = key.to_sec1_bytes().to_vec(); // uncompressed: 0x04 ‖ X ‖ Y
    if raw.len() != 65 {
        return Err("not an uncompressed P-256 point".into());
    }
    Ok(raw)
}

/// What a confirmation binds (AUTH-DESIGN §2.8, go-wot authz.Act):
/// base64url(sha256(thing ‖ 0 ‖ kind/name ‖ 0 ‖ canonical JSON of the input)).
pub fn act(thing: &str, kind: &str, name: &str, input: &Value) -> String {
    let mut text = String::new();
    canonical(input, &mut text);
    let mut h = Sha256::new();
    h.update(format!("{thing}\0{kind}/{name}\0{text}").as_bytes());
    URL_SAFE_NO_PAD.encode(h.finalize())
}

/// The JSON of Go's encoding/json without HTML escaping: sorted keys, no
/// spaces, numbers as float64 (1.0 is 1). ponytail: very small or large
/// numbers are written without Go's exponent; RFC 8785 if one is ever needed.
fn canonical(v: &Value, out: &mut String) {
    match v {
        Value::Number(n) => match (n.as_i64(), n.as_u64(), n.as_f64()) {
            (Some(i), _, _) => out.push_str(&i.to_string()),
            (_, Some(u), _) => out.push_str(&u.to_string()),
            (_, _, Some(f)) if f.fract() == 0.0 && f.abs() < 1e21 => out.push_str(&format!("{f:.0}")),
            (_, _, Some(f)) => out.push_str(&f.to_string()),
            _ => out.push_str("null"),
        },
        Value::String(s) => {
            let quoted = serde_json::to_string(s).unwrap_or_default();
            out.push_str(&quoted.replace('\u{2028}', "\\u2028").replace('\u{2029}', "\\u2029"));
        }
        Value::Array(list) => {
            out.push('[');
            for (i, x) in list.iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                canonical(x, out);
            }
            out.push(']');
        }
        Value::Object(map) => {
            let mut keys: Vec<&String> = map.keys().collect();
            keys.sort();
            out.push('{');
            for (i, k) in keys.into_iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                canonical(&Value::String(k.clone()), out);
                out.push(':');
                canonical(&map[k], out);
            }
            out.push('}');
        }
        other => out.push_str(&other.to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn act_follows_the_go_side() {
        // Values computed by go-wot authz.Act.
        let act_of = |input: &str| {
            let v = if input.is_empty() { Value::Null } else { serde_json::from_str(input).unwrap() };
            act("urn:eria:garage:1", "action", "open", &v)
        };
        assert_eq!(act_of(""), "3h2HocyseMW429vP64G6p4euXhzMNDsGQHosNzI4wR8");
        assert_eq!(act_of(r#"{"b":1,"a":"x"}"#), "ET6xYSEvLBPmVV160_6L-GLSC0tZo6x7Q37RINVPKkY");
        assert_eq!(act_of(r#"{ "a": "x", "b": 1.0, "c": [1.5, null, true], "d": "<é>" }"#), "xMsifOX2DfNrwzwjDupjrD45J3fVCoKlr9EhI317mfE");
    }

    #[test]
    fn fingerprints_follow_the_go_side() {
        // kid = base64url(sha256("ed25519" ‖ key)), as go-wot/auth.
        let k = kid("ed25519", &[0u8; 32]);
        assert_eq!(k.len(), 43);
        assert_ne!(k, kid("p256", &[0u8; 32]));
    }
}
