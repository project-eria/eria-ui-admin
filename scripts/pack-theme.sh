#!/bin/sh
# Packs a theme folder into <out>/<id>.tar and signs it (<id>.tar.sig) with the
# update key. Default key: the test key, accepted by development builds only.
#   scripts/pack-theme.sh themes-examples/minimal ../eria-ui-server/themes [key]
# Runs from any folder: the signer is the app's (pnpm tauri), so paths are made
# absolute and pnpm runs in the app's folder.
set -eu
app=$(cd "$(dirname "$0")/.." && pwd)
abs() { (cd "$(dirname "$1")" && echo "$(pwd)/$(basename "$1")"); }
src=$(abs "$1")
mkdir -p "$2"
out=$(abs "$2")
key=$(abs "${3:-$app/src-tauri/keys/test.key}")
id=$(sed -n 's/^[[:space:]]*"id":[[:space:]]*"\([^"]*\)".*/\1/p' "$src/theme.json" | head -1)
# No macOS metadata files (._*) in the archive.
COPYFILE_DISABLE=1 tar --format ustar -C "$src" -cf "$out/$id.tar" .
rm -f "$out/$id.tar.sig"
TAURI_SIGNING_PRIVATE_KEY_PASSWORD=${TAURI_SIGNING_PRIVATE_KEY_PASSWORD:-} pnpm --silent --dir "$app" tauri signer sign -f "$key" "$out/$id.tar" >/dev/null
[ -f "$out/$id.tar.sig" ] || { echo "no signature written for $out/$id.tar" >&2; exit 1; }
echo "$out/$id.tar (+ .sig)"
