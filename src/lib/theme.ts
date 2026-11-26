// Running a signed theme (PLAN §5.00): the Rust side has checked it and serves
// its files at theme://; here the app imports it, applies its aspect, picks
// the page type for the terminal and the widget of each element.
import { convertFileSrc } from '@tauri-apps/api/core';
import type { Can, Element, Page, Service } from './client/eria';
import type { ThemeElement } from '../sdk';
import { actionSpec, choicesOf, editChoices, eventSpec, propertySpec, widgetFor, type Choice, type ChoiceEdit } from '../widgets';
import { baseOf, denied, elementName, serviceOf } from './elements';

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
	/** Stylesheet dressing the app's panels over this theme's pages (THEMES.md, Panels): CSS only. */
	panels?: string;
	/** Tag of the element that previews a widget in its frame (THEMES.md, Preview). */
	preview?: string;
	/** Tag of the theme's icon element (`name` attribute); its class lists the names in `names`. */
	icons?: string;
	/** Page types; the versions of one layout share its `layout` id (default: their tag).
	 * `options`: the element options offered on this page type only. */
	/** `rules`: the page type places by the rules itself (CONTEXT-PAGES-DESIGN §2.3): it gets every
	 * element with its `rules` and the rule shown; else the app gives only the rule's elements. */
	pages?: { tag: string; layout?: string; terminals?: string[]; options?: string[]; format?: string; rules?: boolean }[];
	widgets?: ThemeWidget[];
	options?: Record<'theme' | 'page' | 'element', Record<string, ThemeOption>>;
}

/** A widget a theme declares (THEMES.md, Widgets). */
export interface ThemeWidget {
	tag: string;
	accepts: Accept[];
	/** The element options it offers in its settings. */
	options?: string[];
	/** Name and description offered in the « Ajouter » window, per language: {fr, en}. */
	name?: Record<string, string>;
	description?: Record<string, string>;
	/** Formats of slot it draws (`hex`, `rect`…); absent: every format. */
	formats?: string[];
}

/** Where the « Ajouter » window puts the new element: what the page type said in `eria-add`. */
export interface AddSlot {
	cell: unknown;
	/** Format of the slot; else the page type's `format`. */
	format?: string;
	/** This theme's options the new element starts with (Hex: `{zone: "bar"}`). */
	options?: Record<string, unknown>;
}

/** Text of a theme, in the app's language. */
export const localText = (text: Record<string, string> | undefined, locale: string) =>
	text ? (text[locale] ?? text.fr ?? Object.values(text)[0] ?? '') : '';

/** The theme's widgets that draw an element, with whether they draw the format (undefined: any). */
export function widgetsFor(manifest: ThemeManifest, e: Element, service: Service | undefined, format: string | undefined, locale: string) {
	return (manifest.widgets ?? [])
		.filter((w) => w.accepts.some((a) => accepts(a, e, service)))
		.map((w) => ({
			tag: w.tag,
			name: localText(w.name, locale) || w.tag,
			description: localText(w.description, locale) || undefined,
			available: !format || !w.formats || w.formats.includes(format)
		}));
}

/** An option a theme declares; with a `label`, the page editor offers it where a widget or a
 * page type lists it (a list when `choices`, the theme's icons when `kind: "icon"`). */
export interface ThemeOption {
	default?: unknown;
	/** Name of the setting, per language: {fr, en}. */
	label?: Record<string, string>;
	/** `swatch`: a CSS color shown beside the choice (a color of the aspect). */
	choices?: { value: string; label: Record<string, string>; swatch?: string }[];
	kind?: 'icon';
}

/** The element options to offer for a widget on a page type, in the theme's order. */
export function elementSettings(manifest: ThemeManifest, widget: string | undefined, pageTag: string | undefined): [string, ThemeOption][] {
	const listed = new Set([
		...(manifest.widgets?.find((w) => w.tag === widget)?.options ?? []),
		...(manifest.pages?.find((p) => p.tag === pageTag)?.options ?? [])
	]);
	return Object.entries(manifest.options?.element ?? {}).filter(([key, o]) => o.label && listed.has(key));
}

/** `choice`: a property whose schema offers values (`enum`, `oneOf`, an array of them);
 * `writable`: with `property`, only writable (true) or read-only (false) properties. */
export type Accept = { service?: string; property?: string; writable?: boolean; choice?: boolean; action?: boolean | string; event?: boolean | string; app?: string };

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
			return a.property !== undefined && any(a.property, schema?.type) && (a.writable === undefined || a.writable === (schema !== undefined && !schema.readOnly));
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
		...(baseOf(e).rules ? { rules: baseOf(e).rules } : {}),
		status: e.type === 'app' ? 'ok' : !service ? 'missing' : service.online ? 'ok' : 'offline',
		options: withDefaults(manifest, 'element', e.options?.[manifest.id])
	};
	if (e.type !== 'app' && !service) return { ...base, reason: 'missing' };
	if (denied(e, services)) return { ...base, reason: 'denied' }; // edit mode only: the page drops it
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
	const choices = Array.isArray(props.choices) ? { choices: editChoices(props.choices as Choice[], base.options.choices as ChoiceEdit[] | undefined) } : {};
	return { ...base, spec: { tag, props: { ...props, label: base.name, can: canOf(service, services), options: base.options, ...links, ...choices } } };
}

/** A page in the map of the pages: `links` are the pages its navigation
 * elements and groups of links open. */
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
	// The version in the URL: the webview keeps a module per URL for the whole
	// session, so a newer theme received from the server would get the old one.
	const url = `${themeBase()}${manifest.id}/${manifest.entry ?? 'index.js'}?v=${encodeURIComponent(manifest.version ?? '')}`;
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
