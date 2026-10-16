<script lang="ts">
	// Catalog (admin, lot 20c): every published ERIA app, its deployment state,
	// and deploying or changing it on the nodes of the master.
	import { onMount } from 'svelte';
	import { act, follow, master } from '#lib/master/master.svelte.ts';
	import { catalogStatus, placements } from '#lib/master/catalog.ts';
	import DeployPanel from '#lib/master/DeployPanel.svelte';
	import { m } from '#lib/paraglide/messages.js';

	let open = $state<Record<string, boolean>>({});
	let status = $state('');
	let error = $state('');

	const apps = $derived(Object.entries(master.catalog.apps).sort(([a], [b]) => a.localeCompare(b)));
	onMount(follow);

	async function refreshCatalog() {
		try {
			await act('refreshCatalog');
			status = m.catalog_refreshed();
		} catch (e) {
			error = m.command_failed({ label: 'refreshCatalog', detail: e instanceof Error ? e.message : String(e) });
		}
	}
</script>

<div class="head">
	<h1>{m.nav_catalog()}</h1>
	<button type="button" onclick={refreshCatalog}>{m.catalog_refresh()}</button>
</div>
<p class="muted">
	{master.catalog.refreshedAt ? m.catalog_refreshed_at({ date: new Date(master.catalog.refreshedAt).toLocaleString() }) : ''}
</p>
<p class="vh" role="status">{status}</p>
<div role="alert">
	{#if error}<p class="error">{error}</p>{/if}
	{#if master.catalog.error}<p class="error">{m.catalog_error({ detail: master.catalog.error })}</p>{/if}
	{#if master.error}<p class="error">{m.master_unreachable({ detail: master.error })}</p>{/if}
</div>
{#if !master.hasToken}<p>{m.catalog_token_needed()} <a href="/master">{m.nav_master()}</a></p>{/if}

{#each apps as [name, app] (name)}
	{@const running = placements(name, master.nodes)}
	{@const deployment = master.deployments[name]}
	{@const state = catalogStatus(app, running, deployment)}
	<article aria-labelledby="app-{name}">
		<h2 id="app-{name}">{app.title ?? name} <span class="muted">{name}{app.kind ? ` · ${app.kind}` : ''}</span></h2>
		{#if app.description}<p>{app.description}</p>{/if}
		<p>
			<strong>
				{state.kind === 'not-deployed'
					? m.catalog_not_deployed()
					: state.kind === 'update'
						? m.catalog_update({ version: state.version, latest: state.latest })
						: m.catalog_deployed({ version: state.version })}
			</strong>
		</p>
		{#if running.length}
			<ul>
				{#each running as p (p.node)}<li>{m.catalog_on_node({ node: p.node, version: p.version ?? '?', state: p.state })}</li>{/each}
			</ul>
		{/if}
		<button type="button" aria-expanded={!!open[name]} aria-controls="panel-{name}" onclick={() => (open[name] = !open[name])}
			>{m.catalog_manage()}<span class="vh"> {name}</span></button
		>
		<div id="panel-{name}" hidden={!open[name]}>
			{#if open[name]}<DeployPanel {name} {app} {deployment} nodes={master.nodes} />{/if}
		</div>
	</article>
{:else}
	<p class="muted">{m.thing_none()}</p>
{/each}

<style>
	.head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		margin-block: 0.5rem 0.5rem;
	}
	h1 {
		font-size: 1.75rem;
		margin: 0;
	}
	h2 {
		font-size: 1.125rem;
		margin: 0;
		overflow-wrap: anywhere;
	}
	article {
		display: grid;
		gap: 0.5rem;
		margin-block-end: 1rem;
		padding: 0.75rem 1rem;
		border: 1px solid var(--eria-line);
		border-radius: var(--eria-radius);
		background: var(--eria-surface);
	}
	article p,
	article ul {
		margin: 0;
	}
	.muted {
		color: var(--eria-muted);
		font-weight: 400;
	}
	.error {
		color: var(--eria-danger);
		font-weight: 600;
	}
	button {
		justify-self: start;
		min-block-size: 2.75rem;
		padding: 0.375rem 0.75rem;
		border: 1px solid var(--eria-line);
		border-radius: calc(var(--eria-radius) - 0.25rem);
		background: var(--eria-surface);
		color: var(--eria-ink);
		font: inherit;
		cursor: pointer;
	}
</style>
