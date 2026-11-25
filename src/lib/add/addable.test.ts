import { expect, test } from 'vitest';
import type { Element, Service } from '../client/eria';
import { addable, groups, highlight, inGroup, isActive, match, readable, stateText, type WidgetsOf } from './addable';

const ro = (type: string, extra = {}) => ({ type, readOnly: true, observable: true, ...extra });
const svc = (id: string, label: string, capability: string, properties: Service['properties'] = {}, actions: Service['actions'] = {}): Service => ({
	id,
	thing: `urn:${id}`,
	capability,
	label,
	online: true,
	properties,
	actions
});
const lamp = { ...svc('lamp', 'Lustre Séjour', 'LightDimmer', { on: ro('boolean'), brightness: ro('integer', { unit: '%' }) }, { toggle: {}, fade: { input: {} } }), rooms: ['Séjour'] };
const shutter = svc('vol', 'Volet Bureau', 'ShutterPosition', { position: ro('integer', { unit: '%' }) }, { open: {}, setPosition: { title: 'Régler' } });
const pump = svc('pump', 'Pompe', 'generic', { flowRate: ro('number', { unit: 'l/h' }) });
const nothing = svc('x', 'Rien', 'generic');

// One widget per element, like Base: none for a generic service as a whole, nor for events.
const widget = { tag: 'w', name: 'W', available: true };
const baseLike: WidgetsOf = (e) => (e.type === 'event' || (e.type === 'service' && e.capability === 'generic') ? [] : [widget]);

test('one entry per device, by family then name, with its widgets and its functions', () => {
	const onPage: Element[] = [{ id: 'a', type: 'service', thing: 'urn:vol', capability: 'ShutterPosition' }];
	const { devices, hidden } = addable([shutter, pump, nothing, lamp], baseLike, onPage, (c) => c);
	expect(devices.map((d) => d.name)).toEqual(['Lustre Séjour', 'Volet Bureau', 'Pompe']);
	expect(devices.map((d) => d.family)).toEqual(['light', 'open', 'other']);
	expect(hidden).toBe(1); // « Rien »: no widget for it nor its functions
	expect(devices[1].onPage).toBe(true);
	expect(devices[0].element?.type).toBe('service');
	// A device without type: no device widget, only its functions.
	expect(devices[2].widgets).toEqual([]);
	expect(devices[2].element).toBeUndefined();
	expect(devices[2].functions.map((f) => f.id)).toEqual(['p:flowRate']);
});

test('groups by family or by room, devices without room last', () => {
	const { devices } = addable([shutter, pump, lamp], baseLike, [], (c) => c);
	expect(groups(devices, 'family').map((f) => [f.id, f.count])).toEqual([['light', 1], ['open', 1], ['other', 1]]);
	const rooms = groups(devices, 'room');
	expect(rooms.map((r) => r.count)).toEqual([1, 2]);
	expect(rooms[0].id).toBe('Séjour');
	expect(inGroup(devices[0], 'room', 'Séjour')).toBe(true);
	expect(inGroup(devices[1], 'room', 'Séjour')).toBe(false);
});

test('readable names: title, known identifier, else split with the original', () => {
	expect(readable('setPosition', 'Régler').name).toBe('Régler');
	expect(readable('toggle').original).toBeUndefined();
	expect(readable('flowRate')).toEqual({ name: 'Flow rate', original: 'flowRate' });
});

test('state of the moment in words', () => {
	expect(stateText(lamp, { on: true, brightness: 60 })).toMatch(/60 %/);
	expect(stateText(lamp, { on: false })).not.toMatch(/%/);
	expect(stateText(shutter, { position: 40 })).toMatch(/40 %/);
	expect(stateText({ ...lamp, online: false }, {})).not.toBe('');
});

test('search: name, family, room or a function, without accents', () => {
	const { devices } = addable([lamp, shutter], () => [widget], [], (c) => c);
	expect(match(devices[0], 'sejour').device).toBe(true);
	expect(match({ ...devices[1], rooms: ['Bureau'] }, 'bureau').device).toBe(true);
	expect(match(devices[1], 'régler')).toEqual({ device: true, fn: 'a:setPosition' });
	expect(match(devices[0], 'volet').device).toBe(false);
	expect(highlight('Lustre Séjour', 'sejour')).toEqual(['Lustre ', 'Séjour', '']);
});

test('active: a light on, a shutter or a door open', () => {
	const s = (capability: string, online = true) => ({ capability, online }) as Service;
	expect(isActive(s('LightDimmer'), { on: true })).toBe(true);
	expect(isActive(s('LightDimmer', false), { on: true })).toBe(false);
	expect(isActive(s('ShutterPosition'), { position: 0 })).toBe(false);
	expect(isActive(s('ShutterPosition'), { position: 40 })).toBe(true);
	expect(isActive(s('GarageDoor'), { closed: false })).toBe(true);
});
