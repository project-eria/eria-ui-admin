<script lang="ts">
	// Orchestration (admin, lot 20b-c, design screen 3 of lot 21): a summary
	// first (failed apps, KPI cards), then tabs for the nodes, the devices the
	// coordinator manages, its events and its address. Logs open in a Sheet, every
	// irreversible action asks in an AlertDialog. The admin token stays on the
	// Rust side; orders are signed by the YubiKey (OrderDialog).
	import { onMount } from 'svelte';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import * as Sheet from '#lib/components/ui/sheet/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import * as Tabs from '#lib/components/ui/tabs/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { act as coordinatorAct, follow, refresh, coordinator, saveAddress as storeAddress } from '#lib/admin/coordinator/coordinator.svelte.ts';
	import type { NodeInfo } from '#lib/admin/coordinator/types.ts';
	import { validations } from '#lib/admin/coordinator/catalog.ts';
	import AppReleases from '#lib/admin/coordinator/AppReleases.svelte';
	import Activation from '#lib/admin/coordinator/Activation.svelte';
	import FlaskConicalIcon from '@lucide/svelte/icons/flask-conical';
	import { ago, clock, dateTime } from '#lib/time.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { detail } from '#lib/errors.ts';
	import PageHeader from '#lib/PageHeader.svelte';

	let tab = $state('nodes');
	let addressInput = $state('');
	let addressError = $state('');
	let tagEdits = $state<Record<string, string>>({});
	let deviceTags = $state<Record<string, string>>({});
	let firmware = $state<Record<string, string>>({});
	let status = $state('');
	let error = $state('');
	// The log shown in the Sheet.
	let log = $state<{ node: string; app: string; lines: string[]; filter: string; at: string } | null>(null);
	// The action waiting for its confirmation.
	// key: accepting a device shows its app key (kid), "" when its firmware has none.
	let asking = $state<{ title: string; text: string; destructive: boolean; run: () => void; key?: string } | null>(null);
	const print = (kid: string) => kid.slice(0, 8).replace(/(.{4})(?=.)/, '$1 ');

	const isAuto = (tag: string) => tag.startsWith('os:') || tag.startsWith('arch:');
	const unix = (iso?: string) => (iso ? Date.parse(iso) / 1000 : 0);
	// Deployable firmwares (the base one can only be undeployed).
	const firmwareApps = $derived(Object.entries(coordinator.firmwares).filter(([, f]) => !f.base).map(([app]) => app).sort());

	// Summary.
	const nodes = $derived(Object.entries(coordinator.nodes));
	const apps = $derived(nodes.flatMap(([node, n]) => Object.entries(n.apps ?? {}).map(([app, a]) => ({ node, app, ...a }))));
	const failed = $derived(apps.filter((a) => a.state === 'failed'));
	const online = $derived(nodes.filter(([, n]) => n.status === 'ready').length);
	const waitingDevices = $derived(Object.values(coordinator.devices).filter((d) => d.status === 'configured' || d.pending).length);
	const lastEvent = $derived(coordinator.events[0]);
	const validating = $derived(validations(coordinator.catalog.apps, coordinator.deployments));

	const nodeState = (s: string) => (s === 'ready' ? m.thing_online() : s === 'setup' ? m.coordinator_node_setup() : m.coordinator_node_down());
	const nodeDot = (s: string) => (s === 'ready' ? 'bg-success' : s === 'setup' ? 'bg-warning' : 'bg-destructive');
	const appState = (s: string) =>
		(<Record<string, () => string>>{ running: m.coordinator_app_running, healthy: m.coordinator_app_running, unhealthy: m.coordinator_app_unhealthy, stopped: m.coordinator_app_stopped, failed: m.coordinator_app_failed, waiting: m.coordinator_app_waiting })[s]?.() ?? s;
	const appDot = (s: string) => (s === 'running' || s === 'healthy' ? 'bg-success' : s === 'failed' ? 'bg-destructive' : s === 'unhealthy' ? 'bg-warning' : 'bg-muted-foreground');

	onMount(follow);

	function ask(title: string, text: string, run: () => void, destructive = false) {
		asking = { title, text, destructive, run };
	}

	async function saveAddress(e: SubmitEvent) {
		e.preventDefault();
		try {
			await storeAddress(addressInput);
			addressError = '';
			status = coordinator.typed ? m.coordinator_address_saved() : m.coordinator_address_search();
		} catch (err) {
			addressError = detail(err);
		}
	}
	$effect(() => {
		if (coordinator.typed) addressInput = coordinator.url;
	});

	// The running action, to show its button busy (one at a time is enough:
	// each waits for the coordinator, then for a YubiKey when it is an order).
	let pending = $state('');
	const busyOn = (name: string, value: Record<string, unknown>) => pending === name + JSON.stringify(value);

	async function act(name: string, value: Record<string, unknown>, done: string) {
		pending = name + JSON.stringify(value);
		try {
			await coordinatorAct(name, value);
			status = done;
		} catch (e) {
			error = m.command_failed({ label: name, detail: detail(e) });
		} finally {
			pending = '';
		}
	}

	function saveTags(e: SubmitEvent, node: string, info: NodeInfo) {
		e.preventDefault();
		const own = (tagEdits[node] ?? '').split(',').map((t) => t.trim()).filter((t) => t && !isAuto(t));
		const tags = [...(info.tags ?? []).filter(isAuto), ...own];
		void act('setNodeTags', { node, tags }, m.coordinator_tags_saved({ node }));
	}

	function saveDeviceTags(e: SubmitEvent, id: string) {
		e.preventDefault();
		const tags = (deviceTags[id] ?? '').split(',').map((t) => t.trim()).filter(Boolean);
		void act('setTags', { id, tags }, m.coordinator_tags_saved({ node: id }));
	}

	let logLoading = $state(false);

	async function openLog(node: string, app: string) {
		logLoading = true;
		try {
			const text = (await coordinatorAct('readAppLog', { node, app, lines: 200 })) as string;
			const lines = text ? text.split('\n') : [];
			log = { node, app, lines, filter: log?.app === app && log.node === node ? log.filter : '', at: clock(Date.now() / 1000, true) };
			status = m.coordinator_log_loaded({ app, count: lines.length });
		} catch (e) {
			error = m.command_failed({ label: 'readAppLog', detail: detail(e) });
		} finally {
			logLoading = false;
		}
	}
