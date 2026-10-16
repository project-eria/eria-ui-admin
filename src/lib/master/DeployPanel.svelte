<script lang="ts">
	// Deploying one catalog app (lot 20c, from ui-admin): version, placement
	// (package tags, extra tags or one node), configuration, and for a deployed
	// app: change version or placement, edit the config, remove it.
	import { act } from './master.svelte.ts';
	import { deployableVersions, latestStable, nodeCompat, placeholders, versionLess, type NodeCompat } from './catalog';
	import type { CatalogApp, DeploymentInfo, NodeInfo, PlacementInfo } from './types';
	import { m } from '../paraglide/messages.js';

	let { name, app, deployment, nodes }: { name: string; app: CatalogApp; deployment?: DeploymentInfo; nodes: Record<string, NodeInfo> } =
		$props();

	const versions = $derived(deployableVersions(app));
	// Form state seeded once: the 5 s refresh must not erase what is typed.
	// svelte-ignore state_referenced_locally
	let version = $state(deployment?.version ?? latestStable(app)?.version ?? versions[0]?.version ?? '');
	// svelte-ignore state_referenced_locally
	let mode = $state<'auto' | 'tags' | 'node'>(deployment?.placement?.node ? 'node' : deployment?.placement?.requires?.length ? 'tags' : 'auto');
	// svelte-ignore state_referenced_locally
	let extraTags = $state((deployment?.placement?.requires ?? []).join(' '));
	// svelte-ignore state_referenced_locally
	let pinned = $state(deployment?.placement?.node ?? '');
	// New deployment: the version's template; deployed app: loaded on demand.
	// svelte-ignore state_referenced_locally
	let config = $state<string | null>(deployment ? null : templateOf(version));
	let configTouched = $state(false);
	let message = $state('');
	let busy = $state(false);

	function templateOf(v: string): string {
		return app.versions.find((x) => x.version === v)?.configTemplate ?? '';
	}
	$effect(() => {
		if (!deployment && !configTouched) config = templateOf(version);
	});

	const selected = $derived(app.versions.find((v) => v.version === version));
	const placement = $derived<PlacementInfo | undefined>(
		mode === 'node' ? (pinned ? { node: pinned } : undefined) : mode === 'tags' ? { requires: extraTags.split(/\s+/).filter(Boolean) } : undefined
	);
	const compat = $derived<NodeCompat[]>(selected ? nodeCompat(nodes, selected, placement ?? {}) : []);
	const targets = $derived(compat.filter((c) => !c.reason && (mode !== 'node' || c.node === pinned)).map((c) => c.node));
	const todo = $derived(config === null ? [] : placeholders(config));

	function reasonText(c: NodeCompat): string {
		switch (c.reason?.kind) {
			case 'not-ready':
				return m.deploy_reason_not_ready();
			case 'missing-tags':
				return m.deploy_reason_missing({ tags: c.reason.detail ?? '' });
			case 'no-binary':
				return m.deploy_reason_arch({ arch: c.reason.detail ?? '' });
			default:
				return m.deploy_possible();
		}
	}

	function placementLabel(p?: PlacementInfo): string {
		if (p?.node) return m.deploy_placement_node_of({ node: p.node });
		if (p?.requires?.length) return m.deploy_placement_tags_of({ tags: p.requires.join(', ') });
		return m.deploy_placement_package();
	}

	async function run(action: string, value: Record<string, unknown>, ask?: string) {
		if (ask && !confirm(ask)) return;
		busy = true;
		try {
			await act(action, value);
			message = m.master_done({ action, subject: name });
		} catch (e) {
			message = m.command_failed({ label: action, detail: e instanceof Error ? e.message : String(e) });
		} finally {
			busy = false;
		}
	}

	async function loadConfig() {
		try {
			config = (await act('readAppConfig', { app: name })) as string;
		} catch (e) {
			message = m.command_failed({ label: 'readAppConfig', detail: e instanceof Error ? e.message : String(e) });
		}
	}

	const id = (part: string) => `deploy-${part}-${name}`;
</script>

