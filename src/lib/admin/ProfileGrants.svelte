<script lang="ts">
	// A person's grants (admin session, design « Écrans grants », AUTH-DESIGN
	// §2.6): what each covers in plain words, the deadline of those on a
	// confirmable command (90 days at most), give one, take one back. Taking
	// one back makes the person's tokens fall at once; their session stays.
	import ClockIcon from '@lucide/svelte/icons/clock';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import * as RadioGroup from '#lib/components/ui/radio-group/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { client, type PersonGrant, type Profile, type ThingRights } from '#lib/client/eria.ts';
	import { covered, functionLabel, grantLabel, grantOps, opLabel, type ParsedGrant } from '#lib/grants.ts';
	import { day, levelLabel } from '#lib/time.ts';
	import { m } from '#lib/paraglide/messages.js';

	let {
		profile = $bindable(),
		grants,
		things,
		changed
	}: { profile: Profile | null; grants: PersonGrant[]; things: ThingRights[]; changed: (status: string) => Promise<void> } = $props();

	const MAX_DAYS = 90;
	const now = () => Date.now() / 1000;
	const mine = $derived(profile ? grants.filter((g) => g.profile === profile!.id) : []);
	const adopted = $derived(things.filter((t) => t.adopted));
	const rooms = $derived([...new Set(adopted.flatMap((t) => t.zones))].sort());
	const label = (g: string) => grantLabel(g, things);
	const detail = (e: unknown) => (e instanceof Error ? e.message : String(e));

	let error = $state('');
	let removing = $state<PersonGrant | null>(null);

	// --- Giving one ---
	let adding = $state(false);
	let scope = $state<ParsedGrant['scope']>('thing');
	let selector = $state('');
	let op = $state<ParsedGrant['op']>('read');
	let until = $state(''); // YYYY-MM-DD, a confirmable command only
	const draft = $derived(selector ? `${scope}:${selector}:${op}` : '');
	const coverage = $derived(draft ? covered(draft, things) : []);
	const confirmed = $derived(coverage.flatMap((c) => c.keys.filter((k) => c.confirmable.includes(k))));
	const latest = () => new Date((now() + MAX_DAYS * 86400) * 1000).toISOString().slice(0, 10);

	function startAdding() {
		adding = true;
		scope = 'thing';
		selector = '';
		op = 'read';
		until = latest();
		error = '';
	}

	async function run(work: () => Promise<unknown>, done: string) {
		try {
			await work();
			error = '';
			await changed(done);
		} catch (e) {
			error = m.edit_failed({ detail: detail(e) });
		}
	}

	async function give(e: SubmitEvent) {
		e.preventDefault();
		if (!draft) return;
		// The end of the chosen day; the server keeps 90 days at most.
		const expires = confirmed.length && until ? Math.floor(new Date(`${until}T23:59:59`).getTime() / 1000) : 0;
		await run(() => client.addGrant(profile!.id, draft, expires), m.grant_given({ grant: label(draft), name: profile!.name }));
		if (!error) adding = false;
	}

	async function remove() {
		const g = removing!;
		removing = null;
		await run(() => client.removeGrant(g.profile, g.grant), m.grant_removed({ grant: label(g.grant), name: profile!.name }));
	}
</script>

