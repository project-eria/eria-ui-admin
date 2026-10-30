//! What the app keeps between launches, in its data folder: the servers
//! added on this terminal (one per ERIA network, NETWORK-PLAN §3.6), each
//! with its terminal secret, session token, master token and local copy of
//! the resources shown at start before the server answers (PLAN §10). One
//! server is used at a time; switching keeps every other one's session.

use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;

/// Colors a server can take (names and shades live in the interface).
pub const PALETTE: [&str; 8] = [
    "blue", "orange", "green", "violet", "pink", "teal", "amber", "slate",
];

const NAME_MAX: usize = 40;

/// A server added on this terminal; in eria-ui-admin, a master, with the
/// eria-ui-server found from it (`url`, empty until found).
#[derive(Clone, Serialize, Deserialize)]
struct Saved {
    id: String,
    url: String,
    name: String,
    color: String,
    /// Identifies this terminal to this server only (never shown to the
    /// interface): a server never learns the secret given to another.
    secret: String,
    /// Session of the profile signed in on this server (never shown).
    #[serde(default)]
    token: Option<String>,
    /// Admin token of this server's eria-manager master, added to its
    /// actions (never shown).
    #[serde(default)]
    master_token: Option<String>,
    /// The master's address when mDNS can't find it (none: found on the LAN).
    #[serde(default)]
    master_url: Option<String>,
    /// eria-ui-admin: TD addresses of the Things added by hand on this network.
    #[serde(default)]
    things: Vec<String>,
}

/// What the interface sees of a saved server: never its secrets.
#[derive(Clone, Serialize)]
pub struct ServerView {
    pub id: String,
    pub url: String,
    /// eria-ui-admin: the master this entry stands for.
    #[serde(rename = "masterUrl")]
    pub master_url: Option<String>,
    pub name: String,
    pub color: String,
    pub current: bool,
}

#[derive(Default, Serialize, Deserialize)]
struct Settings {
    #[serde(default)]
    servers: Vec<Saved>,
    /// Id of the server in use.
    #[serde(default)]
    current: Option<String>,
    // Before the server list (a single server): read once, then dropped.
    #[serde(default, skip_serializing)]
    server: Option<String>,
    #[serde(default, skip_serializing)]
    secret: String,
    #[serde(default, skip_serializing)]
    token: Option<String>,
    #[serde(default, skip_serializing)]
    master_token: Option<String>,
}

impl Settings {
    fn current(&self) -> Option<&Saved> {
        let id = self.current.as_ref()?;
        self.servers.iter().find(|s| &s.id == id)
    }

    fn current_mut(&mut self) -> Option<&mut Saved> {
        let id = self.current.clone()?;
        self.servers.iter_mut().find(|s| s.id == id)
    }
}

// ponytail: secrets and tokens live in a file only the user can read; they
// move to the system keychain with the auth service (lot 19).
pub struct Store {
    dir: PathBuf,
    settings: Mutex<Settings>,
}

impl Store {
    pub fn open(dir: PathBuf) -> Store {
        if let Err(e) = fs::create_dir_all(dir.join("servers")) {
            log::error!("can't create {}: {e}", dir.display());
        }
        let settings: Settings = read_json(&dir.join("settings.json")).unwrap_or_default();
        let store = Store {
            dir,
            settings: Mutex::new(settings),
        };
        store.migrate();
        store.save();
        store
    }

    /// The single server of older versions becomes the first of the list,
    /// with its secret, sessions and local copy.
    fn migrate(&self) {
        let mut guard = self.settings.lock().unwrap();
        let s = &mut *guard;
        let Some(url) = s.server.take() else { return };
        if !s.servers.is_empty() {
            return;
        }
        let id = new_id();
        let secret = if s.secret.is_empty() {
            new_secret()
        } else {
            std::mem::take(&mut s.secret)
        };
        s.servers.push(Saved {
            id: id.clone(),
            name: default_name(&url),
            url,
            color: PALETTE[0].to_string(),
            secret,
            token: s.token.take(),
            master_token: s.master_token.take(),
            master_url: None,
            things: vec![],
        });
        s.current = Some(id.clone());
        let dir = self.server_dir(&id);
        let _ = fs::create_dir_all(&dir);
        for name in ["services", "resources", "profile", "terminal"] {
            let old = self.dir.join("cache").join(format!("{name}.json"));
            let _ = fs::rename(old, dir.join(format!("{name}.json")));
        }
    }

