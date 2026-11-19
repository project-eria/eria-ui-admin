#!/bin/sh
# Run by Tauri before bundling (build.beforeBundleCommand): a binary built in
# nix-shell is linked to nix's libiconv (/nix/store/…). It then runs only on a
# Mac with that exact store path, and a Developer ID signature (hardened
# runtime) refuses to load it (« different Team IDs »). Point it at macOS's
# own libiconv instead; Tauri signs the binary afterwards.
set -eu
[ "$(uname)" = Darwin ] || exit 0
cd "$(dirname "$0")/../src-tauri/target/release" 2>/dev/null || exit 0
for bin in eria-ui-app eria-ui-admin; do
	[ -f "$bin" ] || continue
	otool -L "$bin" | awk '/\/nix\/store\/.*libiconv/ { print $1 }' | while read -r lib; do
		install_name_tool -change "$lib" /usr/lib/libiconv.2.dylib "$bin" 2>/dev/null
	done
	if otool -L "$bin" | grep -q /nix/store; then
		echo "unnix: $bin still depends on /nix/store:" >&2
		otool -L "$bin" | grep /nix/store >&2
		exit 1
	fi
done
