<script lang="ts">
	// Pages (admin, PLAN §5.000, design screen 6 of lot 21): the pages of the
	// terminal profile shown, and the wizard that creates one in it (its theme
	// and aspect are the profile's: only the layout and title are asked).
	// Without profiles (an older server), every page and the whole wizard.
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import * as RadioGroup from '#lib/components/ui/radio-group/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { client, type Page } from '#lib/client/eria.ts';
	import { app, pagesOf, shownProfile, startPage } from '#lib/state.svelte.ts';
	import { formatName } from '#lib/profiles.ts';
	import { aspects } from '#lib/themes.ts';
	import { sizeOf } from '#lib/elements.ts';
	import { m } from '#lib/paraglide/messages.js';

	// Themes on the server (its signed archives), for the wizard and the cards.
	type ServerTheme = Awaited<ReturnType<typeof client.themes>>[number];
	let available = $state<ServerTheme[]>([]);
	const usable = $derived(available.filter((t) => !t.error));
	onMount(async () => {
		try {
			available = await client.themes();
		} catch {
			// cards fall back on the themes the app loaded
		}
		// « Nouvelle page » from the App menu of a theme page: the wizard, in that theme and aspect.
		const asked = page.url.searchParams.get('new');
		if (asked === null) return;
		void goto('/pages', { replace: true });
		start();
		if (asked && known(asked)) {
			chooseTheme(asked);
			themeAspect = page.url.searchParams.get('aspect') || themeAspect;
			void go(2);
		}
	});
	const profile = $derived(shownProfile());
	const shown = $derived(profile ? pagesOf(profile.id) : app.pages);
	const homeId = $derived(profile ? (startPage()?.id ?? '') : app.homePage);
	// The profile's start page (the house's, with an older server).
	let homeStatus = $state('');
	async function setHome(id: string) {
		try {
			if (profile) await client.saveTerminalProfile({ ...profile, homePage: id });
			else await client.setHomePage(id);
			homeStatus = m.home_page_saved({ title: app.pages.find((p) => p.id === id)?.title ?? m.home_page_first() });
		} catch (e) {
			homeStatus = m.edit_failed({ detail: e instanceof Error ? e.message : String(e) });
		}
	}
	const known = (id: string) => available.find((t) => t.id === id);
	// With the installed version (« Hex 0.3.0 »), to tell which one the house serves.
	const themeName = (id: string) =>
		id ? [app.themes[id]?.name ?? known(id)?.name ?? id, app.themes[id]?.version].filter(Boolean).join(' ') : 'Base';
	const aspectName = (p: Page) =>
		p.theme
			? ((app.themes[p.theme]?.aspects ?? known(p.theme)?.aspects)?.find((a) => a.id === p.aspect)?.name ?? p.aspect)
			: (aspects.find((a) => a.id === p.aspect)?.name() ?? p.aspect);
	const unverified = (id: string) => (app.themes[id]?.verified ?? known(id)?.report) === false;
	const layoutName = (theme: string, layout: string) => (theme ? layout : layout === 'columns' ? m.page_layout_columns() : m.page_layout_grid());

	// --- wizard ---

	const steps = [m.wizard_theme, m.wizard_aspect, m.wizard_layout, m.wizard_title];
	let open = $state(false);
	let step = $state(0);
	let theme = $state('');
	let palette = $state('ardoise');
	let scheme = $state('auto');
	let themeAspect = $state('');
	let layout = $state('grid');
	let title = $state('');
	let error = $state('');
	let stepHeading = $state<HTMLElement | null>(null);

	const manifest = $derived(theme ? known(theme) : undefined);
	const layouts = $derived(manifest ? (manifest.layouts ?? []).map((id) => ({ id, name: id.charAt(0).toUpperCase() + id.slice(1) })) : [
		{ id: 'grid', name: m.page_layout_grid(), help: m.page_layout_grid_help() },
		{ id: 'columns', name: m.page_layout_columns(), help: m.page_layout_columns_help() }
	]);
	const aspect = $derived(manifest ? themeAspect : scheme === 'auto' ? palette : `${palette}-${scheme}`);

	function start() {
		step = 0;
		theme = '';
		palette = 'ardoise';
		scheme = 'auto';
		layout = 'grid';
		title = '';
		error = '';
		open = true;
		// In a profile: its theme and aspect, straight to the layout.
		if (profile) {
			chooseTheme(profile.theme);
			themeAspect = profile.aspect;
			void go(2);
		}
	}

	function chooseTheme(id: string) {
		theme = id;
		themeAspect = known(id)?.aspects[0]?.id ?? '';
		layout = id ? (known(id)?.layouts?.[0] ?? '') : 'grid';
	}

	// The step heading takes the focus, so a screen reader hears where it is.
	async function go(to: number) {
		step = to;
		error = '';
		await Promise.resolve();
		stepHeading?.focus();
	}

	async function create(e: SubmitEvent) {
		e.preventDefault();
		if (step < steps.length - 1) return go(step + 1);
		if (!title.trim()) {
			error = m.edit_title_required();
			return;
		}
		try {
			const page = await client.savePage({ title, theme, aspect, layout, elements: [], options: {}, terminalProfile: profile?.id });
			open = false;
			await goto(`/page/${page.id}?edit`);
		} catch (err) {
			error = m.edit_failed({ detail: err instanceof Error ? err.message : String(err) });
		}
	}
