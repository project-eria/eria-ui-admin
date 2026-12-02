<script lang="ts">
	// Rights › Simulator (admin session): « would this device let them? »,
	// answered by auth with the decision of the Things on the current rights.
	// The refusal is explained in the admin's words, with the steps numbered
	// 1 to 6 (the decision's 3, 4, 5, 6, 7, 8: the others never come here).
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import ShieldCheckIcon from '@lucide/svelte/icons/shield-check';
	import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
	import CircleXIcon from '@lucide/svelte/icons/circle-x';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import { client, type AppRecord, type Profile, type Simulation, type TerminalRecord, type ThingRights } from '#lib/client/eria.ts';
	import { levelLabel } from '#lib/time.ts';
	import { functionLabel, grantLabel } from '#lib/grants.ts';
	import { m } from '#lib/paraglide/messages.js';

	let things = $state<ThingRights[]>([]);
	let apps = $state<AppRecord[]>([]);
	let terminals = $state<TerminalRecord[]>([]);
	let profiles = $state<Profile[]>([]);
	let error = $state('');
	const detail = (e: unknown) => (e instanceof Error ? e.message : String(e));
	const adopted = $derived(things.filter((t) => t.adopted));
	const active = $derived(terminals.filter((x) => x.status === 'active'));
	const appsWithKey = $derived(apps.filter((a) => a.kid && a.node !== a.app));

	let sim = $state({ app: '', terminal: '', profile: 0, out: false, thing: '', key: '' });
	// « Who »: signed out, a profile, or an app (its service token, no terminal).
	const who = $derived(sim.app ? `app:${sim.app}` : String(sim.profile));
	function setWho(v: string) {
		sim.app = v.startsWith('app:') ? v.slice(4) : '';
		sim.profile = sim.app ? 0 : Number(v);
	}
	const simThing = $derived(adopted.find((t) => t.id === sim.thing));
	let result = $state<Simulation | null>(null);
	// The request the result answers: the form may change after.
	let asked = $state<typeof sim | null>(null);
	let simError = $state('');

	onMount(async () => {
		try {
			[things, apps] = await Promise.all([client.thingRights(), client.apps()]);
			[terminals, profiles] = await Promise.all([client.terminalRecords().catch(() => []), client.profiles().catch(() => [])]);
			const t = page.url.searchParams.get('thing');
			if (t && adopted.some((x) => x.id === t)) sim.thing = t;
		} catch (e) {
			error = m.load_error({ detail: detail(e) });
		}
	});

	// The example: a fixed screen of a room, signed out, and a device of that room.
	const example = $derived.by(() => {
		for (const x of active) {
			if (x.type !== 'fixed' || !x.zone) continue;
			const t = adopted.find((t) => t.zones.includes(x.zone!) && t.functions.length);
			if (!t) continue;
			const key = t.functions.find((k) => !k.endsWith('/read')) ?? t.functions[0];
			return { terminal: x, thing: t, key };
		}
		return null;
	});
	function tryExample() {
		const e = example!;
		sim = { app: '', terminal: e.terminal.id, profile: 0, out: false, thing: e.thing.id, key: e.key };
	}

	async function simulate(e: SubmitEvent) {
		e.preventDefault();
		simError = '';
		result = null;
		const q = $state.snapshot(sim);
		try {
			result = await client.simulate(q);
			asked = q;
		} catch (err) {
			simError = m.rights_failed({ detail: detail(err) });
		}
	}

	// The decision's steps, as the page numbers them.
	const shown: Record<number, number> = { 3: 1, 4: 2, 5: 3, 6: 4, 7: 5, 8: 6 };
	const stepReason: Record<number, () => string> = { 3: m.rights_step_3, 4: m.rights_step_4, 5: m.rights_step_5, 7: m.rights_step_7, 8: m.rights_step_8 };
	const placeLabel: Record<string, () => string> = { local: m.rights_local, remote: m.rights_remote, outside: m.rights_outside };

	/** What the result says, in the words of the request it answers. */
	const answer = $derived.by(() => {
		if (!result || !asked) return null;
		const thing = adopted.find((t) => t.id === asked!.thing);
		const terminal = terminals.find((x) => x.id === asked!.terminal);
		const whoName = asked.app
			? (apps.find((a) => a.id === asked!.app)?.app ?? asked.app)
			: asked.profile
				? (profiles.find((p) => p.id === asked!.profile)?.name ?? String(asked.profile))
				: m.rights_sim_signed_out_on({ terminal: terminal?.name ?? '' });
		return {
			thingId: thing?.id ?? asked.thing,
			thingName: thing?.title || asked.thing,
			fn: functionLabel(asked.key),
			who: whoName,
			profile: !asked.app && asked.profile !== 0,
			place: result.place ? placeLabel[result.place]?.() ?? result.place : ''
		};
	});
