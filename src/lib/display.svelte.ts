// Display options of this terminal (comfort, PLAN §5.00): anyone can change
// them, even as a guest, with no PIN; they are kept in this terminal's browser
// and apply to every theme. The admin's aspect stays the default: "aspect"
// (scheme) and "off" (contrast) mean "as the admin chose".
// Read before the first paint by app.html (same storage key, same attributes).

export type Motion = 'full' | 'calm' | 'none';
export type Scheme = 'aspect' | 'light' | 'dark';
export type TextSize = 'normal' | 'large' | 'xlarge';

export interface Display {
	/** full: every animation (the system's "reduce motion" still applies); calm: nothing keeps moving (loops paused); none: no animation at all. */
	motion: Motion;
	scheme: Scheme;
	text: TextSize;
	/** Contraste palette instead of the aspect's colors. */
	contrast: boolean;
}

export const DISPLAY_KEY = 'eria-display';
const defaults: Display = { motion: 'full', scheme: 'aspect', text: 'normal', contrast: false };
const textScale: Record<TextSize, string> = { normal: '', large: '118.75%', xlarge: '137.5%' };

function load(): Display {
	try {
		const saved = JSON.parse(localStorage.getItem(DISPLAY_KEY) || '{}');
		return {
			motion: ['full', 'calm', 'none'].includes(saved.motion) ? saved.motion : defaults.motion,
			scheme: ['aspect', 'light', 'dark'].includes(saved.scheme) ? saved.scheme : defaults.scheme,
			text: ['normal', 'large', 'xlarge'].includes(saved.text) ? saved.text : defaults.text,
			contrast: saved.contrast === true
		};
	} catch {
		return { ...defaults };
	}
}

export const display = $state<Display>(load());

const listeners = new Set<() => void>();
/** Called after every change (themes.ts re-applies the aspect). */
export const onDisplayChange = (f: () => void) => listeners.add(f);

/**
 * Puts the options on <html>, where every theme reads them:
 * `data-motion`, `data-contrast`, the root font size, and two custom
 * properties inherited through shadow roots: `--eria-motion-ambient`
 * (running | paused: loops and ambient motion) and `--eria-motion-time`
 * (1 | 0: multiplies durations).
 */
export function applyDisplay(d: Display = display) {
	const root = document.documentElement;
	root.dataset.motion = d.motion;
	root.style.setProperty('--eria-motion-ambient', d.motion === 'full' ? 'running' : 'paused');
	root.style.setProperty('--eria-motion-time', d.motion === 'none' ? '0' : '1');
	root.toggleAttribute('data-contrast', d.contrast);
	root.style.fontSize = textScale[d.text];
}

export function setDisplay(change: Partial<Display>) {
	Object.assign(display, change);
	try {
		localStorage.setItem(DISPLAY_KEY, JSON.stringify(display));
	} catch {
		// private mode: the options last until the page is reloaded
	}
	applyDisplay();
	listeners.forEach((f) => f());
}

export function resetDisplay() {
	setDisplay({ ...defaults });
}

export const isDefaultDisplay = () =>
	display.motion === defaults.motion && display.scheme === defaults.scheme && display.text === defaults.text && display.contrast === defaults.contrast;
