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

/** Relative time (unix seconds or ISO); "now" under a minute. */
export function ago(t: number | string, now = Date.now() / 1000): string {
	const rtf = new Intl.RelativeTimeFormat(getLocale(), { numeric: 'auto' });
	const delta = toDate(t).getTime() / 1000 - now;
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

// One format per need, in the app's language (critique F23): a moment is
// dateTime, a date is day, a time of today is clock, something recent is ago.
// A string is an ISO date (the coordinator's), a number a unix time in seconds.
const toDate = (t: number | string) => (typeof t === 'string' ? new Date(t) : new Date(t * 1000));

/** A moment to the minute: "5 nov. 2026, 12:31". */
export const dateTime = (t: number | string) =>
	toDate(t).toLocaleString(getLocale(), { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** A day: "1 févr. 2027". */
export const day = (t: number | string) => toDate(t).toLocaleDateString(getLocale(), { day: 'numeric', month: 'short', year: 'numeric' });

/** A time of today: "12:31", or "12:31:05" for a live log. */
export const clock = (t: number | string, seconds = false) =>
	toDate(t).toLocaleTimeString(getLocale(), { hour: '2-digit', minute: '2-digit', ...(seconds ? { second: '2-digit' } : {}) });