</script>

{#snippet choice(group: string, id: string, name: string, help?: string)}
	<Label for="{group}-{id}" class="flex items-center gap-3 rounded-lg border border-input p-3 font-normal has-data-checked:border-primary has-data-checked:ring-1 has-data-checked:ring-primary">
		<RadioGroup.Item value={id} id="{group}-{id}" aria-describedby={help ? `${group}-${id}-help` : undefined} />
		<span class="grid">
			<span class="font-semibold">{name}</span>
			{#if help}<span id="{group}-{id}-help" class="text-muted-foreground">{help}</span>{/if}
		</span>
	</Label>
{/snippet}

<div class="flex flex-wrap items-end gap-2">
	<div class="mr-auto grid gap-1">
		<h1 class="text-2xl font-bold">{m.nav_screens()}</h1>
		<p class="text-muted-foreground">
			{#if profile}{m.pages_plan_profile({ name: profile.name, format: formatName(profile.format) })} · {/if}{m.pages_intro()}
		</p>
	</div>
	<Button variant="outline" onclick={() => (app.pagesPlan = true)}>{m.pages_plan()}</Button>
	<Button onclick={start}><PlusIcon />{m.screen_new()}</Button>
</div>
<p class="sr-only" role="status">{homeStatus}</p>

{#if shown.length > 0}
	<Field.Field class="max-w-md">
		<Field.Label for="house-home">{profile ? m.pages_plan_home() : m.home_page_house_label()}</Field.Label>
		<NativeSelect.Root id="house-home" class="w-full" value={profile ? profile.homePage : app.homePage} onchange={(e) => setHome(e.currentTarget.value)} aria-describedby={profile ? undefined : "house-home-help"}>
			<NativeSelect.Option value="">{m.home_page_first()}</NativeSelect.Option>
			{#each shown as p (p.id)}<NativeSelect.Option value={p.id}>{p.title}</NativeSelect.Option>{/each}
		</NativeSelect.Root>
		{#if !profile}<Field.Description id="house-home-help">{m.home_page_house_help()}</Field.Description>{/if}
	</Field.Field>
{/if}

{#if shown.length === 0}
	<p class="text-muted-foreground">{m.screens_none()}</p>
{:else}
	<ul class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
		{#each shown as p (p.id)}
			<li>
				<Card.Root class="relative h-full gap-3 py-4">
					<Card.Content class="grid gap-3 px-4">
						<!-- Thumbnail: the first elements on a small grid. -->
						<div class="grid h-14 grid-cols-4 gap-0.5 overflow-hidden rounded-md bg-muted p-1" aria-hidden="true">
							{#each p.elements.slice(0, 8) as e (e.id)}
								<span class="rounded-sm bg-border" style:grid-column="span {Math.min(sizeOf(e)[0], 4)}"></span>
							{/each}
						</div>
						<div class="grid gap-0.5">
							<h2 class="text-lg font-semibold"><a href="/page/{p.id}" class="after:absolute after:inset-0">{p.title}</a></h2>
							<span class="text-muted-foreground">{m.pages_count({ count: p.elements.length })}</span>
						</div>
						<ul class="flex flex-wrap gap-1.5" aria-label={m.page_fixed()}>
							{#if p.id === homeId}<li><Badge>{m.home_page_badge()}</Badge></li>{/if}
							<li><Badge variant="secondary">{themeName(p.theme)}</Badge></li>
							{#if p.theme && unverified(p.theme)}<li><Badge variant="outline" class="border-warning text-warning">{m.theme_unverified()}</Badge></li>{/if}
							<li><Badge variant="secondary">{aspectName(p)}</Badge></li>
							<li><Badge variant="secondary">{layoutName(p.theme, p.layout)}</Badge></li>
						</ul>
					</Card.Content>
				</Card.Root>
			</li>
		{/each}
	</ul>
{/if}

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-lg">
		<form onsubmit={create} class="grid gap-4">
			<Dialog.Header>
				<Dialog.Title>{m.screen_new()}</Dialog.Title>
				<ol class="flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground">
					{#each steps as s, i (i)}
						<li aria-current={i === step ? 'step' : undefined} class={i === step ? 'font-semibold text-foreground' : ''}>
							{i + 1}. {s()}{#if i < step}<span aria-hidden="true"> ✓</span><span class="sr-only"> {m.wizard_done()}</span>{/if}
						</li>
					{/each}
				</ol>
			</Dialog.Header>

			{#if step === 0}
				<Field.Set>
					<Field.Legend bind:ref={stepHeading} tabindex={-1}>{m.wizard_theme()}</Field.Legend>
					<RadioGroup.Root value={theme} onValueChange={chooseTheme} class="grid gap-2">
						{@render choice('theme', '', 'Base', m.wizard_base_help())}
						{#each usable as t (t.id)}{@render choice('theme', t.id, t.report ? t.name : `${t.name} (${m.theme_unverified()})`, t.report ? undefined : m.theme_unverified_help())}{/each}
					</RadioGroup.Root>
				</Field.Set>
			{:else if step === 1}
				{#if manifest}
					<Field.Set>
						<Field.Legend bind:ref={stepHeading} tabindex={-1}>{m.wizard_aspect()}</Field.Legend>
						<RadioGroup.Root bind:value={themeAspect} class="grid gap-2">
							{#each manifest.aspects ?? [] as a (a.id)}{@render choice('aspect', a.id, a.name)}{/each}
						</RadioGroup.Root>
					</Field.Set>
				{:else}
					<Field.Set>
						<Field.Legend bind:ref={stepHeading} tabindex={-1}>{m.theme_choose()}</Field.Legend>
						<RadioGroup.Root bind:value={palette} class="grid gap-2">
							{@render choice('palette', 'ardoise', m.theme_ardoise(), m.wizard_ardoise_help())}
							{@render choice('palette', 'contraste', m.theme_contraste(), m.wizard_contraste_help())}
						</RadioGroup.Root>
					</Field.Set>
					<Field.Set>
						<Field.Legend variant="label">{m.scheme_choose()}</Field.Legend>
						<RadioGroup.Root bind:value={scheme} class="grid gap-2 sm:grid-cols-3">
							{@render choice('scheme', 'light', m.scheme_light())}
							{@render choice('scheme', 'dark', m.scheme_dark())}
							{@render choice('scheme', 'auto', m.scheme_auto())}
						</RadioGroup.Root>
					</Field.Set>
				{/if}
			{:else if step === 2}
				<Field.Set>
					<Field.Legend bind:ref={stepHeading} tabindex={-1}>{m.wizard_layout()}</Field.Legend>
					<RadioGroup.Root bind:value={layout} class="grid gap-2">
						{#each layouts as l (l.id)}{@render choice('layout', l.id, l.name, 'help' in l ? l.help : undefined)}{/each}
					</RadioGroup.Root>
				</Field.Set>
			{:else}
				<Field.Field>
					<Field.Label for="new-title">{m.screen_title()}</Field.Label>
					<Input id="new-title" bind:value={title} required autocomplete="off" />
				</Field.Field>
				<p class="text-muted-foreground">
					{themeName(theme)} · {manifest ? ((manifest.aspects ?? []).find((a) => a.id === aspect)?.name ?? aspect) : aspects.find((a) => a.id === aspect)?.name()} · {layoutName(theme, layout)}
				</p>
			{/if}

			<p class="rounded-md bg-muted p-3">{m.wizard_fixed()}</p>
			<div role="alert">{#if error}<p class="font-semibold text-destructive">{error}</p>{/if}</div>

			<Dialog.Footer>
				{#if step > 0}<Button type="button" variant="outline" onclick={() => go(step - 1)}>{m.wizard_back()}</Button>{/if}
				<Button type="submit" disabled={step === 2 && !layout}>{step < steps.length - 1 ? m.wizard_next() : m.screen_create()}</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
