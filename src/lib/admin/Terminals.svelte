<script lang="ts">
	// Terminals (admin, design screen 2, PLAN §5.000): the screens of the
	// house, to identify by their code, name, type, or forget. Unnamed ones
	// first. Details in a Sheet over the table.
	import { onMount } from 'svelte';
	import EllipsisIcon from '@lucide/svelte/icons/ellipsis';
	import * as Table from '#lib/components/ui/table/index.js';
	import * as Sheet from '#lib/components/ui/sheet/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { client, type Terminal } from '#lib/client/eria.ts';
	import { ago } from '#lib/time.ts';
	import { app } from '#lib/state.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';

	const types = ['watch', 'phone', 'tablet', 'wall-tablet', 'desktop', 'tv'];
	const typeName = (t: string) => (m as unknown as Record<string, () => string>)[`type_${t.replace('-', '_')}`]?.() ?? t;

	let terminals = $state<Terminal[]>([]);
	let status = $state('');
	let error = $state('');
	// Sheet: the terminal edited, and its draft.
	let editing = $state<Terminal | null>(null);
	let name = $state('');
	let type = $state('');
	let home = $state('');
	const houseHome = $derived(app.pages.find((p) => p.id === app.homePage));
	let forgetting = $state<Terminal | null>(null);

	const sorted = $derived([...terminals].sort((a, b) => Number(!!a.name) - Number(!!b.name) || b.lastSeen - a.lastSeen));

	onMount(load);

	async function load() {
		try {
			terminals = await client.terminals();
		} catch (e) {
			error = m.load_error({ detail: e instanceof Error ? e.message : String(e) });
		}
	}

	function open(t: Terminal) {
		editing = t;
		name = t.name;
		type = t.type;
		home = t.homePage ?? '';
	}

	async function save(e: SubmitEvent) {
		e.preventDefault();
		if (!editing) return;
		try {
			const saved = await client.configureTerminal({ id: editing.id, name, type, homePage: home });
			terminals = terminals.map((t) => (t.id === saved.id ? { ...saved, online: t.online } : t));
			status = m.terminal_saved({ name: saved.name || saved.code });
			editing = null;
		} catch (err) {
			error = m.edit_failed({ detail: err instanceof Error ? err.message : String(err) });
		}
	}

	async function forget() {
		const t = forgetting!;
		forgetting = null;
		try {
			await client.forgetTerminal(t.id);
			terminals = terminals.filter((x) => x.id !== t.id);
			status = m.terminal_forgotten({ name: t.name || t.code });
		} catch (err) {
			error = m.edit_failed({ detail: err instanceof Error ? err.message : String(err) });
		}
	}
</script>

<div class="flex flex-wrap items-end gap-2">
	<div class="mr-auto grid gap-1">
		<h1 class="text-2xl font-bold">{m.nav_terminals()}</h1>
		<p class="text-muted-foreground">{m.terminals_intro()}</p>
	</div>
