<script lang="ts">
	// Modules (admin session): every module under the node that runs it, with
	// what the coordinator says of it (state, version, restarts) and what auth
	// holds on it (its key, its Things, its grants on the Things of others:
	// AUTH-DESIGN §1.3, §2.6). An ESP32 accepted by the admin is registered
	// under its own name: listed apart. Cutting a module retires its key and
	// its tokens; the Things of a cut one can be freed for its replacement.
	// The two eria-ui-server have no app key (their certificate is their
	// identity): shown, never cut here. Orders are signed by the YubiKey.
	import { onMount } from 'svelte';
	import EllipsisIcon from '@lucide/svelte/icons/ellipsis';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
	import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
	import FlaskConicalIcon from '@lucide/svelte/icons/flask-conical';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as Sheet from '#lib/components/ui/sheet/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { client, type AppRecord, type ThingRights } from '#lib/client/eria.ts';
	import AppGrants from './AppGrants.svelte';
	import { act as coordinatorAct, done, follow, refresh, coordinator } from './coordinator/coordinator.svelte.ts';
	import { catalogStatus, placements, validations } from './coordinator/catalog.ts';
	import type { AppInfo, NodeInfo } from './coordinator/types.ts';
	import { ago, clock } from '#lib/time.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { detail } from '#lib/errors.ts';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import PageHeader from '#lib/PageHeader.svelte';
	import { page } from '$app/state';

	// An app renews its token every 10 minutes: a day of silence is news.
	const STALE = 86400;

	let apps = $state<AppRecord[]>([]);
	let things = $state<ThingRights[]>([]); // what the grants cover
	let servers = $state({ interieur: 0, exterieur: 0 });
	let status = $state('');
	let error = $state(''); // an action that failed: stays until the next action
	let loaded = $state(false); // the first read came back: an empty list is then really empty
	let loadError = $state(''); // the periodic read: cleared by the next one that works
	let cutting = $state<AppRecord | null>(null);
	let releasing = $state<AppRecord | null>(null);
	let granting = $state<AppRecord | null>(null); // the app whose rights panel is open
	const refusedOf = (a: AppRecord) => coordinator.deployments[a.app]?.refused?.length ?? 0;

	const isDevice = (a: AppRecord) => a.node === a.app;
	const cut = (a: AppRecord) => a.kid === '';
	const stale = (a: AppRecord) => a.lastToken > 0 && Date.now() / 1000 - a.lastToken > STALE;
	// The kid's first 8 characters, in two groups: what the admin compares.
	const print = (kid: string) => kid.slice(0, 8).replace(/(.{4})(?=.)/, '$1 ');
	const unix = (iso?: string) => (iso ? Date.parse(iso) / 1000 : 0);

	// A row: a module as its node runs it, as auth knows it, or both. A key
	// with no module running (cut, removed, an ESP32) keeps its row.
	type Row = { id: string; node: string; app: string; run?: AppInfo; key?: AppRecord; latest?: string };
	const DEVICES = ' devices';
	const rows = $derived.by<Row[]>(() => {
		const running: Row[] = Object.entries(coordinator.nodes).flatMap(([node, n]) =>
			Object.entries(n.apps ?? {}).map(([app, run]) => {
				const entry = coordinator.catalog.apps[app];
				const state = entry && catalogStatus(entry, placements(app, coordinator.nodes), coordinator.deployments[app]);
				return { id: `${node}/${app}`, node, app, run, key: apps.find((a) => a.app === app && a.node === node), latest: state?.kind === 'update' ? state.latest : undefined };
			})
		);
		const keysOnly = apps.filter((a) => !running.some((r) => r.key === a)).map((a) => ({ id: `key/${a.id}`, node: isDevice(a) ? DEVICES : a.node, app: a.app, key: a }));
		return [...running, ...keysOnly];
	});
	const failed = $derived(rows.filter((r) => r.run?.state === 'failed'));
	const validating = $derived(validations(coordinator.catalog.apps, coordinator.deployments));
	// What asks for the admin: a module that fails or limps, a key cut or silent.
	const needsCare = (r: Row) => r.run?.state === 'failed' || r.run?.state === 'unhealthy' || (!!r.key && (cut(r.key) || stale(r.key)));
	const updates = $derived(new Set(rows.filter((r) => r.latest).map((r) => r.app)).size);

	let filter = $state('all');
	let group = $state('node');
	const shown = $derived(rows.filter((r) => filter === 'all' || (filter === 'todo' && needsCare(r)) || (filter === 'update' && r.latest)));
	// Every node heads its group, even with no module (it is managed there);
	// then the keys of nodes that are gone, then the devices.
	type Group = { key: string; label: string; node?: NodeInfo; rows: Row[] };
	const groups = $derived.by<Group[]>(() => {
		if (group === 'none') return [{ key: '', label: '', rows: shown }];
		const names = [...new Set([...Object.keys(coordinator.nodes), ...shown.map((r) => r.node)])].sort((a, b) => (a === DEVICES ? 1 : b === DEVICES ? -1 : a.localeCompare(b)));
		return names
			.map((n) => ({ key: n, label: n === DEVICES ? m.coordinator_devices() : n, node: coordinator.nodes[n], rows: shown.filter((r) => r.node === n) }))
			.filter((g) => g.rows.length || (filter === 'all' && g.node));
	});

	const nodeState = (s: string) => (s === 'ready' ? m.thing_online() : s === 'setup' ? m.coordinator_node_setup() : m.coordinator_node_down());
	const nodeDot = (s: string) => (s === 'ready' ? 'bg-success' : s === 'setup' ? 'bg-warning' : 'bg-destructive');
	const appState = (s: string) =>
		(<Record<string, () => string>>{ running: m.coordinator_app_running, healthy: m.coordinator_app_running, unhealthy: m.coordinator_app_unhealthy, stopped: m.coordinator_app_stopped, failed: m.coordinator_app_failed, waiting: m.coordinator_app_waiting })[s]?.() ?? s;
	const isAuto = (tag: string) => tag.startsWith('os:') || tag.startsWith('arch:');

	onMount(() => {
		// « À traiter » lands on what is left to settle.
		const asked = page.url.searchParams.get('filter');
		if (asked === 'todo' || asked === 'update') filter = asked;
		load();
		const timer = setInterval(load, 10000);
		const stop = follow(); // nodes, catalog and deployments
		return () => {
			clearInterval(timer);
			stop();
		};
	});

	async function load() {
		try {
			[apps, servers, things] = await Promise.all([client.apps(), client.relayTokens(), client.thingRights().catch(() => things)]);
			loadError = '';
		} catch (e) {
			loadError = m.load_error({ detail: detail(e) });
		}
		loaded = true;
	}

	async function retire() {
		const a = cutting!;
		cutting = null;
		try {
			await client.retireApp(a.id);
			error = '';
			status = m.app_cut_done({ name: a.app });
			await load();
		} catch (e) {
			status = '';
			error = m.edit_failed({ detail: detail(e) });
		}
	}

	async function release() {
		const a = releasing!;
		releasing = null;
		try {
			const count = await client.releaseApp(a.id);
			error = '';
			status = m.app_release_done({ name: a.app, count });
			await load();
		} catch (e) {
			status = '';
			error = m.edit_failed({ detail: detail(e) });
		}
	}

	// --- orders to the coordinator ---
	// The action waiting for its confirmation.
	let asking = $state<{ title: string; text: string; destructive: boolean; run: () => void } | null>(null);
	const ask = (title: string, text: string, run: () => void, destructive = false) => (asking = { title, text, destructive, run });
	async function act(name: string, value: Record<string, unknown>, subject: string) {
		try {
			await coordinatorAct(name, value);
			error = '';
			status = done(name, subject);
		} catch (e) {
			status = '';
			error = m.command_failed({ label: name, detail: detail(e) });
		}
	}
	const start = (r: Row) => act('startApp', { node: r.node, app: r.app }, r.app);
	const stop = (r: Row) => ask(m.coordinator_stop_heading({ app: r.app }), m.coordinator_confirm_stop({ app: r.app, node: r.node }), () => act('stopApp', { node: r.node, app: r.app }, r.app), true);

	// The log shown in the Sheet.
	let log = $state<{ node: string; app: string; lines: string[]; filter: string; at: string } | null>(null);
	let logLoading = $state(false);
	async function openLog(node: string, app: string) {
		logLoading = true;
		try {
			const text = (await coordinatorAct('readAppLog', { node, app, lines: 200 })) as string;
			const lines = text ? text.split('\n') : [];
			log = { node, app, lines, filter: log?.app === app && log.node === node ? log.filter : '', at: clock(Date.now() / 1000, true) };
			error = '';
			status = m.coordinator_log_loaded({ app, count: lines.length });
		} catch (e) {
			status = '';
			error = m.command_failed({ label: 'readAppLog', detail: detail(e) });
		} finally {
			logLoading = false;
		}
	}

	// A node's settings, in a Dialog: its address, its tags, its acceptance.
	let tuning = $state<string | null>(null);
	let tags = $state('');
	function tune(node: string) {
		tuning = node;
		tags = (coordinator.nodes[node]?.tags ?? []).filter((t) => !isAuto(t)).join(', ');
	}
	async function saveTags(e: SubmitEvent) {
		e.preventDefault();
		const node = tuning!;
		const own = tags.split(',').map((t) => t.trim()).filter((t) => t && !isAuto(t));
		await act('setNodeTags', { node, tags: [...(coordinator.nodes[node]?.tags ?? []).filter(isAuto), ...own] }, node);
		tuning = null;
	}
	const accept = (node: string) => ask(m.coordinator_accept(), m.coordinator_confirm_accept({ node }), () => act('acceptNode', { node }, node));
	const revoke = (node: string) => ask(m.coordinator_revoke(), m.coordinator_confirm_revoke({ node }), () => act('revokeNode', { node }, node), true);
