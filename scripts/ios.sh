#!/bin/sh
# Tauri for iOS (pnpm ios run | dev | build | init). With `pnpm admin`
# running, prefer `run`: debug build, frontend bundled, no second Vite
# rewriting the generated files (paraglide, .svelte-kit) under the first one.
# iOS builds take Xcode's
# compilers: the rustup toolchain runs here outside nix-shell, whose C
# compiler has no iOS SDK.
toolchain=$(ls -d "$HOME"/.rustup/toolchains/stable-*-apple-darwin | head -1)
PATH="$toolchain/bin:/opt/homebrew/bin:$PATH" exec pnpm tauri ios "$@"
