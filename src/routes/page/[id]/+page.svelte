<script lang="ts">
	// A page (PLAN §5.000, design screens 4-5 of lot 21): drawn by its theme,
	// or by Base on a grid or in columns; and its edit mode (level 0). Editing
	// works on a draft saved in one go; widgets are inert meanwhile. Theme,
	// aspect and layout are fixed at creation: shown, never edited here.
	import { tick, untrack } from 'svelte';
	import { page } from '$app/state';
	import { beforeNavigate, goto } from '$app/navigation';
	import EllipsisIcon from '@lucide/svelte/icons/ellipsis';
	import ArrowUpIcon from '@lucide/svelte/icons/arrow-up';
	import ArrowDownIcon from '@lucide/svelte/icons/arrow-down';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import InfoIcon from '@lucide/svelte/icons/info';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import * as Tabs from '#lib/components/ui/tabs/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import * as RadioGroup from '#lib/components/ui/radio-group/index.js';
	import { client, OpError, type Element, type Page, type Service } from '#lib/client/eria.ts';
	import { app, themeOf, canEditProfile, deletePageAndLinks, profileById, profileOf, startPage, terminalType } from '#lib/state.svelte.ts';
	import {
		actionable,
		baseOf,
		elementName,
		elementSpec,
		multiReading,
		newId,
		serviceOf,
		denied,
		inRule,
		rulesOf,
		sizeOf,
		variantsOf,
		withBase,
		type BaseOptions
	} from '#lib/elements.ts';
	import { contextName, ruleName, ruleOf, situation } from '#lib/situation.svelte.ts';
	import { elementSettings, pageTag, themeElement, widgetsFor, type AddSlot, type ThemeOption } from '#lib/theme.ts';
	import { aspects } from '#lib/themes.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import ThemePage from '#lib/ThemePage.svelte';
	import AddDialog from '#lib/add/AddDialog.svelte';
	import RulesDialog from '#lib/RulesDialog.svelte';
	import IconPicker from '#lib/IconPicker.svelte';
	import { addable, type AddFunction, type AddWidget, type Added } from '#lib/add/addable.ts';
	import { choicesOf, widgetFor, type ChoiceEdit } from '../../../widgets';
	import type { Variant } from '../../../widgets/base';

	// Every page is in the resources; a saved one replaces it until the push.
	let saved = $state<Page | null>(null);
	const stored = $derived.by(() => {
		const known = app.pages.find((p) => p.id === page.params.id);
		return saved && saved.id === page.params.id && (!known || saved.version > known.version) ? saved : known;
	});
	const manifest = $derived(stored && themeOf(stored));

	let draft = $state<Page | null>(null); // edit mode when set
	let preview = $state(false); // another theme's page, previewed while editing
	const editing = $derived(draft !== null);
	const shown = $derived(draft ?? stored);
	// Edit mode: the rule previewed ('all': every element, to place and set them).
	let previewRule = $state('all');
	let rulesOpen = $state(false);
	/** The draft's rules (`options.base.rules`), edited in « Règles de la page ». */
	const draftRules = $derived(rulesOf(draft));
	function setRules(rules: import('#lib/situation.ts').Rule[]) {
		if (!draft) return;
		draft.options = { ...draft.options, base: { ...draft.options?.base, rules } };
		// A removed rule leaves its elements' lists, and the preview.
		const ids = new Set(rules.map((r) => r.id));
		for (const e of draft.elements) {
			const own = baseOf(e).rules;
			if (own) e.options = { ...e.options, base: { ...baseOf(e), rules: own.filter((id) => id === 'default' || id === 'incident' || ids.has(id)) } };
		}
		if (previewRule !== 'all' && previewRule !== 'default' && !ids.has(previewRule)) previewRule = 'all';
	}
	// Hidden ones and those the person has no right on at all: in edit mode only. Only the
	// elements of the rule shown (CONTEXT-PAGES-DESIGN §2.2), or of the rule previewed.
	const elements = $derived(
		(shown?.elements ?? []).filter((e) =>
			editing ? previewRule === 'all' || inRule(e, previewRule) : !e.hidden && !denied(e, app.services) && inRule(e, ruleOf(shown!))
		)
	);
	const columns = $derived(shown?.layout === 'columns');
	const dirty = $derived(draft !== null && JSON.stringify(draft) !== JSON.stringify(stored));
	// Parents, and this terminal's owner for the profile given to it.
	const canEdit = $derived(!!stored && canEditProfile(profileOf(stored)));
	// A page of a fixed-format profile, on a desktop: shown in a frame of that format.
	const frame = $derived.by(() => {
		const format = stored ? profileById(profileOf(stored))?.format : undefined;
		return format && format !== 'desktop' && terminalType() === 'desktop' ? format : undefined;
	});
	// Base draws the page: Base pages, and theme pages whose theme failed to load.
	const inBase = $derived(!shown?.theme || !manifest);

	let announce = $state(''); // polite live region
	let error = $state('');
	let conflict = $state(false);
	let deleting = $state(false);
	let showHidden = $state(false);
	let editButton = $state<HTMLButtonElement | null>(null);
	let editHeading = $state<HTMLHeadingElement>();
	let barTitle = $state<HTMLInputElement | null>(null);

	const variantName: Record<Variant, () => string> = { tile: m.variant_tile, full: m.variant_full, value: m.variant_value };
	const capabilityName = (cap: string) => (m as unknown as Record<string, () => string>)[`cap_${cap}`]?.() ?? cap;
	const name = (e: Element) => elementName(e, app.services);
	const list = () => draft!.elements;
	const aspectName = (p: Page) => aspects.find((a) => a.id === p.aspect)?.name() ?? manifest?.aspects?.find((a) => a.id === p.aspect)?.name ?? p.aspect;
	const layoutName = (p: Page) => (p.theme ? p.layout : p.layout === 'columns' ? m.page_layout_columns() : m.page_layout_grid());

	// Elements this page can't draw (Base view), for the summary above the grid.
	const unshown = $derived(
		inBase && !editing ? elements.filter((e) => e.type !== 'app' && !(serviceOf(e, app.services) && elementSpec(e, serviceOf(e, app.services)!))) : []
	);

	// Coming from "create a page" or the App menu of a theme page: open the edit mode at once.
	$effect(() => {
		if (stored && canEdit && !draft && page.url.searchParams.has('edit')) {
			void goto(`/page/${stored.id}`, { replace: true });
			void startEdit();
		}
	});

	// --- edit mode ---

	async function startEdit() {
		draft = structuredClone($state.snapshot(stored!)) as Page;
		error = '';
		conflict = false;
		// A page of a loaded theme is edited in its theme, under the app's edit bar.
		preview = !!(draft.theme && manifest);
		announce = m.edit_started();
		await tick();
		(preview ? barTitle : editHeading)?.focus();
	}

	async function stopEdit(message: string) {
		draft = null;
		preview = false;
		target = null;
		error = '';
		conflict = false;
		announce = message;
		await tick();
		editButton?.focus();
	}

	async function save() {
		if (!draft!.title.trim()) {
			error = m.edit_title_required();
			return;
		}
		try {
			saved = await client.savePage($state.snapshot(draft!) as Page);
			await stopEdit(m.edit_saved());
		} catch (e) {
			conflict = e instanceof OpError && e.message.includes('changed meanwhile');
			error = conflict ? m.edit_conflict() : m.edit_failed({ detail: e instanceof Error ? e.message : String(e) });
		}
	}

	async function reloadAfterConflict() {
		saved = await client.page(draft!.id);
		await stopEdit(m.edit_reloaded());
	}

	async function deletePage() {
		try {
			await deletePageAndLinks(stored!.id);
			draft = null;
			await goto('/');
		} catch (e) {
			error = m.edit_failed({ detail: e instanceof Error ? e.message : String(e) });
		}
	}

	// Moving keeps the focus on the button used, so it can be pressed again.
	async function move(i: number, delta: -1 | 1) {
		const all = list();
		const j = i + delta;
		if (j < 0 || j >= all.length) return;
		[all[i], all[j]] = [all[j], all[i]];
		announce = m.card_moved({ name: name(all[j]), position: j + 1, total: all.length });
		await tick();
		document.getElementById(`${delta < 0 ? 'up' : 'down'}-${all[j].id}`)?.focus();
	}

	beforeNavigate((nav) => {
		if (!dirty) return;
		if (nav.willUnload) nav.cancel(); // the window asks itself
		else if (!confirm(m.edit_leave())) nav.cancel();
	});

	// --- settings of an element, in a full-screen dialog: changes go to the draft (the
	// dialog covers the page, so only its preview shows them); Cancel puts the element back ---

	let target = $state<number | null>(null);
	let before: Element | null = null;
	// Two tabs: what every element has (name, hidden), then what its widget adds.
	let settingsTab = $state<'common' | 'own'>('common');
	function openAt(i: number) {
		before = $state.snapshot(list()[i]) as Element;
		settingsTab = 'common';
		target = i;
	}
	/** The element has options of its own (its widget's), beyond name and hidden. */
	const hasOwn = (e: Element, service: Service | undefined) =>
		(!!service && e.type === 'service' && (!draft?.theme || actionable.has(service.capability))) ||
		choiceRows(e, service).length > 0 ||
		(!!draft?.theme && ((e.type === 'app' && e.name === 'navigation-group') || settingsOf(e).length > 0));
	function cancelSettings() {
		if (target !== null && before) list()[target] = before;
		void closeSettings();
	}
	const setBase = (changes: BaseOptions) => {
		const e = list()[target!];
		list()[target!] = withBase(e, { ...baseOf(e), ...changes });
	};

	function setVariant(variant: Variant) {
		const service = serviceOf(list()[target!], app.services);
		if (service) setBase({ variant, size: variantsOf(service)[variant]![0] });
	}

	/** The theme's preview asked for an element's settings. */
	const openSettings = (id: string) => {
		const i = list().findIndex((e) => e.id === id);
		if (i >= 0) openAt(i);
	};
	async function closeSettings() {
		const id = target !== null ? list()[target]?.id : undefined;
		target = null;
		await tick();
		if (id) document.getElementById(`set-${id}`)?.focus();
	}

	async function remove() {
		const i = target!;
		const all = list();
		const [removed] = all.splice(i, 1);
		target = null;
		announce = m.card_removed({ name: name(removed) });
		await tick();
		const next = all[Math.min(i, all.length - 1)];
		(next ? document.getElementById(`set-${next.id}`) : document.getElementById('add-card'))?.focus();
	}

	/** The theme's page editor placed an element (e.g. a cell of the Hex nest): kept in its theme options. */
	function placeElement(id: string, cell: unknown) {
		const e = list().find((x) => x.id === id);
		if (!e || !draft!.theme) return;
		e.options = { ...e.options, [draft!.theme]: { ...e.options?.[draft!.theme], cell } };
	}

	const local = (text: Record<string, string> | undefined) => (text ? (text[getLocale()] ?? text.fr ?? Object.values(text)[0] ?? '') : '');
	/** The element as its theme sees it (its widget), with the draft's options. */
	const asTheme = (e: Element) => themeElement(manifest!, { ...e, id: e.id || 'preview' }, app.services, app.pages);
	/** Element options the theme offers for this element: its widget's, and the page type's (THEMES.md, Settings). */
	const settingsOf = (e: Element): [string, ThemeOption][] =>
		manifest && draft?.theme ? elementSettings(manifest, asTheme(e).spec?.tag, pageTag(manifest, terminalType(), draft.layout)) : [];
	/** The theme's preview of an element (THEMES.md, Preview), else its widget, inert either way. */
	function themePreview(e: Element): { tag: string; props: Record<string, unknown> } | undefined {
		if (!manifest || !draft?.theme) return undefined;
		const element = asTheme(e);
		if (manifest.preview) return { tag: manifest.preview, props: { element, terminal: terminalType(), layout: draft.layout } };
		return element.spec;
	}
	function setThemeOption(key: string, value: string) {
		const e = list()[target!];
		const theme = draft!.theme;
		e.options = { ...e.options, [theme]: { ...e.options?.[theme], [key]: value } };
	}

	// --- "Add": every function the page's theme can show, per service ---

	let adding = $state(false);
	// Slot asked for by the theme's preview (an empty cell, a zone): the new elements go there.
	let addSlot = $state<AddSlot | null>(null);
	const addAt = (slot: AddSlot) => {
		addSlot = slot;
		adding = true;
	};
	$effect(() => {
		if (!adding) addSlot = null;
	});

	/** Format of the slot being filled: the theme's word for it, else its page type's; none for Base. */
	const addFormat = $derived(draft?.theme && manifest ? (addSlot?.format ?? manifest.pages?.find((p) => p.tag === pageTag(manifest!, terminalType(), draft!.layout))?.format) : undefined);
	const formatWords = (f: string | undefined) => (f === 'hex' ? m.format_hex() : f === 'rect' ? m.format_rect() : f);

	/** Base's name of a data widget. */
	const baseNames: Record<string, () => string> = {
		'eria-switch': m.widget_switch,
		'eria-number': m.widget_number,
		'eria-value': m.widget_value,
		'eria-choice': m.widget_choice,
		'eria-button': m.widget_button,
		'eria-journal': m.widget_journal
	};
	/** The widgets that draw an element: its theme's, else Base's (one per element). */
	function widgetsOf(e: Element, service: Service | undefined): AddWidget[] {
		if (draft?.theme && manifest) return widgetsFor(manifest, e, service, addFormat, getLocale());
		if (!service) return [];
		const spec = e.type === 'service' ? widgetFor(service) : elementSpec(e, service);
		if (!spec) return [];
		return [{ tag: spec.tag, name: e.type === 'service' ? capabilityName(service.capability) : (baseNames[spec.tag]?.() ?? spec.tag), available: true }];
	}

	/** Devices and their functions, plus the links to pages when the theme draws them. */
	const catalogue = $derived.by(() => {
		if (!adding) return { devices: [], hidden: 0 };
		const all = addable(app.services, widgetsOf, list(), capabilityName);
		const theme = draft?.theme;
		if (!theme) return all;
		const links: AddFunction[] = [];
		const link = (id: string, name: string, hint: string, element: Element) => {
			const widgets = widgetsOf(element, undefined);
			if (widgets.length) links.push({ id, name, hint, element, widgets });
		};
		// A group of links (accepts {app: "navigation-group"}): its pages are chosen in its settings.
		link('group', m.add_group(), m.add_group_hint(), { id: '', type: 'app', name: 'navigation-group', label: m.group_default(), options: { [theme]: { pages: [] } } });
		// A link to one page (accepts {app: "navigation"}): one per other page.
		for (const p of app.pages.filter((p) => p.id !== draft!.id)) {
			link(`page:${p.id}`, m.add_link({ title: p.title }), '', { id: '', type: 'app', name: 'navigation', label: p.title, options: { [theme]: { page: p.id } } });
		}
		if (links.length) all.devices.push({ id: 'pages', name: m.add_links(), family: 'pages', kind: m.add_pages_kind(), rooms: [], online: true, onPage: false, widgets: [], functions: links });
		return all;
	});

	/** The element added: its widget forced in a theme (several may draw it), the slot's cell and
	 * options for the first one, Base's defaults for a whole device. */
	function newElement({ element: e, widget }: Added, first: boolean): Element {
		let element: Element = { ...e, id: newId() };
		const theme = draft!.theme;
		if (theme) {
			element.widget = widget;
			const slot = addSlot && first ? { ...addSlot.options, ...(addSlot.cell !== null ? { cell: addSlot.cell } : {}) } : addSlot?.options;
			if (slot) element.options = { ...element.options, [theme]: { ...element.options?.[theme], ...slot } };
		}
		const service = serviceOf(element, app.services);
		if (service && element.type === 'service' && !theme) {
			const variant = widgetFor(service)!.props.variant as Variant;
			element = withBase(element, { variant, size: variantsOf(service)[variant]![0] });
		}
		return element;
	}
	/** The widget an element gives, for the window's preview: drawn by the theme, else by Base. */
	function addPreview(added: Added) {
		const e = newElement(added, true);
		if (draft?.theme) return themePreview(e);
		const service = serviceOf(e, app.services);
		return service ? elementSpec(e, service) : undefined;
	}

	// --- Group of links: checked pages, in the chosen order ---

	const groupPages = (e: Element): string[] => {
		const v = e.options?.[draft!.theme]?.pages;
		return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
	};
	/** Pages a group can link to: the chosen ones first, in their order, then the others. */
	function groupChoices(e: Element) {
		const chosen = groupPages(e);
		const others = app.pages.filter((p) => p.id !== draft!.id && !chosen.includes(p.id)).map((p) => p.id);
		return [...chosen, ...others].flatMap((id) => {
			const p = app.pages.find((x) => x.id === id);
			return p ? [{ id, title: p.title, checked: chosen.includes(id) }] : [];
		});
	}
	function setGroupPages(pages: string[]) {
		const e = list()[target!];
		const theme = draft!.theme;
		e.options = { ...e.options, [theme]: { ...e.options?.[theme], pages } };
	}
	function toggleGroupPage(id: string, checked: boolean) {
		const e = list()[target!];
		const chosen = groupPages(e).filter((x) => x !== id);
		setGroupPages(checked ? [...chosen, id] : chosen);
	}
	async function moveGroupPage(id: string, by: -1 | 1) {
		const chosen = [...groupPages(list()[target!])];
		const i = chosen.indexOf(id);
		const j = i + by;
		if (i < 0 || j < 0 || j >= chosen.length) return;
		[chosen[i], chosen[j]] = [chosen[j], chosen[i]];
		setGroupPages(chosen);
		const title = app.pages.find((p) => p.id === id)?.title ?? '';
		announce = m.group_moved({ title, n: j + 1, total: chosen.length });
		await tick();
		document.getElementById(`grp-${by < 0 ? 'up' : 'down'}-${id}`)?.focus();
	}

	// --- Choice: the property's values, renamed, hidden or reordered for this element ---

	const editKey = () => draft!.theme || 'base';
	const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
	/** Every value of the choice with its edit, in the element's order. */
	function choiceRows(e: Element, service: Service | undefined) {
		if (e.type !== 'property' || !service) return [];
		const all = choicesOf(service.properties[e.name] ?? {})?.choices ?? [];
		const edits = (e.options?.[editKey()]?.choices ?? []) as ChoiceEdit[];
		const known = edits.filter((x) => all.some((c) => same(c.value, x.value)));
		const rest = all.filter((c) => !known.some((x) => same(x.value, c.value))).map((c) => ({ value: c.value }) as ChoiceEdit);
		return [...known, ...rest].map((x) => ({ ...x, schemaLabel: all.find((c) => same(c.value, x.value))!.label, key: JSON.stringify(x.value) }));
	}
	function setChoices(rows: ChoiceEdit[]) {
		const e = list()[target!];
		const key = editKey();
		e.options = { ...e.options, [key]: { ...e.options?.[key], choices: rows.map(({ value, label, hidden, icon }) => ({ value, ...(label ? { label } : {}), ...(hidden ? { hidden } : {}), ...(icon ? { icon } : {}) })) } };
	}
	async function moveChoice(rows: ChoiceEdit[], i: number, by: -1 | 1) {
		const j = i + by;
		if (j < 0 || j >= rows.length) return;
		const next = [...rows];
		[next[i], next[j]] = [next[j], next[i]];
		setChoices(next);
		const r = next[j] as ChoiceEdit & { schemaLabel?: string; key?: string };
		announce = m.choice_moved({ label: r.label || r.schemaLabel || '', n: j + 1, total: next.length });
		await tick();
		document.getElementById(`ch-${by < 0 ? 'up' : 'down'}-${j}`)?.focus();
	}

	async function addElements(added: Added[]) {
		const elements = added.map((a, i) => newElement(a, i === 0));
		list().push(...elements);
		adding = false;
		announce = elements.length === 1 ? m.card_added({ name: name(elements[0]) }) : m.add_added_many({ count: elements.length });
		await tick();
		document.getElementById(`set-${elements[0].id}`)?.focus();
	}
