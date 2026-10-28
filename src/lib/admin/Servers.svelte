<script lang="ts">
	// Servers (admin, NETWORK-PLAN §3.6, mockup « Serveurs »): the servers
	// added on this terminal, one per ERIA network, each with a name and a
	// color. One is used at a time; switching keeps every server's session.
	// Level 0 of the server in use only: switching is the admin's choice.
	import { onMount, tick } from 'svelte';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import EllipsisIcon from '@lucide/svelte/icons/ellipsis';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import ServerPicker from '#lib/ServerPicker.svelte';
	import ServerIdentity from '#lib/ServerIdentity.svelte';
	import { client, type SavedServer } from '#lib/client/eria.ts';
	import { app, loadSaved, switchServer } from '#lib/state.svelte.ts';
	import { colorVar, freeColor, proposedName } from '#lib/servers.ts';
	import { m } from '#lib/paraglide/messages.js';

	const isAdmin = $derived(app.me?.level === 0);
	let status = $state('');
	let error = $state('');

	// Adding: a two-step wizard (choose, then name and color).
	let adding = $state(false);
	let step = $state<1 | 2>(1);
	let selected = $state('');
	let typed = $state('');
	let manual = $state(false);
	let addError = $state('');
	let picker = $state<ServerPicker>();
	let stepHeading = $state<HTMLElement | null>(null);
	// Editing (adding's step 2 too): name and color.
	let editing = $state<SavedServer | null>(null);
	let name = $state('');
	let color = $state('blue');
	let nameError = $state('');
	let removing = $state<SavedServer | null>(null);

	/** Servers found on the LAN and not added yet. */
	const newOnes = $derived(app.servers.filter((f) => !app.saved.some((s) => s.url === f.url)));

	onMount(() => {
		void loadSaved().catch((e) => (error = m.load_error({ detail: String(e) })));
		// « Ajouter un serveur… » from the sidebar selector
		if (page.url.searchParams.has('add')) {
			openAdd();
			void goto('/servers', { replaceState: true });
		}
	});

	function openAdd() {
		step = 1;
		selected = typed = addError = nameError = '';
		manual = false;
		adding = true;
	}

	/** A wizard step moves the focus to its heading (A11Y-DECISIONS). */
	async function show(s: 1 | 2) {
		step = s;
		await tick();
		stepHeading?.focus();
	}

	async function next(e: SubmitEvent) {
		e.preventDefault();
		const url = picker!.url();
		if (!url) {
			addError = m.server_choose();
			picker!.focusAddress();
			return;
		}
		addError = '';
		const found = !manual ? newOnes.find((f) => f.url === url) : undefined;
		name = found ? proposedName(found) : hostOf(url);
		color = freeColor(app.saved.map((s) => s.color));
		await show(2);
	}

	async function add(e: SubmitEvent) {
		e.preventDefault();
		if (!name.trim()) return void (nameError = m.server_name_required());
		nameError = '';
		try {
			const saved = await client.addServer(picker!.url(), name.trim(), color);
			await loadSaved();
			adding = false;
			status = m.server_added({ name: saved.name });
		} catch (err) {
			addError = m.server_refused({ detail: String(err) });
			await show(1);
			picker?.focusAddress();
		}
	}

	function openEdit(s: SavedServer) {
		editing = s;
		name = s.name;
		color = s.color;
		nameError = '';
	}

	async function save(e: SubmitEvent) {
		e.preventDefault();
		const s = editing!;
		if (!name.trim()) return void (nameError = m.server_name_required());
		try {
			await client.editServer(s.id, name.trim(), color);
			await loadSaved();
			editing = null;
			status = m.server_saved({ name: name.trim() });
		} catch (err) {
			nameError = m.edit_failed({ detail: String(err) });
		}
	}

	async function remove() {
		const s = removing!;
		removing = null;
		try {
			await client.removeServer(s.id);
			await loadSaved();
			status = m.server_removed({ name: s.name });
		} catch (err) {
			error = m.edit_failed({ detail: String(err) });
		}
	}

	async function use(s: SavedServer) {
		try {
			await switchServer(s.id);
			status = m.server_using({ name: s.name });
		} catch (err) {
			error = m.edit_failed({ detail: String(err) });
		}
	}

	function hostOf(url: string) {
		try {
			return new URL(url).hostname;
		} catch {
			return url;
		}
	}
</script>

