<!--
	The « Ajouter un élément » window (PLAN §2.2, widgets organisation): devices
	by room or by family on the left; on the right, the chosen device's widgets
	(one element) or its functions, one element each with a data widget. Only
	widgets drawn in the slot's format can be picked. Only the « Ajouter »
	button adds; Enter in the list moves to the choices.
-->
<script lang="ts">
	import { tick, untrack } from 'svelte';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import * as RadioGroup from '#lib/components/ui/radio-group/index.js';
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { groups, highlight, inGroup, match, type AddDevice, type Added } from './addable';
	import { followStates } from './states.svelte';

	let {
		open = $bindable(false),
		title,
		devices,
		hidden,
		theme,
		format,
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
		/** The slot's format, in words (« hexagonal »); absent when the page has none. */
		format?: string;
		/** The widget drawn for an element, inert. */
		preview?: (added: Added) => { tag: string; props: Record<string, unknown> } | undefined;
		onadd: (added: Added[]) => void;
	} = $props();

	let query = $state('');
	let by = $state<'room' | 'family'>('room');
	let filter = $state('');
	let chosenId = $state('');
	/** A device widget's tag, or 'functions'. */
	let pick = $state('');
	let checked = $state<Record<string, boolean>>({});
	let fnWidget = $state<Record<string, string>>({});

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
	// A fresh window each time (the grouping is kept).
	$effect(() => {
		if (open) untrack(() => ((query = ''), (filter = ''), (chosenId = ''), (pick = ''), (checked = {}), (fnWidget = {})));
	});

	// Grouped one way, filtered on the other.
	const other = $derived(by === 'room' ? 'family' : 'room');
	const found = $derived(devices.filter((d) => match(d, query).device));
	const chips = $derived(groups(found, other));
	const shown = $derived(found.filter((d) => !filter || inGroup(d, other, filter)));
	const sections = $derived(groups(shown, by).map((g) => ({ ...g, devices: shown.filter((d) => inGroup(d, by, g.id)) })));

	// A filter the search emptied falls back to all.
	$effect(() => {
		if (filter && !chips.some((c) => c.id === filter)) filter = '';
	});

	const chosen = $derived(devices.find((d) => d.id === chosenId));
	const usable = $derived(chosen?.widgets.filter((w) => w.available) ?? []);
	/** The picked device widget while still drawable, else the first one, else the functions. */
	const mode = $derived(pick === 'functions' || !usable.length ? 'functions' : (usable.find((w) => w.tag === pick) ?? usable[0]).tag);
	const deviceWidget = $derived(usable.find((w) => w.tag === mode));

	/** The data widgets of a function in this format, the chosen one first. */
	const fnTag = (id: string, tags: string[]) => (tags.includes(fnWidget[id]) ? fnWidget[id] : tags[0]);
	const rows = $derived(
		(chosen?.functions ?? []).map((f) => {
			const tags = f.widgets.filter((w) => w.available);
			return { ...f, usable: tags, tag: fnTag(f.id, tags.map((w) => w.tag)), on: tags.length > 0 && !!checked[f.id] };
		})
	);
	const count = $derived(rows.filter((r) => r.on).length);

	const added = $derived.by((): Added[] => {
		if (!chosen) return [];
		if (mode !== 'functions') return chosen.element ? [{ element: chosen.element, widget: mode }] : [];
		return rows.filter((r) => r.on).map((r) => ({ element: r.element, widget: r.tag }));
	});
	const look = $derived(mode !== 'functions' && added[0] && preview ? preview(added[0]) : undefined);
	const label = $derived(
		!chosen
			? m.card_add()
			: deviceWidget
				? m.add_confirm_widget({ name: chosen.name, widget: deviceWidget.name })
				: count === 0
					? m.add_choose_fns()
					: count === 1
						? m.add_one_element()
						: m.add_elements({ count })
	);

	async function choose(d: AddDevice, byKeyboard: boolean) {
		chosenId = d.id;
		// A function found by the search comes checked.
		const fn = match(d, query).fn;
		pick = fn ? 'functions' : '';
		checked = fn ? { [fn]: true } : {};
		fnWidget = {};
		if (!byKeyboard) return;
		await tick();
		document.querySelector<HTMLElement>('#add-choices button:not([disabled]), #add-choices input:not([disabled])')?.focus();
	}

	const stateOf = (d: AddDevice) => (d.service ? (states?.text(d.service) ?? '') : '');
