<script lang="ts">
	// Terminals (admin session, design screen 2), kept by auth (AUTH-DESIGN
	// §1.2, §2.5): adding one gives the code to type on it (10 min); an
	// enrolled terminal waits for the admin's confirmation. Each has a kind
	// (fixed screen, personal phone, computer), a room for a fixed screen, a
	// level floor, "this room only", an owner for a phone, and its screen size
	// and start page. Details in a Sheet over the table.
	// ponytail: functional screen, to be designed again (lot 1g).
	import { onMount } from 'svelte';
	import EllipsisIcon from '@lucide/svelte/icons/ellipsis';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import * as Table from '#lib/components/ui/table/index.js';
	import * as Sheet from '#lib/components/ui/sheet/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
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
	// The code just made for a terminal, shown until dismissed.
	let code = $state<(Enrollment & { name: string }) | null>(null);
	// Sheet: the terminal edited (id "" = a new one) and its draft.
	let editing = $state<Row | null>(null);
	let draft = $state({ name: '', type: 'fixed' as TerminalRecord['type'], zone: '', floor: 1, roomOnly: false, owner: 0, screen: '', home: '' });
	const houseHome = $derived(app.pages.find((p) => p.id === app.homePage));
	let deleting = $state<Row | null>(null);

	const order = { pending: 0, new: 1, blocked: 2, active: 3 };
	const sorted = $derived([...terminals].sort((a, b) => order[a.status] - order[b.status] || a.name.localeCompare(b.name)));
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
				const enrollment = await client.createTerminal({ ...settings, type: draft.type });
				code = { ...enrollment, name: settings.name };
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
			code = { ...(await client.newEnrollment(t.id)), name: t.name };
		} catch (err) {
			error = m.edit_failed({ detail: detail(err) });
		}
	}

	async function remove() {
		const t = deleting!;
		deleting = null;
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
<p class="sr-only" role="status">{status}</p>
<div role="alert" class="grid gap-2">
	{#if error}<p class="font-semibold text-destructive">{error}</p>{/if}
	{#if code}
		<Alert.Root>
			<Alert.Title>{code.name}</Alert.Title>
			<Alert.Description>
				{m.terminal_code_show({ code: '' })}<span class="font-mono text-lg font-bold tracking-widest">{code.code}</span>
			</Alert.Description>
			<Alert.Action><Button size="sm" variant="outline" onclick={() => (code = null)}>{m.dismiss()}</Button></Alert.Action>
		</Alert.Root>
	{/if}
</div>

<div class="overflow-hidden rounded-lg border bg-card">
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
			{#each sorted as t (t.id)}
				<Table.Row>
					<Table.Head scope="row">
						<Button variant="link" class="h-auto min-h-(--control-h) p-0 text-base font-semibold underline" onclick={() => open(t)}>{t.name}</Button>
					</Table.Head>
					<Table.Cell>{kindName(t.type)}</Table.Cell>
					<Table.Cell>{t.zone || '—'}</Table.Cell>
					<Table.Cell>
						<Badge variant="outline" class="gap-1.5">
							<span
								class={['size-2 rounded-full', t.status === 'active' ? 'bg-success' : t.status === 'blocked' ? 'bg-destructive' : 'bg-warning']}
								aria-hidden="true"
							></span>
							{statusName(t.status)}{t.status === 'active' && t.lastSeen ? ` · ${m.terminal_seen({ when: ago(t.lastSeen) })}` : ''}
						</Badge>
					</Table.Cell>
					<Table.Cell class="text-right">
						{#if t.status === 'pending'}<Button size="sm" onclick={() => act(t, 'confirm')}>{m.terminal_confirm()}</Button>{/if}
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

<AlertDialog.Root open={deleting !== null} onOpenChange={(o) => !o && (deleting = null)}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{m.terminal_delete()}</AlertDialog.Title>
			<AlertDialog.Description>{m.terminal_confirm_delete({ name: deleting?.name ?? '' })}</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{m.edit_cancel()}</AlertDialog.Cancel>
			<AlertDialog.Action variant="destructive" onclick={remove}>{m.terminal_delete()}</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
