//! Signed themes (PLAN §5.00). A theme is one tar archive signed with the app
//! update key; it is checked here, in Rust, before anything of it reaches the
//! window, then served from memory through the `theme://` protocol. A theme
//! that fails any check is refused: the interface shows Base instead.

use base64::{Engine, engine::general_purpose::STANDARD};
use minisign_verify::{PublicKey, Signature};
use serde_json::Value;
use std::collections::HashMap;
use std::io::Read;
use std::path::PathBuf;
use std::sync::Mutex;

/// Contract version of the SDK themes are written for.
pub const SDK_VERSION: u64 = 3;

/// The SDK served to themes at `theme://…/_sdk/eria-widgets.js`.
const SDK: &[u8] = include_bytes!("../../static/sdk/eria-widgets.js");

const RELEASE_KEY: &str = include_str!("../keys/themes.key.pub");
const TEST_KEY: &str = include_str!("../keys/test.key.pub");

const MAX_ARCHIVE: usize = 16 << 20;

/// Public keys accepted: the update key, plus the test key in development.
fn trusted_keys() -> Vec<&'static str> {
    let mut keys = vec![];
    if !RELEASE_KEY.trim().is_empty() {
        keys.push(RELEASE_KEY);
    }
    if cfg!(debug_assertions) {
        keys.push(TEST_KEY);
    }
    keys
}

pub struct Theme {
    pub hash: String,
    pub manifest: Value,
    files: HashMap<String, Vec<u8>>,
}

/// The themes the pages use, once checked (PLAN §5.000: one theme per page).
pub struct Themes {
    dir: PathBuf,
    loaded: Mutex<HashMap<String, Theme>>,
}

impl Themes {
    pub fn new(cache: PathBuf) -> Themes {
        let _ = std::fs::create_dir_all(cache.join("themes"));
        Themes {
            dir: cache.join("themes"),
            loaded: Mutex::new(HashMap::new()),
        }
    }

    /// The manifest of a loaded theme, if it is at version `hash`.
    pub fn manifest(&self, id: &str, hash: &str) -> Option<Value> {
        let loaded = self.loaded.lock().unwrap();
        loaded
            .get(id)
            .filter(|t| t.hash == hash)
            .map(|t| t.manifest.clone())
    }

    /// Checks the local copy of a theme and makes it current.
    pub fn load_cached(&self, id: &str, hash: &str) -> Result<Value, String> {
        let read = |ext: &str| std::fs::read(self.dir.join(format!("{id}.{ext}")));
        let (archive, sig, stored) = (read("tar"), read("tar.sig"), read("hash"));
        match (archive, sig, stored) {
            (Ok(archive), Ok(sig), Ok(stored)) if stored == hash.as_bytes() => {
                self.install(id, hash, &archive, &String::from_utf8_lossy(&sig))
            }
            _ => Err("no local copy".into()),
        }
    }

    /// Checks a theme received from the server, keeps a copy and makes it current.
    pub fn load(
        &self,
        id: &str,
        hash: &str,
        archive_b64: &str,
        sig: &str,
    ) -> Result<Value, String> {
        let archive = STANDARD
            .decode(archive_b64)
            .map_err(|_| "archive is not base64")?;
        let manifest = self.install(id, hash, &archive, sig)?;
        for (ext, content) in [
            ("tar", archive.as_slice()),
            ("tar.sig", sig.as_bytes()),
            ("hash", hash.as_bytes()),
        ] {
            if let Err(e) = std::fs::write(self.dir.join(format!("{id}.{ext}")), content) {
                log::warn!("can't keep the local copy of theme {id}: {e}");
            }
        }
        Ok(manifest)
    }

    /// Keeps only the themes still used by a page.
    pub fn retain(&self, used: &[&str]) {
        self.loaded
            .lock()
            .unwrap()
            .retain(|id, _| used.contains(&id.as_str()));
    }

    fn install(&self, id: &str, hash: &str, archive: &[u8], sig: &str) -> Result<Value, String> {
        let theme = check(id, hash, archive, sig)?;
        let manifest = theme.manifest.clone();
        self.loaded.lock().unwrap().insert(id.to_string(), theme);
        Ok(manifest)
    }

    /// A file for the `theme://` protocol: `/_sdk/eria-widgets.js`, or
    /// `/<id>/<path>` of a loaded theme.
    pub fn file(&self, path: &str) -> Option<Vec<u8>> {
        let path = path.trim_start_matches('/');
        if path == "_sdk/eria-widgets.js" {
            return Some(SDK.to_vec());
        }
        let (id, rest) = path.split_once('/')?;
        let loaded = self.loaded.lock().unwrap();
        loaded.get(id)?.files.get(rest).cloned()
    }
}

