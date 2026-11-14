<script lang="ts">
	// Profiles (admin session, design screen 8 of lot 21), kept by auth: who
	// may sign in, with which level (0 = administration, with a passphrase; 1
	// to 8 with a 4-digit PIN, AUTH-DESIGN §2.1, §3.3). Adding and editing in a
	// Dialog, deleting from the row menu with a confirmation. The grants of a
	// person (§2.6, step 4d) in ProfileGrants.
	import { onMount, tick } from 'svelte';
	import EllipsisIcon from '@lucide/svelte/icons/ellipsis';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import * as Avatar from '#lib/components/ui/avatar/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import PinField from '#lib/PinField.svelte';
	import ProfileGrants from './ProfileGrants.svelte';
	import { client, type PersonGrant, type Profile, type ThingRights } from '#lib/client/eria.ts';
	import { day, initials, levelLabel } from '#lib/time.ts';
	import { levelNames, setLevelNames } from '#lib/levels.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';

	const levels = Array.from({ length: 9 }, (_, i) => i);

	let profiles = $state<Profile[]>([]);
	let status = $state('');
	let error = $state('');
	// Dialog: the profile edited (id 0 = a new one) and its draft.
	let editing = $state<Profile | null>(null);
	let name = $state('');
	let level = $state(5);
	let pin = $state(''); // the PIN, or the passphrase at level 0
	let formError = $state('');
	let deleting = $state<Profile | null>(null);
	let grants = $state<PersonGrant[]>([]);
	let things = $state<ThingRights[]>([]); // what the grants cover
	let granting = $state<Profile | null>(null);

	// A person's grants in force, and the first deadline within 30 days.
	const active = (p: Profile) => grants.filter((g) => g.profile === p.id && (!g.expires || g.expires > Date.now() / 1000));
	const soon = (p: Profile) =>
		active(p)
			.map((g) => g.expires)
			.filter((e) => e && e < Date.now() / 1000 + 30 * 86400)
			.sort()[0];

	const detail = (e: unknown) => (e instanceof Error ? e.message : String(e));

	// The names of the levels 1 to 9, edited here and kept by auth.
	let names = $state<string[]>([]);
	let levelsStatus = $state('');
	let levelsError = $state('');
	async function saveLevels(e: SubmitEvent) {
		e.preventDefault();
		levelsStatus = levelsError = '';
		const list = names.map((n, i) => ({ level: i, name: n.trim() })).filter((l) => l.level > 0 && l.name);
		try {
			await client.adminCall('PUT', '/v1/config/levels', list);
			setLevelNames(list);
			levelsStatus = m.levels_saved();
		} catch (err) {
			levelsError = m.levels_failed({ detail: detail(err) });
		}
	}

	async function reload() {
		try {
			setLevelNames(await client.levels());
			names = Array.from({ length: 10 }, (_, i) => levelNames[i] ?? '');
			[profiles, grants, things] = await Promise.all([client.profiles(), client.grants(), client.thingRights().catch(() => [])]);
		} catch (e) {
			error = m.load_error({ detail: detail(e) });
		}
	}
	onMount(reload);

	function open(p?: Profile) {
		editing = p ?? { id: 0, name: '', level: 5 };
		name = editing.name;
		level = editing.level ?? 5;
		pin = '';
		formError = '';
	}

	async function save(e: SubmitEvent) {
		e.preventDefault();
		const isNew = editing!.id === 0;
		const valid = level === 0 ? pin.length >= 12 : /^[0-9]{4}$/.test(pin);
		if (isNew ? !valid : pin !== '' && !valid) {
			formError = level === 0 ? m.profile_passphrase() : m.profile_secret();
			await tick();
			document.getElementById('p-pin')?.focus();
			return;
		}
		try {
			if (isNew) await client.createProfile({ name, level, secret: pin });
			else await client.updateProfile(editing!.id, { name, level, ...(pin ? { secret: pin } : {}) });
			status = isNew ? m.profile_created({ name }) : m.profile_saved({ name });
			editing = null;
			await reload();
		} catch (err) {
			formError = m.profile_failed({ detail: detail(err) });
		}
	}

	async function remove() {
		const p = deleting!;
		deleting = null;
		try {
			await client.deleteProfile(p.id);
			status = m.profile_deleted({ name: p.name });
			await reload();
		} catch (err) {
			error = m.profile_failed({ detail: detail(err) });
		}
	}