</script>

<PageHeader title={m.nav_coordinator()} intro={m.coordinator_intro()} />
<p class="sr-only" role="status">{status}</p>
<div role="alert" class="grid gap-2">
	{#if error}<p class="font-semibold text-destructive">{error}</p>{/if}
	{#if coordinator.error}<p class="font-semibold text-destructive">{m.coordinator_unreachable({ detail: coordinator.error })}</p>{/if}
</div>
{#if coordinator.error}<Button variant="outline" class="justify-self-start" onclick={refresh}>{m.retry()}</Button>{/if}

{#each failed as a (`${a.node}/${a.app}`)}
	<Alert.Root variant="destructive">
		<CircleAlertIcon />
		<Alert.Title>{m.coordinator_app_failed_on({ app: a.app, node: a.node })}</Alert.Title>
		<Alert.Description>{m.coordinator_restarts_n({ count: a.restarts ?? 0 })}</Alert.Description>
		<Alert.Action>
			<Button size="sm" variant="outline" onclick={() => openLog(a.node, a.app)}>{m.coordinator_see_log()}<span class="sr-only"> {a.app}</span></Button>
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
					onclick={() =>
						ask(m.coordinator_validation_return({ official: v.official! }), m.coordinator_confirm_return({ app: v.title, official: v.official!, version: v.version }), () =>
							act('setAppVersion', { app: v.app, version: v.official }, m.coordinator_done({ action: 'setAppVersion', subject: v.app }))
						)}>{m.coordinator_validation_return({ official: v.official })}<span class="sr-only"> {v.title}</span></Button
				>
			{:else}
				<Button
					size="sm"
					variant="outline"
					onclick={() =>
						ask(
							m.coordinator_validation_remove(),
							m.coordinator_confirm_remove_validation({ app: v.title, version: v.version }),
							() => act('removeApp', { app: v.app }, m.coordinator_done({ action: 'removeApp', subject: v.app })),
							true
						)}>{m.coordinator_validation_remove()}<span class="sr-only"> {v.title}</span></Button
				>
			{/if}
		</Alert.Action>
	</Alert.Root>
{/each}

<ul class="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label={m.coordinator_summary()}>
	<li>
		<Card.Root class="h-full gap-1 py-4">
			<Card.Content class="grid gap-0.5 px-4">
				<span class="text-muted-foreground">{m.coordinator_kpi_nodes()}</span>
				<b class="text-2xl tabular-nums">{online} / {nodes.length}</b>
			</Card.Content>
		</Card.Root>
	</li>
	<li>
		<Card.Root class={['h-full gap-1 py-4', failed.length && 'border-destructive']}>
			<Card.Content class="grid gap-0.5 px-4">
				<span class="text-muted-foreground">{m.coordinator_kpi_failed()}</span>
				<b class={['text-2xl tabular-nums', failed.length && 'text-destructive']}>{failed.length}</b>
				<small class="text-muted-foreground">{m.coordinator_kpi_of_apps({ count: apps.length })}</small>
			</Card.Content>
		</Card.Root>
	</li>
	<li>
		<Card.Root class="h-full gap-1 py-4">
			<Card.Content class="grid gap-0.5 px-4">
				<span class="text-muted-foreground">{m.coordinator_kpi_waiting()}</span>
				<b class="text-2xl tabular-nums">{waitingDevices}</b>
			</Card.Content>
		</Card.Root>
	</li>
	<li>
		<Card.Root class="h-full gap-1 py-4">
			<Card.Content class="grid gap-0.5 px-4">
				<span class="text-muted-foreground">{m.coordinator_kpi_last()}</span>
				<b class="text-2xl">{lastEvent ? ago(unix(lastEvent.time)) : '—'}</b>
				{#if lastEvent}<small class="text-muted-foreground">{lastEvent.event}</small>{/if}
			</Card.Content>
		</Card.Root>
	</li>
</ul>

<Tabs.Root bind:value={tab} class="gap-4">
	<Tabs.List class="h-auto flex-wrap">
		<Tabs.Trigger value="nodes">{m.coordinator_nodes()}</Tabs.Trigger>
		<Tabs.Trigger value="devices">{m.coordinator_devices()}</Tabs.Trigger>
		<Tabs.Trigger value="events">{m.coordinator_events()}</Tabs.Trigger>
		<Tabs.Trigger value="access">{m.coordinator_address()}</Tabs.Trigger>
		<Tabs.Trigger value="app">{m.release_title()}</Tabs.Trigger>
		<Tabs.Trigger value="activation">{m.activation_title()}</Tabs.Trigger>
	</Tabs.List>

	<Tabs.Content value="app"><AppReleases /></Tabs.Content>
	<Tabs.Content value="activation"><Activation /></Tabs.Content>

	<Tabs.Content value="nodes" class="grid gap-4">
		{#each nodes as [node, info] (node)}
			<Card.Root>
				<Card.Header>
					<Card.Title><h2 class="flex flex-wrap items-center gap-2 text-lg">
						{node}
						<Badge variant="outline" class="gap-1.5"><span class={['size-2 rounded-full', nodeDot(info.status)]} aria-hidden="true"></span>{nodeState(info.status)}</Badge>
						{#each info.tags ?? [] as tag (tag)}<Badge variant="secondary">{tag}</Badge>{/each}
					</h2></Card.Title>
					<Card.Description class="break-all">{info.url}{info.lastSeen ? ` · ${m.coordinator_last_seen({ date: dateTime(info.lastSeen) })}` : ''}</Card.Description>
					<Card.Action>
						{#if info.status === 'setup'}
							<Button busy={busyOn('acceptNode', { node })} onclick={() => ask(m.coordinator_accept(), m.coordinator_confirm_accept({ node }), () => act('acceptNode', { node }, m.coordinator_done({ action: 'acceptNode', subject: node })))}
								>{m.coordinator_accept()}<span class="sr-only"> {node}</span></Button
							>
						{:else}
							<Button busy={busyOn('revokeNode', { node })}
								variant="outline"
								class="border-destructive text-destructive"
								onclick={() => ask(m.coordinator_revoke(), m.coordinator_confirm_revoke({ node }), () => act('revokeNode', { node }, m.coordinator_done({ action: 'revokeNode', subject: node })), true)}
								>{m.coordinator_revoke()}<span class="sr-only"> {node}</span></Button
							>
						{/if}
					</Card.Action>
				</Card.Header>
				<Card.Content class="grid gap-4">
					{#if info.apps && Object.keys(info.apps).length > 0}
						<Table.Root>
							<Table.Caption class="sr-only">{m.coordinator_apps_of({ node })}</Table.Caption>
							<Table.Header>
								<Table.Row>
									<Table.Head>{m.coordinator_app()}</Table.Head>
									<Table.Head>{m.coordinator_state()}</Table.Head>
									<Table.Head>{m.coordinator_version()}</Table.Head>
									<Table.Head>{m.coordinator_restarts()}</Table.Head>
									<Table.Head><span class="sr-only">{m.coordinator_actions()}</span></Table.Head>
								</Table.Row>
							</Table.Header>
							<Table.Body>
								{#each Object.entries(info.apps) as [app, a] (app)}
									<Table.Row>
										<Table.Head scope="row" class="font-semibold">{app}</Table.Head>
										<Table.Cell>
											<Badge variant="outline" class="gap-1.5"><span class={['size-2 rounded-full', appDot(a.state)]} aria-hidden="true"></span>{appState(a.state)}</Badge>
										</Table.Cell>
										<Table.Cell>{a.version ?? '—'}</Table.Cell>
										<Table.Cell class="tabular-nums">{a.restarts ?? 0}</Table.Cell>
										<Table.Cell class="text-right whitespace-nowrap">
											{#if a.state === 'stopped' || a.state === 'failed'}
												<Button size="sm" variant="outline" busy={busyOn('startApp', { node, app })} onclick={() => act('startApp', { node, app }, m.coordinator_done({ action: 'startApp', subject: app }))}
													>{busyOn('startApp', { node, app }) ? m.coordinator_starting() : m.coordinator_start()}<span class="sr-only"> {app}</span></Button
												>
											{:else}
												<Button size="sm" variant="outline" busy={busyOn('stopApp', { node, app })} onclick={() => ask(m.coordinator_stop_heading({ app }), m.coordinator_confirm_stop({ app, node }), () => act('stopApp', { node, app }, m.coordinator_done({ action: 'stopApp', subject: app })), true)}
													>{busyOn('stopApp', { node, app }) ? m.coordinator_stopping() : m.coordinator_stop()}<span class="sr-only"> {app}</span></Button
												>
											{/if}
											<Button size="sm" variant="ghost" onclick={() => openLog(node, app)}>{m.coordinator_log()}<span class="sr-only"> {app}</span></Button>
										</Table.Cell>
									</Table.Row>
								{/each}
							</Table.Body>
						</Table.Root>
					{/if}
					<form onsubmit={(e) => saveTags(e, node, info)} class="grid max-w-lg gap-2">
						<Field.Field>
							<Field.Label for="tags-{node}">{m.coordinator_tags()}</Field.Label>
							<Input
								id="tags-{node}"
								value={tagEdits[node] ?? (info.tags ?? []).filter((t) => !isAuto(t)).join(', ')}
								oninput={(e) => (tagEdits[node] = e.currentTarget.value)}
								autocomplete="off"
								aria-describedby="tags-help-{node}"
							/>
							<Field.Description id="tags-help-{node}">{m.coordinator_tags_help()}</Field.Description>
						</Field.Field>
						<Button type="submit" variant="outline" class="justify-self-start">{m.coordinator_tags_save()}<span class="sr-only"> {node}</span></Button>
					</form>
				</Card.Content>
			</Card.Root>
		{:else}
			<p class="text-muted-foreground">{m.thing_none()}</p>
		{/each}
	</Tabs.Content>

	<Tabs.Content value="devices" class="grid gap-4">
		{#each Object.entries(coordinator.devices) as [id, d] (id)}
			<Card.Root>
				<Card.Header>
					<Card.Title><h2 class="flex flex-wrap items-center gap-2 text-lg">
						{id}
						<Badge variant="outline">{d.status}{d.pending ? ` (${d.pending})` : ''}</Badge>
						{#each d.tags ?? [] as tag (tag)}<Badge variant="secondary">{tag}</Badge>{/each}
					</h2></Card.Title>
					<Card.Description class="break-all">
						{d.address}{d.deployedVersion ? ` · ${m.coordinator_firmware_version({ version: d.deployedVersion })}` : ''}{d.failedVersion ? ` · ${m.coordinator_firmware_failed({ version: d.failedVersion })}` : ''}
					</Card.Description>
				</Card.Header>
				<Card.Content class="grid gap-4">
					<div class="flex flex-wrap gap-2">
						{#if d.status === 'configured'}
							<Button busy={busyOn('acceptDevice', { id })}
								onclick={() => {
									ask(m.coordinator_accept(), m.coordinator_confirm_accept_device({ id }), () => act('acceptDevice', { id }, m.coordinator_done({ action: 'acceptDevice', subject: id })));
									asking!.key = d.key ?? '';
								}}
								>{m.coordinator_accept()}<span class="sr-only"> {id}</span></Button
							>
						{/if}
						{#if d.status === 'failed'}
							<Button busy={busyOn('acknowledgeFailure', { id })} variant="outline" onclick={() => ask(m.coordinator_ack(), m.coordinator_confirm_ack({ id }), () => act('acknowledgeFailure', { id }, m.coordinator_done({ action: 'acknowledgeFailure', subject: id })))}
								>{m.coordinator_ack()}<span class="sr-only"> {id}</span></Button
							>
						{/if}
						{#if d.deployedVersion}
							<Button busy={busyOn('undeployDevice', { id })}
								variant="outline"
								class="border-destructive text-destructive"
								onclick={() => ask(m.coordinator_undeploy(), m.coordinator_confirm_undeploy({ id }), () => act('undeployDevice', { id }, m.coordinator_done({ action: 'undeployDevice', subject: id })), true)}
								>{m.coordinator_undeploy()}<span class="sr-only"> {id}</span></Button
							>
						{/if}
					</div>
					{#if firmwareApps.length > 0}
						<div class="flex flex-wrap items-end gap-2">
							<Field.Field class="w-auto">
								<Field.Label for="fw-{id}">{m.coordinator_firmware()}</Field.Label>
								<NativeSelect.Root id="fw-{id}" bind:value={firmware[id]}>
									<NativeSelect.Option value="" disabled selected>{m.card_choose()}</NativeSelect.Option>
									{#each firmwareApps as app (app)}<NativeSelect.Option value={app}>{app}</NativeSelect.Option>{/each}
								</NativeSelect.Root>
							</Field.Field>
							<Button
								variant="outline"
								disabled={!firmware[id]}
								busy={busyOn('deployDevice', { id, app: firmware[id] })}
								onclick={() => {
									const app = firmware[id];
									ask(m.coordinator_deploy_firmware(), m.coordinator_confirm_deploy_device({ id, app }), () => act('deployDevice', { id, app }, m.coordinator_done({ action: 'deployDevice', subject: id })));
								}}>{m.coordinator_deploy_firmware()}<span class="sr-only"> {id}</span></Button
							>
						</div>
					{/if}
					<form onsubmit={(e) => saveDeviceTags(e, id)} class="grid max-w-lg gap-2">
						<Field.Field>
							<Field.Label for="dtags-{id}">{m.coordinator_tags()}</Field.Label>
							<Input id="dtags-{id}" value={deviceTags[id] ?? (d.tags ?? []).join(', ')} oninput={(e) => (deviceTags[id] = e.currentTarget.value)} autocomplete="off" />
						</Field.Field>
						<Button type="submit" variant="outline" class="justify-self-start">{m.coordinator_tags_save()}<span class="sr-only"> {id}</span></Button>
					</form>
				</Card.Content>
			</Card.Root>
		{:else}
			<p class="text-muted-foreground">{m.thing_none()}</p>
		{/each}
	</Tabs.Content>

	<Tabs.Content value="events">
		<Card.Root class="py-0">
			<Table.Root>
				<Table.Caption class="sr-only">{m.coordinator_events()}</Table.Caption>
				<Table.Header>
					<Table.Row>
						<Table.Head>{m.coordinator_when()}</Table.Head>
						<Table.Head>{m.coordinator_event()}</Table.Head>
						<Table.Head>{m.coordinator_subject()}</Table.Head>
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#each coordinator.events as ev, i (i)}
						<Table.Row>
							<Table.Cell><time datetime={ev.time}>{dateTime(ev.time)}</time></Table.Cell>
							<Table.Cell class="font-mono">{ev.event}</Table.Cell>
							<Table.Cell class="break-all whitespace-normal">{ev.subject}</Table.Cell>
						</Table.Row>
					{:else}
						<Table.Row><Table.Cell colspan={3} class="text-muted-foreground">{m.thing_none()}</Table.Cell></Table.Row>
					{/each}
				</Table.Body>
			</Table.Root>
		</Card.Root>
	</Tabs.Content>

	<Tabs.Content value="access">
		<Card.Root class="max-w-xl">
			<Card.Header>
				<Card.Title><h2 class="text-lg">{m.coordinator_address()}</h2></Card.Title>
				<Card.Description>{coordinator.found ? m.coordinator_found_at({ url: coordinator.url }) : m.coordinator_not_found({ id: coordinator.id })}</Card.Description>
			</Card.Header>
			<Card.Content>
				<form onsubmit={saveAddress} class="grid gap-3" novalidate>
					<Field.Field data-invalid={addressError ? true : undefined}>
						<Field.Label for="coordinator-address">{m.coordinator_address()}</Field.Label>
						<Input
							id="coordinator-address"
							type="url"
							inputmode="url"
							spellcheck="false"
							bind:value={addressInput}
							autocomplete="off"
							aria-describedby="coordinator-address-help coordinator-address-error"
							aria-invalid={addressError ? 'true' : undefined}
						/>
						<Field.Description id="coordinator-address-help">{m.coordinator_address_help()}</Field.Description>
						<p id="coordinator-address-error" class="font-semibold text-destructive empty:hidden" role="alert">{addressError}</p>
					</Field.Field>
					<Button type="submit" class="justify-self-start">{m.edit_save()}</Button>
				</form>
			</Card.Content>
		</Card.Root>
	</Tabs.Content>
</Tabs.Root>

<Sheet.Root open={log !== null} onOpenChange={(o) => !o && (log = null)}>
	<Sheet.Content side="right" class="w-full overflow-y-auto sm:max-w-xl">
		{#if log}
			{@const shown = log.lines.filter((l) => !log!.filter || l.toLowerCase().includes(log!.filter.toLowerCase()))}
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
			<pre class="mx-4 mb-4 rounded-md border bg-muted p-3 font-mono text-xs break-all whitespace-pre-wrap">{shown.join('\n')}</pre>
		{/if}
	</Sheet.Content>
</Sheet.Root>

<AlertDialog.Root open={asking !== null} onOpenChange={(o) => !o && (asking = null)}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{asking?.title}</AlertDialog.Title>
			<AlertDialog.Description>{asking?.text}</AlertDialog.Description>
		</AlertDialog.Header>
		{#if asking?.key}
			<div class="grid gap-2 rounded-lg bg-muted p-4">
				<p class="font-semibold">{m.device_key()}</p>
				<p class="font-mono text-3xl tracking-wide">{print(asking.key)}</p>
				<p class="text-muted-foreground">{m.device_key_text()}</p>
			</div>
		{:else if asking?.key === ''}
			<div class="flex gap-3 rounded-lg bg-warning/10 p-4 text-warning">
				<TriangleAlertIcon class="mt-0.5 size-5 shrink-0" aria-hidden="true" />
				<div class="grid gap-1">
					<p class="font-bold">{m.device_no_key()}</p>
					<p>{m.device_no_key_text()}</p>
				</div>
			</div>
		{/if}
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{m.edit_cancel()}</AlertDialog.Cancel>
			<AlertDialog.Action
				variant={asking?.destructive ? 'destructive' : 'default'}
				onclick={() => {
					const run = asking!.run;
					asking = null;
					run();
				}}>{asking?.title}</AlertDialog.Action
			>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
