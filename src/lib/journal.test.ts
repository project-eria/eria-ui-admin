import { describe as suite, expect, it } from 'vitest';
import type { JournalLine } from './client/eria.ts';
import { describe, describeEvent, sentence, kindOf, sessionOf, sortOf, why, type Names } from './journal.ts';

const names: Names = {
	people: { 'profil:3': 'Léo' },
	terminals: { t3: 'Écran chambre de Léo' },
	apps: { a4: 'eria-a37e7c' },
	things: { 'urn:eria:garage:1': 'Porte du garage' }
};
const line = (l: Partial<JournalLine>): JournalLine => ({ id: 1, at: 0, source: 'auth', type: 'auth.start', result: 'ok', keep: 30, ...l });

suite('journal', () => {
	it('says a Thing refusal by names, never the technical terms', () => {
		const d = describe(line({ source: 'app:a4', type: 'guard.denied', subject: 'profil:3', object: 'urn:eria:garage:1', result: 'denied', reason: 'step 7', detail: 'action open', jti: 's7.2' }), names);
		expect(d).toMatchObject({ who: 'Léo', where: '', on: 'Porte du garage', by: 'eria-a37e7c', refused: true, verb: true });
		expect(d.what).toContain('open');
		// One sentence: the person, the function, the Thing.
		expect(sentence(d)).toMatch(/^Léo .*open.* Porte du garage$/);
		// A line auth notes without its actor stands alone.
		expect(sentence(describe(line({ type: 'profile.create' }), names))).not.toContain('·');
		expect(d.why).not.toContain('step');
	});
	it('names a session by its screen, an unknown refusal by « Inconnu »', () => {
		expect(describe(line({ type: 'session.open', subject: 'profil:3', object: 'term:t3' }), names).where).toBe('Écran chambre de Léo');
		const d = describe(line({ source: 'eria-ui-server-exterieur', type: 'relay.refused', result: 'denied', reason: 'token' }), names);
		expect(d.who).not.toBe('');
		expect(d.refused).toBe(true);
	});
	it('marks a command from outside, and keeps the year class', () => {
		const d = describe(line({ source: 'app:a4', type: 'guard.confirmable', subject: 'profil:3', object: 'urn:eria:garage:1', detail: 'action open outside grant:thing:urn:eria:garage:1:invoke', keep: 365 }), names);
		expect(d.where).not.toBe('');
		expect(d.keep).not.toBe(describe(line({}), names).keep);
	});
	it('finds the session of a line from its jti or its detail', () => {
		expect(sessionOf(line({ jti: 's7.12' }))).toBe('s7');
		expect(sessionOf(line({ detail: 'session s7 zone cuisine' }))).toBe('s7');
		expect(sessionOf(line({ jti: 'svc-token' }))).toBe('');
	});
	it('sorts the lines for the filters', () => {
		expect(sortOf('guard.denied')).toBe('commands');
		expect(sortOf('guard.mode')).toBe('devices');
		expect(sortOf('session.open')).toBe('sessions');
		expect(sortOf('grant.add')).toBe('admin');
		expect(why('unheard-of')).toBe('unheard-of');
	});
	it('says a coordinator event in words, and ranges every line under a filter', () => {
		const e = describeEvent('appInstalled', 'gateway-knx@rdc');
		expect(e).toMatchObject({ who: 'gateway-knx', failed: false });
		expect(e.what).toContain('rdc');
		expect(describeEvent('nodeDown', 'etage').failed).toBe(true);
		expect(describeEvent('updatesDone', '').who).not.toBe('');
		expect(kindOf('guard.denied')).toBe('people');
		expect(kindOf('guard.mode')).toBe('software');
		expect(kindOf('grant.add')).toBe('admin');
	});
});
