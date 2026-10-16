#!/bin/sh
# Packs a theme folder into <out>/<id>.tar and signs it (<id>.tar.sig) with the
# update key. Default key: the test key, accepted by development builds only.
#   scripts/pack-theme.sh themes-examples/minimal ../eria-ui-server/themes [key]
set -eu
src=$1
out=$2
key=${3:-$(dirname "$0")/../src-tauri/keys/test.key}
id=$(sed -n 's/^[[:space:]]*"id":[[:space:]]*"\([^"]*\)".*/\1/p' "$src/theme.json" | head -1)
mkdir -p "$out"
# No macOS metadata files (._*) in the archive.
COPYFILE_DISABLE=1 tar --format ustar -C "$src" -cf "$out/$id.tar" .
rm -f "$out/$id.tar.sig"
TAURI_SIGNING_PRIVATE_KEY_PASSWORD=${TAURI_SIGNING_PRIVATE_KEY_PASSWORD:-} pnpm --silent tauri signer sign -f "$key" "$out/$id.tar" >/dev/null
echo "$out/$id.tar (+ .sig)"
