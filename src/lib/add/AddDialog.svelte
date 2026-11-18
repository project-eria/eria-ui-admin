<!--
	The « Ajouter un élément » window (PLAN lot 23): devices by family on the
	left, the chosen device's functions on the right, one add at a time.
	Only the « Ajouter » button adds; Enter in the list moves to the functions.
-->
<script lang="ts">
	import { tick, untrack } from 'svelte';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as RadioGroup from '#lib/components/ui/radio-group/index.js';
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { families, highlight, match, type AddDevice, type AddFunction } from './addable';
	import { followStates } from './states.svelte';

	let {
		open = $bindable(false),
		title,
		devices,
		hidden,
		theme,
		preview,
		onadd
	}: {
		open: boolean;
		/** « Ajouter dans « Salon » ». */
		title: string;
		devices: AddDevice[];
		hidden: number;
		/** The page theme's name, for the hidden devices' message. */
		theme: string;
		/** The widget the function would give, drawn inert. */
		preview?: (fn: AddFunction, device: AddDevice) => { tag: string; props: Record<string, unknown> } | undefined;
		onadd: (fn: AddFunction, device: AddDevice) => void;
	} = $props();

	let query = $state('');
	let family = $state('');
	let chosenId = $state('');
	let fnId = $state('whole');

	// States of the moment, followed only while the window is open.
	let states = $state<ReturnType<typeof followStates>>();
	$effect(() => {
		if (!open) return;
		const f = untrack(() => followStates(devices.flatMap((d) => (d.service ? [d.service] : []))));
		states = f;
		return () => {
			f.stop();
			states = undefined;
		};
	});
	// A fresh window each time.
	$effect(() => {
		if (open) untrack(() => ((query = ''), (family = ''), (chosenId = ''), (fnId = 'whole')));
	});

	const found = $derived(devices.filter((d) => match(d, query).device));
	const counts = $derived(families(found));
	const shown = $derived(found.filter((d) => !family || d.family === family));
	const sections = $derived(counts.filter((f) => !family || f.id === family).map((f) => ({ ...f, devices: shown.filter((d) => d.family === f.id) })));
	const chosen = $derived(devices.find((d) => d.id === chosenId));
	const fn = $derived(chosen?.functions.find((f) => f.id === fnId) ?? chosen?.functions[0]);
	const look = $derived(chosen && fn && preview ? preview(fn, chosen) : undefined);

	// A filter whose family the search emptied falls back to all.
	$effect(() => {
		if (family && !counts.some((f) => f.id === family)) family = '';
	});

	async function choose(d: AddDevice, byKeyboard: boolean) {
		chosenId = d.id;
		fnId = match(d, query).fn ?? d.functions[0].id;
		if (!byKeyboard) return;
		await tick();
		document.getElementById(`add-fn-${fnId}`)?.focus();
	}

	const stateOf = (d: AddDevice) => (d.service ? (states?.text(d.service) ?? '') : '');
</script>

