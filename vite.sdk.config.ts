// Builds the widget-pack SDK as one ES module at a stable URL
// (static/sdk/eria-widgets.js, served by the app). Runs before `dev` and `build`.
import { paraglideVitePlugin } from '@inlang/paraglide-js';
import { defineConfig } from 'vite';

export default defineConfig({
	plugins: [
		paraglideVitePlugin({
			project: './project.inlang',
			outdir: './src/lib/paraglide',
			strategy: ['preferredLanguage', 'baseLocale']
		})
	],
	build: {
		lib: { entry: 'src/sdk/index.ts', formats: ['es'], fileName: () => 'eria-widgets.js' },
		outDir: 'static/sdk',
		emptyOutDir: true
	}
});
