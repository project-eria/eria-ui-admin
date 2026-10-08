# eria-ui-app

The ERIA app: controls the services of the house (lights, shutters, contexts…) through
[eria-ui-server](https://github.com/project-eria/eria-ui-server). Becomes a Tauri app (PLAN.md §2.1, lot 15);
for now a static SvelteKit SPA + Lit widgets. Design and plan: [PLAN.md](PLAN.md).
Widget packs (added on the server without recompiling): [PACKS.md](PACKS.md). Accessibility: [REPORT.md](REPORT.md).

## Develop

```sh
pnpm install && pnpm dev   # proxies /api and /packs to the test bench server (ERIA_UI_SERVER to change)
pnpm check && pnpm test
```

## Build

```sh
pnpm build   # widget SDK (static/sdk/eria-widgets.js), then the SPA in build/
```
