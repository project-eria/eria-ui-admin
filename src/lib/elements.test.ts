import { expect, test } from 'vitest';
import type { Element, Service } from './client/eria';
import { baseOf, denied, elementName, serviceOf, sizeOf, withBase } from './elements';

const service = (thing: string, capability: string, extra: Partial<Service> = {}): Service => ({
	id: `${thing}#${capability}`,
	thing,
	capability,
	label: thing.split(':').at(-1)!,
	online: true,
	properties: {},
	actions: {},
	...extra
});
const lamp = service('urn:lamp', 'LightDimmer');
const meter = service('urn:meter', 'generic', { properties: { liters: { readOnly: true, observable: true } }, actions: { reset: {} } });
const services = [lamp, meter];

test('an element finds its service by Thing and capability, property or action', () => {
	expect(serviceOf({ id: 'a', type: 'service', thing: 'urn:lamp', capability: 'LightDimmer' }, services)).toBe(lamp);
	expect(serviceOf({ id: 'b', type: 'property', thing: 'urn:meter', name: 'liters' }, services)).toBe(meter);
	expect(serviceOf({ id: 'c', type: 'action', thing: 'urn:meter', name: 'reset' }, services)).toBe(meter);
	expect(serviceOf({ id: 'd', type: 'service', thing: 'urn:gone', capability: 'LightBasic' }, services)).toBeUndefined();
	expect(serviceOf({ id: 'e', type: 'app', name: 'navigation' }, services)).toBeUndefined();
});

test("Base's settings live under options.base; others' are kept", () => {
	const e: Element = { id: 'a', type: 'service', thing: 'urn:lamp', capability: 'LightDimmer', options: { hex: { color: '#00b3b3' } } };
	expect(sizeOf(e)).toEqual([2, 1]); // default
	const sized = withBase(e, { size: [4, 2], variant: 'full' });
	expect(sizeOf(sized)).toEqual([4, 2]);
	expect(baseOf(sized).variant).toBe('full');
	expect(sized.options?.hex).toEqual({ color: '#00b3b3' });
});

test('names: own label, else the service, else the target', () => {
	expect(elementName({ id: 'a', type: 'service', thing: 'urn:lamp', capability: 'LightDimmer', label: 'Plafonnier' }, services)).toBe('Plafonnier');
	expect(elementName({ id: 'b', type: 'property', thing: 'urn:meter', name: 'liters' }, services)).toBe('meter – Liters');
	const titled = service('urn:bell', 'generic', { properties: { volume: { title: 'Volume', readOnly: false, observable: true } }, actions: {} });
	expect(elementName({ id: 'd', type: 'property', thing: 'urn:bell', name: 'volume' }, [titled])).toBe('bell – Volume'); // title over id
	expect(elementName({ id: 'c', type: 'service', thing: 'urn:gone', capability: 'LightBasic' }, services)).toBe('urn:gone');
});

test('denied: no right at all on the Thing hides the element; any right, or rights unknown, shows it', () => {
	const none = { read: [], write: [], invoke: [] };
	const gate = (can: Service['can']) => [service('urn:gate', 'GarageDoor', { can })];
	const e: Element = { id: 'g', type: 'service', thing: 'urn:gate', capability: 'GarageDoor' };
	expect(denied(e, gate(none))).toBe(true);
	expect(denied(e, gate({ ...none, invoke: ['open'] }))).toBe(false); // action without reading
	expect(denied(e, gate({ ...none, read: ['open'] }))).toBe(false); // read only: padlock
	expect(denied(e, gate(undefined))).toBe(false); // an older server
});
