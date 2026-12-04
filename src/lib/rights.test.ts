import { expect, it } from 'vitest';
import { rightsTodo } from './rights.ts';
import type { AppRecord, ThingRights } from './client/eria.ts';

const thing = (more: Partial<ThingRights> = {}) =>
	({ id: 't', title: 't', app: 'a', types: [], seenTypes: [], functions: ['property/on/read'], zones: [], adopted: true, seen: 0, rules: { 'property/on/read': { l: [9, 9, 1] } }, defaults: {}, effective: {}, ...more }) as ThingRights;
const apps = [{ id: 'a', kid: 'k' }, { id: 'gone', kid: '' }] as AppRecord[];

it('names what an object asks, the most blocking first', () => {
	expect(rightsTodo(undefined, apps).kind).toBe('unknown');
	expect(rightsTodo(thing({ adopted: false, app: '' }), apps).kind).toBe('new');
	expect(rightsTodo(thing({ app: '' }), apps).kind).toBe('unsigned');
	expect(rightsTodo(thing({ app: 'gone' }), apps).kind).toBe('cut');
	expect(rightsTodo(thing({ seenTypes: ['Lamp'] }), apps).kind).toBe('models');
	expect(rightsTodo(thing({ rules: {}, defaults: { 'property/on/read': { l: [0, 0, 0] } } }), apps)).toEqual({ kind: 'open', n: 1 });
	expect(rightsTodo(thing({ rules: {}, defaults: { 'property/on/read': { l: [9, 1, 0] } } }), apps).kind).toBe('ok');
	expect(rightsTodo(thing(), apps).kind).toBe('ok');
});
