// The build shown in the sidebar (vite.config.ts `define`).
declare const __BUILD__: { version: string; commit: string };

export const build = { ...__BUILD__, dev: import.meta.env.DEV };