<div class="panel">
	{#if versions.length === 0}
		<p class="muted">{m.deploy_no_version()}</p>
	{:else}
		{#if deployment}
			<p>{m.deploy_current({ version: deployment.version, placement: placementLabel(deployment.placement) })}</p>
		{/if}

		<label for={id('version')}>{m.master_version()}</label>
		<select id={id('version')} bind:value={version}>
			{#each versions as v (v.version + v.source)}
				<option value={v.version}
					>{v.version}{v.prerelease ? ` (${m.deploy_prerelease()})` : ''}{v.source === 'local' ? ` (${m.deploy_local()})` : ''}{deployment?.version === v.version
						? ` — ${m.deploy_current_marker()}`
						: ''}</option
				>
			{/each}
		</select>

		<fieldset>
			<legend>{m.deploy_placement()}</legend>
			<label class="check"><input type="radio" bind:group={mode} value="auto" /> {m.deploy_placement_package()}</label>
			<label class="check"><input type="radio" bind:group={mode} value="tags" /> {m.deploy_placement_tags()}</label>
			{#if mode === 'tags'}
				<label for={id('tags')}>{m.master_tags()}</label>
				<input id={id('tags')} bind:value={extraTags} autocomplete="off" aria-describedby={id('tags-help')} />
				<p id={id('tags-help')} class="muted">{m.deploy_tags_help()}</p>
			{/if}
			<label class="check"><input type="radio" bind:group={mode} value="node" /> {m.deploy_placement_node()}</label>
			{#if mode === 'node'}
				<label for={id('node')}>{m.deploy_node()}</label>
				<select id={id('node')} bind:value={pinned}>
					<option value="" disabled>{m.card_choose()}</option>
					{#each Object.keys(nodes).sort() as n (n)}<option value={n}>{n}</option>{/each}
				</select>
			{/if}
		</fieldset>

		<h4>{m.deploy_nodes()}</h4>
		<ul class="compat">
			{#each compat as c (c.node)}<li>{c.node} — {reasonText(c)}</li>{/each}
		</ul>

		{#if config !== null}
			<label for={id('config')}>{m.deploy_config()}</label>
			<textarea
				id={id('config')}
				rows="10"
				spellcheck="false"
				bind:value={config}
				oninput={() => (configTouched = true)}
				aria-describedby={id('config-help')}
			></textarea>
			<p id={id('config-help')} class={todo.length ? 'error' : 'muted'}>
				{todo.length ? m.deploy_config_todo({ fields: todo.join(', ') }) : m.deploy_config_help()}
			</p>
		{/if}

		<div class="buttons">
			{#if !deployment}
				<button
					type="button"
					class="primary"
					disabled={busy || targets.length === 0 || todo.length > 0}
					onclick={() => run('deployApp', { app: name, version, placement, config })}
					>{m.deploy_go()}<span class="vh"> {name}</span></button
				>
			{:else}
				{#if version !== deployment.version}
					<button
						type="button"
						disabled={busy}
						onclick={() =>
							run(
								'setAppVersion',
								{ app: name, version },
								versionLess(version, deployment.version) ? m.deploy_confirm_rollback({ version }) : m.deploy_confirm_version({ version })
							)}>{m.deploy_change_version()}<span class="vh"> {name}</span></button
					>
				{/if}
				<button type="button" disabled={busy} onclick={() => run('setAppPlacement', { app: name, placement: placement ?? null }, m.deploy_confirm_placement())}
					>{m.deploy_change_placement()}<span class="vh"> {name}</span></button
				>
				{#if config === null}
					<button type="button" disabled={busy} onclick={loadConfig}>{m.deploy_edit_config()}<span class="vh"> {name}</span></button>
				{:else}
					<button
						type="button"
						disabled={busy || todo.length > 0}
						onclick={async () => {
							await run('setAppConfig', { app: name, config }, m.deploy_confirm_config());
							config = null;
						}}>{m.deploy_save_config()}<span class="vh"> {name}</span></button
					>
				{/if}
				<button type="button" class="danger" disabled={busy} onclick={() => run('removeApp', { app: name }, m.deploy_confirm_remove({ app: name }))}
					>{m.deploy_remove()}<span class="vh"> {name}</span></button
				>
			{/if}
		</div>
	{/if}
	<p class="result" role="status">{message}</p>
</div>

<style>
	.panel {
		display: grid;
		gap: 0.5rem;
		padding: 0.75rem 1rem;
		border: 2px dashed var(--eria-line);
		border-radius: var(--eria-radius);
	}
	.panel p {
		margin: 0;
	}
	label {
		font-weight: 600;
	}
	label.check {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		min-block-size: 2.75rem;
		font-weight: 400;
	}
	label.check input {
		inline-size: 1.25rem;
		block-size: 1.25rem;
	}
	fieldset {
		display: grid;
		gap: 0.25rem;
		margin: 0;
		padding: 0.5rem 0.75rem;
		border: 1px solid var(--eria-line);
		border-radius: calc(var(--eria-radius) - 0.25rem);
	}
	legend {
		font-weight: 600;
	}
	h4 {
		margin: 0.5rem 0 0;
		font-size: 1rem;
	}
	.compat {
		margin: 0;
		padding-inline-start: 1.25rem;
	}
	.buttons {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}
	.muted {
		color: var(--eria-muted);
	}
	.error {
		color: var(--eria-danger);
		font-weight: 600;
	}
	.result:empty {
		display: none;
	}
	button,
	input:not([type='radio']),
	select,
	textarea {
		min-block-size: 2.75rem;
		padding: 0.375rem 0.75rem;
		border: 1px solid var(--eria-line);
		border-radius: calc(var(--eria-radius) - 0.25rem);
		background: var(--eria-surface);
		color: var(--eria-ink);
		font: inherit;
	}
	textarea {
		font-family: ui-monospace, monospace;
	}
	button {
		cursor: pointer;
	}
	.primary {
		background: var(--eria-ink);
		color: var(--eria-surface);
		border-color: transparent;
	}
	.danger {
		border-color: var(--eria-danger);
		color: var(--eria-danger);
	}
</style>
