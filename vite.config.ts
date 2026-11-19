import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { paraglideVitePlugin } from '@inlang/paraglide-js';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vitest/config';
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

// What was built, shown in the sidebar: the version, and the commit (« + »
// when the working tree had changes), to tell builds apart.
const git = (args: string) => {
	try {
		return execSync(`git ${args}`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
	} catch {
		return '';
	}
};
const build = {
	version: JSON.parse(readFileSync('package.json', 'utf8')).version as string,
	commit: (git('rev-parse --short HEAD') || '?') + (git('status --porcelain --untracked-files=no') ? '+' : '')
};

export default defineConfig(({ mode }) => ({
	plugins: [
		tailwindcss(),
		// Static SPA build (build/, build-admin/ for eria-ui-admin), embedded by the Tauri app.
		sveltekit({ adapter: adapter({ pages: mode === 'admin' ? 'build-admin' : 'build', fallback: 'index.html' }) }),
		paraglideVitePlugin({
			project: './project.inlang',
			outdir: './src/lib/paraglide',
			strategy: ['preferredLanguage', 'baseLocale'],
			outputStructure: 'message-modules' // as vite.sdk.config.ts
		})
	],
	// Served to the Tauri window in development (src-tauri/tauri.conf.json);
	// on a phone, `tauri ios dev` gives the Mac's address the phone reaches.
	server: {
		port: 1431,
		strictPort: true,
		host: process.env.TAURI_DEV_HOST || false,
		hmr: process.env.TAURI_DEV_HOST ? { protocol: 'ws', host: process.env.TAURI_DEV_HOST, port: 1421 } : undefined
	},
	define: { __BUILD__: JSON.stringify(build) },
	clearScreen: false,
	test: { include: ['src/**/*.test.ts'] }
}));
