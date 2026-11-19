//! The app's updates (AUTH-DESIGN §3.4, step 5g-2), on computers. The inner
//! eria-ui-server tells the version the admin published, with a descriptor
//! per updater target signed by the deployment key. The app takes it only
//! when that descriptor checks with the house's roots, names this target and
//! a version above its own (no downgrade: a compromised server could serve an
//! old, validly signed, vulnerable pair). The package then comes from the
//! server through the updater, over the house's TLS; its sha256 must be the
//! descriptor's before the updater checks the update key's minisign and
//! installs. The admin's manifest given to the updater decides nothing.

use crate::pki;
use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use ed25519_dalek::{Signature, VerifyingKey};
use serde::Deserialize;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_updater::{Update, UpdaterExt};

const PREFIX: &str = "eria-app-release-v1";
const RELEASE_KEY: &str = include_str!("../keys/themes.key.pub");
const TEST_KEY: &str = include_str!("../keys/test.key.pub");

/// The update key: the test one in development builds only.
fn update_key() -> &'static str {
    if cfg!(debug_assertions) { TEST_KEY.trim() } else { RELEASE_KEY.trim() }
}

/// What a descriptor signs (go-wot auth.AppRelease).
#[derive(Deserialize, Debug, PartialEq)]
#[serde(deny_unknown_fields)]
struct AppRelease {
    version: String,
    target: String,
    sha256: String,
}

/// The updater's target of this build: darwin-aarch64, windows-x86_64…
pub fn target() -> String {
    let os = match std::env::consts::OS {
        "macos" => "darwin",
        os => os,
    };
    format!("{os}-{}", std::env::consts::ARCH)
}

/// x.y.z compared numerically.
fn newer(version: &str, than: &str) -> bool {
    let parts = |v: &str| v.split('.').map(|p| p.parse::<u64>().unwrap_or(0)).collect::<Vec<_>>();
    parts(version) > parts(than)
}

/// The version and sha256 a release allows for this target, above `current`:
/// None when there is none; Err when its descriptor does not check.
fn allowed(release: &Value, target: &str, current: &str, keys: &[[u8; 32]]) -> Result<Option<AppRelease>, String> {
    let Some(doc) = release["descriptors"].get(target) else {
        return Ok(None);
    };
    let field = |k: &str| doc[k].as_str().and_then(|s| URL_SAFE_NO_PAD.decode(s).ok());
    let (Some(payload), Some(sig)) = (field("payload"), field("sig")) else {
        return Err("unreadable descriptor".into());
    };
    let sig = Signature::from_slice(&sig).map_err(|_| "bad signature")?;
    let msg = [PREFIX.as_bytes(), &payload].concat();
    if !keys.iter().any(|k| VerifyingKey::from_bytes(k).is_ok_and(|k| k.verify_strict(&msg, &sig).is_ok())) {
        return Err("descriptor not signed by the house".into());
    }
    let r: AppRelease = serde_json::from_slice(&payload).map_err(|e| e.to_string())?;
    if r.target != target || release["version"].as_str() != Some(&r.version) {
        return Err("descriptor for another target or version".into());
    }
    Ok(newer(&r.version, current).then_some(r))
}

/// A checked package, waiting for the person to install it.
#[derive(Default)]
pub struct Updates {
    ready: Mutex<Option<(Update, Vec<u8>)>>,
    busy: Mutex<bool>,
}

impl Updates {
    /// The version ready to install.
    pub fn ready(&self) -> Option<String> {
        self.ready.lock().unwrap().as_ref().map(|(u, _)| u.version.clone())
    }

    /// Installs the ready package (the updater checks its minisign first) and restarts.
    pub fn install(&self, app: &AppHandle) -> Result<(), String> {
        let (update, bytes) = self.ready.lock().unwrap().take().ok_or("no update ready")?;
        update.install(bytes).map_err(|e| e.to_string())?;
        app.restart()
    }
}

