fn main() {
    // The widget SDK is embedded in the binary and served to the themes
    // (theme://…/_sdk/eria-widgets.js): it must be built first.
    let sdk = std::path::Path::new("../static/sdk/eria-widgets.js");
    println!("cargo:rerun-if-changed={}", sdk.display());
    assert!(
        sdk.exists(),
        "missing {}: run `pnpm sdk` first",
        sdk.display()
    );
    check_theme_keys();
    tauri_build::build()
}

/// The test key is accepted whenever debug assertions are on (themes.rs): a
/// release build must have them off, and must carry the real update key, or
/// it would refuse every theme without a word.
fn check_theme_keys() {
    let key = "keys/themes.key.pub";
    println!("cargo:rerun-if-changed={key}");
    if std::env::var("PROFILE").as_deref() != Ok("release") {
        return;
    }
    assert!(
        std::env::var_os("CARGO_CFG_DEBUG_ASSERTIONS").is_none(),
        "release build with debug assertions: it would accept the theme test key"
    );
    let real = std::fs::read_to_string(key).unwrap_or_default();
    assert!(
        !real.trim().is_empty(),
        "release build without the update key in {key}"
    );
}
