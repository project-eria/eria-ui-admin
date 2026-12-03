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
	import { page } from '$app/state';
	import ShieldCheckIcon from '@lucide/svelte/icons/shield-check';
	import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import ChevronIcon from '@lucide/svelte/icons/chevron-right';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { client, type AppRecord, type GroupRights, type ModelRights, type Rule, type ThingRights } from '#lib/client/eria.ts';
	import { covered, functionLabel, functionVerb, grantLabel, splitKey } from '#lib/grants.ts';
	import { follow, coordinator } from './coordinator/coordinator.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { detail } from '#lib/errors.ts';
	import { levelLabel } from '#lib/time.ts';
	import { setLevelNames } from '#lib/levels.svelte.ts';
	import PageHeader from '#lib/PageHeader.svelte';

	let things = $state<ThingRights[]>([]);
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

	const waiting = $derived(things.filter((t) => !t.adopted));
	const adopted = $derived(things.filter((t) => t.adopted));
	// The id only where the name does not tell two objects apart (critique F30):
	// it is on the object's sheet otherwise.
	const twins = $derived(new Set(adopted.map((t) => t.title).filter((n, i, all) => n && all.indexOf(n) !== i)));
	const unsigned = $derived(adopted.filter((t) => !t.app).length);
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
			if (open) open = list.find((t) => t.id === open!.id) ?? null;
			error = '';
		} catch (e) {
			error = m.load_error({ detail: detail(e) });
		}
	}
	// The simulator's link « set this function » opens the device here.
	onMount(() => {
		const stop = follow(); // the deployments: the rights revoked from apps (step 6f)
		void (async () => {
			await load();
			const id = page.url.searchParams.get('thing');
			const t = id ? things.find((x) => x.id === id && x.adopted) : undefined;
			if (t) show(t);
		})();
		return stop;
	});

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
		setpointDelay = t.setpointTimeout ? String(t.setpointTimeout) : '';
	}

	function setLevel(t: ThingRights, key: string, i: number, value: number) {
		const rule = structuredClone($state.snapshot(ruleOf(t, key).rule)) as Rule;
		rule.l[i] = value;
		if (shownState) delete rule.c;
		else if (isCommand(key) && !rule.c) rule.c = 'never';
		void act(() => client.setRule(t.id, key, rule, shownState), m.rights_saved({ name: functionLabel(key) }));
	}
	// Groups of functions (AUTH-DESIGN §2.4): declared by the app, ruled at
	// once or function by function; a function new in a group set waits.
	let expanded = $state<Record<string, boolean>>({});
	const groupKey = (t: ThingRights, g: GroupRights) => `${t.id}|${g.id}`;
	const grouped = (t: ThingRights) => new Set((t.groups ?? []).flatMap((g) => g.functions));
	const loose = (t: ThingRights) => t.functions.filter((k) => !grouped(t).has(k));
	const pendingCount = (t: ThingRights) => (t.groups ?? []).reduce((n, g) => n + g.pending.length, 0);
	const unclassifiedCount = (t: ThingRights) => t.functions.filter((k) => ruleOf(t, k).source === 'none').length;
	const typesChanged = (t: ThingRights) => t.types.join() !== t.seenTypes.join();

	// Accepting the models a device announces (adopt again): the functions
	// without an own rule whose default changes, from → to.
	const NONE_RULE: Rule = { l: [0, 0, 0] };
	function modelChanges(t: ThingRights) {
		return t.functions
			.filter((k) => !t.rules[k])
			.map((k) => ({ key: k, from: t.defaults[k] ?? NONE_RULE, to: t.seenDefaults?.[k] ?? NONE_RULE }))
			.filter((c) => JSON.stringify(c.from.l) !== JSON.stringify(c.to.l) || (c.from.c ?? '') !== (c.to.c ?? ''));
	}
	// Grouped for several devices: one line per function and change.
	function changeLines(list: ThingRights[]) {
		const lines = new Map<string, { key: string; from: Rule; to: Rule; n: number }>();
		for (const t of list)
			for (const c of modelChanges(t)) {
				const id = JSON.stringify([c.key, c.from, c.to]);
				const line = lines.get(id) ?? { ...c, n: 0 };
				line.n++;
				lines.set(id, line);
			}
		return [...lines.values()].sort((a, b) => a.key.localeCompare(b.key));
	}
	const ruleLine = (r: Rule) => (r.l.every((l) => l === 0) ? m.rights_nobody() : r.l.map(levelText).join(' · '));
	// An auth before 0.2.12 gives no preview: never accept blind.
	const noPreview = (list: ThingRights[]) => list.some((t) => t.seenDefaults === undefined);
	let accepting = $state<ThingRights[] | null>(null);
	async function acceptModels() {
		const list = accepting!;
		accepting = null;
		await act(async () => {
			for (const t of list) await client.adoptThing(t.id);
		}, m.rights_models_accepted({ n: list.length }));
		if (open && list.some((t) => t.id === open!.id)) open = things.find((t) => t.id === open!.id) ?? null;
	}
	const appName = (t: ThingRights) => (t.app ? (appOf(t)?.app ?? t.app) : '');
	// A Thing asking the admin something: the badges of its row.
	const needsAction = (t: ThingRights) =>
		!t.app || appOf(t)?.kid === '' || unclassifiedCount(t) > 0 || pendingCount(t) > 0 || typesChanged(t);

	// Filters of the adopted list; '' = all, NONE = without one.
	const NONE = ':none'; // no zone, type or app name holds a colon
	let search = $state('');
	let todoOnly = $state(false);
	let appFilter = $state('');
	let zoneFilter = $state('');
	let typeFilter = $state('');
	const sorted = (xs: Iterable<string>) => [...new Set(xs)].sort((a, b) => a.localeCompare(b));
	const appChoices = $derived(sorted(adopted.map(appName)));
	const zoneChoices = $derived(sorted(adopted.flatMap((t) => t.zones)));
	const typeChoices = $derived(sorted(adopted.flatMap((t) => t.types)));
	const countBy = (pred: (t: ThingRights) => boolean) => adopted.filter(pred).length;
	const matches = (list: string[], f: string) => !f || (f === NONE ? list.length === 0 : list.includes(f));
	const shown = $derived.by(() => {
		const q = search.trim().toLowerCase();
		return adopted.filter(
			(t) =>
				(!q || t.title.toLowerCase().includes(q) || t.id.toLowerCase().includes(q)) &&
				(!todoOnly || needsAction(t)) &&
				(!appFilter || appName(t) === (appFilter === NONE ? '' : appFilter)) &&
				matches(t.zones, zoneFilter) &&
				matches(t.types, typeFilter)
		);
	});
	const toAccept = $derived(shown.filter(typesChanged));
	const filtering = $derived(!!search.trim() || todoOnly || !!appFilter || !!zoneFilter || !!typeFilter);
	function clearFilters() {
		search = '';
		todoOnly = false;
		appFilter = zoneFilter = typeFilter = '';
	}
	const ruleText = (r: Rule) => r.l.map(levelText).join(' · ');
	const groupCommand = (g: GroupRights) => isCommand(g.functions[0]);

	function setGroup(t: ThingRights, g: GroupRights, change: (r: Rule) => void) {
		const rule = structuredClone($state.snapshot(g.rule ?? { l: [0, 0, 0] })) as Rule;
		change(rule);
		if (groupCommand(g) && !rule.c) rule.c = 'never';
		const lowered = clamp(rule);
		void act(() => client.setGroupRule(t.id, g.id, rule), lowered ? m.rights_clamped({ name: g.title }) : m.rights_group_saved({ name: g.title }));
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
	function setConfirm(t: ThingRights, key: string, c: Rule['c']) {
		const rule = structuredClone($state.snapshot(ruleOf(t, key).rule)) as Rule;
		rule.c = c;
		const lowered = clamp(rule);
		void act(() => client.setRule(t.id, key, rule), lowered ? m.rights_clamped({ name: functionLabel(key) }) : m.rights_saved({ name: functionLabel(key) }));
	}

</script>

<PageHeader title={m.nav_rights()} intro={m.rights_intro()}>
	<Button variant="outline" href="/rights/simulator"><ShieldCheckIcon />{m.rights_sim_open()}</Button>
</PageHeader>
<!-- Visible on the page; while the rules dialog is open, only announced. -->
<p role="status" class={open ? 'sr-only' : 'flex items-center gap-3 rounded-lg bg-success/15 px-4 py-3 font-semibold text-success empty:hidden'}>
	{#if status}<CircleCheckIcon class="size-6 shrink-0" aria-hidden="true" />{status}{/if}
</p>
<div role="alert">{#if error && !open}<p class="font-semibold text-destructive">{error}</p>{/if}</div>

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
						<span class="text-sm">{t.seenTypes.length ? t.seenTypes.join(', ') : m.rights_no_type()}{#if roomsOf(t).proposed.length}{' · '}{m.rights_installed_in({ rooms: roomsOf(t).proposed.join(', ') })}{/if}</span>
					</div>
					<Button variant="outline" onclick={() => ((forgetting = t), (forgetOpen = true))}>{m.rights_forget()}<span class="sr-only"> {t.title || t.id}</span></Button>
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
	<!-- What waits for a decision first, above the filters (critique F30). -->
	{#if toAccept.length}
		<div class="flex flex-wrap items-center gap-3 rounded-lg bg-warning/10 px-4 py-3 text-warning">
			<TriangleAlertIcon class="size-5 shrink-0" aria-hidden="true" />
			<span class="flex-1">{m.rights_models_waiting({ n: toAccept.length })}</span>
			<Button variant="outline" onclick={() => (accepting = toAccept)}>{m.rights_models_accept_n({ n: toAccept.length })}</Button>
		</div>
	{/if}
	{#if adopted.length}<p class="text-sm text-muted-foreground">{m.rights_legend()}</p>{/if}
	{#if adopted.length}
		<form class="flex flex-wrap items-end gap-4 rounded-xl border bg-card p-4" aria-label={m.rights_filters()} onsubmit={(e) => e.preventDefault()}>
			<div class="grid min-w-56 flex-1 gap-1.5">
				<Label for="r-search">{m.rights_search()}</Label>
				<Input id="r-search" type="search" placeholder={m.rights_search_hint()} bind:value={search} />
			</div>
			<div class="grid gap-1.5">
				<Label for="r-app">{m.rights_provider()}</Label>
				<NativeSelect.Root id="r-app" bind:value={appFilter}>
					<NativeSelect.Option value="">{m.rights_filter_all()} ({adopted.length})</NativeSelect.Option>
					{#each appChoices as a (a)}
						<NativeSelect.Option value={a || NONE}>{a || m.rights_no_app()} ({countBy((t) => appName(t) === a)})</NativeSelect.Option>
					{/each}
				</NativeSelect.Root>
			</div>
			{#if zoneChoices.length}
				<div class="grid gap-1.5">
					<Label for="r-zone">{m.rights_zones()}</Label>
					<NativeSelect.Root id="r-zone" bind:value={zoneFilter}>
						<NativeSelect.Option value="">{m.rights_filter_all()}</NativeSelect.Option>
						{#each zoneChoices as z (z)}<NativeSelect.Option value={z}>{z} ({countBy((t) => t.zones.includes(z))})</NativeSelect.Option>{/each}
						<NativeSelect.Option value={NONE}>{m.rights_filter_no_zone()} ({countBy((t) => !t.zones.length)})</NativeSelect.Option>
					</NativeSelect.Root>
				</div>
			{/if}
			{#if typeChoices.length}
				<div class="grid gap-1.5">
					<Label for="r-type">{m.rights_filter_type()}</Label>
					<NativeSelect.Root id="r-type" bind:value={typeFilter}>
						<NativeSelect.Option value="">{m.rights_filter_all_m()}</NativeSelect.Option>
						{#each typeChoices as ty (ty)}<NativeSelect.Option value={ty}>{ty} ({countBy((t) => t.types.includes(ty))})</NativeSelect.Option>{/each}
						<NativeSelect.Option value={NONE}>{m.rights_filter_no_type()} ({countBy((t) => !t.types.length)})</NativeSelect.Option>
					</NativeSelect.Root>
				</div>
			{/if}
			<div class="flex h-11 items-center gap-2.5">
				<Checkbox id="r-todo" bind:checked={todoOnly} />
				<Label for="r-todo" class="font-normal">{m.rights_todo_only()} ({countBy(needsAction)})</Label>
			</div>
			{#if filtering}<Button variant="outline" onclick={clearFilters}>{m.rights_filters_clear()}</Button>{/if}
		</form>
		<p class="text-muted-foreground" aria-live="polite">{m.rights_shown({ shown: shown.length, total: adopted.length })}</p>
	{/if}
	<div class="overflow-hidden rounded-lg border bg-card">
		<Table.Root>
			<Table.Header>
				<Table.Row>
					<Table.Head>{m.rights_thing()}</Table.Head>
					<Table.Head>{m.rights_zones()}</Table.Head>
					<Table.Head>{m.models_model()}</Table.Head>
					<Table.Head>{m.rights_provider()}<span class="block text-sm font-normal text-muted-foreground">{m.rights_provider_help()}</span></Table.Head>
					<Table.Head>{m.rights_functions()}</Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each shown as t (t.id)}
					{@const unclassified = unclassifiedCount(t)}
					<Table.Row>
						<Table.Head scope="row">
							<Button variant="link" class="h-auto min-h-(--control-h) p-0 text-base font-semibold underline" onclick={() => show(t)}>{t.title || t.id}</Button>
							{#if t.title && twins.has(t.title)}<span class="block font-mono text-sm font-normal whitespace-normal text-muted-foreground">{#each t.id.replace(/^urn:/, '').split(':') as part, i (i)}{#if i}:<wbr />{/if}{part}{/each}</span>{/if}
						</Table.Head>
						<Table.Cell>{t.zones.join(', ') || '—'}</Table.Cell>
						<Table.Cell class="whitespace-normal">
							{t.types.join(', ') || '—'}
							{#if typesChanged(t)}<span class="block text-sm text-warning">{m.rights_models_seen({ seen: t.seenTypes.join(', ') || m.rights_no_type() })}</span>{/if}
						</Table.Cell>
						<Table.Cell>
							{#if !t.app}
								<Badge variant="outline" class="border-warning text-warning">{m.rights_no_app()}<span class="sr-only">: {m.rights_no_app_why()}</span></Badge>
							{:else}
								{@const owner = appOf(t)}
								<a href="/apps" class="underline underline-offset-4">{owner?.app ?? t.app}</a>
								{#if owner?.kid === ''}<Badge variant="outline" class="ml-2 border-destructive text-destructive">{m.rights_app_cut()}<span class="sr-only">: {m.rights_app_cut_why()}</span></Badge>{/if}
							{/if}
						</Table.Cell>
						<Table.Cell class="whitespace-normal">
							{t.functions.length}
							{#if unclassified}<Badge variant="outline" class="ml-2 border-warning text-warning">{m.rights_unclassified_n({ n: unclassified })}<span class="sr-only">: {m.rights_unclassified_why()}</span></Badge>{/if}
							{#if pendingCount(t)}<Badge variant="outline" class="ml-2 border-warning text-warning">{m.rights_pending_n({ n: pendingCount(t) })}<span class="sr-only">: {m.rights_pending_why()}</span></Badge>{/if}
						</Table.Cell>
					</Table.Row>
				{:else}
					<Table.Row><Table.Cell colspan={5} class="text-muted-foreground">{filtering ? m.rights_none_match() : m.rights_none()}</Table.Cell></Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
	</div>
</section>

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
	<Table.Row>
		<Table.Head scope="row" class={indent ? 'pl-10' : ''}>
			<span class="grid">
				<span class="font-semibold">{functionLabel(key)}</span>
				<span class="text-sm text-muted-foreground">
					{originLabel(t, key, r.source)}
				</span>
				{#if confirmed(r.rule)}<span class="text-sm text-muted-foreground">{m.rights_confirmed_hint()}</span>{/if}
			</span>
		</Table.Head>
		{#each places as p, i (p)}
			<Table.Cell>
				<NativeSelect.Root aria-label={`${functionLabel(key)}, ${p()}`} value={String(r.rule.l[i])} onchange={(e) => setLevel(t, key, i, Number(e.currentTarget.value))}>
					{#each [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as l (l)}<NativeSelect.Option value={String(l)} disabled={capped(r.rule, i) && l > 8}>{levelOption(l)}</NativeSelect.Option>{/each}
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
					{!shownState && modelOf(t, key) ? m.rights_follow_model() : m.rights_reset()}<span class="sr-only"> {functionLabel(key)}</span>
				</Button>
			{/if}
		</Table.Cell>
	</Table.Row>
{/snippet}

<Dialog.Root open={open !== null} onOpenChange={(o) => !o && (open = null)}>
	<Dialog.Content class="sm:max-w-5xl">
		{#if open}
			{@const t = open}
			<Dialog.Header>
				<Dialog.Title>{m.rights_of({ name: t.title || t.id })}</Dialog.Title>
				<Dialog.Description>{m.rights_of_text()} <a href="/things/{encodeURIComponent(t.id)}" class="underline underline-offset-4">{m.rights_see_thing()}</a></Dialog.Description>
			</Dialog.Header>
			<div role="alert">{#if error}<p class="font-semibold text-destructive">{error}</p>{/if}</div>
			<div><Button variant="outline" href="/rights/simulator?thing={encodeURIComponent(t.id)}">{m.rights_sim_thing()}</Button></div>
			{#if typesChanged(t)}
				<div class="grid gap-2 rounded-lg bg-warning/10 px-4 py-3">
					<p>{m.rights_models_announced({ seen: t.seenTypes.join(', ') || m.rights_no_type(), adopted: t.types.join(', ') || m.rights_no_type() })}</p>
					<div><Button variant="outline" onclick={() => (accepting = [t])}>{m.rights_models_accept()}</Button></div>
				</div>
			{/if}
			<div class="grid gap-4">
				<form class="flex flex-wrap items-end gap-2" onsubmit={(e) => { e.preventDefault(); void act(() => client.setZones(t.id, zones.split(',').map((z) => z.trim()).filter(Boolean)), m.rights_zones_saved()); }}>
					<Field.Field class="min-w-60 flex-1">
						<Field.Label for="r-zones">{m.rights_zones()}</Field.Label>
						<Input id="r-zones" bind:value={zones} aria-describedby="r-zones-help" autocomplete="off" />
						<Field.Description id="r-zones-help">{m.rights_zones_help()}</Field.Description>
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
				<div class="max-h-[50vh] overflow-auto rounded-lg border">
					<Table.Root>
						<Table.Header>
							<Table.Row>
								<Table.Head>{m.rights_function()}</Table.Head>
								{#each places as p (p)}<Table.Head>{p()}</Table.Head>{/each}
								{#if !shownState}<Table.Head>{m.rights_confirm()}</Table.Head>{/if}
								<Table.Head>{#if t.groups?.length && !shownState}{m.rights_group_mode()}{:else}<span class="sr-only">{m.coordinator_actions()}</span>{/if}</Table.Head>
							</Table.Row>
						</Table.Header>
						<Table.Body>
							{#if shownState}
								{#each t.functions as key (key)}{@render fnRow(t, key)}{/each}
							{:else}
								{#each t.groups ?? [] as g (g.id)}
									{@const open_ = expanded[groupKey(t, g)] || g.individual}
									<Table.Row class="bg-muted/50">
										<Table.Head scope="row">
											<button type="button" class="flex min-h-(--control-h) items-center gap-2 text-left" aria-expanded={open_} disabled={g.individual} onclick={() => (expanded[groupKey(t, g)] = !expanded[groupKey(t, g)])}>
												<ChevronIcon class="size-4 shrink-0 transition-transform {open_ ? 'rotate-90' : ''}" aria-hidden="true" />
												<span class="grid">
													<span class="font-bold">{g.title}</span>
													<span class="text-sm font-normal text-muted-foreground">{m.rights_group_count({ n: g.functions.length, op: functionVerb(g.functions[0]) })}</span>
												</span>
											</button>
										</Table.Head>
										{#if g.individual || !g.rule}
											<Table.Cell colspan={4} class="whitespace-normal text-muted-foreground">{m.rights_group_individual_text()}</Table.Cell>
										{:else}
											{@const rule = g.rule}
											{#each places as p, i (p)}
												<Table.Cell>
													<NativeSelect.Root aria-label={`${g.title}, ${p()}`} value={String(rule.l[i])} onchange={(e) => setGroup(t, g, (x) => (x.l[i] = Number(e.currentTarget.value)))}>
														{#each [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as l (l)}<NativeSelect.Option value={String(l)} disabled={capped(rule, i) && l > 8}>{levelOption(l)}</NativeSelect.Option>{/each}
													</NativeSelect.Root>
												</Table.Cell>
											{/each}
											{#if groupCommand(g)}
												<Table.Cell>
													<NativeSelect.Root aria-label={`${g.title}, ${m.rights_confirm()}`} value={rule.c ?? 'never'} onchange={(e) => setGroup(t, g, (x) => (x.c = e.currentTarget.value as Rule['c']))}>
														{#each confirms as c (c)}<NativeSelect.Option value={c}>{confirmLabel(c)}</NativeSelect.Option>{/each}
													</NativeSelect.Root>
												</Table.Cell>
											{:else}<Table.Cell>—</Table.Cell>{/if}
										{/if}
										<Table.Cell>
											<NativeSelect.Root aria-label={`${g.title}, ${m.rights_group_mode()}`} value={modeOf(g)} onchange={(e) => setMode(t, g, e.currentTarget.value)}>
												<NativeSelect.Option value="group">{m.rights_group_mode_group()}</NativeSelect.Option>
												<NativeSelect.Option value="individual">{m.rights_group_mode_individual()}</NativeSelect.Option>
											</NativeSelect.Root>
										</Table.Cell>
									</Table.Row>
									{#if !g.individual && g.rule && g.rule.l.every((l) => l === 0) && !g.pending.length}
										<Table.Row><Table.Cell colspan={6} class="bg-warning/10 pl-10 whitespace-normal text-warning">{m.rights_group_closed({ n: g.functions.length })}</Table.Cell></Table.Row>
									{/if}
									{#if !g.individual && g.rule}
										{#each g.pending as key (key)}
											{@const own = ruleOf(t, key)}
											<Table.Row>
												<Table.Cell colspan={6} class="bg-warning/10 pl-10 whitespace-normal">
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
											<Table.Row>
												<Table.Cell colspan={6} class="pl-10 whitespace-normal">
													<ul class="grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-x-4 gap-y-1 text-sm">
														{#each g.functions as key (key)}<li>{splitKey(key).name}</li>{/each}
													</ul>
												</Table.Cell>
											</Table.Row>
										{/if}
									{/if}
								{/each}
								{#if t.groups?.length && loose(t).length}
									<Table.Row><Table.Head colspan={6} scope="colgroup" class="pt-4 text-muted-foreground">{m.rights_loose()}</Table.Head></Table.Row>
								{/if}
								{#each loose(t) as key (key)}{@render fnRow(t, key)}{/each}
							{/if}
						</Table.Body>
					</Table.Root>
				</div>
				<p class="text-sm text-muted-foreground">{m.rights_confirm_help()}</p>
			</div>
			{@render reachedBy(t)}
			<Dialog.Footer>
				<Button variant="outline" onclick={() => (open = null)}>{m.dismiss()}</Button>
			</Dialog.Footer>
		{/if}
	</Dialog.Content>
</Dialog.Root>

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

<Dialog.Root open={accepting !== null} onOpenChange={(o) => !o && (accepting = null)}>
	<Dialog.Content class="sm:max-w-2xl">
		{#if accepting}
			{@const list = accepting}
			{@const lines = changeLines(list)}
			<Dialog.Header>
				<Dialog.Title>{m.rights_models_heading()}</Dialog.Title>
				<Dialog.Description>{list.length === 1 ? (list[0].title || list[0].id) : m.rights_models_text({ n: list.length })}</Dialog.Description>
			</Dialog.Header>
			{#if noPreview(list)}
				<p role="alert" class="font-semibold text-destructive">{m.rights_models_no_preview()}</p>
			{:else if lines.length}
				<p>{m.rights_models_changes()}</p>
				<div class="max-h-80 overflow-y-auto rounded-lg border">
					<table class="w-full text-left">
						<thead class="text-sm text-muted-foreground">
							<tr>
								<th scope="col" class="px-3 py-2 font-semibold">{m.rights_function()}</th>
								<th scope="col" class="px-3 py-2 font-semibold">{m.models_before()}</th>
								<th scope="col" class="px-3 py-2 font-semibold">{m.models_after()}</th>
								{#if list.length > 1}<th scope="col" class="px-3 py-2 font-semibold">{m.models_things()}</th>{/if}
							</tr>
						</thead>
						<tbody>
							{#each lines as l (JSON.stringify([l.key, l.from, l.to]))}
								<tr class="border-t">
									<th scope="row" class="px-3 py-2 font-semibold">{functionLabel(l.key)}</th>
									<td class="px-3 py-2">{ruleLine(l.from)}</td>
									<td class="px-3 py-2 font-semibold">{ruleLine(l.to)}</td>
									{#if list.length > 1}<td class="px-3 py-2">{l.n}</td>{/if}
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
				<p class="text-sm text-muted-foreground">{m.rights_models_kept()}</p>
			{:else}
				<p>{m.rights_models_nothing()}</p>
			{/if}
			<Dialog.Footer>
				<Button variant="outline" onclick={() => (accepting = null)}>{m.cancel()}</Button>
				<Button onclick={acceptModels} disabled={noPreview(list)}>{m.rights_models_accept_ok()}</Button>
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
					void act(() => client.forgetThingRights(t.id), m.rights_forgotten({ name: t.title || t.id }));
				}}>{m.rights_forget()}</AlertDialog.Action
			>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
