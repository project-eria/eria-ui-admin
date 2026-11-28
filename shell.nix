{ pkgs ? import <nixpkgs> {} }:

pkgs.mkShell {
  name = "eria-ui-admin";

  packages = with pkgs; [
    rustup
    nodejs_24
    pnpm
    pkg-config
    libiconv
  ] ++ pkgs.lib.optionals pkgs.stdenv.isLinux (with pkgs; [
    webkitgtk_4_1
    gtk3
    libsoup_3
    openssl
    glib
    dbus
    librsvg
  ]);

  shellHook = ''
    export fish_history="eria_ui_admin"
    export RUST_BACKTRACE=1
    export CARGO_NET_GIT_FETCH_WITH_CLI=true
    if ! rustup show active-toolchain >/dev/null 2>&1; then
      echo "Installing Rust stable toolchain via rustup..."
      rustup default stable
      rustup component add rustfmt clippy rust-analyzer
    fi
    echo "Tauri/Svelte Shell"
    echo "  rustc: $(rustc --version 2>/dev/null || echo 'not installed yet')"
    echo "  cargo: $(cargo --version 2>/dev/null || echo 'not installed yet')"
    echo "  node:  $(node --version)"
    echo "  pnpm:  $(pnpm --version)"
  '';
}