/// Considers the release a server told: fetches and checks its package for
/// this target, then tells the interface it is ready.
pub async fn consider(app: AppHandle, server: String, release: Value) {
    // `tauri dev` runs a bare binary: the updater would take target/ for the bundle.
    if tauri::is_dev() {
        return log::info!("update {} ignored in tauri dev", release["version"]);
    }
    // The published releases are eria-ui-app's: eria-ui-admin (same code,
    // another bundle) would install the user app over itself.
    if app.config().identifier != "com.eria.app" {
        return log::info!("update {} is for eria-ui-app, ignored here", release["version"]);
    }
    let updates = app.state::<std::sync::Arc<Updates>>();
    let current = app.package_info().version.to_string();
    let r = match allowed(&release, &target(), &current, &pki::deployment_keys()) {
        Ok(Some(r)) => r,
        Ok(None) => return,
        Err(e) => return log::warn!("release refused: {e}"),
    };
    if updates.ready().as_deref() == Some(r.version.as_str()) {
        return;
    }
    {
        let mut busy = updates.busy.lock().unwrap();
        if *busy {
            return;
        }
        *busy = true;
    }
    match fetch(&app, &server, &r).await {
        Ok(ready) => {
            log::info!("update {} ready", r.version);
            *updates.ready.lock().unwrap() = Some(ready);
            let _ = app.emit("eria://update", &r.version);
        }
        Err(e) => log::warn!("update {} not taken: {e}", r.version),
    }
    *updates.busy.lock().unwrap() = false;
}

async fn fetch(app: &AppHandle, server: &str, r: &AppRelease) -> Result<(Update, Vec<u8>), String> {
    let mut endpoint = crate::channel::ws_url(server)?;
    endpoint.set_scheme(if endpoint.scheme() == "ws" { "http" } else { "https" }).ok();
    endpoint.set_path(&format!("/api/release/{}", r.target));
    let tls = (*pki::client_config_for(&[pki::ROLE_RELAY])?).clone();
    let version = r.version.clone();
    let update = app
        .updater_builder()
        .pubkey(update_key())
        .endpoints(vec![endpoint])
        .map_err(|e| e.to_string())?
        .configure_client(move |c| c.use_preconfigured_tls(tls.clone()))
        .version_comparator(move |_, remote| remote.version.to_string() == version)
        .timeout(Duration::from_secs(600))
        .build()
        .map_err(|e| e.to_string())?
        .check()
        .await
        .map_err(|e| e.to_string())?
        .ok_or("the server has no such version")?;
    let bytes = update.download(|_, _| {}, || {}).await.map_err(|e| e.to_string())?;
    if hex(&Sha256::digest(&bytes)) != r.sha256 {
        return Err("the package is not the one the descriptor names".into());
    }
    Ok((update, bytes))
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use ed25519_dalek::{Signer, SigningKey};
    use serde_json::json;

    fn release(key: &SigningKey, version: &str, target: &str) -> Value {
        let payload = json!({"version": version, "target": target, "sha256": "ab"}).to_string();
        let sig = key.sign(&[PREFIX.as_bytes(), payload.as_bytes()].concat());
        json!({"version": version, "descriptors": {target: {
            "payload": URL_SAFE_NO_PAD.encode(&payload), "sig": URL_SAFE_NO_PAD.encode(sig.to_bytes())}}})
    }

    #[test]
    fn a_release_is_taken_only_signed_for_this_target_and_newer() {
        let house = SigningKey::from_bytes(&[7; 32]);
        let keys = [house.verifying_key().to_bytes()];
        let t = "darwin-aarch64";
        let r = allowed(&release(&house, "1.10.0", t), t, "1.9.0", &keys).unwrap().unwrap();
        assert_eq!((r.version.as_str(), r.sha256.as_str()), ("1.10.0", "ab"));
        assert!(allowed(&release(&house, "1.9.0", t), t, "1.9.0", &keys).unwrap().is_none(), "not above");
        assert!(allowed(&release(&house, "1.10.0", t), "windows-x86_64", "1.0.0", &keys).unwrap().is_none(), "another target");
        let other = SigningKey::from_bytes(&[8; 32]);
        assert!(allowed(&release(&other, "2.0.0", t), t, "1.0.0", &keys).is_err(), "not the house's key");
        let mut lie = release(&house, "1.10.0", t);
        lie["version"] = json!("9.0.0");
        assert!(allowed(&lie, t, "1.0.0", &keys).is_err(), "the told version is the signed one");
    }

    #[test]
    fn the_house_roots_give_their_keys() {
        assert!(!pki::deployment_keys().is_empty());
    }
}
