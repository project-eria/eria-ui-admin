// Builds the widget-pack SDK as one ES module at a stable URL
// (static/sdk/eria-widgets.js, served by the app). Runs before `dev` and `build`.
import { paraglideVitePlugin } from '@inlang/paraglide-js';
import { defineConfig } from 'vite';

export default defineConfig({
	plugins: [
		paraglideVitePlugin({
			project: './project.inlang',
			outdir: './src/lib/paraglide',
			strategy: ['preferredLanguage', 'baseLocale'],
			// The dev servers' structure: the app and the admin share this outdir,
			// a different one here would remove the files a running server imports.
			outputStructure: 'locale-modules'
		})
	],
	build: {
		lib: { entry: 'src/sdk/index.ts', formats: ['es'], fileName: () => 'eria-widgets.js' },
		outDir: 'static/sdk',
		emptyOutDir: true
	}
});
