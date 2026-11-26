import { expect, test } from 'vitest';
import { chooseRule, DEFAULT_RULE, HOLD, REST, step, type Rule, type Situation, type Stability } from './situation';

const rules: Rule[] = [
	{ id: 'away-night', label: 'Absence + Nuit', when: ['away', 'night'] },
	{ id: 'away', label: 'Absence', when: ['away'] },
	{ id: 'evening', label: 'Soirée', when: ['evening'] },
	DEFAULT_RULE
];
const at = (actives: string[] | null, incident = false): Situation => ({
	actives,
	incident: incident ? { notice: '3', title: 'Intrusion', at: '2026-11-26T22:14:00+01:00' } : null
});

test('chooseRule: incident first, then « Ignorer », then the first rule all active, else the default', () => {
	expect(chooseRule(rules, at(['away', 'night', 'evening']), false).id).toBe('away-night'); // a combination wins
	expect(chooseRule(rules, at(['night', 'evening']), false).id).toBe('evening');
	expect(chooseRule(rules, at(['weekday']), false).id).toBe('default');
	expect(chooseRule(rules, at(null), false).id).toBe('default'); // unreadable
	expect(chooseRule([], at(['away']), false).id).toBe('default'); // today's pages: no rules
	expect(chooseRule(rules, at(['away']), true).id).toBe('default'); // « Ignorer le contexte »
	expect(chooseRule(rules, at(['away'], true), true).id).toBe('incident'); // never set aside
});

test('step: at once at start and for an incident; else 2 min held, then the screen at rest', () => {
	const evening = rules[2];
	const away = rules[1];
	let s: Stability = { activity: 0 };
	let r = step(s, evening, 10_000);
	expect([r.state.shown?.id, r.changed]).toEqual(['evening', true]); // start: at once

	s = r.state;
	r = step(s, away, 20_000); // the situation changes
	expect([r.state.shown?.id, r.changed, r.wake]).toEqual(['evening', false, 20_000 + HOLD]);
	r = step(r.state, evening, 30_000); // gone within the 2 min: never shown
	expect([r.state.shown?.id, r.state.waiting]).toEqual(['evening', undefined]);

	s = step(r.state, away, 40_000).state;
	s = { ...s, activity: 40_000 + HOLD - 1_000 }; // touched just before the 2 min
	r = step(s, away, 40_000 + HOLD);
	expect([r.state.shown?.id, r.wake]).toEqual(['evening', 40_000 + HOLD - 1_000 + REST]); // waits for rest
	r = step(r.state, away, 40_000 + HOLD - 1_000 + REST);
	expect([r.state.shown?.id, r.changed]).toEqual(['away', true]);

	const incident = { id: 'incident', label: 'Incident', when: [] };
	s = { ...r.state, activity: 1e9 }; // touched right now
	r = step(s, incident, 1e9);
	expect(r.state.shown?.id).toBe('incident'); // at once, even touched
	r = step(r.state, away, 1e9 + 1_000);
	expect([r.state.shown?.id, r.wake]).toEqual(['incident', 1e9 + REST]); // leaving it: rest only, no hold
	r = step(r.state, away, 1e9 + REST);
	expect(r.state.shown?.id).toBe('away');
});