    /// Address of the server in use; None until one is added (or, for a
    /// master, until its server is found).
    pub fn server(&self) -> Option<String> {
        self.settings
            .lock()
            .unwrap()
            .current()
            .map(|s| s.url.clone())
            .filter(|url| !url.is_empty())
    }

    /// The servers added on this terminal, in the order they were added.
    pub fn list(&self) -> Vec<ServerView> {
        let s = self.settings.lock().unwrap();
        s.servers
            .iter()
            .map(|x| ServerView {
                id: x.id.clone(),
                url: x.url.clone(),
                master_url: x.master_url.clone(),
                name: x.name.clone(),
                color: x.color.clone(),
                current: s.current.as_deref() == Some(x.id.as_str()),
            })
            .collect()
    }

    /// Adds a server without using it. `url` must already be checked.
    pub fn add(&self, url: &str, name: &str, color: &str) -> Result<ServerView, String> {
        let url = url.trim().trim_end_matches('/').to_string();
        let (name, color) = check(name, color)?;
        let id = new_id();
        {
            let mut s = self.settings.lock().unwrap();
            if s.servers.iter().any(|x| x.url == url) {
                return Err(format!("{url} is already added"));
            }
            s.servers.push(Saved {
                id: id.clone(),
                url,
                name,
                color,
                secret: new_secret(),
                token: None,
                master_token: None,
                master_url: None,
                things: vec![],
            });
        }
        self.save();
        Ok(self.list().into_iter().find(|x| x.id == id).unwrap())
    }

    /// Adds a master without using it (eria-ui-admin); its server is found
    /// later (`set_server_url`). `master_url` must already be checked.
    pub fn add_master(&self, master_url: &str, name: &str, color: &str) -> Result<ServerView, String> {
        let master_url = master_url.trim().trim_end_matches('/').to_string();
        let (name, color) = check(name, color)?;
        let id = new_id();
        {
            let mut s = self.settings.lock().unwrap();
            if s.servers.iter().any(|x| x.master_url.as_deref() == Some(&master_url)) {
                return Err(format!("{master_url} is already added"));
            }
            s.servers.push(Saved {
                id: id.clone(),
                url: String::new(),
                name,
                color,
                secret: new_secret(),
                token: None,
                master_token: None,
                master_url: Some(master_url),
                things: vec![],
            });
        }
        self.save();
        Ok(self.list().into_iter().find(|x| x.id == id).unwrap())
    }

    /// Sets the eria-ui-server of the entry in use (empty: none); true when it changed.
    pub fn set_server_url(&self, url: &str) -> bool {
        let url = url.trim().trim_end_matches('/');
        let changed = match self.settings.lock().unwrap().current_mut() {
            Some(saved) if saved.url != url => {
                saved.url = url.to_string();
                true
            }
            _ => false,
        };
        if changed {
            self.save();
        }
        changed
    }

    /// Renames a server or changes its color.
    pub fn edit(&self, id: &str, name: &str, color: &str) -> Result<(), String> {
        let (name, color) = check(name, color)?;
        {
            let mut s = self.settings.lock().unwrap();
            let saved = s
                .servers
                .iter_mut()
                .find(|x| x.id == id)
                .ok_or("unknown server")?;
            saved.name = name;
            saved.color = color;
        }
        self.save();
        Ok(())
    }

