//! The terminal's side of auth (AUTH-DESIGN §1.2, §3.1, §3.4): its identity
//! key, kept in the system keychain, and requests to auth in a TLS session
//! of its own inside the relay's tunnel, which the relay cannot read. Keys
//! and tokens stay on this side; the interface never sees them.

use crate::channel::Channel;
use crate::pki;
use base64::Engine;
use base64::engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD};
use bytes::Bytes;
use ed25519_dalek::{Signer, SigningKey};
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

const KEYCHAIN_SERVICE: &str = "eria";
const MAX_REPLY: usize = 4 << 20;
const CALL_TIMEOUT: Duration = Duration::from_secs(20);

/// The fingerprint of a public key: sha256(alg ‖ key), base64url.
pub fn kid(alg: &str, raw: &[u8]) -> String {
    let mut h = Sha256::new();
    h.update(alg.as_bytes());
    h.update(raw);
    URL_SAFE_NO_PAD.encode(h.finalize())
}

/// The identity key of this terminal for one server. Software Ed25519 in the
/// system keychain on computers (decided 2026-10-30; hardware P-256 comes
/// with the phones, lot 1h).
pub struct Identity {
    key: SigningKey,
}

impl Identity {
    fn entry(server: &str) -> Result<keyring::Entry, String> {
        keyring::Entry::new(KEYCHAIN_SERVICE, &format!("identity:{server}")).map_err(|e| e.to_string())
    }

    pub fn load(server: &str) -> Option<Identity> {
        let seed = Self::entry(server).ok()?.get_password().ok()?;
        let bytes: [u8; 32] = hex(&seed)?.try_into().ok()?;
        Some(Identity { key: SigningKey::from_bytes(&bytes) })
    }

    /// A new key, replacing the previous one: enrolling again binds a new key.
    pub fn create(server: &str) -> Result<Identity, String> {
        let mut seed = [0u8; 32];
        getrandom::fill(&mut seed).map_err(|e| e.to_string())?;
        let text: String = seed.iter().map(|b| format!("{b:02x}")).collect();
        Self::entry(server)?.set_password(&text).map_err(|e| format!("keychain: {e}"))?;
        Ok(Identity { key: SigningKey::from_bytes(&seed) })
    }

    pub fn forget(server: &str) {
        if let Ok(entry) = Self::entry(server) {
            let _ = entry.delete_credential();
        }
    }

    pub fn public(&self) -> [u8; 32] {
        self.key.verifying_key().to_bytes()
    }

    pub fn kid(&self) -> String {
        kid("ed25519", &self.public())
    }

    pub fn key_in(&self) -> Value {
        json!({"alg": "ed25519", "key": STANDARD.encode(self.public())})
    }

    pub fn sign(&self, msg: &[u8]) -> Vec<u8> {
        self.key.sign(msg).to_bytes().to_vec()
    }
}

fn hex(s: &str) -> Option<Vec<u8>> {
    let s = s.trim();
    (0..s.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(s.get(i..i + 2)?, 16).ok())
        .collect()
}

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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fingerprints_follow_the_go_side() {
        // kid = base64url(sha256("ed25519" ‖ key)), as go-wot/auth.
        let k = kid("ed25519", &[0u8; 32]);
        assert_eq!(k.len(), 43);
        assert_ne!(k, kid("p256", &[0u8; 32]));
    }

    #[test]
    fn hex_seed() {
        assert_eq!(hex("00ff10"), Some(vec![0, 255, 16]));
        assert_eq!(hex("0g"), None);
    }
}
