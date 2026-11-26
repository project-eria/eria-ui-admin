// SDK of the ERIA app for themes (PLAN §5.00), built into the app and served
// to themes at /_sdk/eria-widgets.js (theme:// protocol). Themes import
// everything from here, so their widgets share the app's behavior (following
// properties, commands, confirmation, errors) and only write their rendering.
export * from 'lit';
export { EriaWidget, widgetStyles, type Variant, type WidgetErrorDetail } from '../widgets/base';
export { formatValue, formatParts } from '../widgets/format';
// Base widgets, to extend when a theme changes only part of one.
export { EriaLight, EriaShutter, EriaGarage, EriaTrigger, EriaSensor, propertyName, compass } from '../widgets/capabilities';
export { EriaButton, EriaNumber, EriaSwitch, EriaValue } from '../widgets/generic';
export { EriaContexts } from '../widgets/contexts';
// The app's localized texts (FR/EN), so themes say "Allumée" like the rest of the app.
export { m as messages } from '../lib/paraglide/messages';
export { getLocale } from '../lib/paraglide/runtime';

/**
 * Motion allowed on this terminal, from the system setting and the terminal's
 * display options: "full", "calm" (nothing may keep moving: loops and ambient
 * motion stop) or "none" (no animation). CSS reads the same thing from two
 * properties inherited through shadow roots: `animation-play-state:
 * var(--eria-motion-ambient, running)` on loops, and durations multiplied by
 * `var(--eria-motion-time, 1)`.
 */
export function motion(): 'full' | 'calm' | 'none' {
	if (matchMedia('(prefers-reduced-motion: reduce)').matches) return 'none';
	const m = document.documentElement.dataset.motion;
	return m === 'calm' || m === 'none' ? m : 'full';
}

/**
 * A notification, as the app gives them to a page type (`notices`), newest
 * first, already filtered for the person on the terminal.
 */
export interface Notice {
	id: string;
	/** admin: a message written by the admin; house: an event of a device; system: the state of ERIA. */
	source: 'admin' | 'house' | 'system';
	severity: 'info' | 'warning' | 'alert';
	title: string;
	body?: string;
	/** ISO 8601 date. */
	at: string;
	read: boolean;
	/** all: everyone on the terminal, guests included; profile: the signed-in person only. */
	audience: 'all' | 'profile';
	/** The device it is about, if any (Thing id). */
	thing?: string;
	/** ISO 8601 date when its cause went away (door closed…); kept in the history. */
	resolved?: string;
}

/** Contract version: a theme declares the one it was written for ("sdk" in theme.json). */
export const sdkVersion = 3;

/** An element of a page as the app gives it to a page type. */
export interface ThemeElement {
	id: string;
	type: string;
	/** Name to show. */
	name: string;
	/** Its own name, set in the editor ('' when none). */
	label?: string;
	/** The name it has without its own (the device's, the function's). */
	deviceName?: string;
	/** Hidden on the page: only given in edit mode. */
	hidden?: boolean;
	/** The page's rules it appears under (CONTEXT-PAGES-DESIGN §2.2); absent: fixed. Given to a page
	 * type that places by the rules (`rules: true` in theme.json), with the page's `rule`. */
	rules?: string[];
	status: 'ok' | 'offline' | 'missing';
	/** This theme's options of the element. */
	options: Record<string, unknown>;
	/** Widget picked by the app (theme.json `accepts`, or forced); absent when none fits. */
	spec?: { tag: string; props: Record<string, unknown> };
	/** Why it is not shown, when `spec` is absent: 'missing', 'unsupported', 'denied' (no right at all; given in edit mode only). */
	reason?: string;
}

/** The widget of an element, ready to insert; undefined when none fits. */
export function widget(e: ThemeElement): HTMLElement | undefined {
	if (!e.spec) return undefined;
	const el = document.createElement(e.spec.tag);
	Object.assign(el, e.spec.props);
	return el;
}
