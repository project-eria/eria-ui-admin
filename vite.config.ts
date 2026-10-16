import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { paraglideVitePlugin } from '@inlang/paraglide-js';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vitest/config';

export default defineConfig({
	plugins: [
		tailwindcss(),
		// Static SPA build (build/), embedded by the Tauri app.
		sveltekit({ adapter: adapter({ fallback: 'index.html' }) }),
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
});
