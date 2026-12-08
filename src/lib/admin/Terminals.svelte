<script lang="ts">
	// Terminals (admin session, design « Écrans terminaux », sens inverse),
	// kept by auth (AUTH-DESIGN §1.2, §2.5): a terminal that wants in asks and
	// shows a code; its request waits at the top until the admin types that
	// code (RequestDialog), for a new terminal or one enrolled again. The fleet
	// below says how each is doing, under the configuration it shows (or by
	// room, or flat); revoking them all takes the YubiKey. Each has a kind (fixed screen, personal phone, computer), a room
	// for a fixed screen, a level floor, "this room only", an owner for a
	// phone, and its screen size, terminal profile (one of its screen's format)
	// and start page, edited in a Sheet.
	import { onMount } from 'svelte';
	import EllipsisIcon from '@lucide/svelte/icons/ellipsis';
	import * as Table from '#lib/components/ui/table/index.js';
	import * as Sheet from '#lib/components/ui/sheet/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
	import ScanFaceIcon from '@lucide/svelte/icons/scan-face';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';
	import TerminalProfiles from './TerminalProfiles.svelte';
	import RequestDialog from './RequestDialog.svelte';
	import BioDialog from './BioDialog.svelte';
	import YubikeyPrompt from '#lib/YubikeyPrompt.svelte';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import { client, type PendingRequest, type Profile, type Terminal, type TerminalProfile, type TerminalRecord } from '#lib/client/eria.ts';
	import { formatName } from '#lib/profiles.ts';
	import { ago, clock, levelLabel } from '#lib/time.ts';
	import { app, DEFAULT_PROFILE, loadScreenConfig, pagesOf } from '#lib/state.svelte.ts';
	import { aspects as baseAspects } from '#lib/themes.ts';
	import { m } from '#lib/paraglide/messages.js';
	import ZoneInput from './ZoneInput.svelte';
	import { detail } from '#lib/errors.ts';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import PageHeader from '#lib/PageHeader.svelte';

	const screens = ['watch', 'phone', 'tablet', 'wall-tablet', 'desktop', 'tv'];
	const kinds = ['fixed', 'phone', 'computer'] as const;
	const screenName = (t: string) => (m as unknown as Record<string, () => string>)[`type_${t.replace('-', '_')}`]?.() ?? t;
	const kindName = (k: string) => (m as unknown as Record<string, () => string>)[`terminal_kind_${k}`]?.() ?? k;
	const statusName = (s: string) => (m as unknown as Record<string, () => string>)[`terminal_status_${s}`]?.() ?? s;

	type Row = TerminalRecord & { screen?: Terminal };
	let terminals = $state<Row[]>([]);
	// Terminal profiles (sets of pages, eria-auth): a terminal gets one of its screen's format.
	let termProfiles = $state<TerminalProfile[]>([]);
	const profileName = (t: Row) => termProfiles.find((p) => p.id === t.screen?.terminalProfile)?.name ?? m.terminal_profile_default();
	// Themes served, for the aspects a terminal may take instead of its pages' own.
	let themes = $state<Awaited<ReturnType<typeof client.themes>>>([]);
	let profiles = $state<Profile[]>([]);
	let status = $state('');
	let error = $state(''); // an action that failed: stays until the next action
	let loaded = $state(false); // the first read came back: an empty list is then really empty
	let loadError = $state(''); // the periodic read: cleared by the next one that works
	let requests = $state<PendingRequest[]>([]);
	// RequestDialog: the request typed for (from the list), or the terminal enrolled again.
	let enrolling = $state<{ request?: string; existing?: Row } | null>(null);
	let revoking = $state(false);
	// A phone made a validator of the admin's requests: the YubiKey signs it.
	let validatorFor = $state<Row | null>(null);
	let validatorBusy = $state(false);
	// A phone's new Face ID key, checked in BioDialog.
	let bioFor = $state<Row | null>(null);
	const bioPending = $derived(terminals.filter((t) => t.bioPending));
	const ownerName = (t: TerminalRecord | null) => profiles.find((p) => p.id === t?.owner)?.name ?? '';
	const print = (p: string) => p.replace(/(.{4})(?=.)/, '$1 ');
	let revokeBusy = $state(false);
	// Sheet: the terminal edited and its draft.
	let editing = $state<Row | null>(null);
	let draft = $state({ name: '', type: 'fixed' as TerminalRecord['type'], zone: '', floor: 1, roomOnly: false, owner: 0, screen: '', home: '', profile: '', aspect: '' });
	// The profiles of the screen chosen (else detected); another choice falls back to the default one.
	const fitting = $derived(termProfiles.filter((p) => p.format === (draft.screen || editing?.screen?.detectedType)));
	$effect(() => {
		if (draft.profile && !fitting.some((p) => p.id === draft.profile)) draft.profile = '';
	});
	// Aspects of the chosen profile's theme ("" = the profile's own); another profile resets the choice.
	const draftProfile = $derived(termProfiles.find((p) => p.id === (draft.profile || DEFAULT_PROFILE)) ?? termProfiles[0]);
	const aspectChoices = $derived.by(() => {
		if (!draftProfile) return [];
		if (!draftProfile.theme) return baseAspects.map((a) => ({ id: a.id, name: a.name() }));
		return themes.find((t) => t.id === draftProfile.theme)?.aspects ?? [];
	});
	const profileAspectName = $derived(aspectChoices.find((a) => a.id === draftProfile?.aspect)?.name ?? draftProfile?.aspect ?? '');
	$effect(() => {
		if (draft.aspect && themes.length && !aspectChoices.some((a) => a.id === draft.aspect)) draft.aspect = '';
	});
	const houseHome = $derived(app.pages.find((p) => p.id === app.homePage));
	let deleting = $state<Row | null>(null);

	const order = { pending: 0, new: 1, blocked: 2, active: 3 };
	const sorted = $derived([...terminals].sort((a, b) => order[a.status] - order[b.status] || a.name.localeCompare(b.name)));
	const time = (unix: number) => clock(unix);

	// The fleet under what it shows: one group per configuration (a terminal
	// shows one once active), per room, or none. An empty configuration keeps
	// its heading only once asked: it is managed from there.
	let group = $state('config');
	let showEmpty = $state(false);
	let dialogs = $state<TerminalProfiles>();
	// A configuration that is gone, or none yet in the house: the default one.
	const configOf = (t: Row) => (termProfiles.some((p) => p.id === t.screen?.terminalProfile) ? t.screen!.terminalProfile! : DEFAULT_PROFILE);
	type Group = { key: string; label: string; config?: TerminalProfile; rows: Row[] };
	const groups = $derived.by<Group[]>(() => {
		if (group === 'none') return [{ key: '', label: '', rows: sorted }];
		if (group === 'room') {
			const rooms = [...new Set(sorted.map((t) => t.zone ?? ''))].sort((a, b) => (a === '' ? 1 : b === '' ? -1 : a.localeCompare(b)));
			return rooms.map((z) => ({ key: z, label: z || m.things_no_room(), rows: sorted.filter((t) => (t.zone ?? '') === z) }));
		}
		const active = sorted.filter((t) => t.status === 'active');
		const idle = sorted.filter((t) => t.status !== 'active');
		return [
			...termProfiles.map((p) => ({ key: p.id, label: p.name, config: p, rows: active.filter((t) => configOf(t) === p.id) })).filter((g) => showEmpty || g.rows.length),
			// No default configuration listed (an old auth): its terminals still show.
			...(termProfiles.some((p) => p.id === DEFAULT_PROFILE) || !active.length ? [] : [{ key: ' default', label: m.terminal_profile_default(), rows: active.filter((t) => configOf(t) === DEFAULT_PROFILE) }]),
			...(idle.length ? [{ key: ' idle', label: m.terminals_idle(), rows: idle }] : [])
		];
	});
	const unused = $derived(termProfiles.filter((p) => !terminals.some((t) => t.status === 'active' && configOf(t) === p.id)));
	// A configuration in a line: format, theme and aspect, start page, pages.
	const configFacts = (p: TerminalProfile) => {
		const theme = themes.find((x) => x.id === p.theme);
		const aspect = p.theme ? (theme?.aspects?.find((a) => a.id === p.aspect)?.name ?? p.aspect) : (baseAspects.find((a) => a.id === p.aspect)?.name() ?? p.aspect);
		const home = app.pages.find((x) => x.id === p.homePage)?.title ?? pagesOf(p.id)[0]?.title;
		return [formatName(p.format), `${p.theme ? (theme?.name ?? p.theme) : 'Base'} · ${aspect}`, home && m.terminals_config_home({ page: home }), m.profiles_pages({ count: pagesOf(p.id).length })].filter(Boolean).join(' · ');
	};
	const minutesLeft = (r: PendingRequest) => Math.max(1, Math.round((r.expires - Date.now() / 1000) / 60));
	// An active terminal renews its token every few hours: 3 days of silence is news.
	const STALE = 3 * 86400;
	const staleDays = (t: TerminalRecord) => (t.status === 'active' && t.lastSeen && Date.now() / 1000 - t.lastSeen > STALE ? Math.floor((Date.now() / 1000 - t.lastSeen) / 86400) : 0);

	// Polled: a terminal enrolls or reports its screen while this list is open.
	// ponytail: 3 s poll, a push from auth if it ever weighs.
	onMount(() => {
		load();
		const timer = setInterval(load, 3000);
		return () => clearInterval(timer);
	});

	async function load() {
		try {
			const [records, config, people, open] = await Promise.all([client.terminalRecords(), loadScreenConfig(), client.profiles(), client.enrollmentRequests()]);
			themes = (await client.themes().catch(() => [])).filter((t) => !t.error);
			requests = open;
			termProfiles = config.terminalProfiles;
			terminals = records.map((t) => ({ ...t, screen: config.terminals.find((s) => s.id === t.id) }));
			profiles = people.filter((p) => (p.level ?? 9) > 0);
			loadError = '';
		} catch (e) {
			loadError = m.load_error({ detail: detail(e) });
		}
		// The section a link asked for (« À traiter »), once the first read drew it.
		if (!loaded && location.hash) requestAnimationFrame(() => document.getElementById(location.hash.slice(1))?.scrollIntoView());
		loaded = true;
	}

	function open(t: Row) {
		editing = t;
		draft = {
			name: editing.name,
			type: editing.type,
			zone: editing.zone ?? '',
			floor: editing.floor,
			roomOnly: editing.roomOnly,
			owner: editing.owner ?? 0,
			screen: editing.screen?.type ?? '',
			home: editing.screen?.homePage ?? '',
			profile: editing.screen?.terminalProfile ?? '',
			aspect: editing.screen?.aspect ?? ''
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
		// Settings that are in the terminal's tokens make auth revoke them: sent only when
		// changed, and after the screen, so editing this very terminal does not lose the rest.
		const before = { name: editing.name, zone: editing.zone ?? '', floor: editing.floor, roomOnly: !!editing.roomOnly, owner: editing.owner ?? 0 };
		const changed = (Object.keys(settings) as (keyof typeof settings)[]).some((k) => settings[k] !== before[k]);
		try {
			if (editing.status === 'active') await client.setScreen(editing.id, draft.screen, draft.home, draft.profile, draft.aspect);
			if (changed) await client.updateTerminal(editing.id, settings);
			error = '';
			status = m.terminal_saved({ name: settings.name });
			editing = null;
			await load();
		} catch (err) {
			status = '';
			error = m.edit_failed({ detail: detail(err) });
		}
	}

	async function act(t: Row, op: 'block' | 'unblock' | 'reset-counter') {
		try {
			await client.terminalOp(t.id, op);
			error = '';
			status = ({ block: m.terminal_blocked, unblock: m.terminal_unblocked, 'reset-counter': m.terminal_counter_reset })[op]({ name: t.name });
			await load();
		} catch (err) {
			status = '';
			error = m.edit_failed({ detail: detail(err) });
		}
	}

	async function enrolled(t: TerminalRecord) {
		enrolling = null;
		error = '';
		status = m.enroll_admin_done({ name: t.name });
		await load();
	}

	async function makeValidator(pin: string) {
		const t = validatorFor!;
		await client.setValidator(t.id, pin);
		validatorFor = null;
		error = '';
		status = m.validator_done({ name: t.name });
		await load();
	}

	async function unmakeValidator(t: Row) {
		try {
			await client.removeValidator(t.id);
			error = '';
			status = m.terminal_validator_removed({ name: t.name });
			await load();
		} catch (err) {
			status = '';
			error = m.edit_failed({ detail: detail(err) });
		}
	}

	async function bioDone(text: string) {
		bioFor = null;
		error = '';
		status = text;
		await load();
	}

	async function revokeAll(pin: string) {
		const { revoked } = await client.revokeAll(pin);
		revoking = false;
		error = '';
		status = m.revoke_all_done({ count: revoked });
		await load();
	}

	async function remove() {
		const t = deleting!;
		deleting = null;
		try {
			await client.deleteTerminal(t.id);
			error = '';
			status = m.terminal_deleted({ name: t.name });
			await load();
		} catch (err) {
			status = '';
			error = m.edit_failed({ detail: detail(err) });
		}
	}
</script>

<PageHeader title={m.nav_terminals()} intro={m.terminals_intro()}>
	<Button variant="outline" onclick={() => dialogs?.create()}><PlusIcon />{m.profiles_new()}</Button>
</PageHeader>
<p role="status" class="flex items-center gap-3 rounded-lg bg-success/15 px-4 py-3 font-semibold text-success empty:hidden">
	{#if status}<CircleCheckIcon class="size-6 shrink-0" aria-hidden="true" />{status}{/if}
</p>
<div role="alert" class="grid gap-2 empty:hidden">
	{#if error}<p class="font-semibold text-destructive">{error}</p>{/if}
	{#if loadError}<p class="font-semibold text-destructive">{loadError}</p>{/if}
</div>

{#if bioPending.length}
	<section aria-labelledby="bio" class="grid gap-3">
		<div class="flex flex-wrap items-baseline gap-x-4 gap-y-1">
			<h2 id="bio" class="text-lg font-bold">{m.bio_heading({ count: bioPending.length })}</h2>
			<p class="text-muted-foreground">{m.bio_intro()}</p>
		</div>
		{#each bioPending as t (t.id)}
			<div class="flex flex-wrap items-center gap-4 rounded-xl border-2 border-warning bg-card px-5 py-4">
				<ScanFaceIcon class="size-7 shrink-0 text-warning" aria-hidden="true" />
				<div class="grid flex-[1_1_20rem] gap-1">
					<p class="text-lg font-bold">{t.name}</p>
					<p class="text-muted-foreground">
						{m.bio_row({ time: time(t.bioPending!.since) })}
						<span class="font-mono font-bold text-foreground">{print(t.bioPending!.print)}</span>
					</p>
				</div>
				<Button onclick={() => (bioFor = t)}>{m.bio_check()}<span class="sr-only"> {t.name}</span></Button>
			</div>
		{/each}
	</section>
{/if}

{#if requests.length}
	<section aria-labelledby="requests" class="grid gap-3">
		<div class="flex flex-wrap items-baseline gap-x-4 gap-y-1">
			<h2 id="requests" class="text-lg font-bold">{m.requests_heading({ count: requests.length })}</h2>
			<p class="text-muted-foreground">{m.requests_intro()}</p>
		</div>
		{#each requests as r (r.id)}
			<div class="flex flex-wrap items-center gap-4 rounded-xl border bg-card px-5 py-4">
				<div class="grid flex-[1_1_20rem] gap-1">
					<p class="text-lg font-bold">{m.request_title({ time: time(r.created) })}</p>
					<p class="text-muted-foreground">{[r.device, m.request_expires({ minutes: minutesLeft(r) })].filter(Boolean).join(' · ')}</p>
				</div>
				<Button onclick={() => (enrolling = { request: r.id })}>{m.request_enter()}</Button>
			</div>
		{/each}
		<p class="text-sm text-muted-foreground">{m.request_ignore()}</p>
	</section>
{/if}

{#snippet fleet(rows: Row[])}
	<div class="overflow-hidden rounded-xl border bg-card">
		<Table.Root>
			<Table.Header>
				<Table.Row>
					<Table.Head>{m.terminal_col()}</Table.Head>
					<!-- Narrow window (F36): name, state and actions only; the rest is in the terminal's sheet. -->
					<Table.Head class="hidden md:table-cell">{m.terminal_kind()}</Table.Head>
					<Table.Head class="hidden md:table-cell">{m.terminal_zone()}</Table.Head>
					{#if group !== 'config'}<Table.Head class="hidden md:table-cell">{m.terminal_profile()}</Table.Head>{/if}
					<Table.Head>{m.terminal_state()}</Table.Head>
					<Table.Head><span class="sr-only">{m.coordinator_actions()}</span></Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each rows as t (t.id)}
					{@const stale = staleDays(t)}
					<Table.Row>
						<Table.Head scope="row" class="whitespace-normal">
							<Button variant="link" class="h-auto min-h-(--control-h) p-0 text-base font-semibold underline" onclick={() => open(t)}>{t.name}</Button>
							{#if t.id === app.terminal?.id}<span class="font-normal text-muted-foreground"> {m.terminal_this()}</span>{/if}
							{#if t.validator}<span class="ml-1 rounded-full bg-primary px-2 py-0.5 text-sm font-semibold text-primary-foreground">{m.terminal_validator()}</span>{/if}
						</Table.Head>
						<Table.Cell class="hidden md:table-cell">{kindName(t.type)}</Table.Cell>
						<Table.Cell class="hidden md:table-cell">{t.zone || '—'}</Table.Cell>
						{#if group !== 'config'}<Table.Cell class="hidden md:table-cell">{t.status === 'active' ? profileName(t) : '—'}</Table.Cell>{/if}
						<Table.Cell class="min-w-36 whitespace-normal">
							{#if t.status === 'blocked'}
								<span class="inline-flex items-center gap-2 rounded-full bg-destructive/10 px-2.5 py-1 font-semibold text-destructive">{statusName('blocked')}</span>
							{:else if stale}
								<span class="inline-flex items-center gap-2 rounded-lg bg-warning/10 px-2.5 py-1 font-semibold text-warning">
									<TriangleAlertIcon class="size-4" aria-hidden="true" />{m.terminal_stale({ days: stale })}
								</span>
							{:else if t.bioPending}
								<span class="inline-flex items-center gap-2 rounded-lg bg-warning/10 px-2.5 py-1 font-semibold text-warning">{m.terminal_bio_pending()}</span>
								<span class="text-muted-foreground"> · {m.terminal_bio_ordinary()}</span>
							{:else if t.status === 'active'}
								<span class="inline-flex items-center gap-2 font-semibold text-success"><span class="size-2.5 rounded-full bg-success" aria-hidden="true"></span>{statusName('active')}</span>
								{#if t.lastSeen}<span class="text-muted-foreground"> · {m.terminal_seen({ when: ago(t.lastSeen) })}</span>{/if}
							{:else}
								<span class="text-muted-foreground">{statusName(t.status)}</span>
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
										<!-- Never this computer: its key carries the admin session (auth refuses it too). -->
										{#if t.id !== app.terminal?.id}<DropdownMenu.Item onSelect={() => (enrolling = { existing: t })}>{m.terminal_reenroll()}</DropdownMenu.Item>{/if}
										{#if t.type === 'phone' && t.status === 'active'}
											{#if t.validator}
												<DropdownMenu.Item onSelect={() => unmakeValidator(t)}>{m.terminal_unmake_validator()}</DropdownMenu.Item>
											{:else}
												<DropdownMenu.Item onSelect={() => (validatorFor = t)}>{m.terminal_make_validator()}</DropdownMenu.Item>
											{/if}
										{/if}
										{#if t.status === 'active'}
											<DropdownMenu.Item onSelect={() => act(t, 'reset-counter')}>{m.terminal_reset_counter()}</DropdownMenu.Item>
											<!-- Never this computer: blocking or deleting it would end the session it carries. -->
											{#if t.id !== app.terminal?.id}<DropdownMenu.Item onSelect={() => act(t, 'block')}>{m.terminal_block()}</DropdownMenu.Item>{/if}
										{:else if t.status === 'blocked'}
											<DropdownMenu.Item onSelect={() => act(t, 'unblock')}>{m.terminal_unblock()}</DropdownMenu.Item>
										{/if}
										{#if t.id !== app.terminal?.id}
											<DropdownMenu.Separator />
											<DropdownMenu.Item variant="destructive" onSelect={() => (deleting = t)}>{m.terminal_delete()}</DropdownMenu.Item>
										{/if}
									</DropdownMenu.Group>
								</DropdownMenu.Content>
							</DropdownMenu.Root>
						</Table.Cell>
					</Table.Row>
				{:else}
					<Table.Row><Table.Cell colspan={6} class="text-muted-foreground">{#if loaded}{m.thing_none()}{:else}<span class="flex items-center gap-2"><Spinner aria-hidden="true" />{m.loading()}</span>{/if}</Table.Cell></Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
	</div>
{/snippet}

{#if !requests.length}<p class="max-w-prose text-muted-foreground">{m.terminals_add_how()}</p>{/if}

<section aria-labelledby="fleet" class="grid gap-4">
	<div class="flex flex-wrap items-center gap-x-4 gap-y-2">
		<h2 id="fleet" class="text-lg font-bold">{m.terminals_park({ count: sorted.length })}</h2>
		<ToggleGroup.Root type="single" variant="outline" value={group} onValueChange={(v) => (group = v || 'config')} aria-label={m.terminals_group()}>
			<ToggleGroup.Item value="config">{m.group_config()}</ToggleGroup.Item>
			<ToggleGroup.Item value="room">{m.group_room()}</ToggleGroup.Item>
			<ToggleGroup.Item value="none">{m.group_none()}</ToggleGroup.Item>
		</ToggleGroup.Root>
	</div>
	{#each groups as g, i (g.key)}
		{#if g.label}
			<section aria-labelledby="fleet-{i}" class="grid gap-2">
				<div class="flex flex-wrap items-center gap-x-3 gap-y-1">
					<h3 id="fleet-{i}" class="text-base font-bold">
						{g.label}{#if g.config?.id === DEFAULT_PROFILE}<span class="font-normal text-muted-foreground">{' · '}{m.terminal_profile_default().toLowerCase()}</span>{/if}
						{#if !g.config}<span class="font-normal text-muted-foreground">({g.rows.length})</span>{/if}
					</h3>
					{#if g.config}
						{@const c = g.config}
						<p class="text-muted-foreground">{configFacts(c)}</p>
						<span class="ml-auto flex gap-2">
							<Button variant="outline" size="sm" onclick={() => dialogs?.edit(c)}>{m.terminal_edit()}<span class="sr-only"> {c.name}</span></Button>
							{#if c.id !== DEFAULT_PROFILE}
								<Button variant="outline" size="sm" class="border-destructive text-destructive" onclick={() => dialogs?.remove(c)}>{m.profiles_delete()}<span class="sr-only"> {c.name}</span></Button>
							{/if}
						</span>
					{/if}
				</div>
				{#if g.rows.length}{@render fleet(g.rows)}{:else}<p class="text-muted-foreground">{m.terminals_config_empty()}</p>{/if}
			</section>
		{:else}
			{@render fleet(g.rows)}
		{/if}
	{/each}
	{#if group === 'config' && unused.length && !showEmpty}
		<p class="text-muted-foreground">
			{m.terminals_config_unused({ names: unused.map((p) => p.name).join(', ') })}
			<Button variant="link" class="h-auto min-h-(--control-h) p-0 text-base underline" onclick={() => (showEmpty = true)}>{m.people_levels_show()}</Button>
		</p>
	{/if}
</section>

<TerminalProfiles bind:this={dialogs} {themes} changed={async (done) => { status = done; await load(); }} />

<section aria-labelledby="revoke" class="flex flex-wrap items-center gap-4 rounded-xl border border-destructive bg-card px-5 py-4">
	<div class="grid flex-[1_1_22rem] gap-1">
		<h2 id="revoke" class="text-lg font-bold">{m.revoke_all_heading()}</h2>
		<p class="text-muted-foreground">{m.revoke_all_text()}</p>
	</div>
	<Button variant="outline" class="border-destructive text-destructive" onclick={() => (revoking = true)}>{m.revoke_all_button()}</Button>
</section>

<RequestDialog
	open={enrolling !== null}
	{requests}
	request={enrolling?.request}
	existing={enrolling?.existing ?? null}
	{profiles}
	onclose={() => (enrolling = null)}
	ondone={enrolled}
/>

<Dialog.Root open={validatorFor !== null} onOpenChange={(o) => !o && !validatorBusy && (validatorFor = null)}>
	<Dialog.Content class="gap-5 sm:max-w-lg" showCloseButton={false}>
		<Dialog.Header>
			<Dialog.Title class="text-xl">{m.validator_heading({ name: validatorFor?.name ?? '' })}</Dialog.Title>
			<Dialog.Description>{m.validator_text()}</Dialog.Description>
		</Dialog.Header>
		<YubikeyPrompt sign={makeValidator} back={{ label: m.edit_cancel(), run: () => (validatorFor = null) }} bind:busy={validatorBusy} />
	</Dialog.Content>
</Dialog.Root>

<BioDialog terminal={bioFor} owner={ownerName(bioFor)} onclose={() => (bioFor = null)} ondone={bioDone} />

<Dialog.Root open={revoking} onOpenChange={(o) => !o && !revokeBusy && (revoking = false)}>
	<Dialog.Content class="gap-5 sm:max-w-lg" showCloseButton={false}>
		<Dialog.Header>
			<Dialog.Title class="text-xl">{m.revoke_all_heading()}</Dialog.Title>
			<Dialog.Description>{m.revoke_all_text()}</Dialog.Description>
		</Dialog.Header>
		<YubikeyPrompt
			sign={revokeAll}
			action={m.revoke_all_confirm({ count: terminals.filter((t) => t.id !== app.terminal?.id).length })}
			back={{ label: m.edit_cancel(), run: () => (revoking = false) }}
			bind:busy={revokeBusy}
		/>
	</Dialog.Content>
</Dialog.Root>

<Sheet.Root open={editing !== null} onOpenChange={(o) => !o && (editing = null)}>
	<Sheet.Content side="right">
		{#if editing}
			<form onsubmit={save} class="flex h-full flex-col gap-4 overflow-y-auto">
				<Sheet.Header>
					<Sheet.Title>{editing.name}</Sheet.Title>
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
							<ZoneInput id="t-zone" bind:value={draft.zone} describedby="t-zone-help" />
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
							{#each [1, 2, 3, 4, 5, 6, 7, 8, 9] as f (f)}<NativeSelect.Option value={String(f)}>{levelLabel(f)}</NativeSelect.Option>{/each}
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
							<Field.Label for="t-profile">{m.terminal_profile()}</Field.Label>
							<NativeSelect.Root id="t-profile" bind:value={draft.profile} class="w-full" aria-describedby="t-profile-help">
								<NativeSelect.Option value="">{m.terminal_profile_default()}</NativeSelect.Option>
								{#each fitting as p (p.id)}<NativeSelect.Option value={p.id}>{p.name} · {formatName(p.format)}</NativeSelect.Option>{/each}
							</NativeSelect.Root>
							<Field.Description id="t-profile-help">{m.terminal_profile_help()}</Field.Description>
						</Field.Field>
						<Field.Field>
							<Field.Label for="t-aspect">{m.terminal_aspect()}</Field.Label>
							<NativeSelect.Root id="t-aspect" bind:value={draft.aspect} class="w-full" aria-describedby="t-aspect-help">
								<NativeSelect.Option value="">{m.terminal_aspect_profile({ name: profileAspectName })}</NativeSelect.Option>
								{#each aspectChoices as a (a.id)}<NativeSelect.Option value={a.id}>{a.name}</NativeSelect.Option>{/each}
							</NativeSelect.Root>
							<Field.Description id="t-aspect-help">{m.terminal_aspect_help()}</Field.Description>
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
