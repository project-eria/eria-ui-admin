import { describe, expect, it } from 'vitest';
import type { ThingRights } from './client/eria.ts';
import { covered, coversConfirmable, parseGrant, splitKey } from './grants.ts';

const garage = {
	id: 'urn:eria:garage:1', title: 'Garage', app: '', types: [], seenTypes: [], zones: ['garage'], adopted: true, seen: 0, rules: {}, effective: null,
	functions: ['action/open/invoke', 'property/light/write', 'property/open/read'],
	defaults: { 'action/open/invoke': { l: [1, 1, 1], c: 'remote' }, 'property/light/write': { l: [9, 8, 0], c: 'never' }, 'property/open/read': { l: [9, 1, 1] } }
} satisfies ThingRights;

describe('grants', () => {
	it('splits a function whose name holds a "/"', () => {
		expect(splitKey('property/today/sunrise/read')).toEqual({ kind: 'property', name: 'today/sunrise', op: 'read' });
		expect(splitKey('action/open/invoke')).toEqual({ kind: 'action', name: 'open', op: 'invoke' });
	});
	it('parses the closed grammar, ids with ":" included', () => {
		expect(parseGrant('thing:urn:eria:garage:1:invoke')).toEqual({ scope: 'thing', selector: 'urn:eria:garage:1', op: 'invoke' });
		expect(parseGrant('room:garage:*')).toEqual({ scope: 'room', selector: 'garage', op: '*' });
		for (const bad of ['garage:read', 'house:x:read', 'room::read', 'thing:x:delete']) expect(parseGrant(bad)).toBeNull();
	});
	it('never covers a confirmable command but by an exact Thing grant', () => {
		expect(covered('room:garage:*', [garage])[0]).toMatchObject({ keys: ['property/light/write', 'property/open/read'], confirmable: ['action/open/invoke'] });
		expect(covered('thing:urn:eria:garage:1:*', [garage])[0].keys).not.toContain('action/open/invoke');
		expect(covered('thing:urn:eria:garage:1:invoke', [garage])[0].keys).toEqual(['action/open/invoke']);
		expect(coversConfirmable('thing:urn:eria:garage:1:invoke', [garage])).toBe(true);
		expect(coversConfirmable('room:garage:invoke', [garage])).toBe(false);
		expect(covered('room:salon:*', [garage])).toEqual([]);
	});
});
