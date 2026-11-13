<script lang="ts">
	import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
	// Catalog (admin, lot 20c, design screen 12 of lot 21): every published
	// ERIA app on a card with its state; search, filters, and the deploy
	// panel in a large Dialog.
	import { onMount } from 'svelte';
	import SearchIcon from '@lucide/svelte/icons/search';
	import RefreshCwIcon from '@lucide/svelte/icons/refresh-cw';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as InputGroup from '#lib/components/ui/input-group/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { act, follow, coordinator } from '#lib/admin/coordinator/coordinator.svelte.ts';
	import { catalogStatus, placements, validations } from '#lib/admin/coordinator/catalog.ts';
	import DeployPanel from '#lib/admin/coordinator/DeployPanel.svelte';
	import { m } from '#lib/paraglide/messages.js';

	let managing = $state<string | null>(null);
	let status = $state('');
	let error = $state('');
	let search = $state('');
	let filter = $state('all');
	let kind = $state('');
	let refreshing = $state(false);

	const apps = $derived(
		Object.entries(coordinator.catalog.apps)
			.sort(([a], [b]) => a.localeCompare(b))
			.map(([name, app]) => {
				const running = placements(name, coordinator.nodes);
				return { name, app, running, state: catalogStatus(app, running, coordinator.deployments[name]) };
			})
	);
	const kinds = $derived([...new Set(apps.map((a) => a.app.kind).filter((k): k is string => !!k))].sort());
	const updates = $derived(apps.filter((a) => a.state.kind === 'update').length);
	const shown = $derived(
		apps.filter(
			(a) =>
				(filter === 'all' || (filter === 'deployed' && a.state.kind !== 'not-deployed') || (filter === 'updates' && a.state.kind === 'update')) &&
				(!kind || a.app.kind === kind) &&
				(!search || `${a.name} ${a.app.title ?? ''} ${a.app.description ?? ''}`.toLowerCase().includes(search.toLowerCase()))
		)
	);
	const current = $derived(apps.find((a) => a.name === managing));
	const validating = $derived(new Set(validations(coordinator.catalog.apps, coordinator.deployments).map((v) => v.app)));

	onMount(follow);

	/** A refresh error in plain words: GitHub's unauthenticated limit says what to do. */
	const rateLimited = (detail: string) => /rate limit/i.test(detail);
	const refreshError = (detail: string) => (rateLimited(detail) ? m.catalog_rate_limit() : m.catalog_refresh_failed({ detail }));

	async function refreshCatalog() {
		refreshing = true;
		status = error = '';
		try {
			await act('refreshCatalog');
			const all = Object.values(coordinator.catalog.apps);
			status = m.catalog_refreshed({ versions: all.reduce((n, a) => n + a.versions.length, 0), apps: all.length });
		} catch (e) {
			error = refreshError(e instanceof Error ? e.message : String(e));
		} finally {
			refreshing = false;
		}
	}
</script>

<div class="flex flex-wrap items-end gap-2">
	<div class="mr-auto grid gap-1">
		<h1 class="text-2xl font-bold">{m.nav_catalog()}</h1>
		<p class="text-muted-foreground">
			{coordinator.catalog.refreshedAt ? m.catalog_refreshed_at({ date: new Date(coordinator.catalog.refreshedAt).toLocaleString() }) : ''}
		</p>
	</div>
	<Button variant="outline" busy={refreshing} onclick={refreshCatalog}><RefreshCwIcon />{refreshing ? m.refreshing() : m.catalog_refresh()}</Button>
