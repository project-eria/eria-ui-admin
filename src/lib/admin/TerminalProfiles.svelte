<script lang="ts">
	// Terminal profiles (ERIA Admin): a set of pages with its start page, one
	// theme and aspect, one format. Made, renamed and deleted (with their pages)
	// here; given to the terminals of the same format in Terminaux. Their pages
	// are written in the app, by the parents and the owner of such a terminal.
	import { onMount } from 'svelte';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import * as RadioGroup from '#lib/components/ui/radio-group/index.js';
	import * as Sheet from '#lib/components/ui/sheet/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import { client, type ProfileFormat, type TerminalProfile, type TerminalRole } from '#lib/client/eria.ts';
	import { app, DEFAULT_PROFILE, loadScreenConfig, pagesOf, PROFILE_FORMATS } from '#lib/state.svelte.ts';
	import { aspects } from '#lib/themes.ts';
	import { formatHelp, formatName } from '#lib/profiles.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { detail } from '#lib/errors.ts';
	import PageHeader from '#lib/PageHeader.svelte';

	type ServerTheme = Awaited<ReturnType<typeof client.themes>>[number];
	let themes = $state<ServerTheme[]>([]);
	// From auth with the admin token, read again after each change.
	let profiles = $state<TerminalProfile[]>([]);
	let loaded = $state(false);
	const load = async () => ((profiles = (await loadScreenConfig()).terminalProfiles), (loaded = true));
	onMount(async () => {
		themes = (await client.themes().catch(() => [])).filter((t) => !t.error);
		await load().catch((e: unknown) => ((error = m.load_error({ detail: detail(e) })), (loaded = true)));
	});
	const themeLabel = (p: TerminalProfile) => {
		if (!p.theme) return `Base · ${aspects.find((a) => a.id === p.aspect)?.name() ?? p.aspect}`;
		const t = themes.find((x) => x.id === p.theme);
		return `${t?.name ?? p.theme} · ${t?.aspects?.find((a) => a.id === p.aspect)?.name ?? p.aspect}`;
	};
	const homeTitle = (p: TerminalProfile) => app.pages.find((x) => x.id === p.homePage)?.title ?? pagesOf(p.id)[0]?.title ?? '—';
	let status = $state('');
	let error = $state('');
	const failed = (e: unknown) => (error = m.edit_failed({ detail: detail(e) }));

	// --- new profile ---
	let creating = $state(false);
	let name = $state('');
	let format = $state<ProfileFormat>('phone');
	let theme = $state('');
	let aspect = $state('');
	const aspectChoices = $derived(theme ? (themes.find((t) => t.id === theme)?.aspects ?? []) : aspects.map((a) => ({ id: a.id, name: a.name() })));
	function newProfile() {
		name = '';
		format = 'phone';
		role = '';
		theme = themes[0]?.id ?? '';
		aspect = '';
		error = '';
		creating = true;
	}
	$effect(() => {
		if (!aspectChoices.some((a) => a.id === aspect)) aspect = aspectChoices[0]?.id ?? '';
	});
	async function create(e: SubmitEvent) {
		e.preventDefault();
		if (!name.trim()) return void (error = m.edit_title_required());
		try {
			await client.adminSaveTerminalProfile({ name: name.trim(), format, theme, aspect, ...(role ? { role } : {}) });
			status = name.trim();
			creating = false;
			await load();
		} catch (err) {
			failed(err);
		}
	}

	// --- rename, delete ---
	let renaming = $state<TerminalProfile | null>(null);
	let newName = $state('');
	let newRole = $state<TerminalRole>('room');
	// What its terminals are for (CONTEXT-PAGES-DESIGN §4.1): '' = the format's default.
	let role = $state<TerminalRole | ''>('');
	const ROLES: TerminalRole[] = ['personal', 'room', 'shared', 'task'];
	const roleName = (r: TerminalRole | undefined) =>
		({ personal: m.profiles_role_personal, room: m.profiles_role_room, shared: m.profiles_role_shared, task: m.profiles_role_task })[r ?? 'room']();
	async function rename(e: SubmitEvent) {
		e.preventDefault();
		if (!renaming || !newName.trim()) return;
		try {
			await client.adminSaveTerminalProfile({ ...renaming, name: newName.trim(), role: newRole });
			status = newName.trim();
			renaming = null;
			await load();
		} catch (err) {
			failed(err);
		}
	}
	let deleting = $state<TerminalProfile | null>(null);
	async function remove() {
		const p = deleting;
		deleting = null;
		if (!p) return;
		try {
			await client.deleteTerminalProfile(p.id);
			await load();
		} catch (err) {
			failed(err);
		}
	}
