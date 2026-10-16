<script lang="ts">
	// Master console (admin, lot 20b-c): the eria-manager's nodes, the apps on
	// each node with their logs, the devices it manages (firmware) and its
	// events — through the channel; the master token stays on the Rust side.
	import { onMount } from 'svelte';
	import { act as masterAct, follow, master, saveToken as storeToken } from '#lib/master/master.svelte.ts';
	import type { NodeInfo } from '#lib/master/types.ts';
	import { m } from '#lib/paraglide/messages.js';

	let tokenInput = $state('');
	let tagEdits = $state<Record<string, string>>({});
	let deviceTags = $state<Record<string, string>>({});
	let firmware = $state<Record<string, string>>({});
	let logs = $state<Record<string, { lines: string[]; filter: string; at: string }>>({});
	let status = $state('');
	let error = $state('');

	const detail = (e: unknown) => (e instanceof Error ? e.message : String(e));
	const isAuto = (tag: string) => tag.startsWith('os:') || tag.startsWith('arch:');
	// Deployable firmwares (the base one can only be undeployed).
	const firmwareApps = $derived(Object.entries(master.firmwares).filter(([, f]) => !f.base).map(([app]) => app).sort());

	onMount(follow);

	async function saveToken(e: SubmitEvent) {
		e.preventDefault();
		await storeToken(tokenInput);
		tokenInput = '';
		status = master.hasToken ? m.master_token_saved() : m.master_token_forgotten();
	}

	async function act(name: string, value: Record<string, unknown>, done: string) {
		try {
			await masterAct(name, value);
			status = done;
		} catch (e) {
			error = m.command_failed({ label: name, detail: detail(e) });
		}
	}

	function nodeAction(node: string, verb: 'acceptNode' | 'revokeNode') {
		const ask = verb === 'acceptNode' ? m.master_confirm_accept({ node }) : m.master_confirm_revoke({ node });
		if (confirm(ask)) void act(verb, { node }, m.master_done({ action: verb, subject: node }));
	}

	function saveTags(e: SubmitEvent, node: string, info: NodeInfo) {
		e.preventDefault();
		const own = (tagEdits[node] ?? '').split(',').map((t) => t.trim()).filter((t) => t && !isAuto(t));
		const tags = [...(info.tags ?? []).filter(isAuto), ...own];
		void act('setNodeTags', { node, tags }, m.master_tags_saved({ node }));
	}

	function deviceAction(id: string, verb: string, ask: string, value: Record<string, unknown> = {}) {
		if (confirm(ask)) void act(verb, { id, ...value }, m.master_done({ action: verb, subject: id }));
	}

	function saveDeviceTags(e: SubmitEvent, id: string) {
		e.preventDefault();
		const tags = (deviceTags[id] ?? '').split(',').map((t) => t.trim()).filter(Boolean);
		void act('setTags', { id, tags }, m.master_tags_saved({ node: id }));
	}

	async function loadLog(node: string, app: string) {
		const k = `${node}/${app}`;
		try {
			const text = (await masterAct('readAppLog', { node, app, lines: 200 })) as string;
			logs[k] = { lines: text ? text.split('\n') : [], filter: logs[k]?.filter ?? '', at: new Date().toLocaleTimeString() };
			status = m.master_log_loaded({ app, count: logs[k].lines.length });
		} catch (e) {
			error = m.command_failed({ label: 'readAppLog', detail: detail(e) });
		}
	}
</script>