<Dialog.Root open={profile !== null} onOpenChange={(o) => !o && (profile = null)}>
	<Dialog.Content class="sm:max-w-xl">
		{#if profile}
			<Dialog.Header>
				<Dialog.Title>{adding ? m.grant_give_to({ name: profile.name }) : m.grants_of({ name: profile.name })}</Dialog.Title>
				{#if !adding}<Dialog.Description>{m.grants_of_text({ level: levelLabel(profile.level ?? 9) })}</Dialog.Description>{/if}
			</Dialog.Header>
			<p role="alert" class="font-semibold text-destructive empty:hidden">{error}</p>

			{#if !adding}
				{#if mine.length}
					<ul class="grid gap-3">
						{#each mine as g (g.grant)}
							{@const expired = g.expires > 0 && g.expires <= now()}
							{@const cov = covered(g.grant, things)}
							<li class={['flex flex-wrap items-start gap-3 rounded-lg p-4', expired ? 'bg-muted' : 'border']}>
								<div class="grid min-w-48 flex-1 gap-1">
									<p class={['font-bold', expired && 'text-muted-foreground']}>{label(g.grant)}</p>
									{#if expired}
										<p class="text-muted-foreground">{m.grant_expired({ when: day(g.expires) })}</p>
									{:else}
										<p class="text-muted-foreground">
											{cov.length ? m.grant_covers({ count: cov.length, things: cov.map((c) => c.thing.title || c.thing.id).join(', ') }) : m.grant_covers_none()}
										</p>
										{#if g.expires}
											<p class="inline-flex items-center gap-1.5 self-start rounded-full bg-warning/10 px-2.5 py-0.5 text-sm font-semibold text-warning">
												<ClockIcon class="size-4" aria-hidden="true" />{m.grant_until({ when: day(g.expires) })}
											</p>
										{:else}
											<p class="text-sm text-muted-foreground">{m.grant_since({ when: day(g.added) })}</p>
										{/if}
									{/if}
								</div>
								<div class="flex flex-wrap gap-2">
									{#if expired || g.expires}
										<Button variant="outline" onclick={() => run(() => client.addGrant(g.profile, g.grant), m.grant_given({ grant: label(g.grant), name: profile!.name }))}>
											{expired ? m.grant_again() : m.grant_extend()}
										</Button>
									{/if}
									<Button variant="outline" onclick={() => (removing = g)} aria-label={m.grant_remove_named({ grant: label(g.grant) })}>
										{expired ? m.grant_erase() : m.grant_remove()}
									</Button>
								</div>
							</li>
						{/each}
					</ul>
				{:else}
					<p class="text-muted-foreground">{m.grants_none()}</p>
				{/if}
				<Dialog.Footer class="sm:justify-between">
					<Button onclick={startAdding}><PlusIcon />{m.grant_give()}</Button>
					<Button variant="outline" onclick={() => (profile = null)}>{m.close_action()}</Button>
				</Dialog.Footer>
			{:else}
				<form class="grid gap-5" onsubmit={give}>
					<Field.Set>
						<Field.Legend variant="label">{m.grant_on()}</Field.Legend>
						<RadioGroup.Root bind:value={scope} onValueChange={() => (selector = '')} class="flex flex-wrap gap-4">
							{#each [['thing', m.grant_scope_thing()], ['room', m.grant_scope_room()]] as [v, text] (v)}
								<Field.Field orientation="horizontal" class="w-auto">
									<RadioGroup.Item value={v} id="g-scope-{v}" />
									<Label for="g-scope-{v}" class="font-normal">{text}</Label>
								</Field.Field>
							{/each}
						</RadioGroup.Root>
					</Field.Set>
					<Field.Field>
						<Field.Label for="g-selector">{scope === 'thing' ? m.rights_thing() : m.grant_scope_room()}</Field.Label>
						<NativeSelect.Root id="g-selector" class="w-full" bind:value={selector} required>
							<NativeSelect.Option value="">—</NativeSelect.Option>
							{#if scope === 'thing'}
								{#each adopted as t (t.id)}<NativeSelect.Option value={t.id}>{t.title || t.id}{t.zones.length ? ` — ${t.zones.join(', ')}` : ''}</NativeSelect.Option>{/each}
							{:else}
								{#each rooms as r (r)}<NativeSelect.Option value={r}>{r}</NativeSelect.Option>{/each}
							{/if}
						</NativeSelect.Root>
					</Field.Field>
					<Field.Set>
						<Field.Legend variant="label">{m.grant_for()}</Field.Legend>
						<RadioGroup.Root bind:value={op} class="grid gap-2 sm:grid-cols-2">
							{#each grantOps as o (o)}
								<Field.Field orientation="horizontal">
									<RadioGroup.Item value={o} id="g-op-{o}" />
									<Label for="g-op-{o}" class="font-normal first-letter:uppercase">{o === '*' ? m.grant_op_all_long() : opLabel(o)}</Label>
								</Field.Field>
							{/each}
						</RadioGroup.Root>
					</Field.Set>

					{#if draft}
						<div class="grid gap-2 rounded-lg bg-muted p-4" aria-live="polite">
							<p class="font-bold">{m.grant_preview({ name: profile.name })}</p>
							{#if coverage.some((c) => c.keys.length)}
								<ul class="grid list-disc gap-1 pl-5">
									{#each coverage.filter((c) => c.keys.length) as c (c.thing.id)}
										<li>{c.thing.title || c.thing.id} — {c.keys.map(functionLabel).join(', ')}</li>
									{/each}
								</ul>
							{:else}
								<p>{m.grant_covers_none()}</p>
							{/if}
							{#if coverage.some((c) => c.confirmable.some((k) => !c.keys.includes(k)))}
								<p class="text-sm text-muted-foreground">{m.grant_not_confirmable()}</p>
							{/if}
							<p class="text-sm text-muted-foreground">{scope === 'room' ? m.grant_room_grows() : m.grant_thing_grows()}</p>
						</div>
					{/if}

					{#if confirmed.length}
						<div class="flex gap-3 rounded-lg bg-warning/10 p-4 text-warning">
							<TriangleAlertIcon class="mt-0.5 size-5 shrink-0" aria-hidden="true" />
							<div class="grid gap-3">
								<p class="text-foreground"><strong>{m.grant_confirmable()}</strong> {m.grant_confirmable_text()}</p>
								<Field.Field orientation="horizontal" class="w-auto">
									<Field.Label for="g-until" class="text-foreground">{m.grant_until_label()}</Field.Label>
									<Input id="g-until" type="date" class="w-auto" bind:value={until} max={latest()} min={new Date().toISOString().slice(0, 10)} required />
								</Field.Field>
							</div>
						</div>
					{/if}

					<Dialog.Footer>
						<Button type="button" variant="outline" onclick={() => (adding = false)}>{m.edit_cancel()}</Button>
						<Button type="submit" disabled={!draft}>{m.grant_give_button()}</Button>
					</Dialog.Footer>
				</form>
			{/if}
		{/if}
	</Dialog.Content>
</Dialog.Root>

<AlertDialog.Root open={removing !== null} onOpenChange={(o) => !o && (removing = null)}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{m.grant_remove_heading({ grant: removing ? label(removing.grant) : '', name: profile?.name ?? '' })}</AlertDialog.Title>
			<AlertDialog.Description>{m.grant_remove_back({ level: levelLabel(profile?.level ?? 9) })}</AlertDialog.Description>
		</AlertDialog.Header>
		<ul class="grid list-disc gap-2 pl-5">
			<li>{m.grant_remove_1()}</li>
			<li>{m.grant_remove_2()}</li>
		</ul>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{m.edit_cancel()}</AlertDialog.Cancel>
			<AlertDialog.Action variant="destructive" onclick={remove}>{m.grant_remove_button()}</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