</script>

{#snippet marked(text: string)}
	{@const [before, hit, after] = highlight(text, query)}
	{before}{#if hit}<strong class="font-bold">{hit}</strong>{after}{/if}
{/snippet}

<Dialog.Root bind:open>
	<Dialog.Content class="flex h-[88svh] w-[min(1100px,92vw)] flex-col gap-0 p-0 sm:max-w-none">
		<Dialog.Header class="gap-3 border-b p-4">
			<Dialog.Title>{title}</Dialog.Title>
			<Dialog.Description>{#if format}{m.add_slot({ format })} · {/if}{m.add_help()}</Dialog.Description>
		</Dialog.Header>

		<div class="grid min-h-0 flex-1 grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
			<section class="flex min-h-0 flex-col border-e" aria-label={m.add_devices()}>
				<div class="grid gap-2 border-b p-3">
					<Input type="search" bind:value={query} placeholder={m.add_search()} aria-label={m.add_search()} autocomplete="off" />
					<div class="flex items-center gap-2">
						<span id="add-by" class="text-muted-foreground">{m.add_group_by()}</span>
						<ToggleGroup.Root
							type="single"
							variant="outline"
							size="sm"
							aria-labelledby="add-by"
							bind:value={
								() => by,
								(v) => {
									// Always one way: a click on the current one changes nothing.
									if (v && v !== by) ((by = v as 'room' | 'family'), (filter = ''));
								}
							}
						>
							<ToggleGroup.Item value="room">{m.add_by_room()}</ToggleGroup.Item>
							<ToggleGroup.Item value="family">{m.add_by_family()}</ToggleGroup.Item>
						</ToggleGroup.Root>
					</div>
					{#if chips.length > 1}
						<ToggleGroup.Root type="single" bind:value={filter} variant="outline" size="sm" aria-label={other === 'room' ? m.add_rooms() : m.add_families()} class="flex-wrap justify-start">
							<ToggleGroup.Item value="">{m.add_all()} <span class="text-muted-foreground tabular-nums">{found.length}</span></ToggleGroup.Item>
							{#each chips as c (c.id)}
								<ToggleGroup.Item value={c.id}>{c.name} <span class="text-muted-foreground tabular-nums">{c.count}</span></ToggleGroup.Item>
							{/each}
						</ToggleGroup.Root>
					{/if}
				</div>
				<!-- Only the list scrolls; it can be reached with Tab. -->
				<div class="min-h-0 flex-1 overflow-y-auto p-2" tabindex="-1">
					{#if !shown.length}
						<div class="grid justify-items-start gap-2 p-2">
							<p>{m.add_none()}</p>
							{#if query}<Button variant="outline" onclick={() => (query = '')}>{m.add_clear()}</Button>{/if}
						</div>
					{/if}
					{#each sections as s (s.id)}
						<h3 class="sticky top-0 bg-background px-2 pt-3 pb-1 text-xs font-semibold text-muted-foreground uppercase">
							{s.name} <span class="tabular-nums">· {s.count}</span>
						</h3>
						<ul>
							{#each s.devices as d (d.id)}
								<li>
									<button
										type="button"
										aria-pressed={d.id === chosenId}
										class="grid min-h-11 w-full grid-cols-[1fr_auto] items-center gap-x-2 rounded-md px-2 py-1.5 text-start hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring aria-pressed:bg-accent aria-pressed:ring-2 aria-pressed:ring-primary"
										onclick={(e) => choose(d, e.detail === 0)}
									>
										<span class="font-semibold">{@render marked(d.name)}</span>
										<span class="flex flex-wrap justify-end gap-1">
											{#if d.onPage}<Badge variant="secondary">{m.add_on_page()}</Badge>{/if}
											{#if !d.online}<Badge variant="outline">{m.thing_offline()}</Badge>{/if}
										</span>
										<span class="col-span-2 text-muted-foreground"
											>{by === 'room' ? d.kind : d.rooms.join(', ') || d.kind}{#if d.online && stateOf(d)} · {stateOf(d)}{/if}</span
										>
									</button>
								</li>
							{/each}
						</ul>
					{/each}
				</div>
			</section>

			<section id="add-choices" class="grid min-h-0 content-start gap-4 overflow-y-auto p-4">
				{#if chosen}
					<div>
						<h3 class="text-lg font-semibold">{chosen.name}</h3>
						<p class="text-muted-foreground">
							{chosen.kind}{#if chosen.rooms.length} · {chosen.rooms.join(', ')}{/if} · {chosen.online ? m.thing_online() : m.thing_offline()}
						</p>
					</div>
					{#if chosen.onPage}<p class="rounded-md bg-secondary p-3 text-secondary-foreground">{m.add_on_page_note()}</p>{/if}

					{#if chosen.widgets.length}
						<RadioGroup.Root value={mode} onValueChange={(v) => (pick = v)} aria-labelledby="add-widgets" class="gap-2">
							<h4 id="add-widgets" class="font-semibold">
								{m.add_widgets_of({ kind: chosen.kind })}{#if format}<span class="font-normal text-muted-foreground">
										· {m.add_widgets_count({ count: usable.length, total: chosen.widgets.length, format })}</span
									>{/if}
							</h4>
							<div class="grid grid-cols-[repeat(auto-fill,minmax(12rem,1fr))] gap-2">
								{#each [...usable, ...chosen.widgets.filter((w) => !w.available)] as w (w.tag)}
									<label
										class={[
											'flex items-start gap-3 rounded-lg border-2 p-3',
											w.available ? 'cursor-pointer hover:bg-accent has-data-checked:border-primary has-data-checked:bg-accent' : 'bg-muted text-muted-foreground'
										]}
									>
										<RadioGroup.Item value={w.tag} disabled={!w.available} class="mt-0.5" />
										<span class="grid gap-0.5">
											<span class="font-medium text-foreground">{w.name}</span>
											{#if w.description}<span class="text-muted-foreground">{w.description}</span>{/if}
											{#if !w.available && format}<span class="text-muted-foreground">{m.add_not_in_format({ format })}</span>{/if}
										</span>
									</label>
								{/each}
							</div>
							<label class="flex cursor-pointer items-start gap-3 rounded-lg border-2 p-3 hover:bg-accent has-data-checked:border-primary has-data-checked:bg-accent">
								<RadioGroup.Item value="functions" class="mt-0.5" />
								<span class="grid gap-0.5">
									<span class="font-medium">{m.add_detail()}</span>
									<span class="text-muted-foreground">{m.add_detail_hint()}</span>
								</span>
							</label>
						</RadioGroup.Root>
					{:else}
						<p class="rounded-md bg-muted p-3">{m.add_untyped()}</p>
					{/if}

					{#if mode === 'functions'}
						<fieldset class="grid gap-2">
							<legend class="mb-2 font-semibold">{m.add_fns_legend()}</legend>
							{#each rows as r (r.id)}
								<div class={['flex flex-wrap items-center gap-3 rounded-lg border p-2', r.on && 'border-primary bg-accent', !r.usable.length && 'bg-muted']}>
									<label class={['flex min-w-0 flex-1 items-center gap-3', r.usable.length ? 'cursor-pointer' : 'text-muted-foreground']}>
										<Checkbox checked={r.on} disabled={!r.usable.length} onCheckedChange={(v) => (checked = { ...checked, [r.id]: v === true })} />
										<span class="grid">
											<span class="font-medium"
												>{@render marked(r.name)}{#if r.original}<span class="ms-2 font-mono text-xs text-muted-foreground">{r.original}</span>{/if}</span
											>
											<span class="text-muted-foreground">{r.hint}</span>
										</span>
									</label>
									{#if r.usable.length > 1}
										<NativeSelect.Root
											aria-label={m.add_fn_widget({ name: r.name })}
											value={r.tag}
											onchange={(e) => (fnWidget = { ...fnWidget, [r.id]: e.currentTarget.value })}
										>
											{#each r.usable as w (w.tag)}<NativeSelect.Option value={w.tag}>{w.name}</NativeSelect.Option>{/each}
										</NativeSelect.Root>
									{:else if r.usable.length === 1}
										<Badge variant="secondary">{r.usable[0].name}</Badge>
									{:else if format}
										<span class="text-muted-foreground">{m.add_no_widget_format({ format })}</span>
									{/if}
								</div>
							{/each}
						</fieldset>
					{:else if look}
						<div>
							<h4 class="mb-2 font-semibold">{m.add_preview()}</h4>
							<div class="max-w-80" inert><svelte:element this={look.tag} {...look.props}></svelte:element></div>
						</div>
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
			<Button aria-disabled={!added.length} onclick={() => added.length && onadd(added)}>{label}</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
