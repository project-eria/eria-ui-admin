# eria-ui-app

The ERIA app (Tauri 2): controls the services of the house (lights, shutters, contexts…)
through [eria-ui-server](https://github.com/project-eria/eria-ui-server). SvelteKit SPA + Lit
widgets in the window, Rust for the network. Design and plan: [PLAN.md](PLAN.md). Themes: [THEMES.md](THEMES.md).
Accessibility: [REPORT.md](REPORT.md).

The same source builds two apps: **eria-ui-app** (`com.eria.app`: the house's pages, and
their management by level 0) and **eria-ui-admin** (`com.eria.admin`, `--mode admin`:
terminals, profiles, devices, orchestrator, catalog, servers; level 0 only, anyone else
only sees the sign-in). Each has its own data folder, so its own terminal secret and servers.
eria-ui-admin reaches the eria-manager master directly on the LAN (`src-tauri/src/master.rs`),
never through eria-ui-server.

## Develop

Needs Rust (stable) and Node + pnpm. The interface runs only inside the Tauri window: the
Rust side (`src-tauri/`) holds the channel to eria-ui-server, the session token, the
terminal secret and the local copy; the interface talks to it through commands and events.

```sh
pnpm install
pnpm tauri dev                     # desktop app; choose the server at first start
pnpm admin                         # eria-ui-admin (interface alone: pnpm dev:admin, port 1432)
pnpm check && pnpm test            # interface
cd src-tauri && cargo test && cargo clippy --all-targets
```

Plain `http://` server addresses are accepted by development builds only; release builds
require `https://` (PLAN §10).

## Build

```sh
pnpm tauri build                   # desktop bundle (Android: `pnpm tauri android build`, needs the Android SDK)
pnpm admin:build                   # eria-ui-admin bundle
```