</script>

<div class="flex flex-wrap items-end gap-2">
	<div class="mr-auto grid gap-1">
		<h1 class="text-2xl font-bold">{m.nav_profiles()}</h1>
		<p class="text-muted-foreground">{m.profiles_intro()}</p>
	</div>
	<Button onclick={() => open()}><PlusIcon />{m.profile_add()}</Button>
</div>
<p class="sr-only" role="status">{status}</p>
<div role="alert">{#if error}<p class="font-semibold text-destructive">{error}</p>{/if}</div>

<section aria-labelledby="levels-heading" class="grid gap-3 rounded-lg border bg-card p-5">
	<h2 id="levels-heading" class="text-lg font-bold">{m.levels_heading()}</h2>
	<p class="text-sm text-muted-foreground">{m.levels_help()}</p>
	<form onsubmit={saveLevels} class="grid gap-3">
		<Table.Root>
			<Table.Header>
				<Table.Row>
					<Table.Head class="w-24">{m.profile_level()}</Table.Head>
					<Table.Head>{m.levels_name()}</Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				<Table.Row>
					<Table.Head scope="row">0</Table.Head>
					<Table.Cell>{m.level_admin()} <span class="text-muted-foreground">({m.levels_fixed()})</span></Table.Cell>
				</Table.Row>
				{#each names.slice(1) as _, j (j)}
					{@const i = j + 1}
					<Table.Row>
						<Table.Head scope="row">{i}</Table.Head>
						<Table.Cell>
							<Input id="level-{i}" bind:value={names[i]} maxlength={32} autocomplete="off" class="max-w-xs" aria-label={m.levels_name_of({ level: i })} aria-describedby="levels-help-empty" />
						</Table.Cell>
					</Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
		<p id="levels-help-empty" class="text-sm text-muted-foreground">{m.levels_empty()}</p>
		<div class="flex flex-wrap items-center gap-3">
			<Button type="submit">{m.levels_save()}</Button>
			<p role="status" class="font-semibold text-success empty:hidden">{levelsStatus}</p>
		</div>
		<p role="alert" class="font-semibold text-destructive empty:hidden">{levelsError}</p>
	</form>
</section>

<div class="overflow-x-auto rounded-lg border bg-card">
	<Table.Root>
		<Table.Header>
			<Table.Row>
				<Table.Head>{m.profile_col()}</Table.Head>
				<Table.Head>{m.profile_level()}</Table.Head>
				<Table.Head>{m.grants_col()}</Table.Head>
				<Table.Head><span class="sr-only">{m.coordinator_actions()}</span></Table.Head>
			</Table.Row>
		</Table.Header>
		<Table.Body>
			{#each profiles as p (p.id)}
				<Table.Row>
					<Table.Head scope="row">
						<span class="flex items-center gap-2">
							<Avatar.Root class="size-8"><Avatar.Fallback aria-hidden="true">{initials(p.name)}</Avatar.Fallback></Avatar.Root>
							<Button variant="link" class="h-auto min-h-(--control-h) p-0 text-base font-semibold underline" onclick={() => open(p)}>{p.name}</Button>
						</span>
					</Table.Head>
					<Table.Cell>{levelLabel(p.level ?? 9)}</Table.Cell>
					<Table.Cell>
						{#if p.level === 0}
							<span class="text-muted-foreground">{m.grants_admin()}</span>
						{:else}
							{@const n = active(p).length}
							{@const when = soon(p)}
							<Button variant="link" class="h-auto min-h-(--control-h) p-0 text-base font-semibold underline" onclick={() => (granting = p)} aria-label={m.grants_of({ name: p.name })}>
								{n ? m.grants_count({ count: n }) : m.grants_give_short()}
							</Button>
							{#if when}<span class="ml-2 inline-flex rounded-full bg-warning/10 px-2.5 py-0.5 text-sm font-semibold text-warning">{m.grants_soon({ when: day(when) })}</span>{/if}
						{/if}
					</Table.Cell>
					<Table.Cell class="text-right">
						<DropdownMenu.Root>
							<DropdownMenu.Trigger>
								{#snippet child({ props })}
									<Button {...props} variant="ghost" size="icon" aria-label={m.profile_actions({ name: p.name })}><EllipsisIcon /></Button>
								{/snippet}
							</DropdownMenu.Trigger>
							<DropdownMenu.Content align="end">
								<DropdownMenu.Item onSelect={() => open(p)}>{m.terminal_edit()}</DropdownMenu.Item>
								{#if p.level !== 0}<DropdownMenu.Item onSelect={() => (granting = p)}>{m.grants_menu()}</DropdownMenu.Item>{/if}
								<DropdownMenu.Item variant="destructive" onSelect={() => (deleting = p)}>{m.profile_delete()}</DropdownMenu.Item>
							</DropdownMenu.Content>
						</DropdownMenu.Root>
					</Table.Cell>
				</Table.Row>
			{/each}
		</Table.Body>
	</Table.Root>
</div>

<Dialog.Root open={editing !== null} onOpenChange={(o) => !o && (editing = null)}>
	<Dialog.Content class="sm:max-w-md">
		{#if editing}
			<form onsubmit={save} class="grid gap-4">
				<Dialog.Header>
					<Dialog.Title>{editing.id ? m.profile_edit({ name: editing.name }) : m.profile_add()}</Dialog.Title>
				</Dialog.Header>
				<Field.Group>
					<Field.Field>
						<Field.Label for="p-name">{m.profile_name()}</Field.Label>
						<Input id="p-name" bind:value={name} required autocomplete="off" />
					</Field.Field>
					<Field.Field>
						<Field.Label for="p-level">{m.profile_level()}</Field.Label>
						<NativeSelect.Root id="p-level" class="w-full" value={String(level)} onchange={(e) => (level = Number(e.currentTarget.value))} aria-describedby="p-level-help">
							{#each levels as l (l)}<NativeSelect.Option value={String(l)}>{levelLabel(l)}</NativeSelect.Option>{/each}
						</NativeSelect.Root>
						<Field.Description id="p-level-help">{m.profile_level_help()}</Field.Description>
					</Field.Field>
					<Field.Field data-invalid={formError ? true : undefined}>
						<Field.Label for="p-pin">{level === 0 ? m.profile_passphrase() : m.profile_secret()}</Field.Label>
						{#if level === 0}
							<Input id="p-pin" type="password" bind:value={pin} autocomplete="new-password" aria-describedby="p-pin-help" aria-invalid={formError ? 'true' : undefined} />
						{:else}
							<PinField id="p-pin" bind:value={pin} autocomplete="new-password" describedby="p-pin-help" invalid={!!formError} />
						{/if}
						{#if editing.id}<Field.Description id="p-pin-help">{m.profile_secret_keep()}</Field.Description>{/if}
					</Field.Field>
				</Field.Group>
				<div role="alert">{#if formError}<p class="font-semibold text-destructive">{formError}</p>{/if}</div>
				<Dialog.Footer>
					<Button type="button" variant="outline" onclick={() => (editing = null)}>{m.edit_cancel()}</Button>
					<Button type="submit">{m.profile_save()}</Button>
				</Dialog.Footer>
			</form>
		{/if}
	</Dialog.Content>
</Dialog.Root>

<AlertDialog.Root open={deleting !== null} onOpenChange={(o) => !o && (deleting = null)}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{m.profile_delete()}</AlertDialog.Title>
			<AlertDialog.Description>{m.profile_confirm_delete({ name: deleting?.name ?? '' })}</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{m.edit_cancel()}</AlertDialog.Cancel>
			<AlertDialog.Action variant="destructive" onclick={remove}>{m.profile_delete()}</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>

<ProfileGrants bind:profile={granting} {grants} {things} changed={async (done) => { status = done; await reload(); }} />