/// Verifies the signature, unpacks the archive and checks the manifest.
fn check(id: &str, hash: &str, archive: &[u8], sig: &str) -> Result<Theme, String> {
    if archive.len() > MAX_ARCHIVE {
        return Err("archive too large".into());
    }
    verify(archive, sig)?;
    let files = unpack(archive)?;
    let manifest: Value = serde_json::from_slice(files.get("theme.json").ok_or("no theme.json")?)
        .map_err(|e| format!("theme.json: {e}"))?;
    if manifest["id"] != id {
        return Err("theme.json id differs from the theme".into());
    }
    if manifest["sdk"].as_u64() != Some(SDK_VERSION) {
        return Err(format!(
            "written for SDK {}, the app provides {SDK_VERSION}",
            manifest["sdk"]
        ));
    }
    let entry = manifest["entry"].as_str().unwrap_or("index.js");
    if !files.contains_key(entry) {
        return Err(format!("entry {entry} missing"));
    }
    // Prefixed tags: a theme can never redefine the app's elements.
    let prefix = format!("{id}-");
    let tags = ["pages", "widgets"]
        .iter()
        .flat_map(|k| manifest[*k].as_array().into_iter().flatten());
    for item in tags {
        if !item["tag"].as_str().is_some_and(|t| t.starts_with(&prefix)) {
            return Err(format!("tag {} must start with {prefix}", item["tag"]));
        }
    }
    for key in ["preview", "icons"] {
        if let Some(tag) = manifest.get(key) {
            if !tag.as_str().is_some_and(|t| t.starts_with(&prefix)) {
                return Err(format!("{key} tag must start with {prefix}"));
            }
        }
    }
    for aspect in manifest["aspects"].as_array().into_iter().flatten() {
        if !aspect["css"]
            .as_str()
            .is_some_and(|css| files.contains_key(css))
        {
            return Err(format!("aspect {} without its CSS file", aspect["id"]));
        }
    }
    // Stylesheets of the sign-in page and of the app's panels (THEMES.md, Sign-in,
    // Panels): CSS only, the page and the panels are the app's.
    for key in ["login", "panels"] {
        if let Some(css) = manifest.get(key) {
            if !css.as_str().is_some_and(|css| css.ends_with(".css") && files.contains_key(css)) {
                return Err(format!("{key} must name a CSS file of the theme"));
            }
        }
    }
    // Set by the app, never by the theme: covered by its own accessibility
    // report or not (THEMES.md, Accessibility).
    let mut manifest = manifest;
    manifest["verified"] = Value::Bool(files.contains_key("REPORT.md"));
    Ok(Theme {
        hash: hash.into(),
        manifest,
        files,
    })
}

fn verify(archive: &[u8], sig_b64: &str) -> Result<(), String> {
    let sig_text = String::from_utf8(
        STANDARD
            .decode(sig_b64.trim())
            .map_err(|_| "signature is not base64")?,
    )
    .map_err(|_| "unreadable signature")?;
    let signature = Signature::decode(&sig_text).map_err(|e| format!("signature: {e}"))?;
    for key in trusted_keys() {
        let Ok(key_text) = STANDARD.decode(key.trim()) else {
            continue;
        };
        let Ok(key) = PublicKey::decode(&String::from_utf8_lossy(&key_text)) else {
            continue;
        };
        if key.verify(archive, &signature, false).is_ok() {
            return Ok(());
        }
    }
    Err("signature not valid for this app".into())
}

fn unpack(archive: &[u8]) -> Result<HashMap<String, Vec<u8>>, String> {
    let mut files = HashMap::new();
    let mut tar = tar::Archive::new(archive);
    for entry in tar.entries().map_err(|e| e.to_string())? {
        let mut entry = entry.map_err(|e| e.to_string())?;
        if !entry.header().entry_type().is_file() {
            continue;
        }
        let path = entry
            .path()
            .map_err(|e| e.to_string())?
            .to_string_lossy()
            .trim_start_matches("./")
            .to_string();
        if path.split('/').any(|part| part == ".." || part.is_empty()) {
            return Err(format!("unsafe path {path}"));
        }
        let mut content = vec![];
        entry.read_to_end(&mut content).map_err(|e| e.to_string())?;
        files.insert(path, content);
    }
    Ok(files)
}

/// Content type of a served file, by extension.
pub fn mime(path: &str) -> &'static str {
    match path.rsplit('.').next().unwrap_or_default() {
        "js" | "mjs" => "text/javascript",
        "css" => "text/css",
        "json" => "application/json",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "webp" => "image/webp",
        "woff2" => "font/woff2",
        "woff" => "font/woff",
        "md" => "text/markdown; charset=utf-8",
        _ => "application/octet-stream",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // Packed and signed with the test key by scripts/pack-theme.sh.
    const ARCHIVE: &[u8] = include_bytes!("../fixtures/minimal.tar");
    const SIG: &str = include_str!("../fixtures/minimal.tar.sig");

    #[test]
    fn accepts_a_signed_theme_and_serves_its_files() {
        let themes =
            Themes::new(std::env::temp_dir().join(format!("eria-themes-{}", std::process::id())));
        let manifest = themes
            .load("minimal", "h1", &STANDARD.encode(ARCHIVE), SIG)
            .unwrap();
        assert_eq!(manifest["name"], "Minimal (test technique)");
        assert_eq!(manifest["verified"], false); // no REPORT.md in the archive
        assert!(themes.file("/minimal/index.js").is_some());
        assert!(themes.file("/other/index.js").is_none());
        assert!(themes.file("/_sdk/eria-widgets.js").is_some());
        assert!(themes.manifest("minimal", "h1").is_some());
        // The local copy is checked again on load.
        themes.retain(&[]);
        assert!(themes.load_cached("minimal", "h1").is_ok());
        assert!(
            themes.load_cached("minimal", "h2").is_err(),
            "another version needs downloading"
        );
    }

    #[test]
    fn refuses_tampered_or_mislabelled_themes() {
        let mut tampered = ARCHIVE.to_vec();
        let at = tampered.len() / 2;
        tampered[at] ^= 1;
        let err = |r: Result<Theme, String>| r.err().unwrap_or_default();
        assert!(err(check("minimal", "h", &tampered, SIG)).contains("signature"));
        assert!(err(check("other", "h", ARCHIVE, SIG)).contains("id differs"));
        assert!(check("minimal", "h", ARCHIVE, "bm90IGEgc2lnbmF0dXJl").is_err());
    }
}
