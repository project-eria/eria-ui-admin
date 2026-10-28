import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { paraglideVitePlugin } from '@inlang/paraglide-js';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vitest/config';

export default defineConfig(({ mode }) => ({
	plugins: [
		tailwindcss(),
		// Static SPA build (build/, build-admin/ for eria-ui-admin), embedded by the Tauri app.
		sveltekit({ adapter: adapter({ pages: mode === 'admin' ? 'build-admin' : 'build', fallback: 'index.html' }) }),
		paraglideVitePlugin({
			project: './project.inlang',
			outdir: './src/lib/paraglide',
			strategy: ['preferredLanguage', 'baseLocale']
		})
	],
	// Served to the Tauri window in development (src-tauri/tauri.conf.json).
	server: { port: 1431, strictPort: true },
	clearScreen: false,
	test: { include: ['src/**/*.test.ts'] }
}));
