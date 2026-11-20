<script lang="ts">
	// A page drawn by its theme (PLAN §5.000, THEMES.md): the app gives the page
	// type its elements with their widgets, and answers its events. Sign-in,
	// sign-out confirmation and saving stay with the app. In the page editor
	// (`onPlace`), the page type is in edit mode and reports where an element goes.
	import { goto } from '$app/navigation';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import type { Page } from './client/eria';
	import type { Addable } from '../sdk/index';
	import { app, canManagePages, deletePageAndLinks, signOut, startPage, terminalType } from './state.svelte.ts';
	import { client } from './client/eria';
	import { markRead, visibleNotices } from './notices.svelte.ts';
	import { pagePlan, pageTag, themeElement, withDefaults, type ElementChanges, type ThemeManifest } from './theme';
	import { m } from './paraglide/messages.js';

	let {
		page,
		manifest,
		onPlace,
		onAdd,
		onSettings,
		onSet,
		onRemove,
		addable,
		onPageDeleted
	}: {
		page: Page;
		manifest: ThemeManifest;
		onPlace?: (element: string, cell: unknown) => void;
		/** A new element in `cell`: the device and function chosen in the theme's own panel, else the app's window. */
		onAdd?: (cell: unknown, device?: string, fn?: string) => void;
		/** The theme asks for an element's settings (edit mode). */
		onSettings?: (element: string) => void;
		/** The theme's own settings panel changed an element (edit mode). */
		onSet?: (element: string, changes: ElementChanges) => void;
		/** The theme's own settings panel removed an element (edit mode). */
		onRemove?: (element: string) => void;
		/** What can be added (edit mode), for a theme that draws its own « Ajouter » panel. */
		addable?: Addable;
		/** A page was deleted from the theme's panels (the editor drops its draft). */
		onPageDeleted?: (page: string) => void;
	} = $props();
	let box = $state<HTMLDivElement>();
	let leaving = $state(false);

	const tag = $derived(pageTag(manifest, terminalType(), page.layout)!);
	const pageProps = $derived({
		page,
		// In edit mode the hidden ones too (marked `hidden`), to show and unhide them.
		elements: page.elements.filter((e) => onPlace || !e.hidden).map((e) => themeElement(manifest, e, app.services, app.pages)),
		options: withDefaults(manifest, 'page', page.options?.[manifest.id]),
		themeOptions: withDefaults(manifest, 'theme', undefined),
		terminal: terminalType(),
		session: { signedIn: app.me != null && (app.me.level ?? 9) < 9, name: app.me?.name ?? '', level: app.me?.level ?? 9 },
		pages: app.pages.map((p) => ({ id: p.id, title: p.title })),
		editing: onPlace !== undefined,
		notices: visibleNotices(),
		addable: onPlace ? addable : undefined,
		// For the theme's page panels (THEMES.md « Pages »): who may manage the pages only.
		plan: manifest.pagePanels && canManagePages() ? pagePlan(app.pages, startPage()?.id) : undefined
	});

	// The app asks the theme page to open one of its page panels (App menu, edit bar).
	$effect(() => {
		const request = app.themePanel;
		const el = box?.firstElementChild;
		if (!request || !el) return;
		app.themePanel = null;
		el.dispatchEvent(new CustomEvent('eria-open', { detail: request }));
	});

	/** A failure of the page panels, shown as the app's error toasts. */
	const failed = (label: string, e: unknown) =>
		document.dispatchEvent(new CustomEvent('eria-error', { detail: { label, message: e instanceof Error ? e.message : String(e) } }));

	// The theme draws the whole window.
	$effect(() => {
		app.fullscreen = true;
		return () => (app.fullscreen = false);
	});

	$effect(() => {
		const el = box!;
		const handlers: Record<string, (e: Event) => void> = {
			'eria-navigate': (e) => {
				if (!onPlace) void goto(`/page/${(e as CustomEvent<{ page: string }>).detail.page}`);
			},
			'eria-signin': () => void goto('/login'),
			// The theme asks, the app confirms (a theme never signs anyone out by itself).
			'eria-signout': () => (leaving = true),
			'eria-place': (e) => {
				const { element, cell } = (e as CustomEvent<{ element: string; cell: unknown }>).detail;
				onPlace?.(element, cell);
			},
			// Edit mode: the theme's own settings panel changed or removed an element.
			'eria-element-set': (e) => {
				const { element, ...changes } = (e as CustomEvent<{ element: string } & ElementChanges>).detail;
				onSet?.(element, changes);
			},
			'eria-element-remove': (e) => onRemove?.((e as CustomEvent<{ element: string }>).detail.element),
			// Edit mode: the settings panel of an element (remove, hide…).
			'eria-settings': (e) => onSettings?.((e as CustomEvent<{ element: string }>).detail.element),
			// The theme showed these notifications to the person.
			'eria-notices-read': (e) => markRead((e as CustomEvent<{ ids: string[] }>).detail.ids),
			// Page panels (THEMES.md « Pages »): the theme asked, confirmed where needed.
			'eria-page-create': async (e) => {
				const { title, layout } = (e as CustomEvent<{ title: string; layout: string }>).detail;
				if (!canManagePages() || !title?.trim()) return;
				try {
					const created = await client.savePage({ title: title.trim(), theme: manifest.id, aspect: page.aspect, layout, elements: [], options: {} });
					await goto(`/page/${created.id}?edit`);
				} catch (err) {
					failed(title, err);
				}
			},
			'eria-page-edit': (e) => {
				if (canManagePages()) void goto(`/page/${(e as CustomEvent<{ page: string }>).detail.page}?edit`);
			},
			'eria-page-delete': async (e) => {
				const id = (e as CustomEvent<{ page: string }>).detail.page;
				if (!canManagePages()) return;
				try {
					await deletePageAndLinks(id);
					onPageDeleted?.(id);
					if (id === page.id) await goto('/', { replace: true });
				} catch (err) {
					failed(app.pages.find((p) => p.id === id)?.title ?? id, err);
				}
			},
			// Edit mode: an empty cell asks for a new element there.
			'eria-add': (e) => {
				const { cell, device, function: fn } = (e as CustomEvent<{ cell: unknown; device?: string; function?: string }>).detail;
				onAdd?.(cell, device, fn);
			}
		};
		for (const [name, handler] of Object.entries(handlers)) el.addEventListener(name, handler);
		return () => {
			for (const [name, handler] of Object.entries(handlers)) el.removeEventListener(name, handler);
		};
	});
</script>

<div bind:this={box}>
	<svelte:element this={tag} {...pageProps}></svelte:element>
</div>

<AlertDialog.Root bind:open={leaving}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{m.sign_out()}</AlertDialog.Title>
			<AlertDialog.Description>{m.sign_out_confirm({ name: app.me?.name ?? '' })}</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{m.edit_cancel()}</AlertDialog.Cancel>
			<AlertDialog.Action onclick={() => void signOut()}>{m.sign_out()}</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
