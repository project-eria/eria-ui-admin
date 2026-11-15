// "3 days ago", initials and levels, in the app's language.
import { getLocale } from './paraglide/runtime.js';
import { levelNames } from '#lib/levels.svelte.ts';
import { m } from './paraglide/messages.js';

const steps: [Intl.RelativeTimeFormatUnit, number][] = [
	['year', 31536000],
	['month', 2592000],
	['day', 86400],
	['hour', 3600],
	['minute', 60]
];

/** Relative time of a unix timestamp (seconds); "now" under a minute. */
export function ago(unix: number, now = Date.now() / 1000): string {
	const rtf = new Intl.RelativeTimeFormat(getLocale(), { numeric: 'auto' });
	const delta = unix - now;
	for (const [unit, seconds] of steps) {
		if (Math.abs(delta) >= seconds) return rtf.format(Math.round(delta / seconds), unit);
	}
	return rtf.format(0, 'second');
}

/** Initials of a name, for avatars. */
export const initials = (name: string) =>
	name
		.split(/\s+/)
		.map((w) => w[0])
		.join('')
		.slice(0, 2)
		.toUpperCase();

/** A level in figures and words: 1 to 9 take the names the admin gave them
 * (auth), a level without a name its figure. 0 is no level but admin mode,
 * shown without its figure: in a Thing's rule, 0 means nobody. */
export function levelLabel(level: number): string {
	if (level === 0) return m.level_admin();
	const word = levelNames[level];
	return word ? `${level} · ${word}` : String(level);
}

/** A unix time to the minute: "5 nov. 2026, 12:31". */
export const dateTime = (unix: number) =>
	new Date(unix * 1000).toLocaleString(getLocale(), { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** A unix time as a day: "1 févr. 2027". */
export const day = (unix: number) => new Date(unix * 1000).toLocaleDateString(getLocale(), { day: 'numeric', month: 'short', year: 'numeric' });
