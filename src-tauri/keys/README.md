# Theme signing keys

Themes are signed archives (PLAN §5.00, [THEMES.md](../../THEMES.md)); the app checks them
with these public keys before loading anything.

## Update key (real)

The app update key signs the real themes (and, later, the app updates). Release builds
accept this key only.

- **Generated** on 2026-11-13 by Cédric, on his Mac (replacing the key of 2026-10-16,
  `1A35D5889AD48DDA`, whose password was lost; no release build had shipped it), with:

  ```sh
  pnpm tauri signer generate -w ~/.tauri/eria.key
  ```

  (minisign key, key id `FFEFB02551C150E5`).
- **Private key**: `~/.tauri/eria.key` on Cédric's Mac (readable by him only). **Never in a
  repository.** A copy belongs in the safe (AUTH-DESIGN §1.1: lost = new key and reinstall
  everywhere; stolen = a malicious theme or update could be accepted).
- **Public key**: `~/.tauri/eria.key.pub` on the same Mac, copied here as
  [`themes.key.pub`](themes.key.pub) and built into the app.

Signing a theme with it:

```sh
scripts/pack-theme.sh <theme-folder> <out-folder> ~/.tauri/eria.key
```

(the script asks for the key's password, or reads `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`).

## Test key

- `test.key` / `test.key.pub` — **test key, no password, committed on purpose**, generated
  on 2026-10-16 with `pnpm tauri signer generate --ci -p "" -w src-tauri/keys/test.key`.
- Accepted by **development builds only**; signs the test fixtures and the example themes by
  default. Never use it for a real theme.

## Deployment roots (TLS)

The relays and auth show certificates signed by the coordinator's deployment key
(AUTH-DESIGN §1.1); the app trusts only these roots and checks the role name.

- [`roots.pem`](roots.pem): the house's roots, from `eria-coordinator tls-root` on the coordinator
  (the active deployment key, then its cold spare). **Empty until set: a release build
  fails without it** (build.rs).
- [`test-roots.pem`](test-roots.pem): the root of the eria-dummy test house
  (`src/golang/apps/eria-dummy/pki`), accepted by development builds only.
