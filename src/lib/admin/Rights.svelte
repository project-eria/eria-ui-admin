<script lang="ts">
	// Rights (admin session, AUTH-DESIGN §2.4, §2.5, F106), kept by auth. A
	// Thing that sends its TD waits here until the admin adopts it; then each
	// of its functions requires a level per place (in the room, in the house,
	// outside) and, for a command, a confirmation. Defaults come from the
	// capabilities; an unclassified function is closed to everyone. A state of
	// the house (away…) may only close more. The simulator answers « would
	// this terminal be allowed? », or this app, with the decision of the
	// Things, and names the grant that allowed it.
	import { onMount } from 'svelte';
	import ShieldCheckIcon from '@lucide/svelte/icons/shield-check';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { client, type AppRecord, type Profile, type Rule, type Simulation, type TerminalRecord, type ThingRights } from '#lib/client/eria.ts';
	import { levelLabel } from '#lib/time.ts';
	import { functionLabel, grantLabel } from '#lib/grants.ts';
	import { m } from '#lib/paraglide/messages.js';

	let things = $state<ThingRights[]>([]);
	// The apps that sign the Things' descriptions (step 3d): "Provided by".
	let apps = $state<AppRecord[]>([]);
	const appOf = (t: ThingRights) => apps.find((a) => a.id === t.app);
	let contexts = $state<{ id: string; label: string }[]>([]);
	let status = $state('');
	let error = $state('');
	let open = $state<ThingRights | null>(null);
	let shownState = $state(''); // '' = normal, else the state whose overrides are edited
	let zones = $state('');

	// Adoption (piste 8): the rooms a device says it is installed in, read
	// on the master (its devices' room: tags, through the inventory),
	// proposed in the field; only what the admin leaves there is saved. A
	// Go app gets no proposal: its node holds apps of several rooms.
	const ZONE = /^[a-z0-9-]{1,32}$/; // auth's grammar (SetZones), 8 at most
	let inventory = $state<{ id: string; host: string }[]>([]);
	let deviceTags = $state<Record<string, string[]>>({});
	let adopting = $state<{ t: ThingRights; zones: string; proposed: string[]; ignored: string[] } | null>(null);
	function roomsOf(t: ThingRights): { proposed: string[]; ignored: string[] } {
		const host = inventory.find((e) => 'urn:' + e.id === t.id)?.host ?? '';
		const rooms = (deviceTags[host] ?? []).filter((g) => g.startsWith('room:')).map((g) => g.slice(5));
		const proposed = rooms.filter((r) => ZONE.test(r)).slice(0, 8);
		return { proposed, ignored: rooms.filter((r) => !proposed.includes(r)) };
	}
	function askAdopt(t: ThingRights) {
		const { proposed, ignored } = roomsOf(t);
		adopting = { t, zones: proposed.join(', '), proposed, ignored };
	}
	async function adopt(e: SubmitEvent) {
		e.preventDefault();
		const a = adopting!;
		adopting = null;
		const list = a.zones.split(',').map((z) => z.trim()).filter(Boolean);
		try {
			await client.adoptThing(a.t.id);
		} catch (err) {
			error = m.rights_failed({ detail: detail(err) });
			return;
		}
		// Adopted first: a failure here leaves it in no room (remote), visible in Rights.
		await act(async () => {
			if (list.length) await client.setZones(a.t.id, list);
		}, m.rights_adopted({ name: a.t.title }));
	}

	const waiting = $derived(things.filter((t) => !t.adopted));
	const adopted = $derived(things.filter((t) => t.adopted));
	const unsigned = $derived(adopted.filter((t) => !t.app).length);
	// Devices of the same title show their id below it.
	const sameTitle = (t: { title: string }) => adopted.filter((o) => o.title === t.title).length > 1;
	const detail = (e: unknown) => (e instanceof Error ? e.message : String(e));
	const places = [m.rights_local, m.rights_remote, m.rights_outside];
	const confirms = ['never', 'outside', 'remote', 'always'] as const;
	const confirmLabel = (c: string) => (<Record<string, () => string>>{ never: m.rights_confirm_never, outside: m.rights_confirm_outside, remote: m.rights_confirm_remote, always: m.rights_confirm_always })[c]?.() ?? c;
	// Short in the grid: the help says a lower level gives more rights.
	const levelText = (l: number) => (l === 0 ? m.rights_nobody() : String(l));

	const isCommand = (key: string) => !key.endsWith('/read');

	/** The rule shown for a function: the override of the state, else the admin's, else the default. */
	function ruleOf(t: ThingRights, key: string): { rule: Rule; source: 'state' | 'admin' | 'default' | 'none' } {
		if (shownState && t.states?.[shownState]?.[key]) return { rule: t.states[shownState][key], source: 'state' };
		if (t.rules[key]) return { rule: t.rules[key], source: 'admin' };
		if (t.defaults[key]) return { rule: t.defaults[key], source: 'default' };
		return { rule: { l: [0, 0, 0], c: isCommand(key) ? 'remote' : undefined }, source: 'none' };
	}

	async function load() {
		try {
			const [list, config, owners] = await Promise.all([
				client.thingRights(),
				client.adminCall<{ contexts?: { id: string; label: string }[] }>('GET', '/v1/config'),
				client.apps()
			]);
			things = list;
			apps = owners;
			// The master's view of the devices, for the rooms proposed at adoption.
			const [inv, devices] = await Promise.all([
				client.masterRead('inventory').catch(() => []),
				client.masterRead('devices').catch(() => ({}))
			]);
			inventory = (inv ?? []) as { id: string; host: string }[];
			deviceTags = Object.fromEntries(Object.entries((devices ?? {}) as Record<string, { tags?: string[] }>).map(([id, d]) => [id, d.tags ?? []]));
			contexts = config.contexts ?? [];
			if (open) open = list.find((t) => t.id === open!.id) ?? null;
			error = '';
		} catch (e) {
			error = m.load_error({ detail: detail(e) });
		}
	}
	onMount(load);

	async function act(run: () => Promise<void>, done: string) {
		try {
			await run();
			status = done;
			await load();
		} catch (e) {
			error = m.rights_failed({ detail: detail(e) });
		}
	}

	function show(t: ThingRights) {
		open = t;
		shownState = '';
		zones = t.zones.join(', ');
	}

	function setLevel(t: ThingRights, key: string, i: number, value: number) {
		const rule = structuredClone($state.snapshot(ruleOf(t, key).rule)) as Rule;
		rule.l[i] = value;
		if (shownState) delete rule.c;
		else if (isCommand(key) && !rule.c) rule.c = 'never';
		void act(() => client.setRule(t.id, key, rule, shownState), m.rights_saved({ name: functionLabel(key) }));
	}
	function setConfirm(t: ThingRights, key: string, c: Rule['c']) {
		const rule = structuredClone($state.snapshot(ruleOf(t, key).rule)) as Rule;
		rule.c = c;
		void act(() => client.setRule(t.id, key, rule), m.rights_saved({ name: functionLabel(key) }));
	}

	// --- Simulator ---
	let terminals = $state<TerminalRecord[]>([]);
	let profiles = $state<Profile[]>([]);
	let sim = $state({ app: '', terminal: '', profile: 0, out: false, thing: '', key: '' });
	// « Who »: signed out, a profile, or an app (its service token, no terminal).
	const who = $derived(sim.app ? `app:${sim.app}` : String(sim.profile));
	function setWho(v: string) {
		sim.app = v.startsWith('app:') ? v.slice(4) : '';
		sim.profile = sim.app ? 0 : Number(v);
	}
	let result = $state<Simulation | null>(null);
	let simError = $state('');
	onMount(async () => {
		[terminals, profiles] = await Promise.all([client.terminalRecords().catch(() => []), client.profiles().catch(() => [])]);
	});
	/** Why a step refuses, in words; the technical reason otherwise. */
	const stepText = (r: Simulation) =>
		(<Record<number, () => string>>{ 3: m.rights_step_3, 4: m.rights_step_4, 5: m.rights_step_5, 7: m.rights_step_7, 8: m.rights_step_8 })[r.step]?.() ?? r.reason;
	const simThing = $derived(adopted.find((t) => t.id === sim.thing));
	async function simulate(e: SubmitEvent) {
		e.preventDefault();
		simError = '';
		result = null;
		try {
			result = await client.simulate($state.snapshot(sim));
		} catch (err) {
			simError = m.rights_failed({ detail: detail(err) });
		}
	}
