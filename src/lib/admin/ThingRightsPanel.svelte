<script lang="ts">
	// The rights of one object (admin session, AUTH-DESIGN §2.4, §2.5, F106),
	// kept by auth: the « Droits » tab of its sheet. A
	// Thing that sends its TD waits here until the admin adopts it; then each
	// of its functions requires a level per place (in the room, in the house,
	// outside) and, for a command, a confirmation. Defaults come from the
	// capabilities; an unclassified function is closed to everyone. A state of
	// the house (away…) may only close more. The simulator answers « would
	// this terminal be allowed? », or this app, with the decision of the
	// Things, and names the grant that allowed it.
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import ChevronIcon from '@lucide/svelte/icons/chevron-right';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { client, type AppRecord, type GroupRights, type ModelRights, type Rule, type ThingRights } from '#lib/client/eria.ts';
	import AcceptModels from './AcceptModels.svelte';
	import { covered, functionLabel, functionVerb, grantLabel, splitKey } from '#lib/grants.ts';
	import { follow, coordinator } from './coordinator/coordinator.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { detail } from '#lib/errors.ts';
	import { levelLabel } from '#lib/time.ts';
	import { setLevelNames } from '#lib/levels.svelte.ts';
	import { Spinner } from '#lib/components/ui/spinner/index.js';

	// The object whose rights these are (its id).
	let { thing }: { thing: string } = $props();

	let things = $state<ThingRights[]>([]);
	let loaded = $state(false);
	const mine = $derived(things.find((t) => t.id === thing));
	// The apps that sign the Things' descriptions (step 3d): "Provided by".
	let apps = $state<AppRecord[]>([]);
	const appOf = (t: ThingRights) => apps.find((a) => a.id === t.app);
	let contexts = $state<{ id: string; label: string }[]>([]);
	let status = $state('');
	let error = $state('');
	let open = $state<ThingRights | null>(null);
	// Announced object asked to be forgotten; kept while the dialog closes.
	let forgetting = $state<ThingRights | null>(null);
	let forgetOpen = $state(false);
	let shownState = $state(''); // '' = normal, else the state whose overrides are edited
	let zones = $state('');
	let setpointDelay = $state(''); // seconds, empty = the default

	// Adoption (piste 8): the rooms a device says it is installed in, read
	// on the coordinator (its devices' room: tags, through the inventory),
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

	const places = [m.rights_local, m.rights_remote, m.rights_outside];
	const confirms = ['never', 'outside', 'remote', 'always'] as const;
	const confirmLabel = (c: string) => (<Record<string, () => string>>{ never: m.rights_confirm_never, outside: m.rights_confirm_outside, remote: m.rights_confirm_remote, always: m.rights_confirm_always })[c]?.() ?? c;
	// Short in the grid: the help says a lower level gives more rights.
	const levelText = (l: number) => (l === 0 ? m.rights_nobody() : String(l));
	// In the lists, the level's name too (Profils > Niveaux).
	const levelOption = (l: number) => (l === 0 ? m.rights_nobody() : levelLabel(l));

	const isCommand = (key: string) => !key.endsWith('/read');

	// Where a rule comes from (Modèles): the Thing's own, its set group's, its model's.
	let models = $state<ModelRights[]>([]);
	const modelOf = (t: ThingRights, key: string) => models.find((x) => t.types.includes(x.id) && x.functions.some((f) => f.key === key))?.id;
	const setGroupOf = (t: ThingRights, key: string) => (t.groups ?? []).find((g) => g.rule && !g.individual && g.functions.includes(key));
	function originLabel(t: ThingRights, key: string, source: string): string {
		if (source === 'none') {
			const model = modelOf(t, key);
			return model ? m.rights_model_unset({ model }) : m.rights_unclassified();
		}
		if (source === 'state') return m.rights_override();
		if (source === 'default') {
			const model = modelOf(t, key);
			return model ? m.rights_from_model({ model }) : m.rights_default();
		}
		const g = setGroupOf(t, key);
		return g ? m.rights_from_group({ name: g.title }) : m.rights_own();
	}

	/** The rule shown for a function: the override of the state, else the admin's, else the default. */
	function ruleOf(t: ThingRights, key: string): { rule: Rule; source: 'state' | 'admin' | 'default' | 'none' } {
		if (shownState && t.states?.[shownState]?.[key]) return { rule: t.states[shownState][key], source: 'state' };
		if (t.rules[key]) return { rule: t.rules[key], source: 'admin' };
		// A model not set gives None: closed, still unclassified (nobody decided).
		if (t.defaults[key] && t.defaults[key].l.some((l) => l !== 0)) return { rule: t.defaults[key], source: 'default' };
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
			// The names only label the levels: the page works without them.
			client.levels().then(setLevelNames, () => {});
			// The models name the origin of a default (Modèles): optional too.
			client.models().then((list) => (models = list), () => {});
			// The coordinator's view of the devices, for the rooms proposed at adoption.
			const [inv, devices] = await Promise.all([
				client.coordinatorRead('inventory').catch(() => []),
				client.coordinatorRead('devices').catch(() => ({}))
			]);
			inventory = (inv ?? []) as { id: string; host: string }[];
			deviceTags = Object.fromEntries(Object.entries((devices ?? {}) as Record<string, { tags?: string[] }>).map(([id, d]) => [id, d.tags ?? []]));
			contexts = config.contexts ?? [];
			// Its fields are filled once: a reload must not undo what is being typed.
			const now = list.find((t) => t.id === thing && t.adopted);
			if (now && !open) show(now);
			else open = now ?? null;
			loaded = true;
			error = '';
		} catch (e) {
			error = m.load_error({ detail: detail(e) });
		}
	}
	onMount(() => {
		const stop = follow(); // the deployments: the rights revoked from apps (step 6f)
		void load();
		return stop;
	});

	// What « Annuler » would run: the rule as it was before the last change.
	// A change here is in force at once (auth applies it), so each one can be
	// taken back from its confirmation.
	let undo = $state<(() => Promise<void>) | null>(null);
	async function act(run: () => Promise<void>, done: string, back: (() => Promise<void>) | null = null): Promise<boolean> {
		try {
			await run();
			status = done;
			error = '';
			undo = back;
			await load();
			return true;
		} catch (e) {
			status = '';
			undo = null;
			error = m.rights_failed({ detail: detail(e) });
			return false;
		}
	}
	const takeBack = () => undo && act(undo, m.rights_undone());
	// A list that could not save shows what is in force again, not the choice refused.
	const orRevert = (el: HTMLSelectElement, was: string) => (ok: boolean) => void (ok || (el.value = was));

	// The levels offered: those with a name, the one in force, nobody and 9
	// (critique F9: nine bare figures to choose from). All of them while no level is named.
	const offered = (current: number) => {
		const named = [1, 2, 3, 4, 5, 6, 7, 8].filter((l) => levelLabel(l) !== String(l));
		return named.length ? [...new Set([0, ...named, 9, current])].sort((a, b) => a - b) : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
	};
	// The rooms given to the other objects, to pick rather than recall.
	const knownZones = $derived([...new Set(things.flatMap((t) => t.zones ?? []))].sort());
	let zonesError = $state('');
	function saveZones(t: ThingRights) {
		const list = zones.split(',').map((z) => z.trim()).filter(Boolean);
		const bad = list.find((z) => !ZONE.test(z));
		zonesError = bad ? m.rights_zone_invalid({ zone: bad }) : list.length > 8 ? m.rights_zones_too_many() : '';
		if (!zonesError) void act(() => client.setZones(t.id, list), m.rights_zones_saved());
	}

	function show(t: ThingRights) {
		open = t;
		shownState = '';
		zones = t.zones.join(', ');
		setpointDelay = t.setpointTimeout ? String(t.setpointTimeout) : '';
	}

	// The rule to put back: the admin's own (or the state's), else none (its model's again).
	function previous(t: ThingRights, key: string): Rule | null {
		const r = ruleOf(t, key);
		return (shownState ? r.source === 'state' : r.source === 'admin') ? (structuredClone($state.snapshot(r.rule)) as Rule) : null;
	}
	function setLevel(t: ThingRights, key: string, i: number, el: HTMLSelectElement) {
		const before = previous(t, key);
		const state = shownState;
		const rule = structuredClone($state.snapshot(ruleOf(t, key).rule)) as Rule;
		const was = String(rule.l[i]);
		rule.l[i] = Number(el.value);
		if (shownState) delete rule.c;
		else if (isCommand(key) && !rule.c) rule.c = 'never';
		void act(() => client.setRule(t.id, key, rule, state), m.rights_saved({ name: functionLabel(key) }), () => client.setRule(t.id, key, before, state)).then(orRevert(el, was));
	}
	// Groups of functions (AUTH-DESIGN §2.4): declared by the app, ruled at
	// once or function by function; a function new in a group set waits.
	let expanded = $state<Record<string, boolean>>({});
	const groupKey = (t: ThingRights, g: GroupRights) => `${t.id}|${g.id}`;
	const grouped = (t: ThingRights) => new Set((t.groups ?? []).flatMap((g) => g.functions));
	const loose = (t: ThingRights) => t.functions.filter((k) => !grouped(t).has(k));
	const typesChanged = (t: ThingRights) => t.types.join() !== t.seenTypes.join();

	// Accepting the models a device announces (adopt again), in AcceptModels.
	let accepting = $state<ThingRights[] | null>(null);

	const ruleText = (r: Rule) => r.l.map(levelText).join(' · ');
	const groupCommand = (g: GroupRights) => isCommand(g.functions[0]);

	function setGroup(t: ThingRights, g: GroupRights, el: HTMLSelectElement, was: string, change: (r: Rule) => void) {
		const before = g.rule ? (structuredClone($state.snapshot(g.rule)) as Rule) : null;
		const rule = structuredClone($state.snapshot(g.rule ?? { l: [0, 0, 0] })) as Rule;
		change(rule);
		if (groupCommand(g) && !rule.c) rule.c = 'never';
		const lowered = clamp(rule);
		void act(() => client.setGroupRule(t.id, g.id, rule), lowered ? m.rights_clamped({ name: g.title }) : m.rights_group_saved({ name: g.title }), before && (() => client.setGroupRule(t.id, g.id, before))).then(orRevert(el, was));
	}

	// Back to a group: the most common rule, the others named before they change.
	let regroup = $state<{ t: ThingRights; g: GroupRights; rule: Rule; lost: string[] } | null>(null);
	function askRegroup(t: ThingRights, g: GroupRights) {
		const count = new Map<string, number>();
		for (const k of g.functions) {
			const r = JSON.stringify(ruleOf(t, k).rule);
			count.set(r, (count.get(r) ?? 0) + 1);
		}
		const best = [...count.entries()].sort((a, b) => b[1] - a[1])[0][0];
		const lost = g.functions.filter((k) => JSON.stringify(ruleOf(t, k).rule) !== best);
		const rule = JSON.parse(best) as Rule;
		if (!lost.length) void act(() => client.setGroupRule(t.id, g.id, rule), m.rights_group_saved({ name: g.title }));
		else regroup = { t, g, rule, lost };
	}
	function setMode(t: ThingRights, g: GroupRights, mode: string) {
		if (mode === 'individual') void act(() => client.setGroupRule(t.id, g.id, null), m.rights_group_saved({ name: g.title }));
		else askRegroup(t, g);
	}
	// The mode shown: « Par groupe » while asked, back to the saved one when kept.
	const modeOf = (g: GroupRights) => (g.individual && regroup?.g.id !== g.id ? 'individual' : 'group');
	function confirmRegroup() {
		const r = regroup!;
		regroup = null;
		void act(() => client.setGroupRule(r.t.id, r.g.id, r.rule), m.rights_group_saved({ name: r.g.title }));
	}

	// Where a confirmation is asked (auth's checkRule, §2.8: outside for
	// « outside », out of the room for « remote », everywhere for « always »),
	// only a person with their phone confirms, never a terminal alone: those
	// lists offer no 9, and choosing a confirmation lowers a 9 to 8.
	const confirmFrom: Record<string, number> = { outside: 2, remote: 1, always: 0 };
	const capped = (r: Rule, i: number) => !!r.c && r.c in confirmFrom && i >= confirmFrom[r.c];
	const confirmed = (r: Rule) => !!r.c && r.c in confirmFrom;
	function clamp(r: Rule): boolean {
		const l = r.l.map((v, i) => (capped(r, i) ? Math.min(v, 8) : v)) as Rule['l'];
		if (l.every((v, i) => v === r.l[i])) return false;
		r.l = l;
		return true;
	}
	function setConfirm(t: ThingRights, key: string, el: HTMLSelectElement) {
		const before = previous(t, key);
		const rule = structuredClone($state.snapshot(ruleOf(t, key).rule)) as Rule;
		const was = rule.c ?? 'never';
		rule.c = el.value as Rule['c'];
		const lowered = clamp(rule);
		void act(() => client.setRule(t.id, key, rule), lowered ? m.rights_clamped({ name: functionLabel(key) }) : m.rights_saved({ name: functionLabel(key) }), () => client.setRule(t.id, key, before)).then(orRevert(el, was));
	}