</div>
<p class="sr-only" role="status">{status}</p>
<div role="alert">{#if error}<p class="font-semibold text-destructive">{error}</p>{/if}</div>

<div class="overflow-hidden rounded-lg border bg-card">
	<Table.Root>
		<Table.Header>
			<Table.Row>
				<Table.Head>{m.terminal_col()}</Table.Head>
				<Table.Head>{m.terminal_code_col()}</Table.Head>
				<Table.Head>{m.terminal_type()}</Table.Head>
				<Table.Head>{m.terminal_state()}</Table.Head>
				<Table.Head><span class="sr-only">{m.master_actions()}</span></Table.Head>
			</Table.Row>
		</Table.Header>
		<Table.Body>
			{#each sorted as t (t.id)}
				<Table.Row>
					<Table.Head scope="row">
						<Button variant="link" class="h-auto min-h-(--control-h) p-0 text-base font-semibold underline" onclick={() => open(t)}>
							{t.name || m.terminal_unnamed()}
						</Button>
					</Table.Head>
					<Table.Cell class="font-mono">{t.code}</Table.Cell>
					<Table.Cell>{t.type ? typeName(t.type) : m.terminal_type_detected({ type: t.detectedType ? typeName(t.detectedType) : '?' })}</Table.Cell>
					<Table.Cell>
						<Badge variant="outline" class="gap-1.5">
							<span class={['size-2 rounded-full', t.online ? 'bg-success' : !t.name ? 'bg-warning' : 'bg-muted-foreground']} aria-hidden="true"
							></span>
							{t.online ? m.thing_online() : !t.name ? m.terminal_to_name() : m.terminal_seen({ when: ago(t.lastSeen) })}
						</Badge>
					</Table.Cell>
					<Table.Cell class="text-right">
						<DropdownMenu.Root>
							<DropdownMenu.Trigger>
								{#snippet child({ props })}
									<Button {...props} variant="ghost" size="icon" aria-label={m.terminal_actions({ name: t.name || t.code })}><EllipsisIcon /></Button>
								{/snippet}
							</DropdownMenu.Trigger>
							<DropdownMenu.Content align="end">
								<DropdownMenu.Group>
									<DropdownMenu.Item onSelect={() => open(t)}>{m.terminal_edit()}</DropdownMenu.Item>
									<DropdownMenu.Item variant="destructive" onSelect={() => (forgetting = t)}>{m.terminal_forget()}</DropdownMenu.Item>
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
			<form onsubmit={save} class="flex h-full flex-col gap-4">
				<Sheet.Header>
					<Sheet.Title>{editing.name || m.terminal_unnamed()}</Sheet.Title>
					<Sheet.Description class="font-mono">{editing.code} · {editing.online ? m.thing_online() : m.terminal_seen({ when: ago(editing.lastSeen) })}</Sheet.Description>
				</Sheet.Header>
				<Field.Group class="px-4">
					<Field.Field>
						<Field.Label for="t-name">{m.terminal_name()}</Field.Label>
						<Input id="t-name" bind:value={name} autocomplete="off" />
					</Field.Field>
					<Field.Field>
						<Field.Label for="t-type">{m.terminal_type()}</Field.Label>
						<NativeSelect.Root id="t-type" bind:value={type} class="w-full" aria-describedby="t-type-help">
							<NativeSelect.Option value="">{m.terminal_type_auto({ type: editing.detectedType ? typeName(editing.detectedType) : '?' })}</NativeSelect.Option>
							{#each types as ty (ty)}<NativeSelect.Option value={ty}>{typeName(ty)}</NativeSelect.Option>{/each}
						</NativeSelect.Root>
						<Field.Description id="t-type-help">{m.terminal_type_help()}</Field.Description>
					</Field.Field>
					<Field.Field>
						<Field.Label for="t-home">{m.home_page()}</Field.Label>
						<NativeSelect.Root id="t-home" bind:value={home} class="w-full" aria-describedby="t-home-help">
							<NativeSelect.Option value="">{m.home_page_house({ title: houseHome?.title ?? m.home_page_first() })}</NativeSelect.Option>
							{#each app.pages as p (p.id)}<NativeSelect.Option value={p.id}>{p.title}</NativeSelect.Option>{/each}
						</NativeSelect.Root>
						<Field.Description id="t-home-help">{m.home_page_help()}</Field.Description>
					</Field.Field>
				</Field.Group>
				<Sheet.Footer class="mt-auto flex-row justify-end">
					<Button type="button" variant="outline" onclick={() => (editing = null)}>{m.edit_cancel()}</Button>
					<Button type="submit">{m.edit_save()}</Button>
				</Sheet.Footer>
			</form>
		{/if}
	</Sheet.Content>
</Sheet.Root>

<AlertDialog.Root open={forgetting !== null} onOpenChange={(o) => !o && (forgetting = null)}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{m.terminal_forget()}</AlertDialog.Title>
			<AlertDialog.Description>{m.terminal_confirm_forget({ name: forgetting?.name || forgetting?.code || '' })}</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{m.edit_cancel()}</AlertDialog.Cancel>
			<AlertDialog.Action variant="destructive" onclick={forget}>{m.terminal_forget()}</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
