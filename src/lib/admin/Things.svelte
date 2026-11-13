<script lang="ts">
	import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
	// Devices (admin, lot 20a, design screen 9 of lot 21): every Thing of the
	// coordinator's network, read straight from the LAN (mDNS) by the Rust side, and
	// those added by hand on this computer; hidden ones and capabilities come
	// from the server when it is reached. A summary, search and filters.
	import { onMount, tick } from 'svelte';
	import SearchIcon from '@lucide/svelte/icons/search';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import RefreshCwIcon from '@lucide/svelte/icons/refresh-cw';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as InputGroup from '#lib/components/ui/input-group/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { client, type ThingInfo } from '#lib/client/eria.ts';
	import { app } from '#lib/state.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';

	let things = $state<ThingInfo[]>([]);
	let address = $state('');
	let error = $state('');
	let addError = $state('');
	let status = $state('');
	let busy = $state(false);
	let adding = $state(false);
	let refreshing = $state(false);
	let search = $state('');
	let filter = $state('all');
	let group = $state('none');

	const online = $derived(things.filter((t) => t.online).length);
	const manual = $derived(things.filter((t) => t.manual).length);
	const shown = $derived(
		things.filter(
			(t) =>
				(filter === 'all' || (filter === 'offline' && !t.online) || (filter === 'hidden' && t.hidden) || (filter === 'manual' && t.manual)) &&
				(!search || `${t.title} ${t.id}`.toLowerCase().includes(search.toLowerCase()))
		)
	);
	const capabilityName = (cap: string) => (m as unknown as Record<string, () => string>)[`cap_${cap}`]?.() ?? cap;
	/** Distinct capabilities of a Thing, "generic" left out. */
	const capabilitiesOf = (id: string) => [...new Set(app.services.filter((s) => s.thing === id && s.capability !== 'generic').map((s) => s.capability))];
	/** The shown Things by capability or by node (a Thing is in each of its
	 * capabilities); the group without a key comes last. */
	const groups = $derived.by(() => {
		if (group === 'none' || !shown.length) return [{ key: '', label: '', things: shown }];
		const byKey = new Map<string, ThingInfo[]>();
		for (const t of shown) {
			// By name: two capabilities shown alike ("Volet") make one group.
			const keys = group === 'node' ? [t.node ?? ''] : [...new Set(capabilitiesOf(t.id).map(capabilityName))];
			for (const k of keys.length ? keys : ['']) byKey.set(k, [...(byKey.get(k) ?? []), t]);
		}
		const none = group === 'node' ? m.things_no_node() : m.things_no_capability();
		return [...byKey]
			.map(([key, things]) => ({ key, label: key || none, things }))
			.sort((a, b) => (!a.key ? 1 : !b.key ? -1 : a.label.localeCompare(b.label)));
	});
	/** Capabilities of a Thing, "Lumière variable ×3" when repeated. */
	function capabilities(id: string) {
		const counts = new Map<string, number>();
		for (const s of app.services) if (s.thing === id && s.capability !== 'generic') counts.set(s.capability, (counts.get(s.capability) ?? 0) + 1);
		return [...counts].map(([c, n]) => (n > 1 ? `${capabilityName(c)} ×${n}` : capabilityName(c))).join(', ');
	}

	onMount(load);

	async function load() {
		try {
			const [list, known] = await Promise.all([client.adminThings(), app.connected ? client.things().catch(() => []) : []]);
			things = list.map((t) => ({ ...t, hidden: known.some((k) => k.id === t.id && k.hidden) }));
			error = '';
		} catch (e) {
			error = m.load_error({ detail: e instanceof Error ? e.message : String(e) });
		}
	}

	async function reload() {
		refreshing = true;
		status = '';
		await load();
		refreshing = false;
		if (!error) status = m.things_refreshed({ count: things.length, online });
	}

	async function add(e: SubmitEvent) {
		e.preventDefault();
		if (!address.trim()) {
			addError = m.thing_address_required();
			await tick();
			document.getElementById('address')?.focus();
			return;
		}
		busy = true;
		try {
			const url = await client.adminAddThing(address);
			address = '';
			adding = false;
			await load();
			status = m.thing_added({ id: things.find((t) => t.url === url)?.id ?? url });
		} catch (err) {
			addError = m.edit_failed({ detail: err instanceof Error ? err.message : String(err) });
		} finally {
			busy = false;
		}
	}
</script>

<div class="flex flex-wrap items-end gap-2">
	<div class="mr-auto grid gap-1">
		<h1 class="text-2xl font-bold">{m.nav_things()}</h1>
		<p class="text-muted-foreground">{m.things_intro()}</p>
	</div>
	<Button variant="outline" busy={refreshing} onclick={reload}><RefreshCwIcon />{refreshing ? m.refreshing() : m.refresh()}</Button>
	<Button
		onclick={() => {
			addError = '';
			adding = true;
		}}><PlusIcon />{m.thing_add()}</Button
	>
