// What the « Ajouter un élément » window offers (PLAN lot 23): one entry per
// device, by family or room, with the widgets of the page's theme for the
// whole device and for each of its functions,
// readable names and the device's state of the moment. Pure: no DOM, so the
// Base window and a theme's own panel (Hex) show the same list.
import type { Element, Property, Service } from '../client/eria';
import { formatValue } from '../../widgets/format';
import { m } from '../paraglide/messages.js';

export type FamilyId = 'light' | 'open' | 'sensor' | 'energy' | 'weather' | 'pages' | 'other';

/** Family of a capability. ponytail: a table in the app (lot 23 left "how to
 * list the families" open); declare it elsewhere (TD, theme) when a device
 * lands in the wrong family. */
const familyOfCapability: Record<string, FamilyId> = {
	LightBasic: 'light',
	LightDimmer: 'light',
	ShutterBasic: 'open',
	ShutterPosition: 'open',
	GarageDoor: 'open',
	TemperatureSensor: 'sensor',
	HygrometerSensor: 'sensor',
	Trigger: 'sensor',
	PHSensor: 'sensor',
	ORPSensor: 'sensor',
	VoltageSensor: 'energy',
	WaterMeter: 'energy',
	BarometerSensor: 'weather',
	WindgaugeSensor: 'weather',
	UVSensor: 'weather'
};

export const FAMILIES: FamilyId[] = ['light', 'open', 'sensor', 'energy', 'weather', 'pages', 'other'];

export const familyName = (f: FamilyId): string =>
	({
		light: m.family_light,
		open: m.family_open,
		sensor: m.family_sensor,
		energy: m.family_energy,
		weather: m.family_weather,
		pages: m.family_pages,
		other: m.family_other
	})[f]();

export const familyOf = (capability: string): FamilyId => familyOfCapability[capability] ?? 'other';

/** A widget that can draw an element, and whether it fits the slot's format. */
export interface AddWidget {
	tag: string;
	name: string;
	description?: string;
	/** Drawn in the format of the slot being filled (else shown greyed). */
	available: boolean;
}

/** One function of a device (a property, action or event), added as its own element. */
export interface AddFunction {
	id: string;
	name: string;
	/** The TD's identifier, shown small when the name had to be made from it. */
	original?: string;
	/** What it is: « Un réglage, en % »… */
	hint: string;
	element: Element;
	/** Data widgets that draw it. */
	widgets: AddWidget[];
}

export interface AddDevice {
	id: string;
	name: string;
	family: FamilyId;
	/** Capability, translated (« Lumière à variateur »). */
	kind: string;
	/** Rooms of its Thing (none: listed under « Sans pièce »). */
	rooms: string[];
	online: boolean;
	/** Already on the page (adding it again stays possible). */
	onPage: boolean;
	service?: Service;
	/** The whole device as one element; its device widgets (none: a device without type). */
	element?: Element;
	widgets: AddWidget[];
	functions: AddFunction[];
}

// Names of common TD identifiers, when the TD gives no title.
const known: Record<string, () => string> = {
	toggle: m.fn_toggle,
	on: m.fn_on,
	brightness: m.fn_brightness,
	fade: m.fn_brightness,
	position: m.fn_position,
	setPosition: m.fn_position,
	open: m.open_action,
	close: m.close_action,
	stop: m.stop_action,
	temperature: m.prop_temperature,
	humidity: m.prop_humidity,
	pressure: m.prop_pressure
};