    /// Forgets a server, its sessions and its local copy; never the one in use.
    pub fn remove(&self, id: &str) -> Result<(), String> {
        {
            let mut s = self.settings.lock().unwrap();
            if s.current.as_deref() == Some(id) {
                return Err("the server in use can't be removed".into());
            }
            let before = s.servers.len();
            s.servers.retain(|x| x.id != id);
            if s.servers.len() == before {
                return Err("unknown server".into());
            }
        }
        self.save();
        let _ = fs::remove_dir_all(self.server_dir(id));
        Ok(())
    }

    /// Makes a saved server the one in use.
    pub fn use_server(&self, id: &str) -> Result<(), String> {
        {
            let mut s = self.settings.lock().unwrap();
            if !s.servers.iter().any(|x| x.id == id) {
                return Err("unknown server".into());
            }
            s.current = Some(id.to_string());
        }
        self.save();
        Ok(())
    }

    /// A color no saved server has yet, else the first one.
    pub fn free_color(&self) -> &'static str {
        let s = self.settings.lock().unwrap();
        PALETTE
            .iter()
            .find(|c| !s.servers.iter().any(|x| x.color == **c))
            .unwrap_or(&PALETTE[0])
    }

    pub fn secret(&self) -> String {
        let s = self.settings.lock().unwrap();
        s.current().map(|x| x.secret.clone()).unwrap_or_default()
    }

    pub fn token(&self) -> Option<String> {
        self.settings.lock().unwrap().current()?.token.clone()
    }

    pub fn set_token(&self, token: Option<String>) {
        if let Some(saved) = self.settings.lock().unwrap().current_mut() {
            saved.token = token;
        }
        self.save();
    }

    pub fn master_token(&self) -> Option<String> {
        self.settings
            .lock()
            .unwrap()
            .current()?
            .master_token
            .clone()
    }

    pub fn set_master_token(&self, token: Option<String>) {
        if let Some(saved) = self.settings.lock().unwrap().current_mut() {
            saved.master_token = token;
        }
        self.save();
    }

    /// The Things added by hand on the network in use (their TD addresses).
    pub fn things(&self) -> Vec<String> {
        let s = self.settings.lock().unwrap();
        s.current().map(|c| c.things.clone()).unwrap_or_default()
    }

    /// Adds (`keep`) or forgets a Thing added by hand.
    pub fn keep_thing(&self, url: &str, keep: bool) {
        if let Some(saved) = self.settings.lock().unwrap().current_mut() {
            saved.things.retain(|t| t != url);
            if keep {
                saved.things.push(url.to_string());
            }
        }
        self.save();
    }

    pub fn master_url(&self) -> Option<String> {
        self.settings.lock().unwrap().current()?.master_url.clone()
    }

    pub fn set_master_url(&self, url: Option<String>) {
        if let Some(saved) = self.settings.lock().unwrap().current_mut() {
            saved.master_url = url;
        }
        self.save();
    }

    /// The local copy of the server in use.
    pub fn read_cache(&self, name: &str) -> Option<Value> {
        read_json(&self.cache_path(name)?)
    }

    pub fn write_cache(&self, name: &str, value: &Value) {
        let Some(path) = self.cache_path(name) else {
            return;
        };
        let _ = fs::create_dir_all(path.parent().unwrap());
        if let Err(e) = write_private(&path, &value.to_string()) {
            log::warn!("can't keep the local copy of {name}: {e}");
        }
    }

    fn cache_path(&self, name: &str) -> Option<PathBuf> {
        let id = self.settings.lock().unwrap().current.clone()?;
        Some(self.server_dir(&id).join(format!("{name}.json")))
    }

    fn server_dir(&self, id: &str) -> PathBuf {
        self.dir.join("servers").join(id)
    }

    fn save(&self) {
        let json = serde_json::to_string(&*self.settings.lock().unwrap()).unwrap_or_default();
        if let Err(e) = write_private(&self.dir.join("settings.json"), &json) {
            log::error!("can't save the settings: {e}");
        }
    }
}