</script>

{#snippet previewPicker(id: string)}
	{#if draftRules.length}
		<label for={id} class="sr-only">{m.rules_preview()}</label>
		<NativeSelect.Root {id} bind:value={previewRule}>
			<NativeSelect.Option value="all">{m.rules_preview_all()}</NativeSelect.Option>
			{#each draftRules as r (r.id)}<NativeSelect.Option value={r.id}>{m.rules_preview_one({ name: r.label })}</NativeSelect.Option>{/each}
			<NativeSelect.Option value="default">{m.rules_preview_one({ name: m.situation_default() })}</NativeSelect.Option>
		</NativeSelect.Root>
	{/if}
{/snippet}

{#snippet toolsOf(element: Element, i: number)}
	<div class="flex gap-1">
		<Button id="set-{element.id}" size="sm" variant="outline" class="flex-1" onclick={() => openAt(i)}
			>{m.card_settings()}<span class="sr-only"> {name(element)}</span></Button
		>
		<Button id="up-{element.id}" size="icon-sm" variant="outline" aria-disabled={i === 0} aria-label={m.card_up_named({ name: name(element) })} onclick={() => move(i, -1)}
			><ArrowUpIcon /></Button
		>
		<Button
			id="down-{element.id}"
			size="icon-sm"
			variant="outline"
			aria-disabled={i === elements.length - 1}
			aria-label={m.card_down_named({ name: name(element) })}
			onclick={() => move(i, 1)}><ArrowDownIcon /></Button
		>
	</div>
{/snippet}

{#if stored && manifest && (!draft || preview)}
	<!-- The page's theme draws it (and the draft, in preview). -->
	<ThemePage page={draft ?? stored} {manifest} {frame} {previewRule} onPlace={preview ? placeElement : undefined} onAdd={preview ? addAt : undefined} onSettings={preview ? openSettings : undefined} />
	{#if preview && draft}
		<!-- The app's edit bar over the theme (the same for every theme), beside the App menu. -->
		<section aria-labelledby="edit-bar-heading" class="fixed right-44 bottom-4 left-4 z-50 mx-auto flex max-w-3xl flex-wrap items-center gap-2 rounded-xl border bg-card p-2 text-card-foreground shadow-lg">
			<h2 id="edit-bar-heading" class="sr-only">{m.edit_heading()}</h2>
			{@render previewPicker('bar-preview')}
			<label for="bar-title" class="sr-only">{m.screen_title()}</label>
			<Input id="bar-title" bind:ref={barTitle} bind:value={draft.title} required autocomplete="off" class="min-w-40 flex-1" />
			<DropdownMenu.Root>
				<DropdownMenu.Trigger>
					{#snippet child({ props })}
						<Button {...props} variant="ghost" size="icon" aria-label={m.more()}><EllipsisIcon /></Button>
					{/snippet}
				</DropdownMenu.Trigger>
				<DropdownMenu.Content align="end" side="top">
					<DropdownMenu.Item onSelect={() => (preview = false)}>{m.edit_detailed()}</DropdownMenu.Item>
					<DropdownMenu.Item onSelect={() => (rulesOpen = true)}>{m.rules_open()}</DropdownMenu.Item>
					<DropdownMenu.Item variant="destructive" onSelect={() => (deleting = true)}>{m.screen_delete()}</DropdownMenu.Item>
				</DropdownMenu.Content>
			</DropdownMenu.Root>
			<Button variant="outline" onclick={() => stopEdit(m.edit_cancelled())}>{m.edit_cancel()}</Button>
			<Button onclick={save}>{m.edit_save()}</Button>
			<div role="alert" class="w-full empty:hidden">
				{#if error}
					<p class="px-1 font-semibold text-destructive">
						{error}
						{#if conflict}<Button variant="outline" size="sm" onclick={reloadAfterConflict}>{m.edit_reload()}</Button>{/if}
					</p>
				{/if}
			</div>
		</section>
	{/if}
{:else if !stored}
	{#if app.pages.length > 0}
		<h1 class="text-2xl font-bold">{m.screen_not_found()}</h1>
		<p><a class="underline" href="/">{m.nav_home()}</a></p>
	{/if}
{:else if shown}
	<p class="sr-only" role="status">{announce}</p>
	{#if !editing && ruleOf(shown) === 'incident' && situation.incident}
		<!-- An incident (CONTEXT-PAGES-DESIGN §3): the page shows its response actions under this banner. -->
		<p role="alert" class="mb-3 rounded-lg border-2 border-destructive bg-destructive/15 p-3 font-bold">
			{m.incident_banner({ title: situation.incident.title, time: new Date(situation.incident.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) })}
			{#if situation.incident.body}<span class="block font-normal">{situation.incident.body}</span>{/if}
		</p>
	{/if}

	{#if editing && draft}
		<h1 class="sr-only">{shown.title}</h1>
		<section aria-labelledby="edit-heading" class="sticky top-2 z-10 grid gap-3 rounded-lg border bg-card p-3 shadow-sm">
			<div class="flex flex-wrap items-center gap-2">
				<h2 id="edit-heading" tabindex="-1" bind:this={editHeading} class="mr-auto text-lg font-semibold">{m.edit_heading()}</h2>
				{@render previewPicker('edit-preview')}
				<DropdownMenu.Root>
					<DropdownMenu.Trigger>
						{#snippet child({ props })}
							<Button {...props} variant="ghost"><EllipsisIcon />{m.more()}</Button>
						{/snippet}
					</DropdownMenu.Trigger>
					<DropdownMenu.Content align="end">
						<DropdownMenu.Item onSelect={() => (rulesOpen = true)}>{m.rules_open()}</DropdownMenu.Item>
						<DropdownMenu.Item variant="destructive" onSelect={() => (deleting = true)}>{m.screen_delete()}</DropdownMenu.Item>
					</DropdownMenu.Content>
				</DropdownMenu.Root>
				{#if draft.theme}
					<Button variant="outline" onclick={() => (preview = true)}>{m.preview()}</Button>
				{/if}
				<Button variant="outline" onclick={() => stopEdit(m.edit_cancelled())}>{m.edit_cancel()}</Button>
				<Button onclick={save}>{m.edit_save()}</Button>
			</div>
			<div class="flex flex-wrap items-end gap-3">
				<Field.Field class="w-auto min-w-64">
					<Field.Label for="page-title">{m.screen_title()}</Field.Label>
					<Input id="page-title" bind:value={draft.title} required autocomplete="off" />
				</Field.Field>
				<ul class="flex flex-wrap gap-1.5 pb-2" aria-label={m.page_fixed()}>
					<li><Badge variant="secondary">{manifest ? [manifest.name, manifest.version].filter(Boolean).join(' ') : draft.theme || 'Base'}</Badge></li>
					<li><Badge variant="secondary">{aspectName(draft)}</Badge></li>
					<li><Badge variant="secondary">{layoutName(draft)}</Badge></li>
				</ul>
			</div>
			<div role="alert">
				{#if error}
					<p class="font-semibold text-destructive">
						{error}
						{#if conflict}<Button variant="outline" size="sm" onclick={reloadAfterConflict}>{m.edit_reload()}</Button>{/if}
					</p>
				{/if}
			</div>
		</section>
	{:else}
		<div class="flex flex-wrap items-center justify-between gap-3">
			<h1 class="text-2xl font-bold">{shown.title}</h1>
			{#if canEdit}<Button bind:ref={editButton} variant="outline" onclick={startEdit}>{m.edit_page()}</Button>{/if}
		</div>
	{/if}

	{#if unshown.length > 0}
		<Alert.Root>
			<InfoIcon />
			<Alert.Title>{m.page_unshown({ count: unshown.length })}</Alert.Title>
			{#if showHidden}
				<Alert.Description>
					<ul class="list-disc ps-5">{#each unshown as e (e.id)}<li>{name(e)}</li>{/each}</ul>
				</Alert.Description>
			{/if}
			<Alert.Action>
				<Button size="sm" variant="outline" aria-expanded={showHidden} onclick={() => (showHidden = !showHidden)}>{showHidden ? m.hide() : m.see()}</Button>
			</Alert.Action>
		</Alert.Root>
	{/if}

	{#if elements.length === 0}
		<p class="text-muted-foreground">{canEdit ? m.screen_empty_editable() : m.screen_empty()}</p>
	{/if}

	{#if editing && !inBase}
		<!-- Another theme: its look is in the preview; here, the ordered list. -->
		<ol class="grid gap-2">
			{#each elements as element, i (element.id)}
				<li class="flex flex-wrap items-center gap-3 rounded-lg border bg-card p-3">
					<span class="w-6 text-right text-muted-foreground tabular-nums" aria-hidden="true">{i + 1}</span>
					<span class="mr-auto font-semibold">{name(element)}{#if element.hidden}<span class="font-normal text-muted-foreground"> · {m.element_is_hidden()}</span>{/if}</span>
					{@render toolsOf(element, i)}
				</li>
			{/each}
		</ol>
	{:else}
		<ul class={columns ? 'columns' : 'card-grid'}>
			{#each elements as element, i (element.id)}
				{@const service = serviceOf(element, app.services)}
				{@const spec = service ? elementSpec(element, service) : undefined}
				{@const [w, h] = sizeOf(element)}
				<li class="flex flex-col gap-1.5" style:grid-column={columns ? undefined : `span ${w}`} style:grid-row={columns ? undefined : `span ${h}`}>
					<div class={['cell min-h-0 flex-1', editing && 'rounded-(--radius) outline-2 outline-offset-2 outline-input outline-dashed']} inert={editing}>
						{#if element.type === 'app' && element.name === 'navigation'}
							<nav class="nav-widget" aria-label={name(element)}>
								<ul>
									{#each app.pages as p (p.id)}<li><a href="/page/{p.id}">{p.title}</a></li>{/each}
								</ul>
							</nav>
						{:else if spec}
							<svelte:element this={spec.tag} {...spec.props}></svelte:element>
						{:else}
							<!-- Gone from the network, or not shown by Base. -->
							<div class="flex h-full flex-col justify-between rounded-(--radius) border border-dashed border-input p-3 text-muted-foreground">
								<span class="font-semibold text-foreground">{name(element)}</span>
								<span>{service || element.type === 'app' ? m.element_unsupported() : m.card_unavailable()}</span>
							</div>
						{/if}
					</div>
					{#if editing}{@render toolsOf(element, i)}{/if}
				</li>
			{/each}
		</ul>
	{/if}

	{#if editing}
		<Button id="add-card" variant="outline" class="justify-self-start border-dashed" onclick={() => (adding = true)}><PlusIcon />{m.card_add()}</Button>
	{/if}
{/if}

{#if draft}<RulesDialog bind:open={rulesOpen} bind:rules={() => draftRules, setRules} />{/if}
<AddDialog
	bind:open={adding}
	title={addSlot && addSlot.cell !== null ? m.add_title_cell({ page: draft?.title ?? '' }) : m.add_title({ page: draft?.title ?? '' })}
	devices={catalogue.devices}
	hidden={catalogue.hidden}
	theme={manifest?.name ?? 'Base'}
	format={formatWords(addFormat)}
	preview={addPreview}
	onadd={addElements}
/>

<!-- Closing otherwise than by « Valider » (Escape, ×) cancels. -->
<Dialog.Root open={target !== null} onOpenChange={(o) => !o && cancelSettings()}>
	<Dialog.Content class="top-0 left-0 flex h-dvh w-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 rounded-none p-0 sm:max-w-none">
		{#if draft && target !== null && draft.elements[target]}
			{@const el = draft.elements[target]}
			{@const service = serviceOf(el, app.services)}
			{@const base = baseOf(el)}
			<Dialog.Header class="border-b p-4 pe-12">
				<Dialog.Title>{m.card_settings_of({ name: name(el) })}</Dialog.Title>
				<Dialog.Description>{m.settings_live()}</Dialog.Description>
			</Dialog.Header>
			{@const look = themePreview(el)}
			<div class="grid min-h-0 flex-1 overflow-y-auto md:grid-cols-[20rem_minmax(0,1fr)] md:overflow-hidden">
			{#if look}
				<!-- The theme's preview: the widget in its frame, following the settings; never a control. -->
				<figure class="m-4 grid place-items-center self-start overflow-hidden rounded-lg border p-4" aria-label={m.settings_preview()} inert>
					<svelte:element this={look.tag} {...look.props}></svelte:element>
				</figure>
			{/if}
			{#snippet common()}
				<Field.Field>
					<Field.Label for="el-label">{m.card_label()}</Field.Label>
					<Input id="el-label" bind:value={() => draft!.elements[target!].label ?? '', (v) => (draft!.elements[target!].label = v)} placeholder={service?.label} autocomplete="off" aria-describedby="el-label-help" />
					<Field.Description id="el-label-help">{m.card_label_help()}</Field.Description>
				</Field.Field>
				<Field.Field orientation="horizontal">
					<Checkbox id="el-hidden" bind:checked={() => draft!.elements[target!].hidden ?? false, (v) => (draft!.elements[target!].hidden = v)} />
					<Field.Label for="el-hidden">{m.element_hidden()}</Field.Label>
				</Field.Field>
				<!-- Pages with rules, and the home page (its Incident actions, CONTEXT-PAGES-DESIGN §2.1). -->
				{#if draftRules.length || draft?.id === startPage()?.id}
					{@const own = baseOf(draft!.elements[target!]).rules}
					<Field.Set>
						<Field.Legend variant="label">{m.rules_appears()}</Field.Legend>
						<Field.Field orientation="horizontal">
							<Checkbox id="el-always" checked={!own} onCheckedChange={(on) => setBase({ rules: on ? undefined : [] })} aria-describedby="el-always-help" />
							<Field.Label for="el-always">{m.rules_always()}</Field.Label>
						</Field.Field>
						<Field.Description id="el-always-help">{m.rules_always_help()}</Field.Description>
						{#if own}
							{#each [...draftRules, { id: 'default', label: m.situation_default(), when: [] }, { id: 'incident', label: m.situation_incident(), when: [] }] as r (r.id)}
								<Field.Field orientation="horizontal">
									<Checkbox
										id="el-rule-{r.id}"
										checked={own.includes(r.id)}
										onCheckedChange={(on) => setBase({ rules: on ? [...own, r.id] : own.filter((x) => x !== r.id) })}
									/>
									<Field.Label for="el-rule-{r.id}">{r.label}</Field.Label>
								</Field.Field>
							{/each}
						{/if}
					</Field.Set>
				{/if}
			{/snippet}
			<div class="p-4 md:overflow-y-auto {look ? 'md:col-start-2 md:max-w-3xl' : 'md:col-span-2 md:mx-auto md:w-full md:max-w-2xl'}">
			{#if !hasOwn(el, service)}
				<Field.Group>{@render common()}</Field.Group>
			{:else}
			<Tabs.Root bind:value={settingsTab}>
				<Tabs.List>
					<Tabs.Trigger value="common">{m.settings_tab_common()}</Tabs.Trigger>
					<Tabs.Trigger value="own">{m.settings_tab_own()}</Tabs.Trigger>
				</Tabs.List>
				<Tabs.Content value="common"><Field.Group class="pt-4">{@render common()}</Field.Group></Tabs.Content>
				<Tabs.Content value="own"><Field.Group class="pt-4">
				{#if service && el.type === 'service' && !draft.theme}
					{@const variants = variantsOf(service)}
					{@const variant = base.variant ?? (Object.keys(variants)[0] as Variant)}
					{@const [w, h] = sizeOf(el)}
					<Field.Field>
						<Field.Label for="el-variant">{m.card_variant()}</Field.Label>
						<NativeSelect.Root id="el-variant" class="w-full" value={variant} onchange={(e) => setVariant(e.currentTarget.value as Variant)}>
							{#each Object.keys(variants) as v (v)}<NativeSelect.Option value={v}>{variantName[v as Variant]()}</NativeSelect.Option>{/each}
						</NativeSelect.Root>
					</Field.Field>
					<Field.Field>
						<Field.Label for="el-size">{m.card_size()}</Field.Label>
						<NativeSelect.Root
							id="el-size"
							class="w-full"
							value={`${w}x${h}`}
							onchange={(e) => setBase({ size: e.currentTarget.value.split('x').map(Number) as [number, number] })}
						>
							{#each variants[variant] ?? [] as [vw, vh] (`${vw}x${vh}`)}
								<NativeSelect.Option value={`${vw}x${vh}`}>{m.card_size_value({ w: vw, h: vh })}</NativeSelect.Option>
							{/each}
						</NativeSelect.Root>
					</Field.Field>
					{#if multiReading(service)}
						<Field.Set>
							<Field.Legend variant="label">{m.card_props()}</Field.Legend>
							{#each Object.keys(service.properties) as p (p)}
								<Field.Field orientation="horizontal">
									<Checkbox
										id="el-prop-{p}"
										checked={!base.props?.length || base.props.includes(p)}
										onCheckedChange={(checked) => {
											const all = Object.keys(service.properties);
											const current = base.props?.length ? base.props : all;
											const next = checked ? [...current, p] : current.filter((x) => x !== p);
											setBase({ props: all.filter((x) => next.includes(x)) });
										}}
									/>
									<Field.Label for="el-prop-{p}">{service.properties[p].title ?? p}</Field.Label>
								</Field.Field>
							{/each}
						</Field.Set>
					{/if}
				{/if}
				{#if service && el.type === 'service' && actionable.has(service.capability)}
					<!-- Every theme: Base asks in a dialog, Hex makes it a held (guarded) action. -->
					<Field.Field orientation="horizontal">
						<Checkbox
							id="el-confirm"
							checked={base.confirm ?? service.capability === 'GarageDoor'}
							onCheckedChange={(checked) => setBase({ confirm: checked })}
						/>
						<Field.Label for="el-confirm">{m.card_confirm()}</Field.Label>
					</Field.Field>
				{/if}
				{@const chRows = choiceRows(el, service)}
				{#if chRows.length}
					<Field.Set>
						<Field.Legend variant="label">{m.choices_title()}</Field.Legend>
						<Field.Description>{m.choices_help()}</Field.Description>
						<ul class="grid gap-2">
							{#each chRows as r, i (r.key)}
								<li class="flex flex-wrap items-center gap-2">
									<Checkbox
										id="ch-shown-{i}"
										aria-label={m.choice_shown({ value: r.schemaLabel })}
										checked={!r.hidden}
										onCheckedChange={(c) => setChoices(chRows.map((x, k) => (k === i ? { ...x, hidden: c !== true } : x)))}
									/>
									<Input
										class="flex-1"
										aria-label={m.choice_label({ value: r.schemaLabel })}
										value={r.label ?? ''}
										placeholder={r.schemaLabel}
										autocomplete="off"
										onchange={(e) => setChoices(chRows.map((x, k) => (k === i ? { ...x, label: e.currentTarget.value.trim() || undefined } : x)))}
									/>
									<Button
										id="ch-up-{i}"
										size="icon-sm"
										variant="outline"
										aria-disabled={i === 0}
										aria-label={m.card_up_named({ name: r.label || r.schemaLabel })}
										onclick={() => moveChoice(chRows, i, -1)}><ArrowUpIcon /></Button
									>
									<Button
										id="ch-down-{i}"
										size="icon-sm"
										variant="outline"
										aria-disabled={i === chRows.length - 1}
										aria-label={m.card_down_named({ name: r.label || r.schemaLabel })}
										onclick={() => moveChoice(chRows, i, 1)}><ArrowDownIcon /></Button
									>
									{#if draft.theme && manifest?.icons}
										<div class="w-full ps-6">
											<IconPicker
												id="ch-icon-{i}"
												tag={manifest.icons}
												value={r.icon ?? ''}
												label={r.label || r.schemaLabel}
												none={m.icon_none()}
												onchange={(v) => setChoices(chRows.map((x, k) => (k === i ? { ...x, icon: v || undefined } : x)))}
											/>
										</div>
									{/if}
								</li>
							{/each}
						</ul>
					</Field.Set>
				{/if}
				{#if draft.theme && el.type === 'app' && el.name === 'navigation-group'}
					{@const rows = groupChoices(el)}
					{@const count = rows.filter((r) => r.checked).length}
					<Field.Set>
						<Field.Legend variant="label">{m.group_pages()}</Field.Legend>
						<Field.Description>{m.group_pages_help()}</Field.Description>
						{#if rows.length === 0}
							<p class="text-muted-foreground">{m.group_no_pages()}</p>
						{/if}
						<ul class="grid gap-1">
							{#each rows as r, i (r.id)}
								<li class="flex items-center gap-2">
									<Checkbox id="grp-{r.id}" checked={r.checked} onCheckedChange={(c) => toggleGroupPage(r.id, c === true)} />
									<Field.Label for="grp-{r.id}" class="mr-auto font-normal">{r.title}</Field.Label>
									{#if r.checked}
										<Button
											id="grp-up-{r.id}"
											size="icon-sm"
											variant="outline"
											aria-disabled={i === 0}
											aria-label={m.card_up_named({ name: r.title })}
											onclick={() => moveGroupPage(r.id, -1)}><ArrowUpIcon /></Button
										>
										<Button
											id="grp-down-{r.id}"
											size="icon-sm"
											variant="outline"
											aria-disabled={i === count - 1}
											aria-label={m.card_down_named({ name: r.title })}
											onclick={() => moveGroupPage(r.id, 1)}><ArrowDownIcon /></Button
										>
									{/if}
								</li>
							{/each}
						</ul>
					</Field.Set>
				{/if}
				{#if draft.theme && settingsOf(el).length}
					<h3 class="pt-2 font-semibold">{m.settings_look()}</h3>
				{/if}
				{#if draft.theme}
					{#each settingsOf(el) as [key, o] (key)}
						{@const current = String(el.options?.[draft.theme]?.[key] ?? o.default ?? '')}
						{#if o.kind === 'icon' && manifest?.icons}
							<Field.Field>
								<Field.Label for="el-opt-{key}">{local(o.label)}</Field.Label>
								<IconPicker id="el-opt-{key}" tag={manifest.icons} value={current} label={name(el)} none={m.icon_auto()} onchange={(v) => setThemeOption(key, v)} />
							</Field.Field>
						{:else if o.choices?.some((c) => c.swatch)}
							<!-- Colors: a swatch and its name, never the color alone. -->
							<Field.Set>
								<Field.Legend variant="label">{local(o.label)}</Field.Legend>
								<RadioGroup.Root value={current} onValueChange={(v) => setThemeOption(key, v)} class="grid grid-cols-2 gap-1">
									{#each o.choices as c (c.value)}
										<Label for="el-opt-{key}-{c.value}" class="flex min-h-11 items-center gap-2 rounded-md border border-input px-2 font-normal has-data-checked:border-primary has-data-checked:ring-1 has-data-checked:ring-primary">
											<RadioGroup.Item value={c.value} id="el-opt-{key}-{c.value}" />
											<span class="size-5 shrink-0 rounded-full border" style:background={c.swatch ?? 'transparent'} aria-hidden="true"></span>
											{local(c.label)}
										</Label>
									{/each}
								</RadioGroup.Root>
							</Field.Set>
						{:else}
							<Field.Field>
								<Field.Label for="el-opt-{key}">{local(o.label)}</Field.Label>
								{#if o.choices}
									<NativeSelect.Root id="el-opt-{key}" class="w-full" value={current} onchange={(e) => setThemeOption(key, e.currentTarget.value)}>
										{#each o.choices as c (c.value)}<NativeSelect.Option value={c.value}>{local(c.label)}</NativeSelect.Option>{/each}
									</NativeSelect.Root>
								{:else}
									<Input id="el-opt-{key}" value={current} onchange={(e) => setThemeOption(key, e.currentTarget.value)} autocomplete="off" />
								{/if}
							</Field.Field>
						{/if}
					{/each}
				{/if}
				</Field.Group></Tabs.Content>
			</Tabs.Root>
			{/if}
			</div>
			</div>
			<Dialog.Footer class="m-0 flex-row justify-between rounded-none px-6 py-4">
				<Button variant="outline" class="border-destructive text-destructive" onclick={remove}>{m.card_remove()}</Button>
				<div class="flex gap-2">
					<Button variant="outline" onclick={cancelSettings}>{m.edit_cancel()}</Button>
					<Button onclick={closeSettings}>{m.card_apply()}</Button>
				</div>
			</Dialog.Footer>
		{/if}
	</Dialog.Content>
</Dialog.Root>

<AlertDialog.Root bind:open={deleting}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{m.screen_delete()}</AlertDialog.Title>
			<AlertDialog.Description>{m.screen_confirm_delete({ title: stored?.title ?? '' })}</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{m.edit_cancel()}</AlertDialog.Cancel>
			<AlertDialog.Action variant="destructive" onclick={deletePage}>{m.screen_delete()}</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>

<style>
	.cell > :global(*) {
		block-size: 100%;
	}
	.columns {
		columns: 18rem;
		column-gap: 0.75rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.columns > li {
		break-inside: avoid;
		margin-block-end: 0.75rem;
	}
	.nav-widget ul {
		display: grid;
		gap: 0.25rem;
		margin: 0;
		padding: 0.625rem 0.875rem;
		border: 1px solid var(--input);
		border-radius: var(--radius);
		background: var(--card);
		list-style: none;
	}
	.nav-widget a {
		display: block;
		min-block-size: 2.75rem;
		padding-block: 0.625rem;
		font-weight: 600;
	}
</style>
