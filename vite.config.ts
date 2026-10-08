import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { paraglideVitePlugin } from '@inlang/paraglide-js';
import { defineConfig } from 'vitest/config';

// eria-ui-server used by `pnpm dev` (the test bench by default).
const server = process.env.ERIA_UI_SERVER ?? 'http://192.168.1.215:8090';

export default defineConfig({
	plugins: [
		// Static SPA build (build/), to be embedded by the Tauri app.
		sveltekit({ adapter: adapter({ fallback: 'index.html' }) }),
		paraglideVitePlugin({
			project: './project.inlang',
			outdir: './src/lib/paraglide',
			strategy: ['preferredLanguage', 'baseLocale']
		})
	],
	server: {
		// rewriteWsOrigin: the server rejects cross-origin WebSockets
		proxy: {
			'/api': { target: server, ws: true, rewriteWsOrigin: true },
			// Widget packs are served by the server; their SDK by the app (static/sdk)
			'/packs': server
		}
	},
	test: { include: ['src/**/*.test.ts'] }
});