{#snippet marked(text: string)}
	{@const [before, hit, after] = highlight(text, query)}
	{before}{#if hit}<strong class="font-bold">{hit}</strong>{after}{/if}
{/snippet}

<Dialog.Root bind:open>
	<Dialog.Content class="flex h-[85svh] w-[min(1000px,90vw)] flex-col gap-0 p-0 sm:max-w-none">
		<Dialog.Header class="gap-3 border-b p-4">
			<Dialog.Title>{title}</Dialog.Title>
			<Dialog.Description>{m.add_help()}</Dialog.Description>
			<Input type="search" bind:value={query} placeholder={m.add_search()} aria-label={m.add_search()} autocomplete="off" />
			{#if counts.length > 1}
				<ToggleGroup.Root type="single" bind:value={family} variant="outline" aria-label={m.add_families()} class="flex-wrap">
					<ToggleGroup.Item value="">{m.add_all()} <span class="text-muted-foreground tabular-nums">{found.length}</span></ToggleGroup.Item>
					{#each counts as f (f.id)}
						<ToggleGroup.Item value={f.id}>{f.name} <span class="text-muted-foreground tabular-nums">{f.count}</span></ToggleGroup.Item>
					{/each}
				</ToggleGroup.Root>
			{/if}
		</Dialog.Header>

		<div class="grid min-h-0 flex-1 grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
			<!-- Only the list scrolls; it can be reached with Tab. -->
			<section class="min-h-0 overflow-y-auto border-e p-2" aria-label={m.add_devices()} tabindex="-1">
				{#if !shown.length}
					<div class="grid justify-items-start gap-2 p-2">
						<p>{m.add_none()}</p>
						{#if query}<Button variant="outline" onclick={() => (query = '')}>{m.add_clear()}</Button>{/if}
					</div>
				{/if}
				{#each sections as s (s.id)}
					<h3 class="px-2 pt-3 pb-1 text-xs font-semibold text-muted-foreground uppercase">{s.name}</h3>
					<ul>
						{#each s.devices as d (d.id)}
							<li>
								<button
									type="button"
									aria-pressed={d.id === chosenId}
									class="grid min-h-9 w-full grid-cols-[1fr_auto] items-center gap-x-2 rounded-md px-2 py-1.5 text-start hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring aria-pressed:bg-accent aria-pressed:ring-2 aria-pressed:ring-primary"
									onclick={(e) => choose(d, e.detail === 0)}
								>
									<span class="font-semibold">{@render marked(d.name)}</span>
									<span class="flex gap-1">
										{#if d.onPage}<Badge variant="secondary">{m.add_on_page()}</Badge>{/if}
										{#if !d.online}<Badge variant="outline">{m.thing_offline()}</Badge>{/if}
									</span>
									{#if d.online && stateOf(d)}<span class="col-span-2 text-muted-foreground">{stateOf(d)}</span>{/if}
								</button>
							</li>
						{/each}
					</ul>
				{/each}
			</section>

			<section class="min-h-0 overflow-y-auto p-4">
				{#if chosen && fn}
					<h3 class="text-lg font-semibold">{chosen.name}</h3>
					<p class="text-muted-foreground">{chosen.kind} · {chosen.online ? m.thing_online() : m.thing_offline()}</p>
					<RadioGroup.Root bind:value={fnId} aria-label={m.add_functions({ name: chosen.name })} class="mt-4 gap-1">
						{#each chosen.functions as f (f.id)}
							<label class="flex min-h-9 items-start gap-3 rounded-md px-2 py-1.5 hover:bg-accent has-data-checked:bg-accent">
								<RadioGroup.Item id="add-fn-{f.id}" value={f.id} class="mt-0.5" />
								<span class="grid">
									<span class="font-medium">{@render marked(f.name)}{#if f.original}<span class="ms-2 font-mono text-xs text-muted-foreground">{f.original}</span>{/if}</span>
									<span class="text-muted-foreground">{f.hint}</span>
								</span>
							</label>
						{/each}
					</RadioGroup.Root>
					<h4 class="mt-6 mb-2 font-semibold">{m.add_preview()}</h4>
					{#if look}
						<div class="max-w-80" inert><svelte:element this={look.tag} {...look.props}></svelte:element></div>
					{:else}
						<p class="text-muted-foreground">{m.add_no_preview()}</p>
					{/if}
				{:else}
					<p class="text-muted-foreground">{m.add_choose()}</p>
				{/if}
			</section>
		</div>

		<Dialog.Footer class="m-0 items-center gap-3 border-t p-4">
			<p class="me-auto text-muted-foreground">
				{m.add_count({ count: shown.length })}{#if hidden}<br />{m.add_hidden({ count: hidden, theme })}{/if}
			</p>
			<Button variant="outline" onclick={() => (open = false)}>{m.cancel()}</Button>
			<Button aria-disabled={!chosen || !fn} onclick={() => chosen && fn && onadd(fn, chosen)}>{chosen ? m.add_confirm({ name: chosen.name }) : m.card_add()}</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