</div>
<p role="status" class="sr-only">{refreshing ? m.catalog_refreshing() : ''}</p>
<p role="status" class="flex items-center gap-3 rounded-lg bg-success/15 px-4 py-3 font-semibold text-success empty:hidden">
	{#if status}<CircleCheckIcon class="size-6 shrink-0" aria-hidden="true" />{status}{/if}
</p>
<div role="alert" class="grid gap-2">
	{#if error}<p class="font-semibold text-destructive">{error}</p>{/if}
	{#if coordinator.catalog.error && !error}<p class="font-semibold text-destructive">{rateLimited(coordinator.catalog.error) ? m.catalog_rate_limit() : m.catalog_error({ detail: coordinator.catalog.error })}</p>{/if}
	{#if coordinator.error}<p class="font-semibold text-destructive">{m.coordinator_unreachable({ detail: coordinator.error })}</p>{/if}
</div>

<div class="flex flex-wrap items-center gap-2">
	<InputGroup.Root class="w-full sm:w-72">
		<InputGroup.Addon><SearchIcon /></InputGroup.Addon>
		<InputGroup.Input type="search" bind:value={search} aria-label={m.catalog_search()} placeholder={m.catalog_search()} />
	</InputGroup.Root>
	<ToggleGroup.Root type="single" variant="outline" value={filter} onValueChange={(v) => (filter = v || 'all')} aria-label={m.catalog_filter()}>
		<ToggleGroup.Item value="all">{m.catalog_all()}</ToggleGroup.Item>
		<ToggleGroup.Item value="deployed">{m.catalog_deployed_filter()}</ToggleGroup.Item>
		<ToggleGroup.Item value="updates">{m.catalog_updates({ count: updates })}</ToggleGroup.Item>
	</ToggleGroup.Root>
	{#if kinds.length > 1}
		<NativeSelect.Root bind:value={kind} aria-label={m.catalog_kind()}>
			<NativeSelect.Option value="">{m.catalog_all_kinds()}</NativeSelect.Option>
			{#each kinds as k (k)}<NativeSelect.Option value={k}>{k}</NativeSelect.Option>{/each}
		</NativeSelect.Root>
	{/if}
</div>

<ul class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
	{#each shown as { name, app, running, state } (name)}
		<li>
			<Card.Root class="h-full">
				<Card.Header>
					<Card.Title><h2 class="text-lg">{app.title ?? name}</h2></Card.Title>
					<Card.Description>{app.kind ?? name} · {m.catalog_nodes({ count: running.length })}</Card.Description>
					<Card.Action>
						{#if state.kind === 'not-deployed'}
							<Badge variant="secondary">{m.catalog_not_deployed()}</Badge>
						{:else if state.kind === 'update'}
							<Badge variant="outline" class="border-warning text-warning">{state.version} → {state.latest}</Badge>
						{:else}
							<Badge variant="outline">{state.version}</Badge>
						{/if}
						{#if validating.has(name)}<Badge variant="outline" class="border-warning text-warning">{m.deploy_local()}</Badge>{/if}
					</Card.Action>
				</Card.Header>
				<Card.Content class="flex-1">
					{#if app.description}<p>{app.description}</p>{/if}
				</Card.Content>
				<Card.Footer class="justify-end">
					<Button variant={state.kind === 'deployed' ? 'outline' : 'default'} onclick={() => (managing = name)}
						>{state.kind === 'not-deployed' ? m.catalog_deploy() : state.kind === 'update' ? m.catalog_do_update() : m.catalog_manage()}<span class="sr-only">
							{app.title ?? name}</span
						></Button
					>
				</Card.Footer>
			</Card.Root>
		</li>
	{:else}
		<li class="text-muted-foreground">{m.thing_none()}</li>
	{/each}
</ul>

<Dialog.Root open={managing !== null} onOpenChange={(o) => !o && (managing = null)}>
	<Dialog.Content class="max-h-[90svh] overflow-y-auto sm:max-w-3xl">
		{#if current}
			<Dialog.Header>
				<Dialog.Title>{current.app.title ?? current.name}</Dialog.Title>
				{#if current.running.length}
					<Dialog.Description>
						{#each current.running as p, i (p.node)}{i ? ' · ' : ''}{m.catalog_on_node({ node: p.node, version: p.version ?? '?', state: p.state })}{/each}
					</Dialog.Description>
				{/if}
			</Dialog.Header>
			<DeployPanel name={current.name} app={current.app} deployment={coordinator.deployments[current.name]} nodes={coordinator.nodes} devices={coordinator.devices} ondone={(done) => ((managing = null), (status = done))} />
		{/if}
	</Dialog.Content>
</Dialog.Root>
