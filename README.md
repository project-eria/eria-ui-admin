# eria-ui-admin

ERIA Admin (Tauri 2): the administration of the house — terminals, profiles, rights,
devices, orchestrator, catalog, coordinators. Level 0 only: anyone else only sees the
sign-in (passphrase, then the YubiKey). SvelteKit SPA in the window, Rust for the network.

It reaches the eria-coordinator coordinator directly on the LAN (`src-tauri/src/coordinator.rs`),
never through eria-ui-server, and the house's eria-ui-server found from it. What it shares
with the user app, [eria-ui-app](../eria-ui-app), on the Rust side (the channel to
eria-ui-server, auth, identities, servers, discovery, the YubiKey) is the crate
[eria-ui-core](../eria-ui-core), a path dependency: clone it next to this repository.

Its data folder (`com.eria.admin`) holds its own terminal secret and coordinators, apart from
the user app's. Design: [PLAN.md](../eria-ui-app/PLAN.md) and AUTH-DESIGN; accessibility: [REPORT.md](../eria-ui-app/REPORT.md) (both kept in the user app).

## Develop

Needs Rust (stable) and Node + pnpm, in `nix-shell` on the Mac.

```sh
pnpm install
pnpm tauri dev                     # the app; choose the coordinator at first start
pnpm dev                           # interface alone, port 1432 (pretend house in a browser)
pnpm check && pnpm test            # interface
cd src-tauri && cargo test && cargo clippy --all-targets
```

A development build keeps its coordinators, secrets and caches in a `dev` folder of the data
folder (`~/Library/Application Support/com.eria.admin/dev` on macOS): the installed app stays
on the real house, `pnpm tauri dev` on the test houses (eria-dummy, the bench).

## Build

```sh
pnpm tauri build --bundles app
```

then copy `src-tauri/target/release/bundle/macos/ERIA Admin.app` to `/Applications` (`ditto`).
It has no updater: install each new version by hand. On macOS the bundle is signed with the
Developer ID (`bundle.macOS.signingIdentity`), as the user app; release builds need the house's
roots in `eria-ui-core/keys/roots.pem`.
