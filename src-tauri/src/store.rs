//! What the app keeps between launches, in its data folder: the server
//! address, the terminal secret, the session token, and the local copy of
//! the resources shown at start before the server answers (PLAN §10).

use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;

#[derive(Default, Serialize, Deserialize)]
struct Settings {
    server: Option<String>,
    /// Identifies this terminal to the server (never shown to the interface).
    secret: String,
    /// Session of the signed-in profile (never shown to the interface).
    token: Option<String>,
    /// Admin token of the eria-manager master, added to `masterAction`
    /// requests (never shown to the interface).
    #[serde(default)]
    master_token: Option<String>,
}

// ponytail: secret and token live in a file only the user can read; they
// move to the system keychain with the auth service (lot 19).
pub struct Store {
    dir: PathBuf,
    settings: Mutex<Settings>,
}

impl Store {
    pub fn open(dir: PathBuf) -> Store {
        if let Err(e) = fs::create_dir_all(dir.join("cache")) {
            log::error!("can't create {}: {e}", dir.display());
        }
        let mut settings: Settings = read_json(&dir.join("settings.json")).unwrap_or_default();
        if settings.secret.is_empty() {
            settings.secret = new_secret();
        }
        let store = Store {
            dir,
            settings: Mutex::new(settings),
        };
        store.save();
        store
    }

    pub fn server(&self) -> Option<String> {
        self.settings.lock().unwrap().server.clone()
    }

    /// A new server: the session and the local copy belonged to the old one.
    pub fn set_server(&self, server: String) {
        {
            let mut s = self.settings.lock().unwrap();
            s.server = Some(server);
            s.token = None;
        }
        self.save();
        for name in ["services", "resources", "profile", "terminal"] {
            let _ = fs::remove_file(self.cache_path(name));
        }
    }

    pub fn secret(&self) -> String {
        self.settings.lock().unwrap().secret.clone()
    }

    pub fn token(&self) -> Option<String> {
        self.settings.lock().unwrap().token.clone()
    }

    pub fn set_token(&self, token: Option<String>) {
        self.settings.lock().unwrap().token = token;
        self.save();
    }

    pub fn master_token(&self) -> Option<String> {
        self.settings.lock().unwrap().master_token.clone()
    }

    pub fn set_master_token(&self, token: Option<String>) {
        self.settings.lock().unwrap().master_token = token;
        self.save();
    }

    pub fn read_cache(&self, name: &str) -> Option<Value> {
        read_json(&self.cache_path(name))
    }

    pub fn write_cache(&self, name: &str, value: &Value) {
        if let Err(e) = write_private(&self.cache_path(name), &value.to_string()) {
            log::warn!("can't keep the local copy of {name}: {e}");
        }
    }

    fn cache_path(&self, name: &str) -> PathBuf {
        self.dir.join("cache").join(format!("{name}.json"))
    }

    fn save(&self) {
        let json = serde_json::to_string(&*self.settings.lock().unwrap()).unwrap_or_default();
        if let Err(e) = write_private(&self.dir.join("settings.json"), &json) {
            log::error!("can't save the settings: {e}");
        }
    }
}

fn new_secret() -> String {
    let mut raw = [0u8; 16]; // 128 bits
    getrandom::fill(&mut raw).expect("no system random source");
    URL_SAFE_NO_PAD.encode(raw)
}

fn read_json<T: serde::de::DeserializeOwned>(path: &PathBuf) -> Option<T> {
    serde_json::from_str(&fs::read_to_string(path).ok()?).ok()
}

/// Writes a file readable by the user only, replaced atomically.
fn write_private(path: &PathBuf, content: &str) -> std::io::Result<()> {
    let tmp = path.with_extension("tmp");
    fs::write(&tmp, content)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&tmp, fs::Permissions::from_mode(0o600))?;
    }
    fs::rename(tmp, path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_settings_and_forgets_on_new_server() {
        let dir = std::env::temp_dir().join(format!("eria-store-{}", std::process::id()));
        let store = Store::open(dir.clone());
        let secret = store.secret();
        assert!(secret.len() >= 22, "secret of 128 bits at least");
        store.set_server("http://localhost:8090".into());
        store.set_token(Some("t".into()));
        store.write_cache("services", &serde_json::json!([1]));

        let again = Store::open(dir.clone());
        assert_eq!(again.secret(), secret, "same terminal across launches");
        assert_eq!(again.token().as_deref(), Some("t"));
        assert!(again.read_cache("services").is_some());

        again.set_server("http://other:8090".into());
        assert!(again.token().is_none() && again.read_cache("services").is_none());
        fs::remove_dir_all(dir).unwrap();
    }
}
