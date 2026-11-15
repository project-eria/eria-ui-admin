<script lang="ts">
	// The activation (design « Écrans activation », AUTH-DESIGN §4.7 step
	// 5i): what the house needs first, then each node (all its apps at once)
	// and each device, their state and what will be refused once activated,
	// read from auth's rights and the coordinator's inventory. Activating and
	// setting the time are orders the admin validates on the phone or with
	// the YubiKey; there is no way back.
	import { onMount } from 'svelte';
	import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
	import CircleXIcon from '@lucide/svelte/icons/circle-x';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { client, type ThingRights } from '#lib/client/eria.ts';
	import { act, coordinator } from './coordinator.svelte.ts';
	import RestoreAuth from './RestoreAuth.svelte';
	import type { DeviceGuard } from './types.ts';
	import { ago, dateTime, day } from '#lib/time.ts';
	import { m } from '#lib/paraglide/messages.js';

	interface HouseState {
		keyset?: { generation: number; issued: number };
		certExpires?: number;
		authTime?: number;
		authError?: string;
		authDown?: boolean;
		lastBackup?: number;
		coordinatorNode?: string;
	}
	interface InventoryEntry {
		id: string;
		node?: string;
	}
	// Offline after 72 h without a signed time (§4.4).
	const ISOLATED_MAX = 72 * 3600;

	let house = $state<HouseState>({});
	let inventory = $state<InventoryEntry[]>([]);
	let things = $state<ThingRights[]>([]);
	let status = $state('');
	let error = $state('');
	// The activation asked, then the time to send.
	let activating = $state<{ kind: 'node' | 'device'; name: string; apps: string[]; refused: string[] } | null>(null);
	let retiming = $state<{ kind: 'node' | 'device'; name: string; its?: number; value: string } | null>(null);
	const detail = (e: unknown) => (e instanceof Error ? e.message : String(e));

	onMount(load);

	async function load() {
		try {
			const [h, inv, list] = await Promise.all([
				client.coordinatorRead('activation'),
				client.coordinatorRead('inventory').catch(() => []),
				client.thingRights().catch(() => [])
			]);
			house = (h ?? {}) as HouseState;
			inventory = (inv ?? []) as InventoryEntry[];
			things = list;
			error = '';
		} catch (e) {
			error = m.load_error({ detail: detail(e) });
		}
	}

	// What a node's or a device's Things will refuse once activated: an
	// adopted Thing no app signs (it refuses everything), and functions
	// without a rule (closed to all but the admin).
	function refusedOn(name: string): string[] {
		const ids = new Set(inventory.filter((e) => e.node === name).map((e) => 'urn:' + e.id));
		return things
			.filter((t) => t.adopted && ids.has(t.id))
			.flatMap((t) => {
				const title = t.title || t.id;
				if (!t.app) return [m.activation_no_app({ thing: title })];
				const count = t.functions.filter((k) => !t.rules[k] && !t.defaults[k]).length;
				return count ? [m.activation_unclassified({ thing: title, count })] : [];
			});
	}

	const nodes = $derived(
		Object.entries(coordinator.nodes)
			.sort(([a], [b]) => a.localeCompare(b))
			.map(([name, n]) => ({ name, down: n.status === 'down', generation: n.activation, activatedAt: n.activatedAt, apps: Object.keys(n.apps ?? {}).sort(), refused: refusedOn(name) }))
	);
	const devices = $derived(
		Object.entries(coordinator.devices)
			.sort(([a], [b]) => a.localeCompare(b))
			.map(([name, d]) => ({ name, down: d.status === 'unreachable', guard: d.guard, refused: refusedOn(name) }))
	);

	// A generation is the keyset's issue time in milliseconds.
	const keysOf = (generation: number) => day(generation / 1000);
	// Behind the coordinator's keyset (a restore of auth it missed): refuses the
	// new tokens until activated again (§4.2).
	const stale = (generation: number) => !!house.keyset && generation > 0 && generation < house.keyset.generation;

	function since(g: DeviceGuard): string {
		return g.lastBeat ? ago(g.lastBeat) : m.activation_never_beat();
	}

	// datetime-local works in local time, without seconds.
	function localInput(unix: number): string {
		const d = new Date(unix * 1000);
		const p = (n: number) => String(n).padStart(2, '0');
		return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
	}

	function askRetime(kind: 'node' | 'device', name: string, its?: number) {
		retiming = { kind, name, its, value: localInput(house.authTime ?? Date.now() / 1000) };
	}

	async function activate() {
		const a = activating!;
		activating = null;
		try {
			if (a.kind === 'node') {
				await act('activateNode', { node: a.name });
				status = m.activation_done_node({ node: a.name });
			} else {
				await act('activateDevice', { id: a.name });
				status = m.activation_done_device({ device: a.name });
			}
		} catch (e) {
			error = m.command_failed({ label: a.name, detail: detail(e) });
		}
	}

	async function retime(e: SubmitEvent) {
		e.preventDefault();
		const r = retiming!;
		const time = Math.floor(new Date(r.value).getTime() / 1000);
		retiming = null;
		try {
			await act(r.kind === 'node' ? 'setNodeTime' : 'setDeviceTime', r.kind === 'node' ? { node: r.name, time } : { id: r.name, time });
			status = m.activation_done_time({ name: r.name });
		} catch (err) {
			error = m.command_failed({ label: r.name, detail: detail(err) });
		}
	}
