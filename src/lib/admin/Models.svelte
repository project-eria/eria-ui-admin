<script lang="ts">
	// Rights of the models (admin session, AUTH-DESIGN §2.4, models): the
	// default rule of each function of an eria-core model (LightBasic…), as the
	// admin set it; not set, closed (no rule written in the code). Every Thing
	// of the model follows it where it has no rule of its own. Changes are
	// drafted, then saved together after one confirmation naming the Things
	// they move.
	import { onMount } from 'svelte';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { client, type ModelRights, type Rule, type ThingRights } from '#lib/client/eria.ts';
	import { functionLabel } from '#lib/grants.ts';
	import { levelLabel } from '#lib/time.ts';
	import { setLevelNames } from '#lib/levels.svelte.ts';
	import LoadError from '#lib/LoadError.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { detail } from '#lib/errors.ts';
	import PageHeader from '#lib/PageHeader.svelte';

	let models = $state<ModelRights[]>([]);
	let things = $state<ThingRights[]>([]);
	let status = $state('');
	let error = $state('');
	let loadError = $state(''); // the read that failed: it can be tried again
	let openId = $state<string | null>(null);
	// The changes of the open model, saved at once after one confirmation:
	// by function key, the new rule (null: unset).
	let draft = $state<Record<string, Rule | null>>({});
	let asking = $state(false);
	let askFollow = $state(false);

	const open = $derived(models.find((x) => x.id === openId) ?? null);
	const used = $derived(models.filter((x) => x.things.length).sort((a, b) => b.things.length - a.things.length));
	const unused = $derived(models.filter((x) => !x.things.length));
	const thingOf = (id: string) => things.find((t) => t.id === id);
	const nameOf = (id: string) => thingOf(id)?.title || id;

	const titles: Record<string, () => string> = {
		EriaAppController: m.model_EriaAppController,
		LightBasic: m.model_LightBasic,
		LightDimmer: m.model_LightDimmer,
		ShutterBasic: m.model_ShutterBasic,
		ShutterPosition: m.model_ShutterPosition,
		GarageDoor: m.model_GarageDoor,
		Trigger: m.model_Trigger,
		TemperatureSensor: m.model_TemperatureSensor,
		VoltageSensor: m.model_VoltageSensor,
		HygrometerSensor: m.model_HygrometerSensor,
		BarometerSensor: m.model_BarometerSensor,
		WindgaugeSensor: m.model_WindgaugeSensor,
		WaterMeter: m.model_WaterMeter,
		UVSensor: m.model_UVSensor,
		PHSensor: m.model_PHSensor,
		ORPSensor: m.model_ORPSensor
	};
	const titleOf = (id: string) => titles[id]?.() ?? '';

	const places = [m.rights_local, m.rights_remote, m.rights_outside];
	const confirms = ['never', 'outside', 'remote', 'always'] as const;
	const confirmLabel = (c: string) => (<Record<string, () => string>>{ never: m.rights_confirm_never, outside: m.rights_confirm_outside, remote: m.rights_confirm_remote, always: m.rights_confirm_always })[c]?.() ?? c;
	const levelOption = (l: number) => (l === 0 ? m.rights_nobody() : levelLabel(l));
	// Short, as in Droits: figures, 0 = Personne.
	const ruleText = (r: Rule) => r.l.map((l) => (l === 0 ? m.rights_nobody() : String(l))).join(' · ');
	// The settings a change moves: place or confirmation, before and after.
	function changes(before: Rule, after: Rule) {
		const rows = places.map((p, i) => ({ label: p(), before: levelOption(before.l[i]), after: levelOption(after.l[i]) }));
		if (before.c || after.c) rows.push({ label: m.rights_confirm(), before: confirmLabel(before.c ?? 'never'), after: confirmLabel(after.c ?? 'never') });
		return rows.filter((r) => r.before !== r.after);
	}
	const isCommand = (key: string) => !key.endsWith('/read');
	const NONE_RULE: Rule = { l: [0, 0, 0] };
	const ruleNow = (f: ModelRights['functions'][number]) => f.rule ?? NONE_RULE;
	// What the window shows: the draft, else the saved rule.
	const shownRule = (f: ModelRights['functions'][number]) => (f.key in draft ? (draft[f.key] ?? NONE_RULE) : ruleNow(f));
	const same = (a: Rule | null, b: Rule | null) => JSON.stringify(a?.l ?? null) === JSON.stringify(b?.l ?? null) && (a?.c ?? '') === (b?.c ?? '');
	const drafted = $derived(open ? open.functions.filter((f) => f.key in draft) : []);

	// The Things of a model with a function of it, split by own rule or not.
	function split(model: ModelRights, key: string) {
		const of = model.things.map(thingOf).filter((t): t is ThingRights => !!t && t.functions.includes(key));
		return { follow: of.filter((t) => !t.rules[key]), own: of.filter((t) => t.rules[key]) };
	}
	// The devices named, the first 12 then « and N others ».
	function namesOf(list: ThingRights[]) {
		const names = list.slice(0, 12).map((t) => t.title || t.id).join(', ');
		return list.length > 12 ? m.models_and_others({ names, n: list.length - 12 }) : names;
	}
	// A Thing with an own rule on one of the model's functions.
	const hasOwn = (model: ModelRights, t: ThingRights | undefined) => !!t && model.functions.some((f) => t.rules[f.key]);

	async function load() {
		try {
			[models, things] = await Promise.all([client.models(), client.thingRights()]);
			loadError = '';
		} catch (e) {
			loadError = m.load_error({ detail: detail(e) });
		}
	}
	onMount(() => {
		void load();
		// The names only label the levels: the page works without them.
		client.levels().then(setLevelNames, () => {});
	});
	async function act(run: () => Promise<unknown>, done: string) {
		error = '';
		try {
			await run();
			if (done) status = done;
			await load();
		} catch (e) {
			error = m.rights_failed({ detail: detail(e) });
		}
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
	function change(f: ModelRights['functions'][number], edit: (r: Rule) => void) {
		const rule = structuredClone($state.snapshot(shownRule(f))) as Rule;
		edit(rule);
		// A command always says when it asks a confirmation: never, by default.
		if (isCommand(f.key) && !rule.c) rule.c = 'never';
		if (clamp(rule)) status = m.rights_clamped({ name: functionLabel(f.key) });
		if (same(rule, f.rule)) delete draft[f.key];
		else draft[f.key] = rule;
	}
	function unset(f: ModelRights['functions'][number]) {
		if (f.rule) draft[f.key] = null;
		else delete draft[f.key];
	}
	function openModel(id: string | null) {
		openId = id;
		draft = {};
		status = '';
	}
	// The devices a save moves (no own rule on a changed function), and the
	// ones keeping their own rule on at least one.
	function moved(model: ModelRights) {
		const keys = Object.keys(draft);
		const of = model.things.map(thingOf).filter((t): t is ThingRights => !!t && keys.some((k) => t.functions.includes(k)));
		return {
			follow: of.filter((t) => keys.some((k) => t.functions.includes(k) && !t.rules[k])),
			own: of.filter((t) => keys.some((k) => t.rules[k]))
		};
	}
	function save() {
		const model = open!;
		const changes = Object.entries($state.snapshot(draft)) as [string, Rule | null][];
		asking = false;
		void act(async () => {
			for (const [key, rule] of changes) await client.setModelRule(model.id, key, rule);
			// Saved: back to the page, which says so; a failure keeps the
			// window open with its error.
			openModel(null);
		}, m.models_saved_n({ model: model.id }));
	}
	function follow() {
		const model = open!;
		askFollow = false;
		void act(async () => {
			const n = await client.followModel(model.id);
			status = m.models_followed({ n, model: model.id });
		}, '');
	}
</script>

<PageHeader title={m.models_heading()} intro={m.models_intro()} />
<p role="status" class={status && !open ? 'rounded-lg bg-success/10 px-4 py-3 font-semibold text-success' : 'sr-only'}>{status}</p>
<div role="alert">{#if error && !open}<p class="font-semibold text-destructive">{error}</p>{/if}</div>
<LoadError error={loadError} retry={load} />

<div class="overflow-x-auto rounded-lg border bg-card">
	<Table.Root>
		<Table.Header>
			<Table.Row>
				<Table.Head>{m.models_model()}</Table.Head>
				<Table.Head>{m.models_things()}</Table.Head>
				<Table.Head>{m.rights_functions()}</Table.Head>
				<Table.Head>{m.models_setting()}</Table.Head>
			</Table.Row>
		</Table.Header>
		<Table.Body>
			{#each used as x (x.id)}
				<Table.Row>
					<Table.Head scope="row">
						<!-- Its name in words first, its identifier second (critique F16). -->
						<Button variant="link" class="h-auto min-h-(--control-h) p-0 text-base font-semibold underline" onclick={() => openModel(x.id)}>{titleOf(x.id) || x.id}</Button>
						{#if titleOf(x.id)}<span class="block font-mono text-xs font-normal text-muted-foreground">{x.id}</span>{/if}
					</Table.Head>
					<Table.Cell>{x.things.length}</Table.Cell>
					<Table.Cell>{x.functions.length}</Table.Cell>
					<Table.Cell>
						{#if x.functions.some((f) => f.rule)}<Badge variant="outline" class="border-primary text-primary">{m.models_changed()}</Badge>
						{:else}<span class="text-muted-foreground">{m.models_eria()}</span>{/if}
					</Table.Cell>
				</Table.Row>
			{:else}
				<Table.Row><Table.Cell colspan={4} class="text-muted-foreground">{m.models_none()}</Table.Cell></Table.Row>
			{/each}
		</Table.Body>
	</Table.Root>
</div>

{#if unused.length}
	<details class="rounded-lg border bg-card px-4 py-1">
		<summary class="flex min-h-11 cursor-pointer items-center font-semibold">{m.models_unused({ n: unused.length })}</summary>
		<p class="pb-3 text-muted-foreground">{unused.map((x) => x.id).join(', ')}</p>
	</details>
{/if}
<p class="text-sm text-muted-foreground">{m.models_note()}</p>

<Dialog.Root open={open !== null} onOpenChange={(o) => !o && openModel(null)}>
	<Dialog.Content class="sm:max-w-5xl">
		{#if open}
			{@const x = open}
			{@const owners = x.things.filter((id) => hasOwn(x, thingOf(id)))}
			<Dialog.Header>
				<Dialog.Title>{m.models_of({ model: x.id })}</Dialog.Title>
				<Dialog.Description>{titleOf(x.id) ? `${titleOf(x.id)} · ` : ''}{m.models_of_text({ n: x.things.length })}</Dialog.Description>
			</Dialog.Header>
			<div role="alert">{#if error}<p class="font-semibold text-destructive">{error}</p>{/if}</div>
			<p class="sr-only" role="status">{status}</p>
			<div class="overflow-x-auto rounded-lg border">
				<Table.Root>
						<Table.Header>
							<Table.Row>
								<Table.Head>{m.rights_function()}</Table.Head>
								{#each places as p (p)}<Table.Head>{p()}</Table.Head>{/each}
								<Table.Head>{m.rights_confirm()}</Table.Head>
							</Table.Row>
						</Table.Header>
						<Table.Body>
							{#each x.functions as f (f.key)}
								{@const r = shownRule(f)}
								<Table.Row>
									<Table.Head scope="row" class="min-w-48 whitespace-normal">
										<span class="grid">
											<span class="font-semibold">{functionLabel(f.key)}</span>
											{#if f.key in draft}
												<span class="text-sm font-semibold text-warning">{m.models_unsaved()}</span>
											{:else if f.rule}
												<span class="text-sm font-semibold text-primary">{m.models_changed()}</span>
											{:else}<span class="text-sm font-normal text-muted-foreground">{m.models_eria()}</span>{/if}
											{#if confirmed(r)}<span class="text-sm font-normal text-muted-foreground">{m.rights_confirmed_hint()}</span>{/if}
										</span>
										<!-- Under the state it undoes, rather than in a column of its own (critique F35). -->
										{#if f.key in draft ? draft[f.key] !== null : f.rule}
											<Button variant="link" size="sm" class="h-auto min-h-(--control-h-sm) justify-self-start p-0 text-sm font-normal underline" onclick={() => unset(f)}>
												{m.models_unset()}<span class="sr-only"> {functionLabel(f.key)}</span>
											</Button>
										{/if}
									</Table.Head>
									{#each places as p, i (p)}
										<Table.Cell>
											<!-- As wide as their longest choice, never cut (critique F35); the table scrolls instead. -->
											<NativeSelect.Root class="w-max" aria-label={`${functionLabel(f.key)}, ${p()}`} value={String(r.l[i])} onchange={(e) => change(f, (n) => (n.l[i] = Number(e.currentTarget.value)))}>
												{#each [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as l (l)}<NativeSelect.Option value={String(l)} disabled={capped(r, i) && l > 8}>{levelOption(l)}</NativeSelect.Option>{/each}
											</NativeSelect.Root>
										</Table.Cell>
									{/each}
									<Table.Cell>
										{#if isCommand(f.key)}
											<NativeSelect.Root class="w-max" aria-label={`${functionLabel(f.key)}, ${m.rights_confirm()}`} value={r.c ?? 'never'} onchange={(e) => change(f, (n) => (n.c = e.currentTarget.value as Rule['c']))}>
												{#each confirms as c (c)}<NativeSelect.Option value={c}>{confirmLabel(c)}</NativeSelect.Option>{/each}
											</NativeSelect.Root>
										{:else}—{/if}
									</Table.Cell>
								</Table.Row>
							{/each}
						</Table.Body>
					</Table.Root>
			</div>
			<details class="rounded-lg border px-4 py-1">
				<summary class="flex min-h-11 cursor-pointer items-center font-semibold">{m.models_things_of({ n: x.things.length })}</summary>
				<p class="pb-2 text-muted-foreground">{m.models_own_text({ follow: x.things.length - owners.length, own: owners.length })}</p>
				<ul class="grid gap-x-6 gap-y-2 pb-3 sm:grid-cols-2">
					{#each x.things as id (id)}
						<li class="flex flex-wrap items-center gap-2">
							<a href="/things/{encodeURIComponent(id)}?tab=rights" class="underline underline-offset-4">{nameOf(id)}</a>
							{#if owners.includes(id)}<Badge variant="outline" class="border-warning text-warning">{m.models_own()}</Badge>{/if}
						</li>
					{/each}
				</ul>
			</details>
			<Dialog.Footer>
				{#if owners.length}<Button variant="outline" onclick={() => (askFollow = true)}>{m.models_follow_all()}</Button>{/if}
				{#if drafted.length}<Button variant="outline" onclick={() => (draft = {})}>{m.models_discard()}</Button>{/if}
				<Button variant="outline" onclick={() => openModel(null)}>{m.close_action()}</Button>
				<Button onclick={() => (asking = true)} disabled={!drafted.length}>{drafted.length ? m.models_save({ n: drafted.length }) : m.models_no_change()}</Button>
			</Dialog.Footer>
		{/if}
	</Dialog.Content>
</Dialog.Root>

<Dialog.Root open={asking} onOpenChange={(o) => !o && (asking = false)}>
	<Dialog.Content class="sm:max-w-2xl">
		{#if open && asking}
			{@const x = open}
			{@const mv = moved(x)}
			<Dialog.Header>
				<Dialog.Title>{m.models_apply_heading()}</Dialog.Title>
				<Dialog.Description>{m.models_apply_what_n({ model: x.id, n: drafted.length })}</Dialog.Description>
			</Dialog.Header>
			<div class="max-h-80 overflow-y-auto rounded-lg border bg-muted/40">
				<table class="w-full text-left">
					<thead class="text-sm text-muted-foreground">
						<tr><th scope="col" class="px-4 pt-3 font-semibold">{m.rights_function()}</th><td class="px-4 pt-3"></td><th scope="col" class="px-4 pt-3 font-semibold">{m.models_before()}</th><th scope="col" class="px-4 pt-3 font-semibold">{m.models_after()}</th></tr>
					</thead>
					<tbody>
						{#each drafted as f (f.key)}
							{#each changes(ruleNow(f), draft[f.key] ?? NONE_RULE) as row, i (row.label)}
								<tr class={i === 0 ? 'border-t' : ''}>
									<th scope="row" class="px-4 py-1 font-semibold">{i === 0 ? functionLabel(f.key) : ''}</th>
									<td class="px-4 py-1 text-muted-foreground">{row.label}</td>
									<td class="px-4 py-1">{row.before}</td>
									<td class="px-4 py-1 font-semibold">{row.after}</td>
								</tr>
							{/each}
						{/each}
					</tbody>
				</table>
			</div>
			<p>{mv.follow.length ? `${m.models_apply_follow({ n: mv.follow.length })} ${namesOf(mv.follow)}` : m.models_apply_none()}</p>
			{#if mv.own.length}<p>{m.models_apply_own({ n: mv.own.length, names: namesOf(mv.own) })}</p>{/if}
			<Dialog.Footer>
				<Button variant="outline" onclick={() => (asking = false)}>{m.cancel()}</Button>
				<Button onclick={save}>{m.models_apply()}</Button>
			</Dialog.Footer>
		{/if}
	</Dialog.Content>
</Dialog.Root>

<Dialog.Root open={askFollow} onOpenChange={(o) => !o && (askFollow = false)}>
	<Dialog.Content class="sm:max-w-lg">
		{#if open && askFollow}
			<Dialog.Header>
				<Dialog.Title>{m.models_follow_heading({ model: open.id })}</Dialog.Title>
				<Dialog.Description>{m.models_follow_text()}</Dialog.Description>
			</Dialog.Header>
			<Dialog.Footer>
				<Button variant="outline" onclick={() => (askFollow = false)}>{m.cancel()}</Button>
				<Button onclick={follow}>{m.models_follow_all()}</Button>
			</Dialog.Footer>
		{/if}
	</Dialog.Content>
</Dialog.Root>