/** « setPosition » → « Set position ». */
const words = (id: string) => {
	const s = id.replace(/[_-]+/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().trim();
	return s.charAt(0).toUpperCase() + s.slice(1);
};

/** A readable name: the TD's title, else a known one, else the identifier split. */
export function readable(id: string, title?: string): { name: string; original?: string } {
	if (title?.trim()) return { name: title.trim() };
	if (known[id]) return { name: known[id]() };
	return { name: words(id), original: id };
}

function propertyHint(schema: Property): string {
	const unit = schema.unit ? m.add_hint_unit({ unit: schema.unit }) : '';
	if (schema.enum || schema.oneOf || schema.items) return m.add_hint_choice();
	if (schema.readOnly) return m.add_hint_value() + unit;
	if (schema.type === 'boolean') return m.add_hint_switch();
	if (schema.type === 'number' || schema.type === 'integer') return m.add_hint_setting() + unit;
	return m.add_hint_value() + unit;
}

/** What the « Ajouter » window adds: an element and the widget that draws it. */
export type Added = { element: Element; widget: string };

/** The widgets that draw an element, from the page's theme (or Base). */
export type WidgetsOf = (e: Element, s: Service | undefined) => AddWidget[];

/** Every device the page can show, and how many it can't (no widget for it nor its functions). */
export function addable(
	services: Service[],
	widgetsOf: WidgetsOf,
	onPage: Element[],
	capabilityName: (capability: string) => string
): { devices: AddDevice[]; hidden: number } {
	const devices: AddDevice[] = [];
	let hidden = 0;
	for (const s of services) {
		const functions: AddFunction[] = [];
		const add = (id: string, element: Element, n: { name: string; original?: string }, hint: string) => {
			const widgets = widgetsOf(element, s);
			if (widgets.length) functions.push({ id, ...n, hint, element, widgets });
		};
		for (const [p, schema] of Object.entries(s.properties)) {
			add(`p:${p}`, { id: '', type: 'property', thing: s.thing, name: p }, readable(p, schema.title), propertyHint(schema));
		}
		for (const [a, action] of Object.entries(s.actions)) {
			add(`a:${a}`, { id: '', type: 'action', thing: s.thing, name: a }, readable(a, action.title), m.add_hint_button());
		}
		for (const [ev, event] of Object.entries(s.events ?? {})) {
			add(`e:${ev}`, { id: '', type: 'event', thing: s.thing, name: ev }, readable(ev, event.title), m.add_hint_journal());
		}
		const element: Element = { id: '', type: 'service', thing: s.thing, capability: s.capability };
		const widgets = widgetsOf(element, s);
		if (!functions.length && !widgets.length) {
			hidden++;
			continue;
		}
		devices.push({
			id: s.id,
			name: s.label,
			family: familyOf(s.capability),
			kind: capabilityName(s.capability),
			rooms: s.rooms ?? [],
			online: s.online,
			onPage: onPage.some((e) => 'thing' in e && e.thing === s.thing),
			service: s,
			...(widgets.length ? { element } : {}),
			widgets,
			functions
		});
	}
	const collator = new Intl.Collator(undefined, { sensitivity: 'base' });
	devices.sort((a, b) => FAMILIES.indexOf(a.family) - FAMILIES.indexOf(b.family) || collator.compare(a.name, b.name));
	return { devices, hidden };
}

/** The properties a device's state is read from, by capability. */
export function stateProperties(s: Service): string[] {
	const has = (p: string) => p in s.properties;
	if (s.capability.startsWith('Light')) return ['on', 'brightness'].filter(has);
	if (s.capability.startsWith('Shutter')) return ['position', 'open'].filter(has);
	if (s.capability === 'GarageDoor') return ['closed', 'open'].filter(has);
	const first = Object.keys(s.properties).find((p) => !s.properties[p].uriVariables);
	return first ? [first] : [];
}

/** The device's state of the moment, in words: « Allumée · 60 % », « Ouvert à 40 % ». */
export function stateText(s: Service, values: Record<string, unknown>): string {
	if (!s.online) return m.thing_offline();
	const level = (v: unknown) => (typeof v === 'number' ? `${Math.round(v)} %` : '');
	if (s.capability.startsWith('Light') && typeof values.on === 'boolean') {
		if (!values.on) return m.light_off();
		return level(values.brightness) ? m.light_on_at({ level: level(values.brightness) }) : m.light_on();
	}
	if (s.capability.startsWith('Shutter')) {
		if (typeof values.position === 'number') return values.position > 0 ? m.shutter_open_at({ level: level(values.position) }) : m.shutter_closed();
		if (typeof values.open === 'boolean') return values.open ? m.shutter_open() : m.shutter_closed();
	}
	if (s.capability === 'GarageDoor') {
		if (typeof values.closed === 'boolean') return values.closed ? m.garage_closed() : m.garage_open();
		if (typeof values.open === 'boolean') return values.open ? m.garage_open() : m.garage_closed();
	}
	const [p] = stateProperties(s);
	return p !== undefined && values[p] !== undefined ? formatValue(values[p], s.properties[p]) : '';
}

/** Whether the device is on of the moment (light on, shutter or door open), to light its mark. */
export function isActive(s: Service, values: Record<string, unknown>): boolean {
	if (!s.online) return false;
	if (s.capability.startsWith('Light')) return values.on === true;
	if (typeof values.position === 'number') return values.position > 0;
	if (s.capability === 'GarageDoor' && typeof values.closed === 'boolean') return !values.closed;
	return values.open === true;
}

/** Lowercase, without accents, for matching what people type. */
const fold = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Whether a device matches the search, and its first function that does. */
export function match(d: AddDevice, query: string): { device: boolean; fn?: string } {
	const q = fold(query.trim());
	if (!q) return { device: true };
	const fn = d.functions.find((f) => fold(f.name).includes(q));
	const device = fold(d.name).includes(q) || fold(familyName(d.family)).includes(q) || fold(d.kind).includes(q) || d.rooms.some((r) => fold(r).includes(q)) || !!fn;
	return { device, fn: fn?.id };
}

/** Where the search matched in a name, to set it in bold: [before, found, after]. */
export function highlight(text: string, query: string): [string, string, string] {
	const q = fold(query.trim());
	const at = q ? fold(text).indexOf(q) : -1;
	return at < 0 ? [text, '', ''] : [text.slice(0, at), text.slice(at, at + q.length), text.slice(at + q.length)];
}

/** A device's rooms as listed; « Sans pièce » when it has none, « Pages » for the links. */
export const roomsOf = (d: AddDevice): string[] => (d.family === 'pages' ? [familyName('pages')] : d.rooms.length ? d.rooms : [m.add_no_room()]);

/** The groups of a list, by family (their fixed order) or by room (by name, « Sans pièce » and « Pages » last). */
export function groups(devices: AddDevice[], by: 'family' | 'room'): { id: string; name: string; count: number }[] {
	if (by === 'family') {
		return FAMILIES.map((id) => ({ id: id as string, name: familyName(id), count: devices.filter((d) => d.family === id).length })).filter((f) => f.count > 0);
	}
	const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
	const last = [m.add_no_room(), familyName('pages')];
	const names = [...new Set(devices.flatMap(roomsOf))].sort((a, b) => last.indexOf(a) - last.indexOf(b) || collator.compare(a, b));
	return names.map((name) => ({ id: name, name, count: devices.filter((d) => roomsOf(d).includes(name)).length }));
}

/** Whether a device belongs to a group. */
export const inGroup = (d: AddDevice, by: 'family' | 'room', id: string) => (by === 'family' ? d.family === id : roomsOf(d).includes(id));
