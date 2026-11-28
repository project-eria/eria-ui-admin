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
	server: { port: 1432, strictPort: true },
	define: { __BUILD__: JSON.stringify(build) },
	clearScreen: false,
	test: { include: ['src/**/*.test.ts'] }
});
