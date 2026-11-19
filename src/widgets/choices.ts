// Values of a choice (pure: no DOM), from a property schema and the element's edits.
import type { Property } from '../lib/client/eria';

/** A value people can choose, with its label. */
export interface Choice {
	value: unknown;
	label: string;
	/** An icon a theme draws with it (Hex: its own names, or Lucide's). */
	icon?: string;
}

/** How an element changes its choices (page editor): order, label, hidden. */
export interface ChoiceEdit {
	value: unknown;
	label?: string;
	hidden?: boolean;
	/** An icon a theme draws with it. */
	icon?: string;
}

type OneOf = { const?: unknown; title?: string }[];
export const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function listOf(schema: { enum?: unknown[]; oneOf?: OneOf } | undefined): Choice[] | undefined {
	if (schema?.oneOf?.length && schema.oneOf.every((o) => 'const' in o)) return schema.oneOf.map((o) => ({ value: o.const, label: o.title ?? String(o.const) }));
	if (schema?.enum?.length) return schema.enum.map((v) => ({ value: v, label: String(v) }));
	return undefined;
}

/** The choices of a property schema, and whether several can be chosen; undefined when it has none. */
export function choicesOf(schema: Partial<Property>): { choices: Choice[]; multiple: boolean } | undefined {
	if (schema.type === 'array') {
		const choices = listOf(schema.items);
		return choices ? { choices, multiple: true } : undefined;
	}
	const choices = listOf(schema);
	return choices ? { choices, multiple: false } : undefined;
}

/** Choices after the element's edits: edited ones first in their order, then the others; hidden ones out. */
export function editChoices(choices: Choice[], edits: ChoiceEdit[] | undefined): Choice[] {
	if (!edits?.length) return choices;
	const known = edits.filter((e) => choices.some((c) => same(c.value, e.value)));
	const rest = choices.filter((c) => !known.some((e) => same(e.value, c.value)));
	return [
		...known
			.filter((e) => !e.hidden)
			.map((e) => ({ value: e.value, label: e.label || choices.find((c) => same(c.value, e.value))!.label, ...(e.icon ? { icon: e.icon } : {}) })),
		...rest
	];
}

/** The chosen values after a click: only `value` changes, so choices the element hides stay as they are. */
export function toggle(chosen: unknown[], value: unknown, on: boolean): unknown[] {
	return on ? chosen.filter((v) => !same(v, value)) : [...chosen, value];
}