</div>
<p role="status" class="flex items-center gap-3 rounded-lg bg-success/15 px-4 py-3 font-semibold text-success empty:hidden">
	{#if status}<CircleCheckIcon class="size-6 shrink-0" aria-hidden="true" />{status}{/if}
</p>
<div role="alert">{#if error}<p class="font-semibold text-destructive">{error}</p>{/if}</div>

<ul class="grid grid-cols-1 gap-3 sm:grid-cols-3" aria-label={m.coordinator_summary()}>
	<li>
		<Card.Root class="h-full py-4"><Card.Content class="grid gap-0.5 px-4"><span class="text-muted-foreground">{m.things_online()}</span><b class="text-2xl tabular-nums">{online}</b></Card.Content></Card.Root>
	</li>
	<li>
		<Card.Root class={['h-full py-4', things.length - online > 0 && 'border-destructive']}>
			<Card.Content class="grid gap-0.5 px-4">
				<span class="text-muted-foreground">{m.things_offline()}</span>
				<b class={['text-2xl tabular-nums', things.length - online > 0 && 'text-destructive']}>{things.length - online}</b>
			</Card.Content>
		</Card.Root>
	</li>
	<li>
		<Card.Root class="h-full py-4"><Card.Content class="grid gap-0.5 px-4"><span class="text-muted-foreground">{m.things_manual()}</span><b class="text-2xl tabular-nums">{manual}</b></Card.Content></Card.Root>
	</li>
</ul>

<div class="flex flex-wrap items-center gap-2">
	<InputGroup.Root class="w-full sm:w-72">
		<InputGroup.Addon><SearchIcon /></InputGroup.Addon>
		<InputGroup.Input type="search" bind:value={search} aria-label={m.things_search()} placeholder={m.things_search()} />
	</InputGroup.Root>
	<ToggleGroup.Root type="single" variant="outline" value={filter} onValueChange={(v) => (filter = v || 'all')} aria-label={m.things_filter()}>
		<ToggleGroup.Item value="all">{m.filter_all()}</ToggleGroup.Item>
		<ToggleGroup.Item value="offline">{m.things_offline()}</ToggleGroup.Item>
		<ToggleGroup.Item value="hidden">{m.things_hidden()}</ToggleGroup.Item>
		<ToggleGroup.Item value="manual">{m.things_manual_short()}</ToggleGroup.Item>
	</ToggleGroup.Root>
	<ToggleGroup.Root type="single" variant="outline" value={group} onValueChange={(v) => (group = v || 'none')} aria-label={m.things_group()}>
		<ToggleGroup.Item value="none">{m.group_none()}</ToggleGroup.Item>
		<ToggleGroup.Item value="capability">{m.group_capability()}</ToggleGroup.Item>
		<ToggleGroup.Item value="node">{m.group_node()}</ToggleGroup.Item>
	</ToggleGroup.Root>
</div>

{#snippet list(things: ThingInfo[])}
	<div class="overflow-hidden rounded-lg border bg-card">
		<Table.Root>
			<Table.Caption class="sr-only">{m.things_count({ count: things.length })}</Table.Caption>
			<Table.Header>
				<Table.Row>
					<Table.Head>{m.thing_col()}</Table.Head>
					<Table.Head>{m.thing_capabilities()}</Table.Head>
					<Table.Head>{m.terminal_state()}</Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each things as t (t.id)}
					<Table.Row>
						<Table.Head scope="row" class="whitespace-normal">
							<a href="/things/{encodeURIComponent(t.id)}?td={encodeURIComponent(t.url)}{t.manual ? '&manual' : ''}" class="inline-flex min-h-(--control-h) items-center font-semibold underline underline-offset-4">{t.title}</a>
							<span class="block font-mono text-xs font-normal break-all text-muted-foreground">{t.id}</span>
						</Table.Head>
						<Table.Cell class="whitespace-normal">{capabilities(t.id) || '—'}</Table.Cell>
						<Table.Cell>
							<span class="flex flex-wrap gap-1.5">
								<Badge variant="outline" class="gap-1.5"><span class={['size-2 rounded-full', t.online ? 'bg-success' : 'bg-destructive']} aria-hidden="true"></span>{t.online ? m.thing_online() : m.thing_offline()}</Badge>
								{#if t.hidden}<Badge variant="secondary">{m.thing_hidden()}</Badge>{/if}
								{#if t.manual}<Badge variant="secondary">{m.thing_manual()}</Badge>{/if}
							</span>
						</Table.Cell>
					</Table.Row>
				{:else}
					<Table.Row><Table.Cell colspan={3} class="text-muted-foreground">{m.thing_none()}</Table.Cell></Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
	</div>
{/snippet}

{#each groups as g, i (g.key)}
	{#if g.label}
		<section class="grid gap-2" aria-labelledby="group-{i}">
			<h2 id="group-{i}" class="text-lg font-semibold">{g.label} <span class="font-normal text-muted-foreground">({g.things.length})</span></h2>
			{@render list(g.things)}
		</section>
	{:else}
		{@render list(g.things)}
	{/if}
{/each}

<Dialog.Root bind:open={adding}>
	<Dialog.Content class="sm:max-w-md">
		<form onsubmit={add} class="grid gap-4">
			<Dialog.Header><Dialog.Title>{m.thing_add()}</Dialog.Title></Dialog.Header>
			<Field.Field data-invalid={addError ? true : undefined}>
				<Field.Label for="address">{m.thing_address()}</Field.Label>
				<Input id="address" bind:value={address} autocomplete="off" spellcheck="false" aria-describedby="address-help" aria-invalid={addError ? 'true' : undefined} />
				<Field.Description id="address-help">{m.thing_address_help()}</Field.Description>
			</Field.Field>
			<div role="alert">{#if addError}<p class="font-semibold text-destructive">{addError}</p>{/if}</div>
			<Dialog.Footer>
				<Button type="button" variant="outline" onclick={() => (adding = false)}>{m.edit_cancel()}</Button>
				<Button type="submit" disabled={busy}>{m.thing_add()}</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
