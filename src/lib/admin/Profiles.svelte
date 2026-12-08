<script lang="ts">
	// People (admin session), kept by auth: who may sign in, grouped by level
	// (0 = administration, with a passphrase; 1 to 9 with a 4-digit PIN,
	// AUTH-DESIGN §2.1, §3.3). A level says what it opens at home and is named
	// in place (the names are display only: tokens and rules carry the number).
	// Adding and editing in a Dialog, deleting from the row menu with a
	// confirmation. The grants of a person (§2.6, step 4d) in ProfileGrants.
	import { onMount, tick } from 'svelte';
	import EllipsisIcon from '@lucide/svelte/icons/ellipsis';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import PencilIcon from '@lucide/svelte/icons/pencil';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import * as Avatar from '#lib/components/ui/avatar/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import PinField from '#lib/PinField.svelte';
	import ProfileGrants from './ProfileGrants.svelte';
	import { client, type PersonGrant, type Profile, type ThingRights } from '#lib/client/eria.ts';
	import { day, initials, levelLabel } from '#lib/time.ts';
	import { levelNames, setLevelNames } from '#lib/levels.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { detail } from '#lib/errors.ts';
	import PageHeader from '#lib/PageHeader.svelte';
	import LoadError from '#lib/LoadError.svelte';

	const levels = Array.from({ length: 9 }, (_, i) => i);

	let profiles = $state<Profile[]>([]);
	let status = $state('');
	let error = $state('');
	let loadError = $state(''); // the read that failed: it can be tried again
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


	// The levels shown: those with somebody, every one once asked.
	let showEmpty = $state(false);
	// Level 9 too: no person is given it here, but it has a name and rules.
	const named = [...levels, 9];
	const shown = $derived(named.filter((l) => showEmpty || profiles.some((p) => (p.level ?? 9) === l)));
	const unused = $derived(named.filter((l) => !profiles.some((p) => (p.level ?? 9) === l)));
	// What a level opens at home: the functions whose rule in force lets it in
	// (a rule's figure is the highest level let in, 0 nobody; no rule: closed).
	const functions = $derived(things.filter((t) => t.adopted).flatMap((t) => t.functions.map((key) => t.effective?.[key] ?? t.rules[key] ?? t.defaults[key])));
	const opened = (level: number) => functions.filter((r) => r && r.l[0] !== 0 && level <= r.l[0]).length;

	// The level being named, and its draft.
	let naming = $state<number | null>(null);
	let levelName = $state('');
	async function rename(e: SubmitEvent) {
		e.preventDefault();
		const list = named.filter((l) => l > 0).map((l) => ({ level: l, name: (l === naming ? levelName : (levelNames[l] ?? '')).trim() })).filter((l) => l.name);
		try {
			await client.adminCall('PUT', '/v1/config/levels', list);
			setLevelNames(list);
			status = m.levels_saved();
			error = '';
			naming = null;
		} catch (err) {
			error = m.levels_failed({ detail: detail(err) });
		}
	}

	async function reload() {
		try {
			setLevelNames(await client.levels());
			[profiles, grants, things] = await Promise.all([client.profiles(), client.grants(), client.thingRights().catch(() => [])]);
			loadError = '';
		} catch (e) {
			loadError = m.load_error({ detail: detail(e) });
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

<PageHeader title={m.nav_profiles()} intro={m.profiles_intro()}>
	<Button onclick={() => open()}><PlusIcon />{m.profile_add()}</Button>
</PageHeader>
<p class="sr-only" role="status">{status}</p>
<div role="alert">{#if error}<p class="font-semibold text-destructive">{error}</p>{/if}</div>
<LoadError error={loadError} retry={reload} />

<div class="grid gap-6">
	{#each shown as l (l)}
		{@const people = profiles.filter((p) => (p.level ?? 9) === l)}
		<section aria-labelledby="lvl-{l}" class="grid gap-2">
			<div class="flex flex-wrap items-center gap-x-3 gap-y-1">
				{#if naming === l}
					<form onsubmit={rename} class="flex flex-wrap items-center gap-2">
						<span class="text-lg text-muted-foreground tabular-nums" aria-hidden="true">{l}</span>
						<Input id="level-name" bind:value={levelName} maxlength={32} autocomplete="off" class="w-56" aria-label={m.levels_name_of({ level: l })} aria-describedby="level-name-help" />
						<Button type="submit">{m.profile_save()}</Button>
						<Button type="button" variant="outline" onclick={() => (naming = null)}>{m.edit_cancel()}</Button>
						<p id="level-name-help" class="basis-full text-sm text-muted-foreground">{m.levels_empty()}</p>
					</form>
				{:else}
					<h2 id="lvl-{l}" class="text-lg font-bold">
						{#if l === 0}{m.level_admin()}{:else}<span class="font-normal text-muted-foreground tabular-nums">{l}</span>{#if levelNames[l]}<span class="font-normal text-muted-foreground" aria-hidden="true">{' · '}</span>{levelNames[l]}{/if}{/if}
					</h2>
					{#if l !== 0}
						<Button
							variant="ghost"
							size="icon-sm"
							aria-label={m.levels_name_of({ level: l })}
							onclick={async () => {
								naming = l;
								levelName = levelNames[l] ?? '';
								await tick();
								document.getElementById('level-name')?.focus();
							}}><PencilIcon /></Button
						>
					{/if}
					<p class="ml-auto text-muted-foreground">
						{#if l === 0}{m.people_admin_can()}{:else if functions.length}{m.people_level_can({ count: opened(l), total: functions.length })}{' · '}<a href="/things/simulator" class="underline underline-offset-4">{m.people_level_check()}</a>{/if}
					</p>
				{/if}
			</div>
			{#if people.length}
				<ul class="divide-y rounded-xl border bg-card">
					{#each people as p (p.id)}
						{@const n = active(p).length}
						{@const when = soon(p)}
						<li class="flex flex-wrap items-center gap-x-4 gap-y-1 py-2 pr-2 pl-4">
							<Avatar.Root class="size-9"><Avatar.Fallback aria-hidden="true">{initials(p.name)}</Avatar.Fallback></Avatar.Root>
							<Button variant="link" class="h-auto min-h-(--control-h) flex-1 justify-start p-0 text-base font-semibold underline" onclick={() => open(p)}>{p.name}</Button>
							{#if l !== 0}
								<span>
									<Button variant="link" class={['h-auto min-h-(--control-h) p-0 text-base underline', n ? 'font-semibold' : 'font-normal text-muted-foreground']} onclick={() => (granting = p)} aria-label={m.grants_of({ name: p.name })}>
										{n ? m.grants_count({ count: n }) : m.grants_give_short()}
									</Button>
									{#if when}<span class="ml-2 inline-flex rounded-lg bg-warning/10 px-2.5 py-0.5 text-sm font-semibold text-warning">{m.grants_soon({ when: day(when) })}</span>{/if}
								</span>
							{/if}
							<DropdownMenu.Root>
								<DropdownMenu.Trigger>
									{#snippet child({ props })}
										<Button {...props} variant="ghost" size="icon" aria-label={m.profile_actions({ name: p.name })}><EllipsisIcon /></Button>
									{/snippet}
								</DropdownMenu.Trigger>
								<DropdownMenu.Content align="end">
									<DropdownMenu.Item onSelect={() => open(p)}>{m.terminal_edit()}</DropdownMenu.Item>
									{#if l !== 0}<DropdownMenu.Item onSelect={() => (granting = p)}>{m.grants_menu()}</DropdownMenu.Item>{/if}
									<DropdownMenu.Separator />
									<DropdownMenu.Item variant="destructive" onSelect={() => (deleting = p)}>{m.profile_delete()}</DropdownMenu.Item>
								</DropdownMenu.Content>
							</DropdownMenu.Root>
						</li>
					{/each}
				</ul>
			{:else}
				<p class="text-muted-foreground">{m.people_level_empty()}</p>
			{/if}
		</section>
	{/each}
	{#if unused.length && !showEmpty}
		<p class="text-muted-foreground">
			{m.people_levels_unused({ levels: unused.map(levelLabel).join(', ') })}
			<Button variant="link" class="h-auto min-h-(--control-h) p-0 text-base underline" onclick={() => (showEmpty = true)}>{m.people_levels_show()}</Button>
		</p>
	{/if}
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
