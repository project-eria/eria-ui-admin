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
    tauri_build::build()
}