</script>

<div class="grid gap-2">
	<h1 class="text-2xl font-bold">{m.rights_sim()}</h1>
	<p class="text-lg">{m.rights_sim_intro()}</p>
</div>
<div role="alert">{#if error}<p class="font-semibold text-destructive">{error}</p>{/if}</div>

{#if example}
	<div class="flex flex-wrap items-center gap-3 rounded-lg bg-muted px-4 py-3">
		<p class="min-w-0 flex-[1_1_22rem]">
			<strong>{m.rights_sim_example()}</strong>
			{m.rights_sim_example_text({ zone: example.terminal.zone ?? '', fn: functionLabel(example.key), thing: example.thing.title || example.thing.id })}
		</p>
		<Button variant="outline" onclick={tryExample}>{m.rights_sim_example_try()}</Button>
	</div>
{/if}

<form onsubmit={simulate} class="grid gap-4 rounded-lg border bg-card p-6">
	<fieldset class="grid gap-3">
		<legend class="mb-1 text-lg font-bold">{m.rights_sim_who()}</legend>
		<p class="text-sm text-muted-foreground">{m.rights_sim_who_help()}</p>
		<div class="grid gap-3 sm:grid-cols-2">
			<Field.Field>
				<Field.Label for="sim-term">{m.rights_sim_terminal()}</Field.Label>
				<NativeSelect.Root id="sim-term" class="w-full" bind:value={sim.terminal} required={!sim.app} disabled={!!sim.app}>
					<NativeSelect.Option value="">—</NativeSelect.Option>
					{#each active as x (x.id)}<NativeSelect.Option value={x.id}>{x.name}{x.zone ? ` (${x.zone})` : ''}</NativeSelect.Option>{/each}
				</NativeSelect.Root>
			</Field.Field>
			<Field.Field>
				<Field.Label for="sim-profile">{m.rights_sim_profile()}</Field.Label>
				<NativeSelect.Root id="sim-profile" class="w-full" value={who} onchange={(e) => setWho(e.currentTarget.value)}>
					<NativeSelect.Option value="0">{m.rights_sim_signed_out()}</NativeSelect.Option>
					{#each profiles.filter((p) => (p.level ?? 9) > 0) as p (p.id)}<NativeSelect.Option value={String(p.id)}>{p.name} ({levelLabel(p.level ?? 9)})</NativeSelect.Option>{/each}
					{#each appsWithKey as a (a.id)}<NativeSelect.Option value="app:{a.id}">{m.rights_sim_app({ name: a.app })}</NativeSelect.Option>{/each}
				</NativeSelect.Root>
			</Field.Field>
		</div>
	</fieldset>
	<hr />
	<fieldset class="grid gap-3">
		<legend class="mb-1 text-lg font-bold">{m.rights_sim_what()}</legend>
		<p class="text-sm text-muted-foreground">{m.rights_sim_what_help()}</p>
		<div class="grid gap-3 sm:grid-cols-2">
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
		</div>
	</fieldset>
	<hr />
	<fieldset class="grid gap-3">
		<legend class="mb-1 text-lg font-bold">{m.rights_sim_where()}</legend>
		<p class="text-sm text-muted-foreground">{m.rights_sim_where_help()}</p>
		<Field.Field orientation="horizontal">
			<Checkbox id="sim-out" bind:checked={sim.out} />
			<Field.Label for="sim-out">{m.rights_sim_out()}</Field.Label>
		</Field.Field>
	</fieldset>
	<div><Button type="submit"><ShieldCheckIcon />{m.rights_sim_run()}</Button></div>
	<p role="alert" class="font-semibold text-destructive empty:hidden">{simError}</p>
</form>

<div role="status">
	{#if result && answer}
		{@const a = answer}
		{#if result.allow}
			<section aria-labelledby="sim-answer" class="grid gap-3 rounded-lg border-2 border-success bg-success/10 p-5">
				<h2 id="sim-answer" class="flex items-center gap-2 text-xl font-bold text-success">
					<CircleCheckIcon aria-hidden="true" />{result.grant ? m.rights_sim_granted() : m.rights_sim_allow({ level: result.level })}
				</h2>
				{#if result.grant}
					<p>{(result.grantAlone ? m.rights_sim_granted_app_text : m.rights_sim_granted_text)({ who: a.who, grant: grantLabel(result.grant, things) })}</p>
					<p>{m.rights_sim_without({ step: shown[result.withoutStep ?? 7] ?? result.withoutStep ?? 7 })}</p>
				{:else if a.place}
					<p>{m.rights_sim_allow_text({ place: a.place, fn: a.fn, need: result.need })}</p>
				{/if}
			</section>
		{:else}
			<section aria-labelledby="sim-answer" class="grid gap-3 rounded-lg border-2 border-destructive bg-destructive/10 p-5">
				<h2 id="sim-answer" class="flex items-center gap-2 text-xl font-bold text-destructive">
					<CircleXIcon aria-hidden="true" />
					{shown[result.step]
						? m.rights_sim_denied({ step: shown[result.step], reason: stepReason[result.step]?.() ?? result.reason })
						: m.rights_sim_denied_other({ reason: result.reason })}
				</h2>
				{#if result.step === 7 && a.place}
					<p>{result.need ? m.rights_sim_need({ place: a.place, fn: a.fn, need: result.need, who: a.who, level: result.level }) : m.rights_sim_need_none({ place: a.place, fn: a.fn })}</p>
					<div class="grid gap-1">
						<p class="font-semibold">{m.rights_sim_fix()}</p>
						<ul class="list-disc space-y-1 pl-6">
							<li><a class="underline underline-offset-4" href="/rights?thing={encodeURIComponent(a.thingId)}">{m.rights_sim_fix_rule({ fn: a.fn, thing: a.thingName })}</a></li>
							{#if a.profile}<li><a class="underline underline-offset-4" href="/profiles">{m.rights_sim_fix_grant({ who: a.who, thing: a.thingName })}</a></li>{/if}
						</ul>
					</div>
				{:else if result.step === 8}
					<p>{m.rights_sim_confirm()}</p>
				{/if}
			</section>
		{/if}
	{/if}
</div>

<section aria-labelledby="sim-read" class="grid gap-3 rounded-lg border bg-card p-5">
	<h2 id="sim-read" class="text-lg font-bold">{m.rights_sim_read()}</h2>
	<dl class="grid gap-x-4 gap-y-2 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]">
		<dt class="font-bold">{m.rights_sim_read_allow()}</dt>
		<dd>{m.rights_sim_read_allow_text()}</dd>
		<dt class="font-bold">{m.rights_sim_read_deny()}</dt>
		<dd>{m.rights_sim_read_deny_text()}</dd>
		<dt class="font-bold">{m.rights_sim_read_grant()}</dt>
		<dd>{m.rights_sim_read_grant_text()}</dd>
	</dl>
</section>

<details class="rounded-lg border bg-card p-5">
	<summary class="min-h-8 cursor-pointer text-lg font-bold">{m.rights_sim_steps()}</summary>
	<p class="mt-3 text-muted-foreground">{m.rights_sim_steps_text()}</p>
	<ol class="mt-3 list-decimal space-y-2 pl-7">
		<li><strong>{m.rights_sim_step1()}</strong> {m.rights_sim_step1_text()}</li>
		<li><strong>{m.rights_sim_step2()}</strong> {m.rights_sim_step2_text()}</li>
		<li><strong>{m.rights_sim_step3()}</strong> {m.rights_sim_step3_text()}</li>
		<li><strong>{m.rights_sim_step4()}</strong> {m.rights_sim_step4_text()}</li>
		<li><strong>{m.rights_sim_step5()}</strong> {m.rights_sim_step5_text()}</li>
		<li><strong>{m.rights_sim_step6()}</strong> {m.rights_sim_step6_text()}</li>
	</ol>
</details>
