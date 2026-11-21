#!/bin/sh
# Builds the app for this computer, signed with the update key, and deposits
# it in the coordinator's appReleasesDir (AUTH-DESIGN §3.4, step 5h):
#   <dest>/<version>/<target>/<package> and <package>.sig
# Then publish it from the admin screen (Orchestration, Application tab),
# after comparing the fingerprint printed here with the one shown there.
#
#   scripts/release.sh <host:appReleasesDir | folder> [--debug]
#
# dest: a folder, or host:folder copied with rsync over ssh.
# Key: ~/.tauri/eria.key, or TAURI_SIGNING_PRIVATE_KEY (path or content); its
# password is asked unless TAURI_SIGNING_PRIVATE_KEY_PASSWORD is set.
# --debug: a development build (accepts the test keys and the test house),
# always signed with src-tauri/keys/test.key, never the real update key, to
# try the whole path on eria-dummy.
# The target's folder of this version is replaced: no stale package or
# descriptor is left beside the new one.
set -eu
cd "$(dirname "$0")/.."
usage='usage: scripts/release.sh <host:appReleasesDir | folder> [--debug]'
dest=${1:?$usage}
[ $# -le 2 ] || { echo "$usage" >&2; exit 1; }
case ${2:-} in
"") debug= ;;
--debug) debug=--debug ;;
*) echo "unknown option ${2}; $usage" >&2; exit 1 ;;
esac

# The updater's target name, and the package it installs.
arch=$(uname -m)
[ "$arch" = arm64 ] && arch=aarch64
case $(uname -s) in
Darwin) os=darwin bundle=app pattern='macos/*.app.tar.gz' ;;
Linux) os=linux bundle=appimage pattern='appimage/*.AppImage' ;;
MINGW* | MSYS* | CYGWIN*) os=windows bundle=nsis pattern='nsis/*-setup.exe' ;;
*) echo "unknown system $(uname -s)" >&2; exit 1 ;;
esac
target=$os-$arch
version=$(sed -n 's/^ *"version": "\(.*\)",$/\1/p' src-tauri/tauri.conf.json | head -1)

if [ -n "$debug" ]; then
	export TAURI_SIGNING_PRIVATE_KEY=src-tauri/keys/test.key TAURI_SIGNING_PRIVATE_KEY_PASSWORD=
fi
export TAURI_SIGNING_PRIVATE_KEY=${TAURI_SIGNING_PRIVATE_KEY:-$HOME/.tauri/eria.key}
# A path is read here: the build resolves it from another folder.
[ -f "$TAURI_SIGNING_PRIVATE_KEY" ] && TAURI_SIGNING_PRIVATE_KEY=$(cat "$TAURI_SIGNING_PRIVATE_KEY")
if [ -z "${TAURI_SIGNING_PRIVATE_KEY_PASSWORD+set}" ]; then
	printf 'Password of the update key: ' >&2
	trap 'stty echo; exit 1' INT TERM # echo back after a Ctrl-C
	stty -echo; read -r TAURI_SIGNING_PRIVATE_KEY_PASSWORD; stty echo; echo >&2
	trap - INT TERM
	export TAURI_SIGNING_PRIVATE_KEY_PASSWORD
fi

profile=release
[ -n "$debug" ] && profile=debug
# The package picked below is this build's: no older one is left to pick.
rm -f src-tauri/target/$profile/bundle/$pattern src-tauri/target/$profile/bundle/$pattern.sig
pnpm tauri build ${debug:+--debug} --bundles "$bundle" \
	-c '{"bundle":{"createUpdaterArtifacts":true}}'

package=$(ls -t src-tauri/target/$profile/bundle/$pattern | head -1)
[ -f "$package.sig" ] || { echo "no signature next to $package" >&2; exit 1; }

# The folder as the coordinator reads it, then copied as a whole.
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
mkdir -p "$stage/$version/$target"
cp "$package" "$package.sig" "$stage/$version/$target/"
# --delete within <version>/<target> only: the filters keep the other
# versions and targets out of the transfer, so out of the deletion too.
rsync -r --delete --include "/$version/" --include "/$version/$target/" \
	--include "/$version/$target/*" --exclude '*' "$stage/" "$dest/"
# Copied over ssh (often as root): the version takes the owner of the releases
# folder (eria), or the coordinator can't write its release.json beside it.
case $dest in
*:*)
	host=${dest%%:*} dir=${dest#*:}
	ssh "$host" "chown -R --reference='$dir' '$dir/$version'" ||
		echo "warning: $dir/$version keeps the owner of the copy; give it the releases folder's (chown -R eria:eria)" >&2
	;;
esac

sha=$( (sha256sum "$package" 2>/dev/null || shasum -a 256 "$package") | cut -c1-64)
echo "Deposited $version for $target: $(basename "$package")"
echo "Fingerprint: $(echo "$sha" | cut -c1-4) $(echo "$sha" | cut -c5-8)   ($sha)"
