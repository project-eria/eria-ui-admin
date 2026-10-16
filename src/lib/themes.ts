// Aspects of the Base theme (PLAN §5.00): colors and fonts, chosen per
// terminal by the admin. Their values live in app.css; an aspect id is
// "<palette>" (follows the system's light/dark) or "<palette>-light|dark".
import { m } from './paraglide/messages.js';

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

/** Applies an aspect to the whole page (`<html>` attributes read by app.css). */
export function applyAspect(aspect: string | undefined) {
	const { palette, scheme } = parseAspect(aspect);
	const root = document.documentElement;
	root.dataset.theme = palette;
	root.dataset.scheme = scheme;
	// Remembered for the next load (see app.html), so the page never flashes another aspect.
	try {
		localStorage.setItem('eria-theme', JSON.stringify({ theme: palette, scheme }));
	} catch {
		// private mode: the next load just starts with the default aspect
	}
}