</script>

<div class="grid gap-1">
	<h1 class="text-2xl font-bold">{m.nav_rights()}</h1>
	<p class="text-muted-foreground">{m.rights_intro()}</p>
</div>
<p class="sr-only" role="status">{status}</p>
<div role="alert">{#if error}<p class="font-semibold text-destructive">{error}</p>{/if}</div>

{#if waiting.length}
	<section aria-labelledby="rights-new" class="grid gap-2">
		<h2 id="rights-new" class="text-xl font-bold">{m.rights_new()}</h2>
		<p class="text-muted-foreground">{m.rights_new_text()}</p>
		<ul class="grid gap-2">
			{#each waiting as t (t.id)}
				<li class="flex flex-wrap items-center gap-3 rounded-lg border bg-card p-3">
					<div class="mr-auto grid">
						<span class="font-semibold">{t.title || t.id}</span>
						<span class="font-mono text-sm text-muted-foreground">{t.id}</span>
						<span class="text-sm">{t.seenTypes.length ? t.seenTypes.join(', ') : m.rights_no_type()}{#if roomsOf(t).proposed.length} · {m.rights_installed_in({ rooms: roomsOf(t).proposed.join(', ') })}{/if}</span>
					</div>
					<Button variant="outline" onclick={() => act(() => client.forgetThingRights(t.id), m.rights_forgotten({ name: t.title }))}>{m.rights_forget()}</Button>
					<Button onclick={() => askAdopt(t)}>{m.rights_adopt_ask()}<span class="sr-only"> {t.title}</span></Button>
				</li>
			{/each}
		</ul>
	</section>
{/if}

<section aria-labelledby="rights-things" class="grid gap-2">
	<h2 id="rights-things" class="text-xl font-bold">{m.rights_things()}</h2>
	{#if unsigned}
		<p class="flex items-center gap-3 rounded-lg bg-warning/10 px-4 py-3 text-warning">
			<TriangleAlertIcon class="size-5 shrink-0" aria-hidden="true" /><span><strong>{m.rights_unsigned({ count: unsigned })}</strong> {m.rights_unsigned_text()}</span>
		</p>
	{/if}
	{#if adopted.length}<p class="text-sm text-muted-foreground">{m.rights_legend()}</p>{/if}
	<div class="overflow-hidden rounded-lg border bg-card">
		<Table.Root>
			<Table.Header>
				<Table.Row>
					<Table.Head>{m.rights_thing()}</Table.Head>
					<Table.Head>{m.rights_zones()}</Table.Head>
					<Table.Head>{m.rights_provider()}<span class="block text-sm font-normal text-muted-foreground">{m.rights_provider_help()}</span></Table.Head>
					<Table.Head>{m.rights_functions()}</Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each adopted as t (t.id)}
					{@const unclassified = t.functions.filter((k) => ruleOf(t, k).source === 'none').length}
					<Table.Row>
						<Table.Head scope="row">
							<Button variant="link" class="h-auto min-h-(--control-h) p-0 text-base font-semibold underline" onclick={() => show(t)}>{t.title || t.id}</Button>
							{#if t.title && sameTitle(t)}<span class="block font-mono text-sm font-normal text-muted-foreground">{t.id.replace(/^urn:/, '')}</span>{/if}
						</Table.Head>
						<Table.Cell>{t.zones.join(', ') || '—'}</Table.Cell>
						<Table.Cell>
							{#if !t.app}
								<Badge variant="outline" class="border-warning text-warning">{m.rights_no_app()}<span class="sr-only">: {m.rights_no_app_why()}</span></Badge>
							{:else}
								{@const owner = appOf(t)}
								<a href="/apps" class="underline underline-offset-4">{owner?.app ?? t.app}</a>
								{#if owner?.kid === ''}<Badge variant="outline" class="ml-2 border-destructive text-destructive">{m.rights_app_cut()}<span class="sr-only">: {m.rights_app_cut_why()}</span></Badge>{/if}
							{/if}
						</Table.Cell>
						<Table.Cell>
							{t.functions.length}
							{#if unclassified}<Badge variant="outline" class="ml-2 border-warning text-warning">{m.rights_unclassified_n({ n: unclassified })}<span class="sr-only">: {m.rights_unclassified_why()}</span></Badge>{/if}
							{#if t.types.join() !== t.seenTypes.join()}<Badge variant="outline" class="ml-2 border-warning text-warning">{m.rights_types_changed()}<span class="sr-only">: {m.rights_types_changed_why()}</span></Badge>{/if}
						</Table.Cell>
					</Table.Row>
				{:else}
					<Table.Row><Table.Cell colspan={4} class="text-muted-foreground">{m.rights_none()}</Table.Cell></Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
	</div>
</section>

<Card.Root>
	<form onsubmit={simulate}>
		<Card.Header>
			<Card.Title><h2 class="text-xl font-bold">{m.rights_sim()}</h2></Card.Title>
			<Card.Description>{m.rights_sim_text()}</Card.Description>
		</Card.Header>
		<Card.Content class="grid gap-4 sm:grid-cols-2">
			<Field.Field>
				<Field.Label for="sim-term">{m.rights_sim_terminal()}</Field.Label>
				<NativeSelect.Root id="sim-term" class="w-full" bind:value={sim.terminal} required={!sim.app} disabled={!!sim.app}>
					<NativeSelect.Option value="">—</NativeSelect.Option>
					{#each terminals.filter((x) => x.status === 'active') as x (x.id)}<NativeSelect.Option value={x.id}>{x.name}{x.zone ? ` (${x.zone})` : ''}</NativeSelect.Option>{/each}
				</NativeSelect.Root>
			</Field.Field>
			<Field.Field>
				<Field.Label for="sim-profile">{m.rights_sim_profile()}</Field.Label>
				<NativeSelect.Root id="sim-profile" class="w-full" value={who} onchange={(e) => setWho(e.currentTarget.value)}>
					<NativeSelect.Option value="0">{m.rights_sim_signed_out()}</NativeSelect.Option>
					{#each profiles.filter((p) => (p.level ?? 9) > 0) as p (p.id)}<NativeSelect.Option value={String(p.id)}>{p.name} ({levelLabel(p.level ?? 9)})</NativeSelect.Option>{/each}
					{#each apps.filter((a) => a.kid && a.node !== a.app) as a (a.id)}<NativeSelect.Option value="app:{a.id}">{m.rights_sim_app({ name: a.app })}</NativeSelect.Option>{/each}
				</NativeSelect.Root>
			</Field.Field>
			<Field.Field>
				<Field.Label for="sim-thing">{m.rights_thing()}</Field.Label>
				<NativeSelect.Root id="sim-thing" class="w-full" bind:value={sim.thing} onchange={() => (sim.key = '')} required>
					<NativeSelect.Option value="">—</NativeSelect.Option>
					{#each adopted as t (t.id)}<NativeSelect.Option value={t.id}>{t.title || t.id}</NativeSelect.Option>{/each}
				</NativeSelect.Root>
			</Field.Field>
			<Field.Field>
				<Field.Label for="sim-key">{m.rights_function()}</Field.Label>
				<NativeSelect.Root id="sim-key" class="w-full" bind:value={sim.key} required>
					<NativeSelect.Option value="">—</NativeSelect.Option>
					{#each simThing?.functions ?? [] as k (k)}<NativeSelect.Option value={k}>{functionLabel(k)}</NativeSelect.Option>{/each}
				</NativeSelect.Root>
			</Field.Field>
			<Field.Field orientation="horizontal">
				<Checkbox id="sim-out" bind:checked={sim.out} />
				<Field.Label for="sim-out">{m.rights_sim_out()}</Field.Label>
			</Field.Field>
		</Card.Content>
		<Card.Footer class="flex-wrap gap-3">
			<Button type="submit"><ShieldCheckIcon />{m.rights_sim_run()}</Button>
			<div role="status" class="font-semibold">
				{#if result}
					<span class={result.allow ? 'text-success' : 'text-destructive'}>
						{result.allow ? m.rights_sim_allow({ level: result.level }) : m.rights_sim_deny({ step: result.step, reason: stepText(result), level: result.level })}
					</span>
					{#if result.grant}<span class="block font-normal text-foreground">{m.rights_sim_grant({ grant: grantLabel(result.grant, things), step: result.withoutStep ?? 7 })}</span>{/if}
				{/if}
			</div>
			<p role="alert" class="font-semibold text-destructive empty:hidden">{simError}</p>
		</Card.Footer>
	</form>
</Card.Root>

<Dialog.Root open={open !== null} onOpenChange={(o) => !o && (open = null)}>
	<Dialog.Content class="sm:max-w-4xl">
		{#if open}
			{@const t = open}
			<Dialog.Header>
				<Dialog.Title>{m.rights_of({ name: t.title || t.id })}</Dialog.Title>
				<Dialog.Description>{m.rights_of_text()}</Dialog.Description>
			</Dialog.Header>
			<div class="grid gap-4">
				<form class="flex flex-wrap items-end gap-2" onsubmit={(e) => { e.preventDefault(); void act(() => client.setZones(t.id, zones.split(',').map((z) => z.trim()).filter(Boolean)), m.rights_zones_saved()); }}>
					<Field.Field class="min-w-60 flex-1">
						<Field.Label for="r-zones">{m.rights_zones()}</Field.Label>
						<Input id="r-zones" bind:value={zones} aria-describedby="r-zones-help" autocomplete="off" />
						<Field.Description id="r-zones-help">{m.rights_zones_help()}</Field.Description>
					</Field.Field>
					<Button type="submit" variant="outline">{m.profile_save()}</Button>
				</form>
				<Field.Field>
					<Field.Label for="r-state">{m.rights_state()}</Field.Label>
					<NativeSelect.Root id="r-state" class="w-full sm:w-80" bind:value={shownState} aria-describedby="r-state-help">
						<NativeSelect.Option value="">{m.rights_state_normal()}</NativeSelect.Option>
						{#each contexts as c (c.id)}<NativeSelect.Option value={c.id}>{m.rights_state_named({ name: c.label })}</NativeSelect.Option>{/each}
					</NativeSelect.Root>
					<Field.Description id="r-state-help">{shownState ? m.rights_state_help() : m.rights_normal_help()}</Field.Description>
				</Field.Field>
				<div class="max-h-[50vh] overflow-auto rounded-lg border">
					<Table.Root>
						<Table.Header>
							<Table.Row>
								<Table.Head>{m.rights_function()}</Table.Head>
								{#each places as p (p)}<Table.Head>{p()}</Table.Head>{/each}
								{#if !shownState}<Table.Head>{m.rights_confirm()}</Table.Head>{/if}
								<Table.Head><span class="sr-only">{m.master_actions()}</span></Table.Head>
							</Table.Row>
						</Table.Header>
						<Table.Body>
							{#each t.functions as key (key)}
								{@const r = ruleOf(t, key)}
								<Table.Row>
									<Table.Head scope="row">
										<span class="grid">
											<span class="font-semibold">{functionLabel(key)}</span>
											<span class="text-sm text-muted-foreground">
												{r.source === 'none' ? m.rights_unclassified() : r.source === 'default' ? m.rights_default() : r.source === 'state' ? m.rights_override() : m.rights_custom()}
											</span>
										</span>
									</Table.Head>
									{#each places as p, i (p)}
										<Table.Cell>
											<NativeSelect.Root aria-label={`${functionLabel(key)}, ${p()}`} value={String(r.rule.l[i])} onchange={(e) => setLevel(t, key, i, Number(e.currentTarget.value))}>
												{#each [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as l (l)}<NativeSelect.Option value={String(l)}>{levelText(l)}</NativeSelect.Option>{/each}
											</NativeSelect.Root>
										</Table.Cell>
									{/each}
									{#if !shownState}
										<Table.Cell>
											{#if isCommand(key)}
												<NativeSelect.Root aria-label={`${functionLabel(key)}, ${m.rights_confirm()}`} value={r.rule.c ?? 'never'} onchange={(e) => setConfirm(t, key, e.currentTarget.value as Rule['c'])}>
													{#each confirms as c (c)}<NativeSelect.Option value={c}>{confirmLabel(c)}</NativeSelect.Option>{/each}
												</NativeSelect.Root>
											{:else}—{/if}
										</Table.Cell>
									{/if}
									<Table.Cell>
										{#if (shownState ? r.source === 'state' : r.source === 'admin')}
											<Button variant="ghost" size="sm" onclick={() => act(() => client.setRule(t.id, key, null, shownState), m.rights_reset_done({ name: functionLabel(key) }))}>
												{m.rights_reset()}<span class="sr-only"> {functionLabel(key)}</span>
											</Button>
										{/if}
									</Table.Cell>
								</Table.Row>
							{/each}
						</Table.Body>
					</Table.Root>
				</div>
				<p class="text-sm text-muted-foreground">{m.rights_confirm_help()}</p>
			</div>
			<Dialog.Footer>
				<Button variant="outline" onclick={() => (open = null)}>{m.dismiss()}</Button>
			</Dialog.Footer>
		{/if}
	</Dialog.Content>
</Dialog.Root>

<Dialog.Root open={adopting !== null} onOpenChange={(o) => !o && (adopting = null)}>
	<Dialog.Content>
		{#if adopting}
			<form onsubmit={adopt} class="grid gap-4">
				<Dialog.Header>
					<Dialog.Title>{m.rights_adopt_title({ name: adopting.t.title || adopting.t.id })}</Dialog.Title>
					<Dialog.Description>{m.rights_adopt_text()}</Dialog.Description>
				</Dialog.Header>
				<Field.Field>
					<Field.Label for="adopt-zones">{m.rights_adopt_zones()}</Field.Label>
					<Input id="adopt-zones" bind:value={adopting.zones} autocomplete="off" aria-describedby="adopt-zones-help adopt-zones-from" />
					<Field.Description id="adopt-zones-help">{m.rights_zones_help()}</Field.Description>
				</Field.Field>
				<div id="adopt-zones-from" class="grid gap-1.5 rounded-lg bg-muted px-4 py-3">
					{#if adopting.proposed.length}
						<p><b>{m.rights_adopt_proposed()}</b> {m.rights_installed_in({ rooms: adopting.proposed.join(', ') })}</p>
						<p class="text-muted-foreground">{m.rights_adopt_check()}</p>
					{:else}
						<p>{m.rights_adopt_none()}</p>
					{/if}
					{#if adopting.ignored.length}
						<p class="text-muted-foreground">{m.rights_adopt_ignored({ tags: adopting.ignored.join(', ') })}</p>
					{/if}
				</div>
				<Dialog.Footer>
					<Button type="button" variant="outline" onclick={() => (adopting = null)}>{m.edit_cancel()}</Button>
					<Button type="submit">{m.rights_adopt()}</Button>
				</Dialog.Footer>
			</form>
		{/if}
	</Dialog.Content>
</Dialog.Root>
