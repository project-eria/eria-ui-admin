<script lang="ts">
	// A page drawn by its theme (PLAN §5.000, THEMES.md): the app gives the page
	// type its elements with their widgets, and answers its events. Sign-in,
	// sign-out confirmation and saving stay with the app. In the page editor
	// (`onPlace`), the page type is in edit mode and reports where an element goes.
	import { goto } from '$app/navigation';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import type { Page } from './client/eria';
	import { app, signOut, terminalType } from './state.svelte.ts';
	import { markRead, visibleNotices } from './notices.svelte.ts';
	import { pageTag, themeBase, themeElement, withDefaults, type ThemeManifest } from './theme';
	import { m } from './paraglide/messages.js';

	let {
		page,
		manifest,
		onPlace,
		onAdd,
		onSettings
	}: {
		page: Page;
		manifest: ThemeManifest;
		onPlace?: (element: string, cell: unknown) => void;
		/** A new element in `cell`: the app opens its « Ajouter » window. */
		onAdd?: (cell: unknown) => void;
		/** The theme asks for an element's settings (edit mode). */
		onSettings?: (element: string) => void;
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
		notices: visibleNotices()
	});

	// The theme dresses the app's panels opened over its page (THEMES.md, Panels): CSS only.
	$effect(() => {
		if (!manifest.panels) return;
		const link = document.createElement('link');
		link.rel = 'stylesheet';
		link.href = `${themeBase()}${manifest.id}/${manifest.panels}`;
		document.head.append(link);
		return () => link.remove();
	});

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
			// Edit mode: the settings panel of an element (remove, hide…).
			'eria-settings': (e) => onSettings?.((e as CustomEvent<{ element: string }>).detail.element),
			// The theme showed these notifications to the person.
			'eria-notices-read': (e) => markRead((e as CustomEvent<{ ids: string[] }>).detail.ids),
			// Edit mode: an empty cell asks for a new element there.
			'eria-add': (e) => {
				onAdd?.((e as CustomEvent<{ cell: unknown }>).detail.cell);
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
