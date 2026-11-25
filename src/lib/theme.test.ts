import { expect, test, vi } from 'vitest';
vi.mock('@tauri-apps/api/core', () => ({ convertFileSrc: (p: string, s: string) => `${s}://localhost/${p}`, invoke: vi.fn() }));
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn() }));
import type { Page, Service } from './client/eria';
import { accepts, elementSettings, groupLinks, layoutsOf, pagePlan, pageTag, themeElement, widgetsFor, withDefaults, type ThemeManifest } from './theme';

const manifest: ThemeManifest = {
	id: 'hex',
	name: 'Hex',
	pages: [
		{ tag: 'hex-wall', terminals: ['wall-tablet'] },
		{ tag: 'hex-phone', terminals: ['phone'] }
	],
	widgets: [
		{ tag: 'hex-light', accepts: [{ service: 'LightDimmer' }] },
		{ tag: 'hex-number', accepts: [{ property: 'number' }] },
		{ tag: 'hex-nav', accepts: [{ app: 'navigation' }] },
		{ tag: 'hex-nav-group', accepts: [{ app: 'navigation-group' }] }
	],
	options: { theme: {}, page: {}, element: { color: { default: 'teal' }, glow: {} } }
};

test('closest page version, the larger on a tie', () => {
	expect(pageTag(manifest, 'wall-tablet')).toBe('hex-wall');
	expect(pageTag(manifest, 'watch')).toBe('hex-phone');
	expect(pageTag(manifest, 'tablet')).toBe('hex-wall'); // phone and wall-tablet both 1 away
	expect(pageTag(manifest, 'tv')).toBe('hex-wall');
	expect(pageTag({ id: 'x', name: 'x', pages: [{ tag: 'x-any' }] }, 'desktop')).toBe('x-any');
});

test('versions of the page layout only', () => {
	const hive: ThemeManifest = {
		id: 'hex',
		name: 'Hex',
		pages: [
			{ tag: 'hex-main', layout: 'main', terminals: ['phone'] },
			{ tag: 'hex-main-wall', layout: 'main', terminals: ['wall-tablet'] },
			{ tag: 'hex-list', terminals: ['wall-tablet'] }
		]
	};
	expect(layoutsOf(hive)).toEqual(['main', 'hex-list']);
	expect(pageTag(hive, 'wall-tablet', 'main')).toBe('hex-main-wall');
	expect(pageTag(hive, 'phone', 'hex-list')).toBe('hex-list');
	expect(pageTag(hive, 'phone', 'gone')).toBe('hex-main'); // unknown layout: any version
});

const lamp: Service = { id: 'urn:l#LightDimmer', thing: 'urn:l', capability: 'LightDimmer', label: 'Salon', online: false, properties: {}, actions: {} };
const meter: Service = {
	id: 'urn:m#generic',
	thing: 'urn:m',
	capability: 'generic',
	label: 'Compteur',
	online: true,
	properties: { liters: { type: 'number', readOnly: true, observable: true } },
	actions: {},
	events: { ring: {} }
};

test('accepts matches by capability, property type, action or app name', () => {
	expect(accepts({ service: 'LightDimmer' }, { id: 'a', type: 'service', thing: 'urn:l', capability: 'LightDimmer' }, lamp)).toBe(true);
	expect(accepts({ service: 'LightBasic' }, { id: 'a', type: 'service', thing: 'urn:l', capability: 'LightDimmer' }, lamp)).toBe(false);
	expect(accepts({ property: 'number' }, { id: 'b', type: 'property', thing: 'urn:m', name: 'liters' }, meter)).toBe(true);
	expect(accepts({ property: '*' }, { id: 'b', type: 'property', thing: 'urn:m', name: 'liters' }, meter)).toBe(true);
	expect(accepts({ app: 'navigation' }, { id: 'c', type: 'app', name: 'navigation' }, undefined)).toBe(true);
	expect(accepts({ service: '*' }, { id: 'c', type: 'app', name: 'navigation' }, undefined)).toBe(false);
	const heating = { ...meter, properties: { mode: { type: 'string', enum: ['eco', 'confort'], readOnly: false, observable: true }, liters: meter.properties.liters } };
	expect(accepts({ choice: true }, { id: 'd', type: 'property', thing: 'urn:m', name: 'mode' }, heating)).toBe(true);
	expect(accepts({ choice: true }, { id: 'd', type: 'property', thing: 'urn:m', name: 'liters' }, heating)).toBe(false);
});

test("elements get the theme's widget, its options with defaults, or why not", () => {
	const light = themeElement(manifest, { id: 'a', type: 'service', thing: 'urn:l', capability: 'LightDimmer', options: { hex: { glow: true } } }, [lamp, meter]);
	expect(light).toMatchObject({ status: 'offline', name: 'Salon', options: { color: 'teal', glow: true }, spec: { tag: 'hex-light' } });
	expect(themeElement(manifest, { id: 'b', type: 'service', thing: 'urn:gone', capability: 'LightDimmer' }, [lamp])).toMatchObject({
		status: 'missing',
		reason: 'missing'
	});
	expect(themeElement(manifest, { id: 'c', type: 'event', thing: 'urn:m', name: 'ring' }, [meter]).reason).toBe('unsupported');
	expect(withDefaults(manifest, 'page', undefined)).toEqual({});
});

