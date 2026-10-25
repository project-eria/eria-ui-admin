// Aspects of the Base theme (PLAN §5.00): colors and fonts, chosen per
// terminal by the admin. Their values live in app.css; an aspect id is
// "<palette>" (follows the system's light/dark) or "<palette>-light|dark".
import { m } from './paraglide/messages.js';
import { display, onDisplayChange } from './display.svelte.ts';

const palettes = [
	{ id: 'ardoise', name: m.theme_ardoise },
	{ id: 'contraste', name: m.theme_contraste }
];

const schemes = [
	{ id: '', name: m.scheme_auto },
	{ id: 'light', name: m.scheme_light },
	{ id: 'dark', name: m.scheme_dark }
];

/** Every aspect of Base, for the terminal settings. */
export const aspects = palettes.flatMap((p) =>
	schemes.map((s) => ({
		id: s.id ? `${p.id}-${s.id}` : p.id,
		name: () => `${p.name()} – ${s.name()}`
	}))
);

/** Palette and scheme of an aspect id; unknown or empty = Ardoise, automatic. */
export function parseAspect(aspect: string | undefined): { palette: string; scheme: string } {
	const [palette, scheme = 'auto'] = (aspect ?? '').split('-');
	return palettes.some((p) => p.id === palette) && ['auto', 'light', 'dark'].includes(scheme)
		? { palette, scheme }
		: { palette: 'ardoise', scheme: 'auto' };
}

/** Applies an aspect to the whole page: palette in `data-theme`, light or dark
 * in the `dark` class (shadcn), following the system when automatic. */
let followSystem: MediaQueryList | undefined;
let onSystemChange: (() => void) | undefined;

let lastAspect: string | undefined;
// The terminal's display options (contrast, light / dark) win over the aspect.
onDisplayChange(() => applyAspect(lastAspect));

export function applyAspect(aspect: string | undefined) {
	lastAspect = aspect;
	const parsed = parseAspect(aspect);
	const palette = display.contrast ? 'contraste' : parsed.palette;
	const scheme = display.scheme === 'aspect' ? parsed.scheme : display.scheme;
	const root = document.documentElement;
	root.dataset.theme = palette;
	followSystem ??= matchMedia('(prefers-color-scheme: dark)');
	if (onSystemChange) followSystem.removeEventListener('change', onSystemChange);
	const update = () => root.classList.toggle('dark', scheme === 'dark' || (scheme === 'auto' && followSystem!.matches));
	update();
	onSystemChange = scheme === 'auto' ? update : undefined;
	if (onSystemChange) followSystem.addEventListener('change', onSystemChange);
	// Remembered for the next load (see app.html), so the page never flashes another aspect.
	try {
		localStorage.setItem('eria-theme', JSON.stringify({ theme: palette, scheme }));
	} catch {
		// private mode: the next load just starts with the default aspect
	}
}