<h1>{m.nav_master()}</h1>
<p class="vh" role="status">{status}</p>
<div role="alert">
	{#if error}<p class="error">{error}</p>{/if}
	{#if master.error}<p class="error">{m.master_unreachable({ detail: master.error })}</p>{/if}
</div>

<section aria-labelledby="h-token">
	<h2 id="h-token">{m.master_token()}</h2>
	<p class="muted">{master.found ? m.master_found({ id: master.id }) : m.master_not_found({ id: master.id })}</p>
	<form onsubmit={saveToken}>
		<label for="token">{master.hasToken ? m.master_token_replace() : m.master_token_label()}</label>
		<input id="token" type="password" bind:value={tokenInput} autocomplete="off" aria-describedby="token-help" />
		<p id="token-help" class="muted">{m.master_token_help()}</p>
		<button type="submit">{m.edit_save()}</button>
	</form>
</section>

<section aria-labelledby="h-nodes">
	<h2 id="h-nodes">{m.master_nodes()}</h2>
	{#each Object.entries(master.nodes) as [node, info] (node)}
		<article aria-labelledby="n-{node}">
			<h3 id="n-{node}">{node} <span class="muted">— {info.status}</span></h3>
			<p class="muted">{info.url}{info.lastSeen ? ` · ${m.master_last_seen({ date: new Date(info.lastSeen).toLocaleString() })}` : ''}</p>
			<div class="buttons">
				{#if info.status === 'setup'}
					<button type="button" onclick={() => nodeAction(node, 'acceptNode')}>{m.master_accept()}<span class="vh"> {node}</span></button>
				{:else}
					<button type="button" class="danger" onclick={() => nodeAction(node, 'revokeNode')}>{m.master_revoke()}<span class="vh"> {node}</span></button>
				{/if}
			</div>
			<form onsubmit={(e) => saveTags(e, node, info)}>
				<p>{m.master_auto_tags()} {(info.tags ?? []).filter(isAuto).join(', ') || '—'}</p>
				<label for="tags-{node}">{m.master_tags()}</label>
				<input
					id="tags-{node}"
					value={tagEdits[node] ?? (info.tags ?? []).filter((t) => !isAuto(t)).join(', ')}
					oninput={(e) => (tagEdits[node] = e.currentTarget.value)}
					autocomplete="off"
					aria-describedby="tags-help-{node}"
				/>
				<p id="tags-help-{node}" class="muted">{m.master_tags_help()}</p>
				<button type="submit">{m.master_tags_save()}<span class="vh"> {node}</span></button>
			</form>

			{#if info.apps && Object.keys(info.apps).length > 0}
				<table>
					<caption>{m.master_apps_of({ node })}</caption>
					<thead>
						<tr><th scope="col">{m.master_app()}</th><th scope="col">{m.master_state()}</th><th scope="col">{m.master_version()}</th><th scope="col">{m.master_restarts()}</th><th scope="col">{m.master_actions()}</th></tr>
					</thead>
					<tbody>
						{#each Object.entries(info.apps) as [app, a] (app)}
							<tr>
								<th scope="row">{app}</th>
								<td>{a.state}</td>
								<td>{a.version ?? '—'}</td>
								<td>{a.restarts ?? 0}</td>
								<td class="buttons">
									{#if a.state === 'stopped' || a.state === 'failed'}
										<button type="button" onclick={() => act('startApp', { node, app }, m.master_done({ action: 'startApp', subject: app }))}
											>{m.master_start()}<span class="vh"> {app}</span></button
										>
									{:else}
										<button type="button" onclick={() => act('stopApp', { node, app }, m.master_done({ action: 'stopApp', subject: app }))}
											>{m.master_stop()}<span class="vh"> {app}</span></button
										>
									{/if}
									<button type="button" onclick={() => loadLog(node, app)}>{m.master_log()}<span class="vh"> {app}</span></button>
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
				{#each Object.keys(info.apps) as app (app)}
					{@const log = logs[`${node}/${app}`]}
					{#if log}
						<section class="log" aria-labelledby="log-{node}-{app}">
							<h4 id="log-{node}-{app}">{m.master_log_of({ app, time: log.at })}</h4>
							<div class="buttons">
								<label for="filter-{node}-{app}">{m.master_filter()}</label>
								<input id="filter-{node}-{app}" bind:value={log.filter} autocomplete="off" />
								<button type="button" onclick={() => loadLog(node, app)}>{m.refresh()}<span class="vh"> {app}</span></button>
							</div>
							<pre>{log.lines.filter((l) => !log.filter || l.toLowerCase().includes(log.filter.toLowerCase())).join('\n')}</pre>
						</section>
					{/if}
				{/each}
			{/if}
		</article>
	{:else}
		<p class="muted">{m.thing_none()}</p>
	{/each}
</section>

<section aria-labelledby="h-devices">
	<h2 id="h-devices">{m.master_devices()}</h2>
	{#each Object.entries(master.devices) as [id, d] (id)}
		<article aria-labelledby="d-{id}">
			<h3 id="d-{id}">{id} <span class="muted">— {d.status}{d.pending ? ` (${d.pending})` : ''}</span></h3>
			<p class="muted">{d.address}{d.deployedVersion ? ` · ${m.master_firmware_version({ version: d.deployedVersion })}` : ''}{d.failedVersion ? ` · ${m.master_firmware_failed({ version: d.failedVersion })}` : ''}</p>
			<div class="buttons">
				{#if d.status === 'configured'}
					<button type="button" onclick={() => deviceAction(id, 'acceptDevice', m.master_confirm_accept({ node: id }))}>{m.master_accept()}<span class="vh"> {id}</span></button>
				{/if}
				{#if d.status === 'failed'}
					<button type="button" onclick={() => deviceAction(id, 'acknowledgeFailure', m.master_confirm_ack({ id }))}>{m.master_ack()}<span class="vh"> {id}</span></button>
				{/if}
				{#if d.deployedVersion}
					<button type="button" class="danger" onclick={() => deviceAction(id, 'undeployDevice', m.master_confirm_undeploy({ id }))}>{m.master_undeploy()}<span class="vh"> {id}</span></button>
				{/if}
			</div>
			{#if firmwareApps.length > 0}
				<div class="buttons">
					<label for="fw-{id}">{m.master_firmware()}</label>
					<select id="fw-{id}" bind:value={firmware[id]}>
						<option value="" disabled selected>{m.card_choose()}</option>
						{#each firmwareApps as app (app)}<option value={app}>{app}</option>{/each}
					</select>
					<button type="button" disabled={!firmware[id]} onclick={() => deviceAction(id, 'deployDevice', m.master_confirm_deploy_device({ id, app: firmware[id] }), { app: firmware[id] })}
						>{m.master_deploy_firmware()}<span class="vh"> {id}</span></button
					>
				</div>
			{/if}
			<form onsubmit={(e) => saveDeviceTags(e, id)}>
				<label for="dtags-{id}">{m.master_tags()}</label>
				<input id="dtags-{id}" value={deviceTags[id] ?? (d.tags ?? []).join(', ')} oninput={(e) => (deviceTags[id] = e.currentTarget.value)} autocomplete="off" />
				<button type="submit">{m.master_tags_save()}<span class="vh"> {id}</span></button>
			</form>
		</article>
	{:else}
		<p class="muted">{m.thing_none()}</p>
	{/each}
</section>

<section aria-labelledby="h-events">
	<h2 id="h-events">{m.master_events()}</h2>
	<ol class="events">
		{#each master.events as ev, i (i)}
			<li><time datetime={ev.time}>{new Date(ev.time).toLocaleString()}</time> — {ev.event} — {ev.subject}</li>
		{:else}
			<li class="muted">{m.thing_none()}</li>
		{/each}
	</ol>
</section>

<style>
	h1 {
		font-size: 1.75rem;
		margin-block: 0.5rem 1rem;
	}
	h2 {
		font-size: 1.25rem;
		margin-block-start: 1.5rem;
	}
	h3 {
		font-size: 1.0625rem;
		margin: 0;
	}
	h4 {
		font-size: 1rem;
		margin: 0;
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
	article p {
		margin: 0;
		overflow-wrap: anywhere;
	}
	form {
		display: grid;
		gap: 0.375rem;
		max-inline-size: 32rem;
	}
	label {
		font-weight: 600;
	}
	.buttons {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem;
	}
	.muted {
		color: var(--eria-muted);
		font-weight: 400;
	}
	.error {
		color: var(--eria-danger);
		font-weight: 600;
	}
	table {
		inline-size: 100%;
		border-collapse: collapse;
	}
	caption {
		text-align: start;
		font-weight: 600;
		padding-block: 0.5rem;
	}
	th,
	td {
		padding: 0.375rem 0.5rem;
		border-block-end: 1px solid var(--eria-line);
		text-align: start;
		vertical-align: middle;
	}
	.log {
		display: grid;
		gap: 0.375rem;
	}
	/* No scrolling box: a long log stays reachable by the page's own scroll. */
	pre {
		margin: 0;
		padding: 0.75rem;
		border: 1px solid var(--eria-line);
		border-radius: calc(var(--eria-radius) - 0.25rem);
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
	.events {
		padding-inline-start: 1.25rem;
		overflow-wrap: anywhere;
	}
	button,
	input,
	select {
		min-block-size: 2.75rem;
		padding: 0.375rem 0.75rem;
		border: 1px solid var(--eria-line);
		border-radius: calc(var(--eria-radius) - 0.25rem);
		background: var(--eria-surface);
		color: var(--eria-ink);
		font: inherit;
	}
	button {
		cursor: pointer;
		justify-self: start;
	}
	.danger {
		border-color: var(--eria-danger);
		color: var(--eria-danger);
	}
</style>
