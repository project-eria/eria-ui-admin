// Running a signed theme (PLAN §5.00): the Rust side has checked it and serves
// its files at theme://; here the app imports it, applies its aspect, picks
// the page type for the terminal and the widget of each element.
import { convertFileSrc } from '@tauri-apps/api/core';
import type { Can, Element, Page, Service } from './client/eria';
import type { ThemeElement } from '../sdk';
import { actionSpec, choicesOf, editChoices, eventSpec, propertySpec, widgetFor, type Choice, type ChoiceEdit } from '../widgets';
import { elementName, serviceOf } from './elements';

/** What a theme declares (theme.json), as far as the app reads it. */
export interface ThemeManifest {
	id: string;
	name: string;
	entry?: string;
	/** theme.json `version` (« 0.3.0 »). */
	version?: string;
	/** Set by the app (Rust side): the theme ships its REPORT.md. */
	verified?: boolean;
	aspects?: { id: string; name: string; css: string; scheme?: string }[];
	/** Stylesheet dressing the app's sign-in page (THEMES.md, Sign-in): CSS only. */
	login?: string;
	/** The theme draws the page panels (new page, plan, delete): THEMES.md « Pages ». */
	pagePanels?: boolean;
	/** Page types; the versions of one layout share its `layout` id (default: their tag). */
	pages?: { tag: string; layout?: string; terminals?: string[] }[];
	widgets?: { tag: string; accepts: Accept[] }[];
	options?: Record<'theme' | 'page' | 'element', Record<string, ThemeOption>>;
}

/** An option a theme declares; with a `label`, the page editor offers it (a list when `choices`). */
export interface ThemeOption {
	default?: unknown;
	/** Name of the setting, per language: {fr, en}. */
	label?: Record<string, string>;
	choices?: { value: string; label: Record<string, string> }[];
}

/** `choice`: a property whose schema offers values (`enum`, `oneOf`, an array of them). */
export type Accept = { service?: string; property?: string; choice?: boolean; action?: boolean | string; event?: boolean | string; app?: string };

/** Terminal types, smallest to largest (PLAN §5.4). */
const order = ['watch', 'phone', 'tablet', 'wall-tablet', 'desktop', 'tv'];

/** Layouts a theme offers, for the page creation (PLAN §5.000). */
export const layoutsOf = (manifest: ThemeManifest) => [...new Set((manifest.pages ?? []).map((p) => p.layout ?? p.tag))];

/** The page type for a terminal type: among the versions of the page's layout
 * (all when none matches), the closest, the larger on a tie. */
export function pageTag(manifest: ThemeManifest, terminal: string, layout = ''): string | undefined {
	const want = Math.max(0, order.indexOf(terminal));
	const all = manifest.pages ?? [];
	const ofLayout = all.filter((p) => (p.layout ?? p.tag) === layout);
	let best: { tag: string; distance: number; size: number } | undefined;
	for (const page of ofLayout.length ? ofLayout : all) {
		for (const t of page.terminals?.length ? page.terminals : [terminal]) {
			const size = order.indexOf(t);
			if (size < 0) continue;
			const distance = Math.abs(size - want);
			if (!best || distance < best.distance || (distance === best.distance && size > best.size)) {
				best = { tag: page.tag, distance, size };
			}
		}
	}
	return best?.tag;
}

/** Whether a widget's `accepts` entry takes this element. */
export function accepts(a: Accept, e: Element, service: Service | undefined): boolean {
	const any = (v: unknown, x: unknown) => v === '*' || v === true || v === x;
	switch (e.type) {
		case 'service':
			return a.service !== undefined && any(a.service, e.capability);
		case 'property': {
			const schema = service?.properties[e.name];
			if (a.choice !== undefined) return a.choice === true && schema !== undefined && !schema.readOnly && choicesOf(schema) !== undefined;
			return a.property !== undefined && any(a.property, schema?.type);
		}
		case 'action':
			return a.action !== undefined && any(a.action, e.name);
		case 'event':
			return a.event !== undefined && any(a.event, e.name);
		case 'app':
			return a.app !== undefined && any(a.app, e.name);
	}
}

/** Options of one level, declared defaults first, then the given values. */
export function withDefaults(manifest: ThemeManifest, level: 'theme' | 'page' | 'element', given: unknown): Record<string, unknown> {
	const declared = manifest.options?.[level] ?? {};
	const defaults = Object.fromEntries(Object.entries(declared).map(([k, o]) => [k, o.default]));
	return { ...defaults, ...(given as Record<string, unknown> | undefined) };
}

/** A link of a group of links (`{type: "app", name: "navigation-group"}`), title resolved by the app. */
export type GroupLink = { page: string; title: string };

/** Pages of a group of links, in its order; pages gone since are left out. */
export function groupLinks(manifest: ThemeManifest, e: Element, pages: { id: string; title: string }[]): GroupLink[] {
	const ids = e.options?.[manifest.id]?.pages;
	if (!Array.isArray(ids)) return [];
	return ids.flatMap((id) => {
		const p = pages.find((x) => x.id === id);
		return p ? [{ page: p.id, title: p.title }] : [];
	});
}

/** Every value of a choice with its edits, in the element's order, hidden ones
 * included: what a theme's settings panel edits (`choiceRows`). */
