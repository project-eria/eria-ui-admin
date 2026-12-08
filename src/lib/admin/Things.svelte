<script lang="ts">
	import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
	// Objets: the one list of the house's objects. Every Thing of the
	// coordinator's network, read straight from the LAN (mDNS) by the Rust side,
	// and those added by hand on this computer; hidden ones and capabilities
	// come from the server when it is reached; rooms and what its rights still
	// ask come from auth. An object auth knows but nobody announces is listed
	// too. Search, filters with their counts, grouping.
	import { onMount, tick } from 'svelte';
	import { page } from '$app/state';
	import SearchIcon from '@lucide/svelte/icons/search';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import RefreshCwIcon from '@lucide/svelte/icons/refresh-cw';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as InputGroup from '#lib/components/ui/input-group/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { client, type AppRecord, type ThingInfo, type ThingRights } from '#lib/client/eria.ts';
	import { needsRights, rightsTodo, type RightsTodo } from '#lib/rights.ts';
	import { app } from '#lib/state.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { detail } from '#lib/errors.ts';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import PageHeader from '#lib/PageHeader.svelte';
	import LoadError from '#lib/LoadError.svelte';
	import AcceptModels from './AcceptModels.svelte';

	// A row: what the network says of the object, and what auth holds on it.
	type Row = ThingInfo & { announced: boolean; rights?: ThingRights; todo: RightsTodo };
	let scanned = $state<ThingInfo[]>([]);
	let rights = $state<ThingRights[]>([]);
	let apps = $state<AppRecord[]>([]);
	// Objects whose announced models changed: accepted at once, after a preview.
	const toAccept = $derived(rights.filter((t) => t.adopted && t.types.join() !== t.seenTypes.join()));
	let accepting = $state<ThingRights[] | null>(null);
	const things = $derived<Row[]>([
		...scanned.map((t) => {
			const r = rights.find((x) => x.id === t.id);
			return { ...t, announced: true, rights: r, todo: rightsTodo(r, apps) };
		}),
		...rights
			.filter((r) => !scanned.some((t) => t.id === r.id))
			.map((r) => ({ id: r.id, title: r.title || r.id, url: '', online: false, hidden: false, manual: false, announced: false, rights: r, todo: rightsTodo(r, apps) }))
	]);
	let address = $state('');
	let error = $state('');
	let addError = $state('');
	let status = $state('');
	let loaded = $state(false); // the first read came back: an empty list is then really empty
	let busy = $state(false);
	let adding = $state(false);
	let refreshing = $state(false);
	let search = $state('');
	let filter = $state('all');
	let group = $state('none');

	const online = $derived(things.filter((t) => t.online).length);
	// Offline: announced and silent. An object nobody announces is not a breakdown (critique F44).
	const offline = $derived(things.filter((t) => t.announced && !t.online).length);
	const manual = $derived(things.filter((t) => t.manual).length);
	const todoCount = $derived(things.filter((t) => needsRights(t.todo)).length);
	const rooms = (t: Row) => t.rights?.zones ?? [];
	// Two objects of one name: their id tells them apart.
	const twins = $derived(new Set(things.map((t) => t.title).filter((n, i, all) => all.indexOf(n) !== i)));
	const hidden = $derived(things.filter((t) => t.hidden).length);
	const shown = $derived(
		things.filter(
			(t) =>
				(filter === 'all' || (filter === 'todo' && needsRights(t.todo)) || (filter === 'offline' && t.announced && !t.online) || (filter === 'hidden' && t.hidden) || (filter === 'manual' && t.manual)) &&
				(!search || `${t.title} ${t.id} ${rooms(t).join(' ')}`.toLowerCase().includes(search.toLowerCase()))
		)
	);
	const capabilityName = (cap: string) => (m as unknown as Record<string, () => string>)[`cap_${cap}`]?.() ?? cap;
	/** Distinct capabilities of a Thing, "generic" left out. */
	const capabilitiesOf = (id: string) => [...new Set(app.services.filter((s) => s.thing === id && s.capability !== 'generic').map((s) => s.capability))];
	/** The shown Things by capability or by node (a Thing is in each of its
	 * capabilities); the group without a key comes last. */
	const groups = $derived.by(() => {
		if (group === 'none' || !shown.length) return [{ key: '', label: '', things: shown }];
		const byKey = new Map<string, Row[]>();
		for (const t of shown) {
			// By name: two capabilities shown alike ("Volet") make one group.
			const keys = group === 'node' ? [t.node ?? ''] : group === 'room' ? rooms(t) : [...new Set(capabilitiesOf(t.id).map(capabilityName))];
			for (const k of keys.length ? keys : ['']) byKey.set(k, [...(byKey.get(k) ?? []), t]);
		}
		const none = group === 'node' ? m.things_no_node() : group === 'room' ? m.things_no_room() : m.things_no_capability();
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

	/** The object's sheet; its TD's address goes with the link when it is announced. */
	const sheet = (t: Row) => `/things/${encodeURIComponent(t.id)}${t.url ? `?td=${encodeURIComponent(t.url)}${t.manual ? '&manual' : ''}` : ''}`;

	onMount(() => {
		// « À traiter » lands on what is left to settle.
		const asked = page.url.searchParams.get('filter');
		if (asked) filter = asked;
		void load();
	});

	async function load() {
		try {
			// The rights and their signers are a plus: the list works without auth.
			const [list, known, held, owners] = await Promise.all([
				client.adminThings(),
				app.connected ? client.things().catch(() => []) : [],
				client.thingRights().catch(() => []),
				client.apps().catch(() => [])
			]);
			scanned = list.map((t) => ({ ...t, hidden: known.some((k) => k.id === t.id && k.hidden) }));
			rights = held;
			apps = owners;
			error = '';
		} catch (e) {
			error = m.load_error({ detail: detail(e) });
		}
		loaded = true;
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

<PageHeader title={m.nav_things()} intro={m.things_intro()}>
	<Button variant="outline" busy={refreshing} onclick={reload}><RefreshCwIcon />{refreshing ? m.refreshing() : m.refresh()}</Button>
	<Button
		onclick={() => {
			addError = '';
			adding = true;
		}}><PlusIcon />{m.thing_add()}</Button
	>
</PageHeader>
{#if toAccept.length}
	<div class="flex flex-wrap items-center gap-4 rounded-xl border-2 border-warning bg-card px-5 py-4">
		<TriangleAlertIcon class="size-6 shrink-0 text-warning" aria-hidden="true" />
		<p class="flex-[1_1_18rem]">{m.rights_models_text({ n: toAccept.length })}</p>
		<Button variant="outline" onclick={() => (accepting = toAccept)}>{m.rights_models_accept_n({ n: toAccept.length })}</Button>
	</div>
{/if}
<!-- The two screens that reason on every object's rights at once. -->
<nav aria-label={m.things_rights()} class="flex flex-wrap gap-x-6 gap-y-1">
	<a class="underline underline-offset-4" href="/things/models">{m.models_heading()}</a>
	<a class="underline underline-offset-4" href="/things/simulator">{m.rights_sim_open()}</a>
</nav>
<p role="status" class="flex items-center gap-3 rounded-lg bg-success/15 px-4 py-3 font-semibold text-success empty:hidden">
	{#if status}<CircleCheckIcon class="size-6 shrink-0" aria-hidden="true" />{status}{/if}
</p>
<LoadError {error} retry={error && !things.length ? reload : undefined} />

{#snippet count(n: number, alarm = false)}<span class={['ml-1.5 tabular-nums', alarm && n > 0 ? 'font-bold text-destructive' : 'text-muted-foreground', 'in-data-[state=on]:text-current']}>{n}</span>{/snippet}

<div class="flex flex-wrap items-center gap-2">
	<InputGroup.Root class="w-full sm:w-72">
		<InputGroup.Addon><SearchIcon /></InputGroup.Addon>
		<InputGroup.Input type="search" bind:value={search} aria-label={m.things_search()} placeholder={m.things_search()} />
	</InputGroup.Root>
	<ToggleGroup.Root type="single" variant="outline" class="flex-wrap" value={filter} onValueChange={(v) => (filter = v || 'all')} aria-label={m.things_filter()}>
		<!-- The counts live in the filters they open (critique F29). -->
		<ToggleGroup.Item value="all">{m.filter_all()}{@render count(things.length)}</ToggleGroup.Item>
		<ToggleGroup.Item value="todo">{m.things_todo()}{@render count(todoCount)}</ToggleGroup.Item>
		<ToggleGroup.Item value="offline">{m.things_offline()}{@render count(offline, true)}</ToggleGroup.Item>
		<ToggleGroup.Item value="hidden">{m.things_hidden()}{@render count(hidden)}</ToggleGroup.Item>
		<ToggleGroup.Item value="manual">{m.things_manual_short()}{@render count(manual)}</ToggleGroup.Item>
	</ToggleGroup.Root>
	<ToggleGroup.Root type="single" variant="outline" class="flex-wrap" value={group} onValueChange={(v) => (group = v || 'none')} aria-label={m.things_group()}>
		<ToggleGroup.Item value="none">{m.group_none()}</ToggleGroup.Item>
		<ToggleGroup.Item value="capability">{m.group_capability()}</ToggleGroup.Item>
		<ToggleGroup.Item value="room">{m.group_room()}</ToggleGroup.Item>
		<ToggleGroup.Item value="node">{m.group_node()}</ToggleGroup.Item>
	</ToggleGroup.Root>
</div>

{#snippet rightsCell(t: Row)}
	{@const todo = t.todo}
	{@const href = `${sheet(t)}${sheet(t).includes('?') ? '&' : '?'}tab=rights`}
	{#if todo.kind === 'ok'}
		<span class="text-muted-foreground">{m.things_rights_ok()}</span>
	{:else if todo.kind === 'unknown'}
		<span class="text-muted-foreground">{m.things_rights_unknown()}</span>
	{:else if todo.kind === 'new'}
		<Button size="sm" {href}>{m.rights_adopt_ask()}<span class="sr-only"> {t.title}</span></Button>
	{:else}
		<Button variant="outline" size="sm" class="h-auto min-h-(--control-h-sm) border-warning py-1 text-left whitespace-normal text-warning" {href}>
			<TriangleAlertIcon aria-hidden="true" />
			{#if todo.kind === 'unsigned'}{m.rights_no_app()}
			{:else if todo.kind === 'cut'}{m.rights_app_cut()}
			{:else if todo.kind === 'models'}{m.things_models_todo()}
			{:else if todo.kind === 'open'}{m.things_open_n({ n: todo.n })}
			{:else if todo.kind === 'pending'}{m.things_pending_n({ n: todo.n })}{/if}
			<span class="sr-only"> : {t.title}</span>
		</Button>
	{/if}
{/snippet}

{#snippet list(things: Row[])}
	<div class="overflow-hidden rounded-xl border bg-card">
		<Table.Root>
			<Table.Header>
				<Table.Row>
					<Table.Head>{m.thing_col()}</Table.Head>
					<Table.Head class="hidden md:table-cell">{m.things_room()}</Table.Head>
					<Table.Head>{m.terminal_state()}</Table.Head>
					<!-- Narrow window: the rights are said under the name (critique F2). -->
					<Table.Head class="hidden md:table-cell">{m.things_rights()}</Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each things as t (t.id)}
					<Table.Row>
						<Table.Head scope="row" class="whitespace-normal">
							<a href={sheet(t)} class="inline-flex min-h-(--control-h) items-center font-semibold underline underline-offset-4">{t.title}</a>
							<span class="block text-sm font-normal text-muted-foreground">{capabilities(t.id) || t.rights?.types.join(', ') || ''}</span>
							{#if twins.has(t.title)}<span class="block font-mono text-xs font-normal break-all text-muted-foreground">{t.id}</span>{/if}
							<span class="mt-1 block font-normal md:hidden">{@render rightsCell(t)}</span>
						</Table.Head>
						<Table.Cell class="hidden md:table-cell">{rooms(t).join(', ') || '—'}</Table.Cell>
						<Table.Cell class="whitespace-normal">
							<span class="flex flex-wrap gap-1.5">
								<Badge variant="outline" class="gap-1.5"><span class={['size-2 rounded-full', t.online ? 'bg-success' : t.announced ? 'bg-destructive' : 'bg-muted-foreground']} aria-hidden="true"></span>{t.online ? m.thing_online() : t.announced ? m.thing_offline() : m.things_not_announced()}</Badge>
								{#if t.hidden}<Badge variant="secondary">{m.thing_hidden()}</Badge>{/if}
								{#if t.manual}<Badge variant="secondary">{m.thing_manual()}</Badge>{/if}
							</span>
						</Table.Cell>
						<Table.Cell class="hidden whitespace-normal md:table-cell">{@render rightsCell(t)}</Table.Cell>
					</Table.Row>
				{:else}
					<Table.Row><Table.Cell colspan={4} class="text-muted-foreground">{#if loaded}{m.thing_none()}{:else}<span class="flex items-center gap-2"><Spinner aria-hidden="true" />{m.loading()}</span>{/if}</Table.Cell></Table.Row>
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

<AcceptModels
	bind:things={accepting}
	done={async (text) => {
		status = text;
		await load();
	}}
	failed={(text) => (error = text)}
/>