</script>

{#snippet reachedBy(t: ThingRights)}
	<!-- Who else reads or commands this Thing (step 6f): its own app, the apps
	     holding a right on it, those revoked, the eria-ui-server. -->
	{@const owner = appOf(t)}
	{@const holders = apps.filter((a) => a.id !== t.app && a.grants.some((g) => covered(g, [t]).length))}
	{@const revoked = Object.entries(coordinator.deployments).flatMap(([name, d]) => (d.refused ?? []).filter((g) => covered(g, [t]).length).map((g) => ({ name, g })))}
	<section aria-labelledby="reached-by" class="grid gap-2 rounded-lg border p-4">
		<h3 id="reached-by" class="font-bold">{m.rights_apps_heading()}</h3>
		<p class="text-sm text-muted-foreground">{m.rights_apps_text()}</p>
		<ul class="grid divide-y">
			{#if owner}<li class="py-2"><strong>{owner.app}</strong><span class="block text-sm text-muted-foreground">{m.rights_apps_owner()}</span></li>{/if}
			{#each holders as a (a.id)}
				{#each a.grants.filter((g) => covered(g, [t]).length) as g (g)}
					<li class="flex flex-wrap items-center gap-3 py-2">
						<span class="flex-1"><strong>{a.app}</strong> · {grantLabel(g, things)}</span>
						<a href="/apps" class="font-semibold underline underline-offset-4">{m.rights_apps_open({ name: a.app })}</a>
					</li>
				{/each}
			{/each}
			{#each revoked as r (r.name + r.g)}
				<li class="flex flex-wrap items-center gap-3 py-2 text-muted-foreground">
					<span class="flex-1"><strong>{r.name}</strong> · {grantLabel(r.g, things)}<span class="block text-sm">{m.rights_apps_revoked()}</span></span>
					<a href="/apps" class="font-semibold underline underline-offset-4">{m.rights_apps_open({ name: r.name })}</a>
				</li>
			{/each}
			<li class="py-2"><strong>{m.rights_apps_servers()}</strong><span class="block text-sm text-muted-foreground">{m.rights_apps_servers_text()}</span></li>
		</ul>
	</section>
{/snippet}

{#snippet fnRow(t: ThingRights, key: string, indent = false)}
	{@const r = ruleOf(t, key)}
	<Table.Row role="row">
		<Table.Head role="rowheader" scope="row" class={['min-w-40 whitespace-normal', indent && 'md:pl-10']}>
			<span class="grid">
				<span class="font-semibold">{functionLabel(key)}</span>
				<span class="text-sm font-normal text-muted-foreground">{originLabel(t, key, r.source)}</span>
			</span>
		</Table.Head>
		{#each places as p, i (p)}
			<Table.Cell role="cell">
				<span class="mb-1 block text-sm text-muted-foreground md:hidden" aria-hidden="true">{p()}</span>
				<NativeSelect.Root class="w-full" aria-label={`${functionLabel(key)}, ${p()}`} value={String(r.rule.l[i])} onchange={(e) => setLevel(t, key, i, e.currentTarget)}>
					{#each offered(r.rule.l[i]) as l (l)}<NativeSelect.Option value={String(l)} disabled={capped(r.rule, i) && l > 8}>{levelOption(l)}</NativeSelect.Option>{/each}
				</NativeSelect.Root>
			</Table.Cell>
		{/each}
		{#if !shownState}
			<Table.Cell role="cell" class={isCommand(key) ? '' : 'max-md:hidden'}>
				{#if isCommand(key)}
					<span class="mb-1 block text-sm text-muted-foreground md:hidden" aria-hidden="true">{m.rights_confirm()}</span>
					<NativeSelect.Root class="w-full" aria-label={`${functionLabel(key)}, ${m.rights_confirm()}`} value={r.rule.c ?? 'never'} onchange={(e) => setConfirm(t, key, e.currentTarget)}>
						{#each confirms as c (c)}<NativeSelect.Option value={c}>{confirmLabel(c)}</NativeSelect.Option>{/each}
					</NativeSelect.Root>
				{:else}—{/if}
			</Table.Cell>
		{/if}
		<Table.Cell role="cell" class={(shownState ? r.source === 'state' : r.source === 'admin') ? '' : 'max-md:hidden'}>
			{#if (shownState ? r.source === 'state' : r.source === 'admin')}
				<Button variant="ghost" size="sm" onclick={() => act(() => client.setRule(t.id, key, null, shownState), m.rights_reset_done({ name: functionLabel(key) }))}>
					{!shownState && modelOf(t, key) ? m.rights_follow_model() : m.rights_reset()}<span class="sr-only"> {functionLabel(key)}</span>
				</Button>
			{/if}
		</Table.Cell>
	</Table.Row>
{/snippet}

{#snippet rules(t: ThingRights)}
	<div><Button variant="outline" href="/things/simulator?thing={encodeURIComponent(t.id)}">{m.rights_sim_thing()}</Button></div>
	{#if typesChanged(t)}
		<div class="grid gap-2 rounded-lg bg-warning/10 px-4 py-3">
			<p>{m.rights_models_announced({ seen: t.seenTypes.join(', ') || m.rights_none_short(), adopted: t.types.join(', ') || m.rights_none_short() })}</p>
			<div><Button variant="outline" onclick={() => (accepting = [t])}>{m.rights_models_accept()}</Button></div>
		</div>
	{/if}
	<div class="grid gap-4">
		<form class="flex flex-wrap items-end gap-2" novalidate onsubmit={(e) => { e.preventDefault(); saveZones(t); }}>
			<Field.Field class="min-w-60 flex-1" data-invalid={zonesError ? true : undefined}>
				<Field.Label for="r-zones">{m.rights_zones()}</Field.Label>
				<Input id="r-zones" bind:value={zones} aria-describedby="r-zones-help r-zones-error" aria-invalid={zonesError ? 'true' : undefined} autocomplete="off" />
				<Field.Description id="r-zones-help">{m.rights_zones_help()}{#if knownZones.length}{' '}{m.rights_zones_known({ zones: knownZones.join(', ') })}{/if}</Field.Description>
				<p id="r-zones-error" role="alert" class="font-semibold text-destructive empty:hidden">{zonesError}</p>
			</Field.Field>
			<Button type="submit" variant="outline">{m.profile_save()}</Button>
		</form>
		<form class="flex flex-wrap items-end gap-2" onsubmit={(e) => { e.preventDefault(); void act(() => client.setSetpointTimeout(t.id, Number(setpointDelay) || 0), m.rights_setpoint_saved()); }}>
			<Field.Field class="min-w-60 flex-1">
				<Field.Label for="r-setpoint">{m.rights_setpoint()}</Field.Label>
				<Input id="r-setpoint" type="number" min="0" max="3600" step="1" inputmode="numeric" placeholder="30" bind:value={setpointDelay} aria-describedby="r-setpoint-help" autocomplete="off" />
				<Field.Description id="r-setpoint-help">{m.rights_setpoint_help()}</Field.Description>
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
		<p class="max-w-prose">{m.rights_matrix_help()}</p>
		<div class="rights-matrix overflow-x-auto rounded-xl border bg-card">
			<Table.Root role="table">
				<Table.Header role="rowgroup">
					<Table.Row role="row">
						<Table.Head role="columnheader">{m.rights_function()}</Table.Head>
						{#each places as p (p)}<Table.Head role="columnheader">{p()}</Table.Head>{/each}
						{#if !shownState}<Table.Head role="columnheader">{m.rights_confirm()}</Table.Head>{/if}
						<Table.Head role="columnheader">{#if t.groups?.length && !shownState}{m.rights_group_mode()}{:else}<span class="sr-only">{m.coordinator_actions()}</span>{/if}</Table.Head>
					</Table.Row>
				</Table.Header>
				<Table.Body role="rowgroup">
					{#if shownState}
						{#each t.functions as key (key)}{@render fnRow(t, key)}{/each}
					{:else}
						{#each t.groups ?? [] as g (g.id)}
							{@const open_ = expanded[groupKey(t, g)] || g.individual}
							<Table.Row role="row" class="bg-muted/50">
								<Table.Head role="rowheader" scope="row" class="whitespace-normal">
									<button type="button" class="flex min-h-(--control-h) items-center gap-2 text-left" aria-expanded={open_} disabled={g.individual} onclick={() => (expanded[groupKey(t, g)] = !expanded[groupKey(t, g)])}>
										<ChevronIcon class="size-4 shrink-0 transition-transform {open_ ? 'rotate-90' : ''}" aria-hidden="true" />
										<span class="grid">
											<span class="font-bold">{g.title}</span>
											<span class="text-sm font-normal text-muted-foreground">{m.rights_group_count({ n: g.functions.length, op: functionVerb(g.functions[0]) })}</span>
										</span>
									</button>
								</Table.Head>
								{#if g.individual || !g.rule}
									<Table.Cell role="cell" colspan={4} class="whitespace-normal text-muted-foreground">{m.rights_group_individual_text()}</Table.Cell>
								{:else}
									{@const rule = g.rule}
									{#each places as p, i (p)}
										<Table.Cell role="cell">
											<span class="mb-1 block text-sm text-muted-foreground md:hidden" aria-hidden="true">{p()}</span>
											<NativeSelect.Root class="w-full" aria-label={`${g.title}, ${p()}`} value={String(rule.l[i])} onchange={(e) => { const el = e.currentTarget; setGroup(t, g, el, String(rule.l[i]), (x) => (x.l[i] = Number(el.value))); }}>
												{#each offered(rule.l[i]) as l (l)}<NativeSelect.Option value={String(l)} disabled={capped(rule, i) && l > 8}>{levelOption(l)}</NativeSelect.Option>{/each}
											</NativeSelect.Root>
										</Table.Cell>
									{/each}
									{#if groupCommand(g)}
										<Table.Cell role="cell">
											<span class="mb-1 block text-sm text-muted-foreground md:hidden" aria-hidden="true">{m.rights_confirm()}</span>
											<NativeSelect.Root class="w-full" aria-label={`${g.title}, ${m.rights_confirm()}`} value={rule.c ?? 'never'} onchange={(e) => { const el = e.currentTarget; setGroup(t, g, el, rule.c ?? 'never', (x) => (x.c = el.value as Rule['c'])); }}>
												{#each confirms as c (c)}<NativeSelect.Option value={c}>{confirmLabel(c)}</NativeSelect.Option>{/each}
											</NativeSelect.Root>
										</Table.Cell>
									{:else}<Table.Cell role="cell" class="max-md:hidden">—</Table.Cell>{/if}
								{/if}
								<Table.Cell role="cell">
									<span class="mb-1 block text-sm text-muted-foreground md:hidden" aria-hidden="true">{m.rights_group_mode()}</span>
									<NativeSelect.Root class="w-full" aria-label={`${g.title}, ${m.rights_group_mode()}`} value={modeOf(g)} onchange={(e) => setMode(t, g, e.currentTarget.value)}>
										<NativeSelect.Option value="group">{m.rights_group_mode_group()}</NativeSelect.Option>
										<NativeSelect.Option value="individual">{m.rights_group_mode_individual()}</NativeSelect.Option>
									</NativeSelect.Root>
								</Table.Cell>
							</Table.Row>
							{#if !g.individual && g.rule && g.rule.l.every((l) => l === 0) && !g.pending.length}
								<Table.Row role="row"><Table.Cell role="cell" colspan={6} class="bg-warning/10 whitespace-normal md:pl-10 text-warning">{m.rights_group_closed({ n: g.functions.length })}</Table.Cell></Table.Row>
							{/if}
							{#if !g.individual && g.rule}
								{#each g.pending as key (key)}
									{@const own = ruleOf(t, key)}
									<Table.Row role="row">
										<Table.Cell role="cell" colspan={6} class="bg-warning/10 whitespace-normal md:pl-10">
											<div class="grid gap-2 py-1">
												<p class="font-bold text-warning">{m.rights_group_new({ name: functionLabel(key) })}</p>
												<p>{own.source === 'none' ? m.rights_group_new_text() : m.rights_group_new_kept({ rule: ruleText(own.rule) })}</p>
												<div class="flex flex-wrap gap-2">
													<Button onclick={() => act(() => client.settlePending(t.id, g.id, key, true), m.rights_saved({ name: functionLabel(key) }))}>{m.rights_group_accept({ rule: ruleText(g.rule!) })}<span class="sr-only">: {functionLabel(key)}</span></Button>
													<Button variant="outline" onclick={() => act(() => client.settlePending(t.id, g.id, key, false), m.rights_saved({ name: functionLabel(key) }))}>{own.source === 'none' ? m.rights_group_decline() : m.rights_group_keep()}<span class="sr-only">: {functionLabel(key)}</span></Button>
												</div>
											</div>
										</Table.Cell>
									</Table.Row>
								{/each}
							{/if}
							{#if open_}
								{#if g.individual || !g.rule}
									{#each g.functions as key (key)}{@render fnRow(t, key, true)}{/each}
								{:else}
									<Table.Row role="row">
										<Table.Cell role="cell" colspan={6} class="whitespace-normal md:pl-10">
											<ul class="grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-x-4 gap-y-1 text-sm">
												{#each g.functions as key (key)}<li>{splitKey(key).name}</li>{/each}
											</ul>
										</Table.Cell>
									</Table.Row>
								{/if}
							{/if}
						{/each}
						{#if t.groups?.length && loose(t).length}
							<Table.Row role="row"><Table.Head role="rowheader" colspan={6} scope="colgroup" class="pt-4 text-muted-foreground">{m.rights_loose()}</Table.Head></Table.Row>
						{/if}
						{#each loose(t) as key (key)}{@render fnRow(t, key)}{/each}
					{/if}
				</Table.Body>
			</Table.Root>
		</div>
		<p class="text-sm text-muted-foreground">{m.rights_confirm_help()}</p>
	</div>
	{@render reachedBy(t)}
{/snippet}

<!-- The rights of one object: the « Droits » tab of its sheet. -->
<!-- Stays in view while the page scrolls: the list changed may be far below. -->
<div class="sticky top-2 z-10 grid gap-2 empty:hidden">
	<div role="status" class="flex flex-wrap items-center gap-3 rounded-lg border border-success bg-card px-4 py-2 font-semibold text-success shadow-sm empty:hidden">
		{#if status}
			<CircleCheckIcon class="size-6 shrink-0" aria-hidden="true" /><span class="flex-1">{status}</span>
			{#if undo}<Button variant="outline" size="sm" onclick={takeBack}>{m.edit_cancel()}</Button>{/if}
		{/if}
	</div>
	<div role="alert" class="rounded-lg border border-destructive bg-card px-4 py-2 font-semibold text-destructive shadow-sm empty:hidden">{#if error}{error}{/if}</div>
</div>

{#if !loaded}
	<p class="flex items-center gap-2 text-muted-foreground"><Spinner aria-hidden="true" />{m.rights_loading()}</p>
{:else if !mine}
	<p class="max-w-prose text-muted-foreground">{m.rights_unknown_text()}</p>
{:else if !mine.adopted}
	<div class="flex flex-wrap items-center gap-3 rounded-lg bg-warning/10 px-4 py-3 text-warning">
		<TriangleAlertIcon class="size-5 shrink-0" aria-hidden="true" />
		<span class="grid flex-[1_1_20rem]">
			<span>{m.rights_new_text()}</span>
			<span class="text-sm">{mine.seenTypes.length ? mine.seenTypes.join(', ') : m.rights_no_type()}{#if roomsOf(mine).proposed.length}{' · '}{m.rights_installed_in({ rooms: roomsOf(mine).proposed.join(', ') })}{/if}</span>
		</span>
		<Button variant="outline" onclick={() => ((forgetting = mine), (forgetOpen = true))}>{m.rights_forget()}</Button>
		<Button onclick={() => askAdopt(mine)}>{m.rights_adopt_ask()}</Button>
	</div>
{:else if open}
	{#if !open.app}
		<p class="flex items-center gap-3 rounded-lg bg-warning/10 px-4 py-3 text-warning">
			<TriangleAlertIcon class="size-5 shrink-0" aria-hidden="true" /><span><strong>{m.rights_no_app()}.</strong> {m.rights_no_app_why()}</span>
		</p>
	{:else if appOf(open)?.kid === ''}
		<p class="flex items-center gap-3 rounded-lg bg-warning/10 px-4 py-3 text-warning">
			<TriangleAlertIcon class="size-5 shrink-0" aria-hidden="true" /><span><strong>{m.rights_app_cut()}.</strong> {m.rights_app_cut_why()}</span>
		</p>
	{/if}
	{@render rules(open)}
{/if}


<Dialog.Root open={regroup !== null} onOpenChange={(o) => !o && (regroup = null)}>
	<Dialog.Content class="sm:max-w-lg">
		{#if regroup}
			{@const r = regroup}
			<Dialog.Header>
				<Dialog.Title>{m.rights_regroup_heading({ name: r.g.title })}</Dialog.Title>
				<Dialog.Description>{m.rights_regroup_text({ n: r.g.functions.length, rule: ruleText(r.rule) })}</Dialog.Description>
			</Dialog.Header>
			<p>{m.rights_regroup_lost()}</p>
			<ul class="grid list-disc gap-1 pl-5">
				{#each r.lost as key (key)}<li>{functionLabel(key)} ({ruleText(ruleOf(r.t, key).rule)})</li>{/each}
			</ul>
			<Dialog.Footer>
				<Button variant="outline" onclick={() => (regroup = null)}>{m.rights_regroup_keep()}</Button>
				<Button onclick={confirmRegroup}>{m.rights_regroup_ok()}</Button>
			</Dialog.Footer>
		{/if}
	</Dialog.Content>
</Dialog.Root>

<AcceptModels
	bind:things={accepting}
	done={async (text) => {
		status = text;
		await load();
		if (open) open = things.find((t) => t.id === open!.id) ?? null;
	}}
	failed={(text) => (error = text)}
/>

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

<AlertDialog.Root bind:open={forgetOpen}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{m.rights_forget_heading({ name: forgetting?.title || forgetting?.id || '' })}</AlertDialog.Title>
			<AlertDialog.Description>{m.rights_forget_text()}</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{m.edit_cancel()}</AlertDialog.Cancel>
			<AlertDialog.Action
				variant="destructive"
				onclick={() => {
					const t = forgetting!;
					forgetOpen = false;
					void act(() => client.forgetThingRights(t.id), m.rights_forgotten({ name: t.title || t.id })).then(() => void (!error && goto('/things')));
				}}>{m.rights_forget()}</AlertDialog.Action
			>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>

<style>
	/* Narrow window: one block per function, each list under its place's name
	   (critique F3). The roles are explicit in the markup: a table shown as
	   blocks would lose them. */
	@media (width < 48rem) {
		.rights-matrix :global(:is(table, tbody, tr, th, td)) {
			display: block;
		}
		.rights-matrix :global(thead) {
			position: absolute;
			width: 1px;
			height: 1px;
			overflow: hidden;
			clip-path: inset(50%);
		}
		.rights-matrix :global(tr) {
			padding: 0.75rem 1rem;
		}
		.rights-matrix :global(:is(th, td)) {
			height: auto;
			padding: 0.25rem 0;
			white-space: normal;
		}
		.rights-matrix :global(:is(th, td).max-md\:hidden) {
			display: none;
		}
	}
</style>
