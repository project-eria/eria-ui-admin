<script lang="ts">
	// Terminals (admin session, design « Écrans terminaux »), kept by auth
	// (AUTH-DESIGN §1.2, §2.5): adding one shows the code to type on it (10
	// min) in EnrollDialog, which follows it until typed; an enrolled terminal
	// waits in « À confirmer » at the top, with when and what typed the code.
	// The fleet below says how each is doing; revoking them all takes the
	// YubiKey. Each has a kind (fixed screen, personal phone, computer), a room
	// for a fixed screen, a level floor, "this room only", an owner for a
	// phone, and its screen size and start page, edited in a Sheet.
	import { onMount } from 'svelte';
	import EllipsisIcon from '@lucide/svelte/icons/ellipsis';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import * as Table from '#lib/components/ui/table/index.js';
	import * as Sheet from '#lib/components/ui/sheet/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
	import EnrollDialog from './EnrollDialog.svelte';
	import YubikeyPrompt from '#lib/YubikeyPrompt.svelte';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import { client, type Enrollment, type Profile, type Terminal, type TerminalRecord } from '#lib/client/eria.ts';
	import { ago } from '#lib/time.ts';
	import { app } from '#lib/state.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';

	const screens = ['watch', 'phone', 'tablet', 'wall-tablet', 'desktop', 'tv'];
	const kinds = ['fixed', 'phone', 'computer'] as const;
	const screenName = (t: string) => (m as unknown as Record<string, () => string>)[`type_${t.replace('-', '_')}`]?.() ?? t;
	const kindName = (k: string) => (m as unknown as Record<string, () => string>)[`terminal_kind_${k}`]?.() ?? k;
	const statusName = (s: string) => (m as unknown as Record<string, () => string>)[`terminal_status_${s}`]?.() ?? s;

	type Row = TerminalRecord & { screen?: Terminal };
	let terminals = $state<Row[]>([]);
	let profiles = $state<Profile[]>([]);
	let status = $state('');
	let error = $state('');
	// The code just made for a terminal, followed until typed (EnrollDialog).
	let code = $state<Enrollment | null>(null);
	const enrolling = $derived(code ? terminals.find((t) => t.id === code!.terminal) : undefined);
	let refusing = $state(false); // deleting a pending terminal: « Refuser »
	let revoking = $state(false);
	let revokeBusy = $state(false);
	// Sheet: the terminal edited (id "" = a new one) and its draft.
	let editing = $state<Row | null>(null);
	let draft = $state({ name: '', type: 'fixed' as TerminalRecord['type'], zone: '', floor: 1, roomOnly: false, owner: 0, screen: '', home: '' });
	const houseHome = $derived(app.pages.find((p) => p.id === app.homePage));
	let deleting = $state<Row | null>(null);

	const order = { pending: 0, new: 1, blocked: 2, active: 3 };
	const sorted = $derived([...terminals].sort((a, b) => order[a.status] - order[b.status] || a.name.localeCompare(b.name)));
	const pending = $derived(sorted.filter((t) => t.status === 'pending'));
	const fleet = $derived(sorted.filter((t) => t.status !== 'pending'));
	const time = (unix: number) => new Date(unix * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
	const summary = (t: TerminalRecord) => [kindName(t.type), t.zone, m.level_n({ level: t.floor })].filter(Boolean).join(' · ');
	// An active terminal renews its token every few hours: 3 days of silence is news.
	const STALE = 3 * 86400;
	const staleDays = (t: TerminalRecord) => (t.status === 'active' && t.lastSeen && Date.now() / 1000 - t.lastSeen > STALE ? Math.floor((Date.now() / 1000 - t.lastSeen) / 86400) : 0);
	const detail = (e: unknown) => (e instanceof Error ? e.message : String(e));

	// Polled: a terminal enrolls or reports its screen while this list is open.
	// ponytail: 3 s poll, a push from auth if it ever weighs.
	onMount(() => {
		load();
		const timer = setInterval(load, 3000);
		return () => clearInterval(timer);
	});

	async function load() {
		try {
			const [records, screensOf, people] = await Promise.all([client.terminalRecords(), client.screens(), client.profiles()]);
			terminals = records.map((t) => ({ ...t, screen: screensOf.find((s) => s.id === t.id) }));
			profiles = people.filter((p) => (p.level ?? 9) > 0);
			error = '';
		} catch (e) {
			error = m.load_error({ detail: detail(e) });
		}
	}

	function open(t?: Row) {
		editing = t ?? ({ id: '', name: '', type: 'fixed', floor: 1, roomOnly: false, status: 'new' } as Row);
		draft = {
			name: editing.name,
			type: editing.type,
			zone: editing.zone ?? '',
			floor: editing.floor,
			roomOnly: editing.roomOnly,
			owner: editing.owner ?? 0,
			screen: editing.screen?.type ?? '',
			home: editing.screen?.homePage ?? ''
		};
	}

	async function save(e: SubmitEvent) {
		e.preventDefault();
		if (!editing) return;
		const fixed = draft.type === 'fixed';
		const settings = {
			name: draft.name.trim(),
			zone: fixed ? draft.zone.trim() : '',
			floor: draft.floor,
			roomOnly: fixed && draft.roomOnly,
			owner: draft.type === 'phone' ? draft.owner : 0
		};
		try {
			if (!editing.id) {
				code = await client.createTerminal({ ...settings, type: draft.type });
			} else {
				await client.updateTerminal(editing.id, settings);
				if (editing.status === 'active') await client.setScreen(editing.id, draft.screen, draft.home);
				status = m.terminal_saved({ name: settings.name });
			}
			editing = null;
			await load();
		} catch (err) {
			error = m.edit_failed({ detail: detail(err) });
		}
	}

	async function act(t: Row, op: 'confirm' | 'block' | 'unblock' | 'reset-counter') {
		try {
			await client.terminalOp(t.id, op);
			status = m.terminal_done({ name: t.name });
			await load();
		} catch (err) {
			error = m.edit_failed({ detail: detail(err) });
		}
	}

	async function newCode(t: Row) {
		try {
			code = await client.newEnrollment(t.id);
		} catch (err) {
			error = m.edit_failed({ detail: detail(err) });
		}
	}

	async function confirmEnrolled(t: Row) {
		code = null;
		await act(t, 'confirm');
	}

	function refuse(t: Row) {
		code = null;
		refusing = true;
		deleting = t;
	}

	async function revokeAll(pin: string) {
		const { revoked } = await client.revokeAll(pin);
		revoking = false;
		status = m.revoke_all_done({ count: revoked });
		await load();
	}

	async function remove() {
		const t = deleting!;
		deleting = null;
		refusing = false;
		try {
			await client.deleteTerminal(t.id);
			status = m.terminal_done({ name: t.name });
			await load();
		} catch (err) {
			error = m.edit_failed({ detail: detail(err) });
		}
	}
</script>

<div class="flex flex-wrap items-end gap-2">
	<div class="mr-auto grid gap-1">
		<h1 class="text-2xl font-bold">{m.nav_terminals()}</h1>
		<p class="text-muted-foreground">{m.terminals_intro()}</p>
	</div>
	<Button onclick={() => open()}><PlusIcon />{m.terminal_add()}</Button>
</div>
<p role="status" class="flex items-center gap-3 rounded-lg bg-success/15 px-4 py-3 font-semibold text-success empty:hidden">
	{#if status}<CircleCheckIcon class="size-6 shrink-0" aria-hidden="true" />{status}{/if}
</p>
<div role="alert" class="empty:hidden">{#if error}<p class="font-semibold text-destructive">{error}</p>{/if}</div>

{#if pending.length}
	<section aria-labelledby="pending" class="grid gap-3">
		<h2 id="pending" class="text-lg font-bold">{m.terminals_pending({ count: pending.length })}</h2>
		{#each pending as t (t.id)}
			<div class="flex flex-wrap items-center gap-4 rounded-xl border-2 border-warning bg-card px-5 py-4">
				<div class="grid flex-[1_1_22rem] gap-1">
					<p class="text-lg font-bold">{t.name}</p>
					<p class="text-muted-foreground">
						{m.terminal_typed({ kind: kindName(t.type) + (t.zone ? ` · ${t.zone}` : ''), time: time(t.enrolled ?? 0), when: ago(t.enrolled ?? 0) })}{t.device ? ` · ${t.device}` : ''}
					</p>
					<p>{m.terminal_confirm_only()}</p>
				</div>
				<div class="flex gap-2">
					<Button variant="outline" class="border-destructive text-destructive" onclick={() => refuse(t)}>{m.terminal_refuse()}</Button>
					<Button onclick={() => act(t, 'confirm')}>{m.terminal_confirm()}</Button>
				</div>
			</div>
		{/each}
	</section>
{/if}

<section aria-labelledby="fleet" class="grid gap-3">
	<h2 id="fleet" class="text-lg font-bold">{m.terminals_park({ count: fleet.length })}</h2>
	<div class="overflow-hidden rounded-xl border bg-card">
		<Table.Root>
			<Table.Header>
				<Table.Row>
					<Table.Head>{m.terminal_col()}</Table.Head>
					<Table.Head>{m.terminal_kind()}</Table.Head>
					<Table.Head>{m.terminal_zone()}</Table.Head>
					<Table.Head>{m.terminal_state()}</Table.Head>
					<Table.Head><span class="sr-only">{m.master_actions()}</span></Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each fleet as t (t.id)}
					{@const stale = staleDays(t)}
					<Table.Row>
						<Table.Head scope="row">
							<Button variant="link" class="h-auto min-h-(--control-h) p-0 text-base font-semibold underline" onclick={() => open(t)}>{t.name}</Button>
							{#if t.id === app.terminal?.id}<span class="font-normal text-muted-foreground"> {m.terminal_this()}</span>{/if}
						</Table.Head>
						<Table.Cell>{kindName(t.type)}</Table.Cell>
						<Table.Cell>{t.zone || '—'}</Table.Cell>
						<Table.Cell>
							{#if t.status === 'blocked'}
								<span class="inline-flex items-center gap-2 rounded-full bg-destructive/10 px-2.5 py-1 font-semibold text-destructive">{statusName('blocked')}</span>
							{:else if stale}
								<span class="inline-flex items-center gap-2 rounded-full bg-warning/10 px-2.5 py-1 font-semibold text-warning">
									<TriangleAlertIcon class="size-4" aria-hidden="true" />{m.terminal_stale({ days: stale })}
								</span>
							{:else if t.status === 'active'}
								<span class="inline-flex items-center gap-2 font-semibold text-success"><span class="size-2.5 rounded-full bg-success" aria-hidden="true"></span>{statusName('active')}</span>
								{#if t.lastSeen}<span class="text-muted-foreground"> · {m.terminal_seen({ when: ago(t.lastSeen) })}</span>{/if}
							{:else}
								<span class="text-muted-foreground">{m.terminal_no_code()}</span>
							{/if}
						</Table.Cell>
						<Table.Cell class="text-right">
							<DropdownMenu.Root>
								<DropdownMenu.Trigger>
									{#snippet child({ props })}
										<Button {...props} variant="ghost" size="icon" aria-label={m.terminal_actions({ name: t.name })}><EllipsisIcon /></Button>
									{/snippet}
								</DropdownMenu.Trigger>
								<DropdownMenu.Content align="end">
									<DropdownMenu.Group>
										<DropdownMenu.Item onSelect={() => open(t)}>{m.terminal_edit()}</DropdownMenu.Item>
										<DropdownMenu.Item onSelect={() => newCode(t)}>{m.terminal_new_code()}</DropdownMenu.Item>
										{#if t.status === 'active'}
											<DropdownMenu.Item onSelect={() => act(t, 'reset-counter')}>{m.terminal_reset_counter()}</DropdownMenu.Item>
											<DropdownMenu.Item onSelect={() => act(t, 'block')}>{m.terminal_block()}</DropdownMenu.Item>
										{:else if t.status === 'blocked'}
											<DropdownMenu.Item onSelect={() => act(t, 'unblock')}>{m.terminal_unblock()}</DropdownMenu.Item>
										{/if}
										<DropdownMenu.Item variant="destructive" onSelect={() => (deleting = t)}>{m.terminal_delete()}</DropdownMenu.Item>
									</DropdownMenu.Group>
								</DropdownMenu.Content>
							</DropdownMenu.Root>
						</Table.Cell>
					</Table.Row>
				{:else}
					<Table.Row><Table.Cell colspan={5} class="text-muted-foreground">{m.thing_none()}</Table.Cell></Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
	</div>
</section>

<section aria-labelledby="revoke" class="flex flex-wrap items-center gap-4 rounded-xl border border-destructive bg-card px-5 py-4">
	<div class="grid flex-[1_1_22rem] gap-1">
		<h2 id="revoke" class="text-lg font-bold">{m.revoke_all_heading()}</h2>
		<p class="text-muted-foreground">{m.revoke_all_text()}</p>
	</div>
	<Button variant="outline" class="border-destructive text-destructive" onclick={() => (revoking = true)}>{m.revoke_all_button()}</Button>
</section>

<EnrollDialog
	enrollment={code}
	record={enrolling}
	summary={enrolling ? summary(enrolling) : ''}
	onnewcode={() => enrolling && newCode(enrolling)}
	onconfirm={() => enrolling && confirmEnrolled(enrolling)}
	onrefuse={() => enrolling && refuse(enrolling)}
	onclose={() => (code = null)}
/>

<Dialog.Root open={revoking} onOpenChange={(o) => !o && !revokeBusy && (revoking = false)}>
	<Dialog.Content class="gap-5 sm:max-w-lg" showCloseButton={false}>
		<Dialog.Header>
			<Dialog.Title class="text-xl">{m.revoke_all_heading()}</Dialog.Title>
			<Dialog.Description>{m.revoke_all_text()}</Dialog.Description>
		</Dialog.Header>
		<YubikeyPrompt sign={revokeAll} back={{ label: m.edit_cancel(), run: () => (revoking = false) }} bind:busy={revokeBusy} />
	</Dialog.Content>
</Dialog.Root>

<Sheet.Root open={editing !== null} onOpenChange={(o) => !o && (editing = null)}>
	<Sheet.Content side="right">
		{#if editing}
			<form onsubmit={save} class="flex h-full flex-col gap-4 overflow-y-auto">
				<Sheet.Header>
					<Sheet.Title>{editing.id ? editing.name : m.terminal_add()}</Sheet.Title>
					{#if editing.id}<Sheet.Description>{statusName(editing.status)}</Sheet.Description>{/if}
				</Sheet.Header>
				<Field.Group class="px-4">
					<Field.Field>
						<Field.Label for="t-name">{m.terminal_name()}</Field.Label>
						<Input id="t-name" bind:value={draft.name} required autocomplete="off" />
					</Field.Field>
					<Field.Field>
						<Field.Label for="t-kind">{m.terminal_kind()}</Field.Label>
						<NativeSelect.Root id="t-kind" bind:value={draft.type} class="w-full" disabled={!!editing.id}>
							{#each kinds as k (k)}<NativeSelect.Option value={k}>{kindName(k)}</NativeSelect.Option>{/each}
						</NativeSelect.Root>
					</Field.Field>
					{#if draft.type === 'fixed'}
						<Field.Field>
							<Field.Label for="t-zone">{m.terminal_zone()}</Field.Label>
							<Input id="t-zone" bind:value={draft.zone} autocomplete="off" aria-describedby="t-zone-help" />
							<Field.Description id="t-zone-help">{m.terminal_zone_help()}</Field.Description>
						</Field.Field>
						<Field.Field orientation="horizontal">
							<Switch id="t-room" bind:checked={draft.roomOnly} />
							<Field.Label for="t-room">{m.terminal_room_only()}</Field.Label>
						</Field.Field>
					{/if}
					{#if draft.type === 'phone'}
						<Field.Field>
							<Field.Label for="t-owner">{m.terminal_owner()}</Field.Label>
							<NativeSelect.Root id="t-owner" value={String(draft.owner)} onchange={(e) => (draft.owner = Number(e.currentTarget.value))} class="w-full">
								<NativeSelect.Option value="0">{m.terminal_no_owner()}</NativeSelect.Option>
								{#each profiles as p (p.id)}<NativeSelect.Option value={String(p.id)}>{p.name}</NativeSelect.Option>{/each}
							</NativeSelect.Root>
						</Field.Field>
					{/if}
					<Field.Field>
						<Field.Label for="t-floor">{m.terminal_floor()}</Field.Label>
						<NativeSelect.Root id="t-floor" value={String(draft.floor)} onchange={(e) => (draft.floor = Number(e.currentTarget.value))} class="w-full" aria-describedby="t-floor-help">
							{#each [1, 2, 3, 4, 5, 6, 7, 8, 9] as f (f)}<NativeSelect.Option value={String(f)}>{m.level_n({ level: f })}</NativeSelect.Option>{/each}
						</NativeSelect.Root>
						<Field.Description id="t-floor-help">{m.terminal_floor_help()}</Field.Description>
					</Field.Field>
					{#if editing.status === 'active'}
						<Field.Field>
							<Field.Label for="t-screen">{m.terminal_type()}</Field.Label>
							<NativeSelect.Root id="t-screen" bind:value={draft.screen} class="w-full" aria-describedby="t-screen-help">
								<NativeSelect.Option value=""
									>{m.terminal_type_auto({ type: editing.screen?.detectedType ? screenName(editing.screen.detectedType) : '?' })}</NativeSelect.Option
								>
								{#each screens as ty (ty)}<NativeSelect.Option value={ty}>{screenName(ty)}</NativeSelect.Option>{/each}
							</NativeSelect.Root>
							<Field.Description id="t-screen-help">{m.terminal_type_help()}</Field.Description>
						</Field.Field>
						<Field.Field>
							<Field.Label for="t-home">{m.home_page()}</Field.Label>
							<NativeSelect.Root id="t-home" bind:value={draft.home} class="w-full" aria-describedby="t-home-help">
								<NativeSelect.Option value="">{m.home_page_house({ title: houseHome?.title ?? m.home_page_first() })}</NativeSelect.Option>
								{#each app.pages as p (p.id)}<NativeSelect.Option value={p.id}>{p.title}</NativeSelect.Option>{/each}
							</NativeSelect.Root>
							<Field.Description id="t-home-help">{m.home_page_help()}</Field.Description>
						</Field.Field>
					{/if}
				</Field.Group>
				<Sheet.Footer class="mt-auto flex-row justify-end">
					<Button type="button" variant="outline" onclick={() => (editing = null)}>{m.edit_cancel()}</Button>
					<Button type="submit">{m.edit_save()}</Button>
				</Sheet.Footer>
			</form>
		{/if}
	</Sheet.Content>
</Sheet.Root>

<AlertDialog.Root open={deleting !== null} onOpenChange={(o) => !o && ((deleting = null), (refusing = false))}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{refusing ? m.terminal_refuse() : m.terminal_delete()}</AlertDialog.Title>
			<AlertDialog.Description>{(refusing ? m.terminal_refuse_confirm : m.terminal_confirm_delete)({ name: deleting?.name ?? '' })}</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{m.edit_cancel()}</AlertDialog.Cancel>
			<AlertDialog.Action variant="destructive" onclick={remove}>{refusing ? m.terminal_refuse() : m.terminal_delete()}</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
