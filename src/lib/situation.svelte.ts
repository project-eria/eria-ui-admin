// The home page's content shown on this terminal (CONTEXT-PAGES-DESIGN §3.2):
// runs situation.ts with the situation eria-ui-server pushes, the rules of the
// terminal's home page, the screen's activity and « Ignorer le contexte ».
// Lot A: the rules come with lot B; until then the default one, and the menu
// shows the active contexts.
import { untrack } from 'svelte';
import { client } from './client/eria';
import { startPage } from './state.svelte.ts';
import { rulesOf } from './elements';
import type { Page } from './client/eria';
import { chooseRule, DEFAULT_RULE, step, type Incident, type Rule, type Stability } from './situation';
import { m } from './paraglide/messages.js';

/** A rule's name for people (the built-in ones translated). */
export const ruleName = (r: Rule | undefined) =>
	r?.id === 'incident' ? m.situation_incident() : !r || r.id === 'default' ? m.situation_default() : r.label;

export const situation = $state({
	actives: null as string[] | null,
	incident: null as Incident | null,
	/** The rule shown; undefined before the first situation. */
	shown: undefined as Rule | undefined,
	/** « Ignorer le contexte » until then (ms since the epoch), 0: not ignoring. */
	ignoreUntil: 0,
	/** Said by a polite status at each switch (never at start). */
	announce: '',
	/** Names of the contexts people choose (auth's config), by id. */
	labels: {} as Record<string, string>
});

let stability: Stability = { activity: 0 };
let timer: ReturnType<typeof setTimeout> | undefined;

const rules = (): Rule[] => rulesOf(startPage());

/** Applies the situation's rule as far as stability allows, and plans the next look. */
function run(force = false) {
	clearTimeout(timer);
	const now = Date.now();
	if (situation.ignoreUntil && now >= situation.ignoreUntil) situation.ignoreUntil = 0; // « Ignorer » ran out
	const ignoring = situation.ignoreUntil > 0;
	const wanted = chooseRule(rules(), { actives: situation.actives, incident: situation.incident }, ignoring);
	const first = stability.shown === undefined;
	// A person's own choice (« Ignorer », « Reprendre ») applies at once.
	const r = force ? { state: { ...stability, shown: wanted, waiting: undefined }, changed: stability.shown?.id !== wanted.id, wake: undefined } : step(stability, wanted, now);
	stability = r.state;
	situation.shown = r.state.shown;
	if (r.changed && !first) {
		situation.announce = m.situation_switched({ rule: ruleName(r.state.shown) });
		fade();
	}
	const next = [r.wake, ignoring ? situation.ignoreUntil : undefined].filter((t): t is number => t !== undefined);
	if (next.length) timer = setTimeout(() => run(), Math.max(0, Math.min(...next) - now) + 50);
}

/** The visible transition of a switch; none when motion is not welcome. */
function fade() {
	const calm = matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.motion === 'none';
	if (!calm) document.querySelector('main')?.animate([{ opacity: 1 }, { opacity: 0.15 }, { opacity: 1 }], { duration: 600 });
}

client.onSituation = (s) => {
	situation.actives = s.actives;
	situation.incident = s.incident;
	if (!Object.keys(situation.labels).length) {
		client.contexts().then(
			(list) => (situation.labels = Object.fromEntries(list.map((c) => [c.id, c.label]))),
			() => {}
		);
	}
	run();
};

// The home page's rules changed (a writer saved them): look again, once a situation is known.
$effect.root(() => {
	$effect(() => {
		JSON.stringify(rules());
		untrack(() => situation.shown && run());
	});
});

// The screen is at rest after a while without a touch, a click or a key.
if (typeof window !== 'undefined') {
	for (const type of ['pointerdown', 'keydown', 'wheel'] as const) {
		window.addEventListener(type, () => (stability.activity = Date.now()), { capture: true, passive: true });
	}
}

/** « Ignorer le contexte pendant x minutes »: the default rule on this terminal until then. */
export function ignoreFor(minutes: number) {
	situation.ignoreUntil = Date.now() + minutes * 60_000;
	run(true);
}

/** « Reprendre les contextes ». */
export function resume() {
	situation.ignoreUntil = 0;
	run(true);
}

/**
 * The rule a page shows: the home page follows the terminal's stable choice (above); another
 * page with rules, the situation's rule at once (it is opened on purpose).
 */
export function ruleOf(page: Page): string {
	if (page.id === startPage()?.id) return situation.shown?.id ?? 'default';
	const ignoring = situation.ignoreUntil > Date.now();
	return chooseRule(rulesOf(page), { actives: situation.actives, incident: situation.incident }, ignoring).id;
}

/** Name of a context for people: its label when people choose it, else its id. */
export const contextName = (id: string) => situation.labels[id] ?? id;

export { DEFAULT_RULE };
