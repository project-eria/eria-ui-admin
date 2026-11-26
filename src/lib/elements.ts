// Elements of a page as the Base theme shows and edits them (PLAN §5.00).
// Base keeps its own settings under element.options.base.
import type { Element, Service } from './client/eria';
import type { Variant } from '../widgets/base';
import { actionSpec, editChoices, eventSpec, propertySpec, resolve, widgetFor, type Choice, type ChoiceEdit, type Size, type Sizes, type WidgetSpec } from '../widgets';
import { readable } from './add/addable';

/** Base's settings of an element. */
export interface BaseOptions {
	variant?: Variant;
	size?: Size;
	/** Readings shown (multi-value sensors). */
	props?: string[];
	/** Ask before acting. */
	confirm?: boolean;
	/** Offered values of a choice, as edited (order, labels, hidden). */
	choices?: ChoiceEdit[];
	/** The page's rules it appears under (CONTEXT-PAGES-DESIGN §2.2); absent: always (fixed). */
	rules?: string[];
}

/** The page's rules (`options.base.rules`), in their order of priority; none: today's pages. */
export function rulesOf(page: { options?: Record<string, Record<string, unknown>> } | undefined | null): import('./situation').Rule[] {
	const r = page?.options?.base?.rules;
	return Array.isArray(r) ? (r as import('./situation').Rule[]) : [];
}

/** The element is shown under that rule: a fixed one under every rule but Incident, which shows only its own. */
export function inRule(e: Element, rule: string): boolean {
	const rules = baseOf(e).rules;
	if (rule === 'incident') return !!rules?.includes('incident');
	return !rules || rules.includes(rule);
}

export const newId = () => crypto.randomUUID();

export const baseOf = (e: Element): BaseOptions => (e.options?.base ?? {}) as BaseOptions;

export const withBase = (e: Element, base: BaseOptions): Element => ({ ...e, options: { ...e.options, base: { ...base } } });

/**
 * The person may neither read nor command the element's device (no right at all on its Thing,
 * from `can`): it is not shown on the page, only in edit mode, marked « Non autorisé ». Rights
 * unknown (no `can`, an older server): shown.
 */
export function denied(e: Element, services: Service[]): boolean {
	const service = serviceOf(e, services);
	if (!service?.can) return false;
	return services
		.filter((s) => s.thing === service.thing && s.can)
		.every((s) => s.can!.read.length + s.can!.write.length + s.can!.invoke.length === 0);
}

/** The service an element targets, when its Thing is known. */
export function serviceOf(e: Element, services: Service[]): Service | undefined {
	switch (e.type) {
		case 'service':
			return services.find((s) => s.thing === e.thing && s.capability === e.capability);
		case 'property':
			return services.find((s) => s.thing === e.thing && e.name in s.properties);
		case 'action':
			return services.find((s) => s.thing === e.thing && e.name in s.actions);
		case 'event':
			return services.find((s) => s.thing === e.thing && e.name in (s.events ?? {}));
		default:
			return undefined;
	}
}

/** Variants a service offers in Base, with their sizes. */
export const variantsOf = (service: Service): Sizes => resolve(service.capability)?.sizes ?? {};

/** A new element for a service, with its widget's default variant and size. */
export function serviceElement(service: Service): Element {
	const variant = widgetFor(service)!.props.variant as Variant;
	return withBase(
		{ id: newId(), type: 'service', thing: service.thing, capability: service.capability },
		{ variant, size: variantsOf(service)[variant]![0] }
	);
}

/** Grid size of an element. */
export const sizeOf = (e: Element): Size => baseOf(e).size ?? [2, 1];

/** The widget of an element, or undefined when Base can't show it. */
export function elementSpec(e: Element, service: Service): WidgetSpec | undefined {
	const base = baseOf(e);
	const spec =
		e.type === 'service'
			? widgetFor(service, base.variant)
			: e.type === 'property'
				? propertySpec(service, e.name)
				: e.type === 'action'
					? actionSpec(service, e.name)
					: e.type === 'event'
						? eventSpec(service, e.name)
						: undefined;
	if (!spec) return undefined;
	return {
		...spec,
		key: e.id,
		props: {
			...spec.props,
			...(e.label ? { label: e.label } : {}),
			...(base.props?.length ? { props: base.props } : {}),
			...(base.confirm !== undefined ? { confirm: base.confirm } : {}),
			...(Array.isArray(spec.props.choices) ? { choices: editChoices(spec.props.choices as Choice[], base.choices) } : {})
		}
	};
}

/** Short name of an element, for button labels and announcements. */
export function elementName(e: Element, services: Service[]): string {
	if (e.label) return e.label;
	const service = serviceOf(e, services);
	if (e.type === 'service') return service?.label ?? e.thing;
	if (e.type === 'app') return e.name;
	const title =
		e.type === 'property' ? service?.properties[e.name]?.title : e.type === 'action' ? service?.actions[e.name]?.title : service?.events?.[e.name]?.title;
	return `${service?.label ?? e.thing} – ${readable(e.name, title).name}`;
}

/** Capabilities whose widget sends commands (a confirmation makes sense). */
export const actionable = new Set(['LightBasic', 'LightDimmer', 'ShutterBasic', 'ShutterPosition', 'GarageDoor', 'Contexts']);

/** Sensor capabilities with several readings to choose from. */
export const multiReading = (service: Service) =>
	resolve(service.capability)?.tag === 'eria-sensor' && Object.keys(service.properties).length > 1;