</script>

<PageHeader title={m.profiles_title()} intro={m.profiles_help()}>
	<Button onclick={newProfile}><PlusIcon />{m.profiles_new()}</Button>
</PageHeader>
<div role="alert" class="empty:hidden">{#if error && !creating}<p class="font-semibold text-destructive">{error}</p>{/if}</div>
<p class="sr-only" role="status">{status}</p>

<Table.Root>
	<Table.Header>
		<Table.Row>
			<Table.Head>{m.profiles_name()}</Table.Head>
			<Table.Head>{m.profiles_format()}</Table.Head>
			<Table.Head>{m.profiles_role()}</Table.Head>
			<Table.Head>{m.profiles_theme()}</Table.Head>
			<Table.Head>{m.profiles_home()}</Table.Head>
			<Table.Head><span class="sr-only">{m.more()}</span></Table.Head>
		</Table.Row>
	</Table.Header>
	<Table.Body>
		{#each profiles as p (p.id)}
			<Table.Row>
				<Table.Cell>
					<span class="font-semibold">{p.name}</span>
					{#if p.id === DEFAULT_PROFILE}<Badge variant="secondary" class="ml-2">{m.profiles_default()}</Badge>{/if}
					<span class="block text-sm text-muted-foreground">{m.profiles_pages({ count: pagesOf(p.id).length })}</span>
				</Table.Cell>
				<Table.Cell>{formatName(p.format)}</Table.Cell>
				<Table.Cell>{roleName(p.role)}</Table.Cell>
				<Table.Cell>{themeLabel(p)}</Table.Cell>
				<Table.Cell>{homeTitle(p)}</Table.Cell>
				<Table.Cell class="text-end whitespace-nowrap">
					<Button variant="outline" size="sm" onclick={() => ((renaming = p), (newName = p.name), (newRole = p.role ?? 'room'), (error = ''))}>{m.profiles_rename()}<span class="sr-only"> {p.name}</span></Button>
					{#if p.id !== DEFAULT_PROFILE}
						<Button variant="outline" size="sm" class="border-destructive text-destructive" onclick={() => (deleting = p)}>{m.profiles_delete()}<span class="sr-only"> {p.name}</span></Button>
					{/if}
				</Table.Cell>
			</Table.Row>
		{:else}
			<Table.Row>
				<Table.Cell colspan={6} class="text-muted-foreground">
					{#if loaded}{m.terminal_profiles_none()}{:else}<span class="flex items-center gap-2"><Spinner aria-hidden="true" />{m.loading()}</span>{/if}
				</Table.Cell>
			</Table.Row>
		{/each}
	</Table.Body>
</Table.Root>

<Sheet.Root bind:open={creating}>
	<Sheet.Content side="right" class="overflow-y-auto">
		<form onsubmit={create} class="grid gap-5 p-4" novalidate>
			<Sheet.Header class="p-0">
				<Sheet.Title>{m.profiles_new()}</Sheet.Title>
				<Sheet.Description>{m.profiles_fixed()}</Sheet.Description>
			</Sheet.Header>
			<Field.Field data-invalid={error ? true : undefined}>
				<Field.Label for="profile-name">{m.profiles_name()}</Field.Label>
				<Input id="profile-name" bind:value={name} required autocomplete="off" aria-describedby="profile-error" aria-invalid={error ? true : undefined} />
				<p id="profile-error" role="alert" class="font-semibold text-destructive empty:hidden">{error}</p>
			</Field.Field>
			<Field.Set>
				<Field.Legend variant="label">{m.profiles_format()}</Field.Legend>
				<RadioGroup.Root bind:value={format} class="grid gap-2">
					{#each PROFILE_FORMATS as f (f)}
						<Label for="format-{f}" class="flex items-center gap-3 rounded-lg border border-input p-3 font-normal has-data-checked:border-primary has-data-checked:ring-1 has-data-checked:ring-primary">
							<RadioGroup.Item value={f} id="format-{f}" aria-describedby="format-{f}-help" />
							<span class="grid">
								<span class="font-semibold">{formatName(f)}</span>
								<span id="format-{f}-help" class="text-muted-foreground">{formatHelp(f)}</span>
							</span>
						</Label>
					{/each}
				</RadioGroup.Root>
			</Field.Set>
			<Field.Field>
				<Field.Label for="profile-role">{m.profiles_role()}</Field.Label>
				<NativeSelect.Root id="profile-role" class="w-full" bind:value={role} aria-describedby="profile-role-help">
					<NativeSelect.Option value="">{m.profiles_role_auto()}</NativeSelect.Option>
					{#each ROLES as r (r)}<NativeSelect.Option value={r}>{roleName(r)}</NativeSelect.Option>{/each}
				</NativeSelect.Root>
				<Field.Description id="profile-role-help">{m.profiles_role_help()}</Field.Description>
			</Field.Field>
			<div class="grid gap-4 sm:grid-cols-2">
				<Field.Field>
					<Field.Label for="profile-theme">{m.profiles_theme()}</Field.Label>
					<NativeSelect.Root id="profile-theme" class="w-full" bind:value={theme}>
						{#each themes as t (t.id)}<NativeSelect.Option value={t.id}>{t.name} {t.version}</NativeSelect.Option>{/each}
						<NativeSelect.Option value="">Base</NativeSelect.Option>
					</NativeSelect.Root>
				</Field.Field>
				<Field.Field>
					<Field.Label for="profile-aspect">{m.profiles_aspect()}</Field.Label>
					<NativeSelect.Root id="profile-aspect" class="w-full" bind:value={aspect}>
						{#each aspectChoices as a (a.id)}<NativeSelect.Option value={a.id}>{a.name}</NativeSelect.Option>{/each}
					</NativeSelect.Root>
				</Field.Field>
			</div>
			<div class="flex justify-end gap-2">
				<Button type="button" variant="outline" onclick={() => (creating = false)}>{m.edit_cancel()}</Button>
				<Button type="submit">{m.profiles_create()}</Button>
			</div>
		</form>
	</Sheet.Content>
</Sheet.Root>

<Dialog.Root open={renaming !== null} onOpenChange={(o) => !o && (renaming = null)}>
	<Dialog.Content class="sm:max-w-md">
		<form onsubmit={rename} class="grid gap-4">
			<Dialog.Header><Dialog.Title>{m.profiles_rename()} « {renaming?.name} »</Dialog.Title></Dialog.Header>
			<Field.Field>
				<Field.Label for="profile-rename">{m.profiles_name()}</Field.Label>
				<Input id="profile-rename" bind:value={newName} required autocomplete="off" />
			</Field.Field>
			<Field.Field>
				<Field.Label for="profile-rerole">{m.profiles_role()}</Field.Label>
				<NativeSelect.Root id="profile-rerole" class="w-full" bind:value={newRole} aria-describedby="profile-rerole-help">
					{#each ROLES as r (r)}<NativeSelect.Option value={r}>{roleName(r)}</NativeSelect.Option>{/each}
				</NativeSelect.Root>
				<Field.Description id="profile-rerole-help">{m.profiles_role_help()}</Field.Description>
			</Field.Field>
			<Dialog.Footer>
				<Button type="button" variant="outline" onclick={() => (renaming = null)}>{m.edit_cancel()}</Button>
				<Button type="submit">{m.edit_save()}</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>

<AlertDialog.Root open={deleting !== null} onOpenChange={(o) => !o && (deleting = null)}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{m.profiles_delete_confirm({ name: deleting?.name ?? '' })}</AlertDialog.Title>
			<AlertDialog.Description>{m.profiles_delete_text({ count: deleting ? pagesOf(deleting.id).length : 0 })}</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{m.edit_cancel()}</AlertDialog.Cancel>
			<AlertDialog.Action variant="destructive" onclick={remove}>{m.profiles_delete()}</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
