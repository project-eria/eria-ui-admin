#!/bin/sh
# Tauri for iOS (pnpm ios run | dev | build | init). With `pnpm admin`
# running, prefer `run`: debug build, frontend bundled, no second Vite
# rewriting the generated files (paraglide, .svelte-kit) under the first one.
# iOS builds take Xcode's compilers: the rustup toolchain runs here outside
# nix-shell, whose C compiler has no iOS SDK.
toolchain=$(ls -d "$HOME"/.rustup/toolchains/stable-*-apple-darwin | head -1)
export PATH="$toolchain/bin:/opt/homebrew/bin:$PATH"
pnpm tauri ios "$@" && exit 0
status=$?
[ "$1" = run ] || exit $status

# `tauri ios run` builds and signs, then may fail exporting (its temporary
# export options vanish): install the app it built on the iPhone plugged in.
app=$(ls -dt "$HOME"/Library/Developer/Xcode/DerivedData/eria-ui-app-*/Build/Products/debug-iphoneos/ERIA.app 2>/dev/null | head -1)
device=$(xcrun devicectl list devices 2>/dev/null | awk '/connected/ && /physical/ { for (i = 1; i <= NF; i++) if ($i ~ /^[0-9A-F]{8}-[0-9A-F]{16}$/) { print $i; exit } }')
[ -n "$app" ] && [ -n "$device" ] || exit $status
echo "Installing $app on $device"
xcrun devicectl device install app --device "$device" "$app" >/dev/null &&
	xcrun devicectl device process launch --device "$device" com.eria.app