{#if !isAdmin}
	<h1 class="text-2xl font-bold">{m.nav_servers()}</h1>
	<p>{m.profile_admin_only()}</p>
{:else}
	<div class="flex flex-wrap items-end gap-2">
		<div class="mr-auto grid gap-1">
			<h1 class="text-2xl font-bold">{m.nav_servers()}</h1>
			<p class="text-muted-foreground">{m.servers_intro()}</p>
		</div>
		<Button onclick={openAdd}><PlusIcon />{m.server_add()}</Button>
	</div>
	<p class="sr-only" role="status">{status}</p>
	<div role="alert">{#if error}<p class="font-semibold text-destructive">{error}</p>{/if}</div>

	<ul class="max-w-3xl divide-y rounded-lg border bg-card">
		{#each app.saved as s (s.id)}
			<li class="flex flex-wrap items-center gap-3 p-3 sm:flex-nowrap">
				<span class="size-3.5 shrink-0 rounded-full" style="background: {colorVar(s.color)}" aria-hidden="true"></span>
				<span class="grid min-w-0 flex-1">
					<span class="font-semibold break-words">{s.name}</span>
					<span class="font-mono text-sm break-all text-muted-foreground">{s.url}</span>
				</span>
				{#if s.current}
					<Badge variant="secondary">{m.server_current()}</Badge>
				{:else}
					<Button variant="outline" onclick={() => use(s)}>{m.server_use()}<span class="sr-only"> {s.name}</span></Button>
				{/if}
				<DropdownMenu.Root>
					<DropdownMenu.Trigger>
						{#snippet child({ props })}
							<Button {...props} variant="ghost" size="icon" aria-label={m.server_actions({ name: s.name })}><EllipsisIcon /></Button>
						{/snippet}
					</DropdownMenu.Trigger>
					<DropdownMenu.Content align="end" class="w-64">
						<DropdownMenu.Group>
							<DropdownMenu.Item onSelect={() => openEdit(s)}>{m.server_edit()}</DropdownMenu.Item>
							<DropdownMenu.Item
								variant="destructive"
								disabled={s.current}
								aria-describedby={s.current ? `remove-why-${s.id}` : undefined}
								onSelect={() => (removing = s)}>{m.server_remove()}</DropdownMenu.Item
							>
						</DropdownMenu.Group>
						{#if s.current}<p id="remove-why-{s.id}" class="px-2 pb-2 text-sm text-muted-foreground">{m.server_remove_current()}</p>{/if}
					</DropdownMenu.Content>
				</DropdownMenu.Root>
			</li>
		{/each}
	</ul>
{/if}

<Dialog.Root bind:open={adding}>
	<Dialog.Content class="sm:max-w-md">
		<form onsubmit={step === 1 ? next : add} novalidate class="grid gap-4">
			<Dialog.Header>
				<Dialog.Title>{m.server_add()}</Dialog.Title>
				<p class="text-sm text-muted-foreground" aria-current="step">
					<span tabindex="-1" bind:this={stepHeading}>{m.server_step({ step })} · {step === 1 ? m.server_heading() : m.server_step_name()}</span>
				</p>
			</Dialog.Header>
			<div class={['grid gap-4', step === 2 && 'hidden']}>
				<ServerPicker
					bind:this={picker}
					servers={newOnes}
					bind:selected
					bind:typed
					bind:manual
					error={addError}
					note={app.saved.length ? m.server_already() : ''}
					id="add"
				/>
			</div>
			{#if step === 2}
				<ServerIdentity bind:name bind:color error={nameError} help={m.server_name_help()} id="add" />
			{/if}
			<Dialog.Footer>
				{#if step === 1}
					<Button type="button" variant="outline" onclick={() => (adding = false)}>{m.cancel()}</Button>
					<Button type="submit">{m.wizard_next()}</Button>
				{:else}
					<Button type="button" variant="outline" onclick={() => show(1)}>{m.wizard_back()}</Button>
					<Button type="submit">{m.server_add()}</Button>
				{/if}
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>

<Dialog.Root open={editing !== null} onOpenChange={(o) => !o && (editing = null)}>
	<Dialog.Content class="sm:max-w-md">
		{#if editing}
			<form onsubmit={save} novalidate class="grid gap-4">
				<Dialog.Header>
					<Dialog.Title>{m.server_edit_title({ name: editing.name })}</Dialog.Title>
					<Dialog.Description class="font-mono break-all">{editing.url}</Dialog.Description>
				</Dialog.Header>
				<ServerIdentity bind:name bind:color error={nameError} id="edit" />
				<Dialog.Footer>
					<Button type="button" variant="outline" onclick={() => (editing = null)}>{m.edit_cancel()}</Button>
					<Button type="submit">{m.edit_save()}</Button>
				</Dialog.Footer>
			</form>
		{/if}
	</Dialog.Content>
</Dialog.Root>

<AlertDialog.Root open={removing !== null} onOpenChange={(o) => !o && (removing = null)}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{m.server_remove_title({ name: removing?.name ?? '' })}</AlertDialog.Title>
			<AlertDialog.Description>{m.server_remove_body()}</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{m.edit_cancel()}</AlertDialog.Cancel>
			<AlertDialog.Action variant="destructive" onclick={remove}>{m.server_remove_confirm({ name: removing?.name ?? '' })}</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