export type ChoiceRow = { value: unknown; label: string; name: string; hidden: boolean; icon: string };
function choiceRows(all: Choice[], edits: ChoiceEdit[] | null | undefined): ChoiceRow[] {
	const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
	// The theme's default is null (Hex: `choices: {default: null}`).
	const known = (edits ?? []).filter((e) => all.some((c) => same(c.value, e.value)));
	const rest = all.filter((c) => !known.some((e) => same(e.value, c.value))).map((c): ChoiceEdit => ({ value: c.value }));
	return [...known, ...rest].map((e) => ({
		value: e.value,
		label: all.find((c) => same(c.value, e.value))!.label,
		name: e.label ?? '',
		hidden: !!e.hidden,
		icon: e.icon ?? ''
	}));
}

/** What a theme's own settings panel may change: its own name, hidden, the theme's options. */
export type ElementChanges = { label?: string; hidden?: boolean; options?: Record<string, unknown> };

/** The person's rights on the whole Thing: one Thing may be several services
 * (manager-contexts: the « chosen » choice, and its `actives` elsewhere). */
function canOf(service: Service | undefined, services: Service[]): Can | undefined {
	if (!service?.can) return undefined;
	const all = services.filter((s) => s.thing === service.thing && s.can).map((s) => s.can!);
	const merge = (k: keyof Can) => [...new Set(all.flatMap((c) => c[k] ?? []))];
	return { read: merge('read'), write: merge('write'), invoke: merge('invoke'), confirm: merge('confirm') };
}

/** An element as given to the theme's page type, with its widget when one fits. */
export function themeElement(manifest: ThemeManifest, e: Element, services: Service[], pages: { id: string; title: string }[] = []): ThemeElement {
	const service = serviceOf(e, services);
	const base: ThemeElement = {
		id: e.id,
		type: e.type,
		name: elementName(e, services),
		label: e.label ?? '',
		deviceName: elementName({ ...e, label: undefined }, services),
		hidden: e.hidden ?? false,
		status: e.type === 'app' ? 'ok' : !service ? 'missing' : service.online ? 'ok' : 'offline',
		options: withDefaults(manifest, 'element', e.options?.[manifest.id])
	};
	if (e.type !== 'app' && !service) return { ...base, reason: 'missing' };
	const widgets = manifest.widgets ?? [];
	const tag = (e.widget && widgets.some((w) => w.tag === e.widget) ? e.widget : undefined) ??
		widgets.find((w) => w.accepts.some((a) => accepts(a, e, service)))?.tag;
	if (!tag) return { ...base, reason: 'unsupported' };
	// The props of the matching Base widget: the theme's widgets extend them.
	const props =
		(service && e.type === 'service'
			? widgetFor(service)?.props
			: service && e.type === 'property'
				? propertySpec(service, e.name)?.props
				: service && e.type === 'action'
					? actionSpec(service, e.name)?.props
					: service && e.type === 'event'
						? eventSpec(service, e.name)?.props
						: undefined) ?? {};
	const links = e.type === 'app' && e.name === 'navigation-group' ? { links: groupLinks(manifest, e, pages) } : {};
	const choices = Array.isArray(props.choices)
		? {
				choices: editChoices(props.choices as Choice[], base.options.choices as ChoiceEdit[] | undefined),
				choiceRows: choiceRows(props.choices as Choice[], base.options.choices as ChoiceEdit[] | undefined)
			}
		: {};
	return { ...base, spec: { tag, props: { ...props, label: base.name, can: canOf(service, services), options: base.options, ...links, ...choices } } };
}

/** A page as the theme's page panels see it (THEMES.md « Pages »): `links`
 * are the pages its navigation elements and groups of links open. */
export type PlanPage = { id: string; title: string; theme: string; layout: string; start: boolean; links: string[] };
export function pagePlan(pages: Page[], start = ''): PlanPage[] {
	return pages.map((p) => ({
		id: p.id,
		title: p.title,
		theme: p.theme ?? '',
		layout: p.layout ?? '',
		start: p.id === start,
		links: p.elements.flatMap((e) => {
			const o = (p.theme ? e.options?.[p.theme] : undefined) as { page?: unknown; pages?: unknown } | undefined;
			if (e.type !== 'app' || !o) return [];
			if (e.name === 'navigation') return typeof o.page === 'string' && o.page ? [o.page] : [];
			if (e.name === 'navigation-group') return Array.isArray(o.pages) ? o.pages.filter((x): x is string => typeof x === 'string') : [];
			return [];
		})
	}));
}

/** Base URL of the theme protocol (differs per platform). */
export const themeBase = () => convertFileSrc('', 'theme');

/** Imports a checked theme once; rejects when its module fails. */
const imported = new Map<string, Promise<unknown>>();
export function importTheme(manifest: ThemeManifest): Promise<unknown> {
	// Only once the app has installed the theme (Rust gives no other one): a
	// failed import (404) is kept by the webview for the whole session.
	const url = `${themeBase()}${manifest.id}/${manifest.entry ?? 'index.js'}`;
	let done = imported.get(url);
	if (!done) {
		done = import(/* @vite-ignore */ url);
		imported.set(url, done);
	}
	return done;
}

/** Applies a theme's aspect (its first one when unknown); none = remove it. */
export function applyThemeAspect(manifest: ThemeManifest | null, aspect: string) {
	let link = document.getElementById('theme-aspect') as HTMLLinkElement | null;
	const chosen = manifest?.aspects?.find((a) => a.id === aspect) ?? manifest?.aspects?.[0];
	if (!manifest || !chosen) {
		link?.remove();
		return;
	}
	if (!link) {
		link = document.createElement('link');
		link.id = 'theme-aspect';
		link.rel = 'stylesheet';
		document.head.append(link);
	}
	link.href = `${themeBase()}${manifest.id}/${chosen.css}`;
}

export type { Page };