test('a group of links gets its pages in order, without the deleted ones', () => {
	const pages = [
		{ id: 'p1', title: 'Cuisine' },
		{ id: 'p2', title: 'Chambre 1' }
	];
	const group = { id: 'g', type: 'app' as const, name: 'navigation-group', label: 'Pièces', options: { hex: { pages: ['p2', 'gone', 'p1'] } } };
	expect(groupLinks(manifest, group, pages)).toEqual([
		{ page: 'p2', title: 'Chambre 1' },
		{ page: 'p1', title: 'Cuisine' }
	]);
	expect(groupLinks(manifest, { ...group, options: {} }, pages)).toEqual([]);
	expect(themeElement(manifest, group, [], pages)).toMatchObject({ name: 'Pièces', spec: { tag: 'hex-nav-group', props: { links: [{ page: 'p2' }, { page: 'p1' }] } } });
});

test("a choice's edited icon reaches the theme's widget", () => {
	const contexts: Service = {
		id: 'urn:c#generic',
		thing: 'urn:c',
		capability: 'generic',
		label: 'Contextes',
		online: true,
		properties: { chosen: { type: 'array', items: { type: 'string', oneOf: [{ const: 'away', title: 'Absents' }, { const: 'party', title: 'Soirée' }] }, readOnly: false, observable: true } },
		actions: {}
	};
	const withChoice: ThemeManifest = { ...manifest, widgets: [...(manifest.widgets ?? []), { tag: 'hex-choice', accepts: [{ choice: true }] }] };
	const e = themeElement(withChoice, { id: 'c', type: 'property', thing: 'urn:c', name: 'chosen', options: { hex: { choices: [{ value: 'away' }, { value: 'party', icon: 'party-popper' }] } } }, [contexts]);
	expect(e.spec?.props.choices).toEqual([
		{ value: 'away', label: 'Absents' },
		{ value: 'party', label: 'Soirée', icon: 'party-popper' }
	]);
});

test('settings offered: the options a widget or the page type lists, with a label, in the theme order', () => {
	const m: ThemeManifest = {
		id: 'hex',
		name: 'Hex',
		pages: [{ tag: 'hex-room', options: ['zone'] }, { tag: 'hex-nest' }],
		widgets: [{ tag: 'hex-light', accepts: [], options: ['icon', 'category', 'unknown'] }],
		options: {
			theme: {},
			page: {},
			element: {
				cell: { default: null },
				zone: { label: { fr: 'Place' } },
				category: { label: { fr: 'Couleur' } },
				icon: { label: { fr: 'Icône' }, kind: 'icon' }
			}
		}
	};
	expect(elementSettings(m, 'hex-light', 'hex-nest').map(([k]) => k)).toEqual(['category', 'icon']);
	expect(elementSettings(m, 'hex-light', 'hex-room').map(([k]) => k)).toEqual(['zone', 'category', 'icon']);
	expect(elementSettings(m, undefined, 'hex-room').map(([k]) => k)).toEqual(['zone']);
});

test('the plan of the pages follows their navigation elements and groups of links', () => {
	const page = (id: string, elements: Page['elements']): Page => ({ id, title: id, theme: 'hex', aspect: 'nuit', layout: 'nid', version: 1, elements, options: {} });
	const plan = pagePlan(
		[
			page('home', [
				{ id: 'a', type: 'app', name: 'navigation', options: { hex: { page: 'salon' } } },
				{ id: 'b', type: 'app', name: 'navigation-group', options: { hex: { pages: ['etage', 7] } } },
				{ id: 'c', type: 'app', name: 'navigation', options: { other: { page: 'x' } } }
			]),
			page('salon', [])
		],
		'home'
	);
	expect(plan.map((p) => [p.id, p.start, p.links])).toEqual([
		['home', true, ['salon', 'etage']],
		['salon', false, []]
	]);
});

test('widgets for an element: every one that accepts it, greyed out of the slot format', () => {
	const m: ThemeManifest = {
		id: 'hex',
		name: 'Hex',
		widgets: [
			{ tag: 'hex-switch', accepts: [{ property: 'boolean' }], formats: ['hex'], name: { fr: 'Interrupteur', en: 'Switch' } },
			{ tag: 'hex-row', accepts: [{ property: 'boolean' }], formats: ['rect'] },
			{ tag: 'hex-any', accepts: [{ property: '*' }] },
			{ tag: 'hex-light', accepts: [{ service: 'LightBasic' }] }
		]
	};
	const s = { id: 's', thing: 't', capability: 'generic', label: '', online: true, properties: { on: { type: 'boolean' } }, actions: {} } as unknown as Service;
	const got = widgetsFor(m, { id: '', type: 'property', thing: 't', name: 'on' }, s, 'hex', 'en');
	expect(got.map((w) => [w.tag, w.name, w.available])).toEqual([
		['hex-switch', 'Switch', true],
		['hex-row', 'hex-row', false],
		['hex-any', 'hex-any', true]
	]);
	// `writable`: a read-only property is not offered a setting.
	expect(accepts({ property: 'boolean', writable: true }, { id: '', type: 'property', thing: 't', name: 'on' }, s)).toBe(true);
	expect(accepts({ property: 'boolean', writable: true }, { id: '', type: 'property', thing: 't', name: 'on' }, { ...s, properties: { on: { type: 'boolean', readOnly: true } } } as unknown as Service)).toBe(false);
	// No format (a page type without one): all of them.
	expect(widgetsFor(m, { id: '', type: 'property', thing: 't', name: 'on' }, s, undefined, 'fr').every((w) => w.available)).toBe(true);
});
