import { expect, test } from 'vitest';
import type { Element, Service } from '../client/eria';
import { addable, families, highlight, isActive, match, readable, stateText } from './addable';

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
const lamp = svc('lamp', 'Lustre Séjour', 'LightDimmer', { on: ro('boolean'), brightness: ro('integer', { unit: '%' }) }, { toggle: {}, fade: { input: {} } });
const shutter = svc('vol', 'Volet Bureau', 'ShutterPosition', { position: ro('integer', { unit: '%' }) }, { open: {}, setPosition: { title: 'Régler' } });
const pump = svc('pump', 'Pompe', 'generic', { flowRate: ro('number', { unit: 'l/h' }) });
const nothing = svc('x', 'Rien', 'generic');

test('one entry per device, by family then name, with what the theme can draw', () => {
	// Like Base: no widget for a generic service as a whole, nor for events here.
	const drawable = (e: Element) => e.type !== 'event' && !(e.type === 'service' && e.capability === 'generic');
	const onPage: Element[] = [{ id: 'a', type: 'service', thing: 'urn:vol', capability: 'ShutterPosition' }];
	const { devices, hidden } = addable([shutter, pump, nothing, lamp], drawable, onPage, (c) => c);
	expect(devices.map((d) => d.name)).toEqual(['Lustre Séjour', 'Volet Bureau', 'Pompe']);
	expect(devices.map((d) => d.family)).toEqual(['light', 'open', 'other']);
	expect(hidden).toBe(1); // « Rien » has no function the page can draw
	expect(devices[1].onPage).toBe(true);
	expect(devices[0].functions[0].id).toBe('whole');
	expect(families(devices).map((f) => [f.id, f.count])).toEqual([['light', 1], ['open', 1], ['other', 1]]);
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

test('search: name, family or a function, without accents', () => {
	const { devices } = addable([lamp, shutter], () => true, [], (c) => c);
	expect(match(devices[0], 'sejour').device).toBe(true);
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
