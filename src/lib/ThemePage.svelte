<script lang="ts">
	// A page drawn by its theme (PLAN §5.000, THEMES.md): the app gives the page
	// type its elements with their widgets, and answers its events. Sign-in,
	// sign-out confirmation and saving stay with the app. In the page editor
	// (`onPlace`), the page type is in edit mode and reports where an element goes.
	// `frame`: a profile of another format shown on a desktop (a parent making
	// it): the page at that format's size in a frame, instead of the whole window.
	import { goto } from '$app/navigation';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import type { Page, ProfileFormat } from './client/eria';
	import { app, pagesOf, profileOf, signOut, terminalType } from './state.svelte.ts';
	import { formatName, frameSize } from './profiles';
	import { markRead, visibleNotices } from './notices.svelte.ts';
	import { pageTag, themeBase, themeElement, withDefaults, type AddSlot, type ThemeManifest } from './theme';
	import { denied, inRule } from './elements';
	import { ruleOf, situation } from './situation.svelte.ts';
	import { m } from './paraglide/messages.js';

	let {
		page,
		manifest,
		onPlace,
		onAdd,
		onSettings,
		frame,
		previewRule = 'all'
	}: {
		page: Page;
		manifest: ThemeManifest;
		onPlace?: (element: string, cell: unknown) => void;
		/** A new element in a slot: the app opens its « Ajouter » window. */
		onAdd?: (slot: AddSlot) => void;
		/** The theme asks for an element's settings (edit mode). */
		onSettings?: (element: string) => void;
		/** Shown in a frame of this profile format (else the theme draws the whole window). */
		frame?: ProfileFormat;
		/** Edit mode: the rule previewed ('all': every element, to place and set them). */
		previewRule?: string;
	} = $props();
	let box = $state<HTMLDivElement>();
	let leaving = $state(false);

	const screen = $derived(frame ?? terminalType());
	const size = $derived(frame ? frameSize(frame) : null);
	// The frame shrinks to fit the window (a tablet or a TV on a computer screen).
	let windowWidth = $state(0);
	let windowHeight = $state(0);
	const zoom = $derived(size ? Math.max(0.2, Math.min(1, (windowWidth - 320) / size.width, (windowHeight - 140) / size.height)) : 1);
	const tag = $derived(pageTag(manifest, screen, page.layout)!);
	const rule = $derived(ruleOf(page));
	// A page type that places by the rules gets every element and filters itself (lot C).
	const byRules = $derived(manifest.pages?.find((p) => p.tag === tag)?.rules === true);
	const pageProps = $derived({
		page,
		// In edit mode the hidden ones too (marked `hidden`), to show and unhide them.
		// Hidden ones and those the person has no right on at all: in edit mode only. Only the
		// elements of the rule shown (CONTEXT-PAGES-DESIGN §2.2), or of the rule previewed.
		elements: page.elements
			.filter((e) =>
				onPlace
					? byRules || previewRule === 'all' || inRule(e, previewRule)
					: !e.hidden && !denied(e, app.services) && (byRules || inRule(e, rule))
			)
			.map((e) => themeElement(manifest, e, app.services, app.pages)),
		options: withDefaults(manifest, 'page', page.options?.[manifest.id]),
		themeOptions: withDefaults(manifest, 'theme', undefined),
		terminal: screen,
		session: { signedIn: app.me != null && (app.me.level ?? 9) < 9, name: app.me?.name ?? '', level: app.me?.level ?? 9 },
		// The pages a link may open: those of its profile.
		pages: pagesOf(profileOf(page)).map((p) => ({ id: p.id, title: p.title })),
		editing: onPlace !== undefined,
		notices: visibleNotices(),
		// The rule of the page's content shown (CONTEXT-PAGES-DESIGN §3).
		rule: onPlace ? previewRule : rule,
		// The alert behind the Incident rule: its cause, for the page's centre and banner.
		incident: !onPlace && rule === 'incident' ? situation.incident : null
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

	// The theme draws the whole window (not in a frame: the app's frame stays around).
	$effect(() => {
		if (frame) return;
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
				const { cell = null, format, options } = (e as CustomEvent<Partial<AddSlot>>).detail ?? {};
				onAdd?.({ cell, ...(typeof format === 'string' ? { format } : {}), ...(options && typeof options === 'object' ? { options } : {}) });
			}
		};
		for (const [name, handler] of Object.entries(handlers)) el.addEventListener(name, handler);
		return () => {
			for (const [name, handler] of Object.entries(handlers)) el.removeEventListener(name, handler);
		};
	});
</script>

<svelte:window bind:innerWidth={windowWidth} bind:innerHeight={windowHeight} />
{#if size && frame}
	<div class="flex flex-col items-center gap-3 py-2">
		<p class="rounded-full border bg-card px-3 py-1 text-sm">{m.profiles_framed({ format: formatName(frame), width: size.width, height: size.height })}</p>
		<!-- The frame is the containing block of the page's fixed parts (translateZ); the page fills it. -->
		<div
			bind:this={box}
			class="overflow-hidden rounded-[2rem] border-8 border-zinc-800 shadow-xl [transform:translateZ(0)]"
			style="width: {size.width}px; height: {size.height}px; zoom: {zoom}"
		>
			<!-- ponytail: the theme's media queries still follow the window; a frame by iframe if they matter. -->
			<svelte:element this={tag} {...pageProps} style="min-block-size: 100%; block-size: 100%"></svelte:element>
		</div>
	</div>
{:else}
	<div bind:this={box}>
		<svelte:element this={tag} {...pageProps}></svelte:element>
	</div>
{/if}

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
