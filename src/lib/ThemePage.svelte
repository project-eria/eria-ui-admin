<script lang="ts">
	// A page drawn by the terminal's theme (PLAN §5.00): the app gives the
	// page type its elements with their widgets, and follows its events.
	import { goto } from '$app/navigation';
	import type { Page } from './client/eria';
	import { app, terminalType } from './state.svelte.ts';
	import { pageTag, themeElement, withDefaults, type ThemeManifest } from './theme';

	let { page, manifest }: { page: Page; manifest: ThemeManifest } = $props();
	let box = $state<HTMLDivElement>();

	const tag = $derived(pageTag(manifest, terminalType(), page.layout)!);
	const pageProps = $derived({
		page,
		elements: page.elements.filter((e) => !e.hidden).map((e) => themeElement(manifest, e, app.services)),
		options: withDefaults(manifest, 'page', page.options?.[manifest.id]),
		themeOptions: withDefaults(manifest, 'theme', undefined),
		terminal: terminalType(),
		session: { signedIn: app.me != null && (app.me.level ?? 9) < 9, name: app.me?.name ?? '', level: app.me?.level ?? 9 },
		pages: app.pages.map((p) => ({ id: p.id, title: p.title }))
	});

	// The theme draws the whole window.
	$effect(() => {
		app.fullscreen = true;
		return () => (app.fullscreen = false);
	});

	$effect(() => {
		const el = box!;
		const navigate = (e: Event) => void goto(`/page/${(e as CustomEvent<{ page: string }>).detail.page}`);
		const signIn = () => void goto('/login');
		el.addEventListener('eria-navigate', navigate);
		el.addEventListener('eria-signin', signIn);
		return () => {
			el.removeEventListener('eria-navigate', navigate);
			el.removeEventListener('eria-signin', signIn);
		};
	});
</script>

<div bind:this={box}>
	<svelte:element this={tag} {...pageProps}></svelte:element>
</div>