</script>

<PageHeader title={m.nav_apps()} intro={m.apps_intro()}>
	{#if updates}<Button variant="outline" href="/apps/catalog?filter=updates">{m.modules_updates({ count: updates })}</Button>{/if}
	<Button href="/apps/catalog"><PlusIcon />{m.modules_install()}</Button>
</PageHeader>
<p role="status" class="flex items-center gap-3 rounded-lg bg-success/15 px-4 py-3 font-semibold text-success empty:hidden">
	{#if status}<CircleCheckIcon class="size-6 shrink-0" aria-hidden="true" />{status}{/if}
</p>
<div role="alert" class="grid gap-2 empty:hidden">
	{#if error}<p class="font-semibold text-destructive">{error}</p>{/if}
	{#if loadError}<p class="font-semibold text-destructive">{loadError}</p>{/if}
	{#if coordinator.error}<p class="font-semibold text-destructive">{m.coordinator_unreachable({ detail: coordinator.error })}</p>{/if}
</div>
{#if coordinator.error}<Button variant="outline" class="justify-self-start" onclick={refresh}>{m.retry()}</Button>{/if}

{#each failed as r (r.id)}
	<Alert.Root variant="destructive">
		<CircleAlertIcon />
		<Alert.Title>{m.coordinator_app_failed_on({ app: r.app, node: r.node })}</Alert.Title>
		<Alert.Description>{m.coordinator_restarts_n({ count: r.run?.restarts ?? 0 })}</Alert.Description>
		<Alert.Action class="flex flex-wrap gap-2 max-sm:static max-sm:col-start-2 max-sm:mt-2">
			<Button size="sm" variant="outline" onclick={() => openLog(r.node, r.app)}>{m.coordinator_see_log()}<span class="sr-only"> {r.app}</span></Button>
			<Button size="sm" onclick={() => start(r)}>{m.coordinator_start()}<span class="sr-only"> {r.app}</span></Button>
		</Alert.Action>
	</Alert.Root>
{/each}
{#each validating as v (v.app)}
	<Alert.Root>
		<FlaskConicalIcon />
		<Alert.Title>{m.coordinator_validation({ app: v.title, version: v.version })}</Alert.Title>
		<Alert.Description>{v.official ? m.coordinator_validation_back({ official: v.official }) : m.coordinator_validation_new()}</Alert.Description>
		<Alert.Action>
			{#if v.official}
				<Button
					size="sm"
					variant="outline"
					onclick={() => ask(m.coordinator_validation_return({ official: v.official! }), m.coordinator_confirm_return({ app: v.title, official: v.official!, version: v.version }), () => act('setAppVersion', { app: v.app, version: v.official }, v.app))}
					>{m.coordinator_validation_return({ official: v.official })}<span class="sr-only"> {v.title}</span></Button
				>
			{:else}
				<Button
					size="sm"
					variant="outline"
					onclick={() => ask(m.coordinator_validation_remove(), m.coordinator_confirm_remove_validation({ app: v.title, version: v.version }), () => act('removeApp', { app: v.app }, v.app), true)}
					>{m.coordinator_validation_remove()}<span class="sr-only"> {v.title}</span></Button
				>
			{/if}
		</Alert.Action>
	</Alert.Root>
{/each}

{#snippet count(n: number, alarm = false)}<span class={['ml-1.5 tabular-nums', alarm && n > 0 ? 'font-bold text-destructive' : 'text-muted-foreground', 'in-data-[state=on]:text-current']}>{n}</span>{/snippet}

<div class="flex flex-wrap items-center gap-2">
	<ToggleGroup.Root type="single" variant="outline" value={filter} onValueChange={(v) => (filter = v || 'all')} aria-label={m.modules_filter()}>
		<ToggleGroup.Item value="all">{m.filter_all()}{@render count(rows.length)}</ToggleGroup.Item>
		<ToggleGroup.Item value="todo">{m.things_todo()}{@render count(rows.filter(needsCare).length, true)}</ToggleGroup.Item>
		<ToggleGroup.Item value="update">{m.modules_to_update()}{@render count(rows.filter((r) => r.latest).length)}</ToggleGroup.Item>
	</ToggleGroup.Root>
	<ToggleGroup.Root type="single" variant="outline" value={group} onValueChange={(v) => (group = v || 'node')} aria-label={m.modules_group()}>
		<ToggleGroup.Item value="node">{m.group_node()}</ToggleGroup.Item>
		<ToggleGroup.Item value="none">{m.group_none()}</ToggleGroup.Item>
	</ToggleGroup.Root>
</div>

{#snippet list(rows: Row[])}
	<div class="overflow-hidden rounded-xl border bg-card">
		<Table.Root>
			<Table.Header>
				<Table.Row>
					<Table.Head>{m.app_col()}</Table.Head>
					{#if group === 'none'}<Table.Head class="hidden md:table-cell">{m.app_node()}</Table.Head>{/if}
					<Table.Head>{m.coordinator_state()}</Table.Head>
					<Table.Head class="hidden md:table-cell">{m.app_things()}</Table.Head>
					<Table.Head class="hidden md:table-cell">{m.app_grants()}</Table.Head>
					<Table.Head><span class="sr-only">{m.coordinator_actions()}</span></Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each rows as r (r.id)}
					{@const a = r.key}
					<Table.Row>
						<Table.Head scope="row" class="whitespace-normal">
							<span class="font-bold">{r.app}</span>
							<span class="block text-sm font-normal text-muted-foreground">
								{r.run?.version ?? (a && isDevice(a) ? m.app_device() : '—')}{#if r.latest}{' · '}<a href="/apps/catalog?filter=updates" class="font-semibold text-foreground underline underline-offset-4">{m.modules_latest({ version: r.latest })}</a>{/if}
							</span>
						</Table.Head>
						{#if group === 'none'}<Table.Cell class="hidden md:table-cell">{r.node === DEVICES ? '—' : r.node}</Table.Cell>{/if}
						<Table.Cell class="min-w-44 whitespace-normal">
							{#if a && cut(a)}
								<span class="inline-flex rounded-lg bg-destructive/10 px-2.5 py-1 font-semibold text-destructive">{m.app_cut()}</span>
							{:else if r.run?.state === 'failed'}
								<span class="inline-flex rounded-lg bg-destructive/10 px-2.5 py-1 font-semibold text-destructive">{appState('failed')}</span>
								<span class="text-muted-foreground">{' · '}{m.coordinator_restarts_n({ count: r.run.restarts ?? 0 })}</span>
							{:else if r.run?.state === 'unhealthy'}
								<span class="inline-flex items-center gap-2 rounded-lg bg-warning/10 px-2.5 py-1 font-semibold text-warning"><TriangleAlertIcon class="size-4" aria-hidden="true" />{appState('unhealthy')}</span>
							{:else if a && stale(a)}
								<span class="inline-flex items-center gap-2 rounded-lg bg-warning/10 px-2.5 py-1 font-semibold text-warning"><TriangleAlertIcon class="size-4" aria-hidden="true" />{m.app_stale({ when: ago(a.lastToken) })}</span>
							{:else if r.run?.state === 'running' || r.run?.state === 'healthy'}
								<span class="inline-flex items-center gap-2 font-semibold text-success"><span class="size-2.5 rounded-full bg-success" aria-hidden="true"></span>{appState(r.run.state)}</span>
								{#if a?.lastToken}<span class="text-muted-foreground">{' · '}{m.app_token({ when: ago(a.lastToken) })}</span>{/if}
							{:else if r.run}
								<span class="font-semibold text-muted-foreground">{appState(r.run.state)}</span>
							{:else if a && isDevice(a)}
								<span class="text-muted-foreground">{m.app_device_no_token()}</span>
							{:else}
								<span class="text-muted-foreground">{m.modules_not_running()}</span>
							{/if}
						</Table.Cell>
						<Table.Cell class="hidden md:table-cell">{#if a?.things}<a href="/things" class="font-semibold underline underline-offset-4">{a.things}</a>{:else}0{/if}</Table.Cell>
						<Table.Cell class="hidden whitespace-normal md:table-cell">
							{#if a && (a.grants?.length || refusedOf(a))}
								<Button variant="link" class="h-auto min-h-(--control-h) p-0 text-base font-semibold underline" onclick={() => (granting = a)}>
									{m.app_grants_count({ count: a.grants?.length ?? 0 })}{#if refusedOf(a)}{' · '}{m.app_grants_revoked_count({ count: refusedOf(a) })}{/if}
									<span class="sr-only"> — {m.app_grants_of({ name: a.app })}</span>
								</Button>
							{:else}
								<span class="text-muted-foreground">{a && isDevice(a) ? m.app_grants_device() : m.app_grants_none()}</span>
							{/if}
						</Table.Cell>
						<Table.Cell class="text-right">
							{#if r.run || (a && (!cut(a) || a.things))}
								<DropdownMenu.Root>
									<DropdownMenu.Trigger>
										{#snippet child({ props })}
											<Button {...props} variant="ghost" size="icon" aria-label={m.app_actions({ name: r.app })}><EllipsisIcon /></Button>
										{/snippet}
									</DropdownMenu.Trigger>
									<DropdownMenu.Content align="end">
										{#if r.run}
											{#if r.run.state === 'stopped' || r.run.state === 'failed'}
												<DropdownMenu.Item onSelect={() => start(r)}>{m.coordinator_start()}</DropdownMenu.Item>
											{:else}
												<DropdownMenu.Item onSelect={() => stop(r)}>{m.coordinator_stop()}</DropdownMenu.Item>
											{/if}
											<DropdownMenu.Item onSelect={() => openLog(r.node, r.app)}>{m.coordinator_see_log()}</DropdownMenu.Item>
										{/if}
										{#if a && (a.grants?.length || refusedOf(a))}<DropdownMenu.Item onSelect={() => (granting = a)}>{m.app_grants_of({ name: a.app })}</DropdownMenu.Item>{/if}
										{#if a && cut(a) && a.things}
											<DropdownMenu.Item onSelect={() => (releasing = a)}>{m.app_release()}</DropdownMenu.Item>
										{:else if a && !cut(a)}
											{#if r.run}<DropdownMenu.Separator />{/if}
											<DropdownMenu.Item variant="destructive" onSelect={() => (cutting = a)}>{m.app_cut_action()}</DropdownMenu.Item>
										{/if}
									</DropdownMenu.Content>
								</DropdownMenu.Root>
							{/if}
						</Table.Cell>
					</Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
	</div>
{/snippet}

<div class="grid gap-6">
	{#each groups as g, i (g.key)}
		{#if g.label}
			<section aria-labelledby="node-{i}" class="grid gap-2">
				<div class="flex flex-wrap items-center gap-x-3 gap-y-1">
					<h2 id="node-{i}" class="text-lg font-bold">{g.label}</h2>
					{#if g.node}
						{@const n = g.node}
						<p class="flex flex-wrap items-center gap-x-2 text-muted-foreground">
							<span class="inline-flex items-center gap-1.5"><span class={['size-2 rounded-full', nodeDot(n.status)]} aria-hidden="true"></span><span class={n.status === 'ready' ? '' : 'font-semibold text-foreground'}>{nodeState(n.status)}</span></span>
							{#if n.lastSeen}<span>{' · '}{m.terminal_seen({ when: ago(unix(n.lastSeen)) })}</span>{/if}
						</p>
						<span class="ml-auto flex gap-2">
							{#if n.status === 'setup'}<Button size="sm" onclick={() => accept(g.key)}>{m.coordinator_accept()}<span class="sr-only"> {g.key}</span></Button>{/if}
							<Button variant="outline" size="sm" onclick={() => tune(g.key)}>{m.modules_tune()}<span class="sr-only"> {g.key}</span></Button>
						</span>
					{/if}
				</div>
				{#if g.rows.length}{@render list(g.rows)}{:else}<p class="text-muted-foreground">{m.modules_node_empty()}</p>{/if}
			</section>
		{:else if g.rows.length}
			{@render list(g.rows)}
		{/if}
	{:else}
		<p class="text-muted-foreground">{#if loaded}{m.apps_none()}{:else}<span class="flex items-center gap-2"><Spinner aria-hidden="true" />{m.loading()}</span>{/if}</p>
	{/each}
	{#if group === 'none' && !shown.length}<p class="text-muted-foreground">{#if loaded}{m.apps_none()}{:else}<span class="flex items-center gap-2"><Spinner aria-hidden="true" />{m.loading()}</span>{/if}</p>{/if}
	<p class="max-w-prose text-sm text-muted-foreground">{m.apps_note()} {m.apps_grants_note()}</p>
</div>

<section aria-labelledby="servers" class="grid gap-3">
	<h2 id="servers" class="text-lg font-bold">{m.apps_servers()}</h2>
	<div class="grid gap-3 rounded-xl border bg-card px-5 py-4">
		<div class="flex flex-wrap gap-x-6 gap-y-2">
			{#each [['interieur', m.apps_server_in()], ['exterieur', m.apps_server_out()]] as [key, label] (key)}
				{@const at = servers[key as 'interieur' | 'exterieur']}
				<p>
					<strong>{label}</strong> ·
					{#if at}<span class="font-semibold text-success">{m.app_active()}</span><span class="text-muted-foreground"> · {m.app_token({ when: ago(at) })}</span>
					{:else}<span class="text-muted-foreground">{m.apps_server_none()}</span>{/if}
				</p>
			{/each}
		</div>
		<p>{m.apps_servers_grants()}</p>
		<p class="text-muted-foreground">{m.apps_servers_text()} <code class="font-mono text-foreground">restore-auth --compromise</code>.</p>
	</div>
</section>

<AppGrants bind:app={granting} {things} />

<AlertDialog.Root open={cutting !== null} onOpenChange={(o) => !o && (cutting = null)}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{m.app_cut_heading({ name: cutting?.app ?? '' })}</AlertDialog.Title>
			<AlertDialog.Description>
				{#if cutting}{m.app_cut_on({ node: cutting.node })} <span class="font-mono text-foreground">{print(cutting.kid)}</span>{/if}
			</AlertDialog.Description>
		</AlertDialog.Header>
		<ul class="grid list-disc gap-2 pl-5">
			<li>{m.app_cut_1()}</li>
			<li>{m.app_cut_2()}</li>
			<li>{m.app_cut_3({ count: cutting?.things ?? 0 })}</li>
			<li>{m.app_cut_4()}</li>
		</ul>
		<p class="rounded-lg bg-muted px-4 py-3">{m.app_cut_hint()}</p>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{m.edit_cancel()}</AlertDialog.Cancel>
			<AlertDialog.Action variant="destructive" onclick={retire}>{m.app_cut_action()}</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>

<AlertDialog.Root open={releasing !== null} onOpenChange={(o) => !o && (releasing = null)}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{m.app_release_heading({ name: releasing?.app ?? '' })}</AlertDialog.Title>
			<AlertDialog.Description>{m.app_release_count({ count: releasing?.things ?? 0 })}</AlertDialog.Description>
		</AlertDialog.Header>
		<ul class="grid list-disc gap-2 pl-5">
			<li>{m.app_release_1()}</li>
			<li>{m.app_release_2()}</li>
			<li>{m.app_release_3()}</li>
		</ul>
		<p class="rounded-lg bg-muted px-4 py-3">{m.app_release_hint()}</p>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{m.edit_cancel()}</AlertDialog.Cancel>
			<AlertDialog.Action onclick={release}>{m.app_release_button({ count: releasing?.things ?? 0 })}</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>

<Dialog.Root open={tuning !== null} onOpenChange={(o) => !o && (tuning = null)}>
	<Dialog.Content class="sm:max-w-md">
		{#if tuning}
			{@const node = tuning}
			{@const info = coordinator.nodes[node]}
			<form onsubmit={saveTags} class="grid gap-4">
				<Dialog.Header>
					<Dialog.Title>{node}</Dialog.Title>
					<Dialog.Description class="break-all">{info?.url}</Dialog.Description>
				</Dialog.Header>
				{#if info?.tags?.some(isAuto)}
					<p class="flex flex-wrap gap-1.5">{#each info.tags.filter(isAuto) as tag (tag)}<Badge variant="secondary">{tag}</Badge>{/each}</p>
				{/if}
				<Field.Field>
					<Field.Label for="node-tags">{m.coordinator_tags()}</Field.Label>
					<Input id="node-tags" bind:value={tags} autocomplete="off" aria-describedby="node-tags-help" />
					<Field.Description id="node-tags-help">{m.coordinator_tags_help()}</Field.Description>
				</Field.Field>
				<Dialog.Footer class="sm:justify-between">
					{#if info?.status !== 'setup'}
						<Button
							type="button"
							variant="outline"
							class="border-destructive text-destructive"
							onclick={() => {
								tuning = null;
								revoke(node);
							}}>{m.coordinator_revoke()}</Button
						>
					{/if}
					<Button type="submit">{m.coordinator_tags_save()}</Button>
				</Dialog.Footer>
			</form>
		{/if}
	</Dialog.Content>
</Dialog.Root>

<Sheet.Root open={log !== null} onOpenChange={(o) => !o && (log = null)}>
	<Sheet.Content side="right" class="w-full overflow-y-auto sm:max-w-xl">
		{#if log}
			{@const lines = log.lines.filter((l) => !log!.filter || l.toLowerCase().includes(log!.filter.toLowerCase()))}
			<Sheet.Header>
				<Sheet.Title>{m.coordinator_log_of({ app: log.app, time: log.at })}</Sheet.Title>
				<Sheet.Description>{log.node}</Sheet.Description>
			</Sheet.Header>
			<div class="flex items-end gap-2 px-4">
				<Field.Field class="flex-1">
					<Field.Label for="log-filter">{m.coordinator_filter()}</Field.Label>
					<Input id="log-filter" bind:value={log.filter} autocomplete="off" />
				</Field.Field>
				<Button variant="outline" busy={logLoading} onclick={() => openLog(log!.node, log!.app)}>{logLoading ? m.refreshing() : m.refresh()}</Button>
			</div>
			<!-- The Sheet itself scrolls: no inner scroll box to reach by keyboard. -->
			<pre class="mx-4 mb-4 rounded-md border bg-muted p-3 font-mono text-xs break-all whitespace-pre-wrap">{lines.join('\n')}</pre>
		{/if}
	</Sheet.Content>
</Sheet.Root>

<AlertDialog.Root open={asking !== null} onOpenChange={(o) => !o && (asking = null)}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{asking?.title}</AlertDialog.Title>
			<AlertDialog.Description>{asking?.text}</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{m.edit_cancel()}</AlertDialog.Cancel>
			<AlertDialog.Action
				variant={asking?.destructive ? 'destructive' : 'default'}
				onclick={() => {
					const run = asking?.run;
					asking = null;
					run?.();
				}}>{asking?.title}</AlertDialog.Action
			>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
