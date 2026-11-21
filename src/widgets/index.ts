// ERIA widgets: importing this module registers the custom elements.
import { client, type Service } from '../lib/client/eria';
import type { Variant } from './base';
import { resolve } from './catalog';
import { EriaCamera, EriaGarage, EriaLight, EriaSensor, EriaShutter, EriaTrigger } from './capabilities';
import { EriaButton, EriaNumber, EriaSwitch, EriaValue } from './generic';
import { EriaContexts, type Context } from './contexts';
import { EriaChoice } from './choice';
import { choicesOf } from './choices';
import { EriaJournal } from './journal';
import { m } from '../lib/paraglide/messages';

const elements = {
	'eria-light': EriaLight,
	'eria-shutter': EriaShutter,
	'eria-garage': EriaGarage,
	'eria-trigger': EriaTrigger,
	'eria-sensor': EriaSensor,
	'eria-camera': EriaCamera,
	'eria-contexts': EriaContexts,
	'eria-choice': EriaChoice,
	'eria-switch': EriaSwitch,
	'eria-number': EriaNumber,
	'eria-value': EriaValue,
	'eria-button': EriaButton,
	'eria-journal': EriaJournal
};
for (const [tag, element] of Object.entries(elements)) {
	if (!customElements.get(tag)) customElements.define(tag, element);
}

export { catalog, resolve, type Size, type Sizes } from './catalog';
export { choicesOf, editChoices, type Choice, type ChoiceEdit } from './choices';

export interface WidgetSpec {
	key: string;
	tag: string;
	props: Record<string, unknown>;
}

/** Page-wide options: contexts offered to people; read-only when not signed in. */
let options: { contexts: Context[]; readonly: boolean } = { contexts: [], readonly: false };
export const setWidgetOptions = (o: typeof options) => (options = o);

// ponytail: a widget is either fully usable or read-only, from `can`; a finer
// adaptation (dimmer shown as a switch without `fade`...) comes with authz.
const readonly = (service: Service) =>
	options.readonly || (service.can !== undefined && service.can.invoke.length + service.can.write.length === 0);

/** The capability widget of a service, or undefined for generic services. */
export function widgetFor(service: Service, variant?: Variant): WidgetSpec | undefined {
	const widget = resolve(service.capability);
	if (!widget) return undefined;
	const allowed = Object.keys(widget.sizes) as Variant[];
	return {
		key: service.id,
		tag: widget.tag,
		props: {
			thing: client.thing(service.thing),
			schemas: service.properties,
			label: service.label,
			online: service.online,
			confirm: widget.confirm ?? false,
			viewonly: readonly(service),
			variant: variant && allowed.includes(variant) ? variant : allowed.includes('full') ? 'full' : allowed[0],
			...(service.capability === 'Contexts' ? { contexts: options.contexts, label: m.cap_Contexts() } : {})
		}
	};
}

/** Generic widget of one property: switch, number or value, from its schema. */
export function propertySpec(service: Service, name: string): WidgetSpec | undefined {
	const schema = service.properties[name];
	if (!schema || schema.uriVariables) return undefined; // parameterised: not relayed yet
	const writable = !schema.readOnly && !readonly(service);
	const choice = schema.readOnly ? undefined : choicesOf(schema);
	if (choice)
		return {
			key: `p:${service.thing}:${name}`,
			tag: 'eria-choice',
			props: { thing: client.thing(service.thing), property: name, schema, label: schema.title ?? name, online: service.online, viewonly: readonly(service), ...choice }
		};
	const tag =
		writable && schema.type === 'boolean'
			? 'eria-switch'
			: writable && (schema.type === 'number' || schema.type === 'integer')
				? 'eria-number'
				: 'eria-value';
	return {
		key: `p:${service.thing}:${name}`,
		tag,
		props: { thing: client.thing(service.thing), property: name, schema, label: schema.title ?? name, online: service.online, viewonly: readonly(service) }
	};
}

/** Button of one action; input-less actions only. */
export function actionSpec(service: Service, name: string): WidgetSpec | undefined {
	const action = service.actions[name];
	if (!action || action.input !== undefined) return undefined;
	return {
		key: `a:${service.thing}:${name}`,
		tag: 'eria-button',
		props: { thing: client.thing(service.thing), action: name, label: action.title ?? name, online: service.online, viewonly: readonly(service) }
	};
}

/** Generic widgets for a service: one per property, one per input-less action. */
export function widgetsFor(service: Service): WidgetSpec[] {
	const capability = widgetFor(service);
	if (capability) return [capability];
	return [
		...Object.keys(service.properties).map((p) => propertySpec(service, p)),
		...Object.keys(service.actions).map((a) => actionSpec(service, a))
	].filter((spec) => spec !== undefined);
}

/** Journal of one event: its latest occurrences. */
export function eventSpec(service: Service, name: string): WidgetSpec | undefined {
	const event = service.events?.[name];
	if (!event) return undefined;
	return {
		key: `e:${service.thing}:${name}`,
		tag: 'eria-journal',
		props: { thing: client.thing(service.thing), event: name, label: event.title ?? name, online: service.online }
	};
}
