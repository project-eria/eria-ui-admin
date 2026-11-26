// Which content of the home page to show (CONTEXT-PAGES-DESIGN §3.2): the
// situation eria-ui-server pushes (active contexts, incident), the page's
// rules, and the terminal's own stability (hold, rest). Pure: no timer, no DOM;
// situation.svelte.ts runs it.

/** An incident of the house: the most recent unresolved alert. */
export interface Incident {
	notice: string;
	title: string;
	body?: string;
	at: string;
}

/** What eria-ui-server tells; `actives` null: contexts unreadable (or not read yet). */
export interface Situation {
	actives: string[] | null;
	incident: Incident | null;
}

/** A rule of a home page (`options.rules`): matches when all its contexts are active. */
export interface Rule {
	id: string;
	label: string;
	when: string[];
	/** Shown as a sleep screen instead of the page (the fixed terminals in Absence), with this sentence. */
	sleep?: boolean;
	sleepText?: string;
}

export const DEFAULT_RULE: Rule = { id: 'default', label: 'Par défaut', when: [] };
export const INCIDENT_RULE: Rule = { id: 'incident', label: 'Incident', when: [] };

/** A new rule must hold this long before it is shown (an incident: at once). */
export const HOLD = 2 * 60_000;
/** The screen is at rest after this long without a touch, a click or a key. */
export const REST = 4_000;

/**
 * The rule of the situation, before stability: the incident; else the default while « Ignorer »
 * runs; else the first rule whose contexts are all active; else the default.
 */
export function chooseRule(rules: Rule[], situation: Situation, ignoring: boolean): Rule {
	if (situation.incident) return INCIDENT_RULE;
	if (ignoring) return DEFAULT_RULE;
	const actives = new Set(situation.actives ?? []);
	return rules.find((r) => r.when.length > 0 && r.when.every((c) => actives.has(c))) ?? DEFAULT_RULE;
}

/** The terminal's state: what is shown, what waits to be, and since when. */
export interface Stability {
	shown?: Rule;
	/** The rule waiting to be shown, and since when it is the situation's. */
	waiting?: { rule: Rule; since: number };
	/** Last touch, click or key. */
	activity: number;
}

/**
 * The next state, at `now`, for the situation's rule `wanted`. Applied at once: the first one
 * (nothing on screen yet) and an incident. Else a new rule waits HOLD, then the screen at rest;
 * leaving an incident waits only for the rest. `wake`: when to call it again (none: stable).
 */
export function step(state: Stability, wanted: Rule, now: number): { state: Stability; changed: boolean; wake?: number } {
	const rested = now - state.activity >= REST;
	if (!state.shown || (wanted.id === 'incident' && state.shown.id !== 'incident')) {
		return { state: { ...state, shown: wanted, waiting: undefined }, changed: state.shown?.id !== wanted.id };
	}
	if (wanted.id === state.shown.id) {
		const same = wanted === state.shown || JSON.stringify(wanted) === JSON.stringify(state.shown);
		return { state: { ...state, shown: wanted, waiting: undefined }, changed: !same };
	}
	const waiting = state.waiting?.rule.id === wanted.id ? state.waiting : { rule: wanted, since: now };
	const held = state.shown.id === 'incident' || now - waiting.since >= HOLD;
	if (held && rested) return { state: { ...state, shown: wanted, waiting: undefined }, changed: true };
	const wake = held ? state.activity + REST : Math.max(waiting.since + HOLD, state.activity + REST);
	return { state: { ...state, waiting }, changed: false, wake };
}