</script>

{#snippet check(ok: boolean, title: string, text: string)}
	<li class="flex items-start gap-2">
		{#if ok}
			<CircleCheckIcon class="mt-0.5 size-5 shrink-0 text-success" aria-hidden="true" />
		{:else}
			<CircleXIcon class="mt-0.5 size-5 shrink-0 text-destructive" aria-hidden="true" />
		{/if}
		<span><b>{title}</b><br /><span class={ok ? 'text-muted-foreground' : 'text-destructive'}>{text}</span></span>
	</li>
{/snippet}

{#snippet refusedList(refused: string[] | null)}
	{#if refused === null}
		<span class="text-muted-foreground">—</span>
	{:else if refused.length}
		<ul class="grid list-disc gap-1 pl-5">
			{#each refused as r (r)}<li>{r}</li>{/each}
		</ul>
	{:else}
		<span class="text-muted-foreground">{m.activation_nothing()}</span>
	{/if}
{/snippet}

{#snippet badge(text: string, tone: 'muted' | 'success' | 'warning')}
	<span
		class={[
			'inline-flex rounded-full px-2.5 py-0.5 whitespace-nowrap',
			tone === 'muted' && 'bg-muted font-semibold',
			tone === 'success' && 'bg-success/15 font-bold text-success',
			tone === 'warning' && 'border border-warning bg-warning/10 font-bold text-warning'
		]}>{text}</span
	>
{/snippet}

<div class="grid gap-4">
	<div class="grid gap-1">
		<h2 class="text-lg font-bold">{m.activation_title()}</h2>
		<p class="text-muted-foreground">{m.activation_intro()} <a href="/journal" class="underline">{m.activation_journal()}</a></p>
	</div>
	<p role="status" class="flex items-center gap-3 rounded-lg bg-success/15 px-4 py-3 font-semibold text-success empty:hidden">
		{#if status}<CircleCheckIcon class="size-6 shrink-0" aria-hidden="true" />{status}{/if}
	</p>
	<div role="alert" class="empty:hidden">{#if error}<p class="font-semibold text-destructive">{error}</p>{/if}</div>

	{#if house.authDown}
		<RestoreAuth lastBackup={house.lastBackup} coordinatorNode={house.coordinatorNode} onerror={(text) => (error = text)} />
	{/if}

	<section aria-labelledby="activation-before" class="grid gap-3 rounded-xl border bg-card px-5 py-4">
		<h3 id="activation-before" class="font-bold">{m.activation_before()}</h3>
		<ul class="grid gap-3 sm:grid-cols-3">
			{@render check(!!house.keyset, m.activation_keyset(), house.keyset ? m.activation_keyset_of({ date: day(house.keyset.issued) }) : m.activation_keyset_none())}
			{@render check(!!house.certExpires, m.activation_tls(), house.certExpires ? m.activation_tls_until({ date: day(house.certExpires) }) : m.activation_tls_none())}
			{@render check(
				!!house.authTime,
				m.activation_time(),
				house.authTime ? m.activation_time_at({ time: dateTime(house.authTime) }) : m.activation_time_none({ detail: house.authError ?? '' })
			)}
		</ul>
	</section>

	<div class="overflow-x-auto rounded-xl border bg-card">
		<Table.Root class="min-w-[760px]">
			<caption class="caption-top px-4 pt-3 text-left text-lg font-bold">{m.activation_nodes()} <span class="font-normal text-muted-foreground">— {m.activation_nodes_hint()}</span></caption>
			<Table.Header>
				<Table.Row>
					<Table.Head>{m.activation_node()}</Table.Head>
					<Table.Head>{m.activation_apps()}</Table.Head>
					<Table.Head>{m.activation_state()}</Table.Head>
					<Table.Head>{m.activation_refused()}</Table.Head>
					<Table.Head><span class="sr-only">{m.coordinator_actions()}</span></Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each nodes as n (n.name)}
					<Table.Row>
						<Table.Head scope="row" class="align-top font-bold">{n.name}</Table.Head>
						<Table.Cell class="align-top whitespace-normal">{n.apps.join(', ')}</Table.Cell>
						<Table.Cell class="align-top whitespace-normal">
							{#if n.down}
								{@render badge(m.activation_down(), 'muted')}
							{:else if n.generation == null}
								<p>{m.activation_old_agent()}</p>
							{:else if stale(n.generation)}
								{@render badge(m.activation_stale({ date: keysOf(n.generation) }), 'warning')}
							{:else if n.generation > 0}
								{@render badge(m.activation_on({ date: keysOf(n.generation) }), 'success')}
								{#if n.activatedAt}<p class="mt-1 text-sm text-muted-foreground">{m.activation_last({ when: dateTime(n.activatedAt) })}</p>{/if}
							{:else}
								{@render badge(m.activation_off(), 'muted')}
							{/if}
						</Table.Cell>
						<Table.Cell class="align-top whitespace-normal">{@render refusedList(n.generation === 0 && !n.down ? n.refused : null)}</Table.Cell>
						<Table.Cell class="text-right align-top">
							{#if !n.down && (n.generation === 0 || (n.generation != null && stale(n.generation)))}
								<Button onclick={() => (activating = { kind: 'node', name: n.name, apps: n.apps, refused: n.refused })}
									>{n.generation ? m.activation_reactivate() : m.activation_activate()}<span class="sr-only"> {n.name}</span></Button
								>
							{:else if !n.down && n.generation}
								<!-- Activated again to take a changed authChannel or coordinator URL: the same keyset, its apps restart;
								     what it refuses applies already, so it is not listed again. -->
								<div class="flex flex-wrap justify-end gap-2">
									<Button variant="outline" onclick={() => (activating = { kind: 'node', name: n.name, apps: n.apps, refused: [] })}
										>{m.activation_reactivate()}<span class="sr-only"> {n.name}</span></Button
									>
									<Button variant="outline" onclick={() => askRetime('node', n.name)}>{m.activation_retime()}<span class="sr-only"> {n.name}</span></Button>
								</div>
							{/if}
						</Table.Cell>
					</Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
	</div>

	<div class="overflow-x-auto rounded-xl border bg-card">
		<Table.Root class="min-w-[760px]">
			<caption class="caption-top px-4 pt-3 text-left text-lg font-bold">{m.activation_devices()} <span class="font-normal text-muted-foreground">— {m.activation_devices_hint()}</span></caption>
			<Table.Header>
				<Table.Row>
					<Table.Head>{m.activation_device()}</Table.Head>
					<Table.Head>{m.activation_state()}</Table.Head>
					<Table.Head>{m.activation_refused()}</Table.Head>
					<Table.Head><span class="sr-only">{m.coordinator_actions()}</span></Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each devices as d (d.name)}
					{@const g = d.guard}
					<Table.Row>
						<Table.Head scope="row" class="align-top font-mono font-bold">{d.name}</Table.Head>
						<Table.Cell class="align-top whitespace-normal">
							{#if d.down}
								{@render badge(m.activation_down(), 'muted')}
							{:else if g === undefined}
								<p>{m.activation_old_firmware()}</p>
							{:else if g === null}
								{@render badge(m.activation_off(), 'muted')}
							{:else if stale(g.generation)}
								{@render badge(m.activation_stale({ date: keysOf(g.generation) }), 'warning')}
							{:else if g.mode === 'normal'}
								{@render badge(m.activation_on({ date: keysOf(g.generation) }), 'success')}
							{:else}
								{@render badge(g.mode === 'minimal' ? m.activation_minimal() : m.activation_offline(), 'warning')}
								<p class="mt-1.5 text-sm">
									{g.mode === 'minimal'
										? m.activation_minimal_text({ since: since(g), when: ago((g.lastBeat || g.time) + ISOLATED_MAX) })
										: m.activation_offline_text({ since: since(g) })}
								</p>
							{/if}
						</Table.Cell>
						<Table.Cell class="align-top whitespace-normal">{@render refusedList(g === null && !d.down ? d.refused : null)}</Table.Cell>
						<Table.Cell class="text-right align-top">
							{#if !d.down && (g === null || (g && stale(g.generation)))}
								<Button onclick={() => (activating = { kind: 'device', name: d.name, apps: [], refused: d.refused })}
									>{g ? m.activation_reactivate() : m.activation_activate()}<span class="sr-only"> {d.name}</span></Button
								>
							{:else if !d.down && g}
								<Button variant={g.mode === 'normal' ? 'outline' : 'default'} onclick={() => askRetime('device', d.name, g.time || undefined)}
									>{m.activation_retime()}<span class="sr-only"> {d.name}</span></Button
								>
							{/if}
						</Table.Cell>
					</Table.Row>
				{:else}
					<Table.Row><Table.Cell colspan={4} class="text-muted-foreground">{m.thing_none()}</Table.Cell></Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
	</div>
</div>

<AlertDialog.Root open={activating !== null} onOpenChange={(o) => !o && (activating = null)}>
	<AlertDialog.Content>
		{#if activating}
			<AlertDialog.Header>
				<AlertDialog.Title>{activating.kind === 'node' ? m.activation_ask_node({ node: activating.name }) : m.activation_ask_device({ device: activating.name })}</AlertDialog.Title>
				<AlertDialog.Description>{activating.kind === 'node' ? m.activation_ask_text() : m.activation_ask_text_device()}</AlertDialog.Description>
			</AlertDialog.Header>
			<dl class="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-5 gap-y-2">
				{#if activating.apps.length}
					<dt class="text-muted-foreground">{m.activation_apps()}</dt>
					<dd>{activating.apps.join(', ')}</dd>
				{/if}
				{#if house.keyset}
					<dt class="text-muted-foreground">{m.activation_keys_row()}</dt>
					<dd>{m.activation_keyset_of({ date: day(house.keyset.issued) })}</dd>
				{/if}
			</dl>
			{#if activating.refused.length}
				<section aria-labelledby="activation-refused" class="grid gap-1.5 rounded-lg border-2 border-warning bg-warning/10 px-4 py-3">
					<h3 id="activation-refused" class="flex items-center gap-2 font-bold text-warning">
						<TriangleAlertIcon class="size-5 shrink-0" aria-hidden="true" />{m.activation_refused()}
					</h3>
					{@render refusedList(activating.refused)}
				</section>
			{/if}
			<p class="rounded-lg bg-muted px-4 py-3">{m.activation_no_return()}</p>
			<AlertDialog.Footer>
				<AlertDialog.Cancel>{m.edit_cancel()}</AlertDialog.Cancel>
				<AlertDialog.Action onclick={activate}>{m.activation_ask_validate()}</AlertDialog.Action>
			</AlertDialog.Footer>
		{/if}
	</AlertDialog.Content>
</AlertDialog.Root>

<Dialog.Root open={retiming !== null} onOpenChange={(o) => !o && (retiming = null)}>
	<Dialog.Content>
		{#if retiming}
			<form onsubmit={retime} class="grid gap-4">
				<Dialog.Header>
					<Dialog.Title>{m.activation_retime_title({ name: retiming.name })}</Dialog.Title>
					<Dialog.Description>{m.activation_retime_text()}</Dialog.Description>
				</Dialog.Header>
				<dl class="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-5 gap-y-2">
					{#if retiming.its}
						<dt class="text-muted-foreground">{m.activation_its_time()}</dt>
						<dd>{dateTime(retiming.its)}</dd>
					{/if}
					{#if house.authTime}
						<dt class="text-muted-foreground">{m.activation_auth_time()}</dt>
						<dd>{dateTime(house.authTime)}</dd>
					{/if}
				</dl>
				<Field.Field>
					<Field.Label for="activation-time">{m.activation_time_to_send()}</Field.Label>
					<Input id="activation-time" type="datetime-local" required bind:value={retiming.value} class="max-w-72" aria-describedby="activation-time-hint" />
					<Field.Description id="activation-time-hint">{m.activation_time_proposed()}</Field.Description>
				</Field.Field>
				<Dialog.Footer>
					<Button type="button" variant="outline" onclick={() => (retiming = null)}>{m.edit_cancel()}</Button>
					<Button type="submit">{m.activation_ask_validate()}</Button>
				</Dialog.Footer>
			</form>
		{/if}
	</Dialog.Content>
</Dialog.Root>