/// A name and a color given by the person, trimmed and checked.
fn check(name: &str, color: &str) -> Result<(String, String), String> {
    let name = name.trim();
    if name.is_empty() || name.chars().count() > NAME_MAX {
        return Err(format!("the name must have 1 to {NAME_MAX} characters"));
    }
    if !PALETTE.contains(&color) {
        return Err(format!("unknown color {color}"));
    }
    Ok((name.to_string(), color.to_string()))
}

/// The name proposed for a server known only by its address: its host.
pub fn default_name(url: &str) -> String {
    url::Url::parse(url)
        .ok()
        .and_then(|u| u.host_str().map(String::from))
        .unwrap_or_else(|| url.to_string())
}

fn new_secret() -> String {
    let mut raw = [0u8; 16]; // 128 bits
    getrandom::fill(&mut raw).expect("no system random source");
    URL_SAFE_NO_PAD.encode(raw)
}

fn new_id() -> String {
    let mut raw = [0u8; 6];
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

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("eria-store-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        dir
    }

    #[test]
    fn each_server_keeps_its_own_session_and_copy() {
        let dir = temp_dir("list");
        let store = Store::open(dir.clone());
        assert!(store.server().is_none());
        let home = store.add("http://maison:8090/", "Maison", "blue").unwrap();
        let dummy = store
            .add("http://localhost:8091", "Dummy", "orange")
            .unwrap();
        assert!(
            store.add("http://maison:8090", "Again", "green").is_err(),
            "same address twice"
        );
        assert!(store.add("http://x:1", " ", "green").is_err(), "empty name");
        assert!(
            store.add("http://x:1", "X", "red").is_err(),
            "color outside the palette"
        );

        store.use_server(&home.id).unwrap();
        assert_eq!(store.server().as_deref(), Some("http://maison:8090"));
        store.set_token(Some("home".into()));
        store.write_cache("services", &serde_json::json!(["home"]));
        let home_secret = store.secret();

        store.use_server(&dummy.id).unwrap();
        assert!(store.token().is_none() && store.read_cache("services").is_none());
        assert_ne!(store.secret(), home_secret, "one secret per server");
        assert!(store.remove(&dummy.id).is_err(), "the server in use stays");

        let again = Store::open(dir.clone());
        again.use_server(&home.id).unwrap();
        assert_eq!(
            again.token().as_deref(),
            Some("home"),
            "sessions survive switching"
        );
        assert_eq!(
            again.read_cache("services"),
            Some(serde_json::json!(["home"]))
        );
        again.edit(&dummy.id, "Maison test", "teal").unwrap();
        again.remove(&dummy.id).unwrap();
        assert_eq!(again.list().len(), 1);
        assert_eq!(again.free_color(), "orange");
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn the_single_server_of_older_versions_is_kept() {
        let dir = temp_dir("migrate");
        fs::create_dir_all(dir.join("cache")).unwrap();
        fs::write(
            dir.join("settings.json"),
            r#"{"server":"http://192.168.1.5:8090","secret":"old-secret","token":"t","master_token":"m"}"#,
        )
        .unwrap();
        fs::write(dir.join("cache/services.json"), "[1]").unwrap();

        let store = Store::open(dir.clone());
        let list = store.list();
        assert_eq!(list.len(), 1);
        assert!(list[0].current && list[0].name == "192.168.1.5" && list[0].color == "blue");
        assert_eq!(
            store.secret(),
            "old-secret",
            "the server still knows this terminal"
        );
        assert_eq!(store.token().as_deref(), Some("t"));
        assert_eq!(store.master_token().as_deref(), Some("m"));
        assert_eq!(store.read_cache("services"), Some(serde_json::json!([1])));

        let saved = fs::read_to_string(dir.join("settings.json")).unwrap();
        assert!(!saved.contains("\"server\":"), "the old fields are dropped");
        fs::remove_dir_all(dir).unwrap();
    }
}
