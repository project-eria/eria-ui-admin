<script lang="ts">
	// Journal (admin session, design « Écrans journal », AUTH-DESIGN §4.5,
	// step 5e-6): one day of auth's journal, said in plain words; a line's
	// detail with what its session got or tried; whole days erased by an
	// order the admin validates on the phone, here and in the coordinator's copy.
	// Each reading is journaled by auth.
	import { onMount } from 'svelte';
	import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import * as RadioGroup from '#lib/components/ui/radio-group/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { client, type JournalLine } from '#lib/client/eria.ts';
	import { describe, sessionOf, sortOf, type Names, type Sort } from '#lib/journal.ts';
	import { act } from './coordinator/coordinator.svelte.ts';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { m } from '#lib/paraglide/messages.js';
	import { detail } from '#lib/errors.ts';
	import { clock } from '#lib/time.ts';
	import PageHeader from '#lib/PageHeader.svelte';
	import LoadError from '#lib/LoadError.svelte';

	// A date input's value, local time: YYYY-MM-DD.
	const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
	const daysAgo = (n: number) => {
		const d = new Date();
		d.setDate(d.getDate() - n);
		return iso(d);
	};
	const time = (unix: number) => clock(unix);
	const longDay = (value: string) => new Date(`${value}T12:00`).toLocaleDateString(getLocale(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

	let dayValue = $state(iso(new Date()));
	let sort = $state<Sort>('all');
	let search = $state('');
	let refusedOnly = $state(false);
	let lines = $state<JournalLine[]>([]);
	let names = $state<Names>({ people: {}, terminals: {}, apps: {}, things: {} });
	let error = $state('');
	let status = $state('');
	let reads = $state(0); // bumped to read the day again
	let readFailed = $state(false); // the error is a read: trying again makes sense

	const sorts: [Sort, () => string][] = [
		['all', m.journal_sort_all],
		['sessions', m.journal_sort_sessions],
		['commands', m.journal_sort_commands],
		['admin', m.journal_sort_admin],
		['devices', m.journal_sort_devices]
	];

	// Newest first, as the admin looks for what just happened.
	const rows = $derived(
		lines
			.map((l) => ({ line: l, d: describe(l, names) }))
			.filter(({ line, d }) => (sort === 'all' || sortOf(line.type) === sort) && (!refusedOnly || d.refused))
			.filter(({ d }) => !search.trim() || [d.who, d.where, d.on].some((t) => t.toLowerCase().includes(search.trim().toLowerCase())))
			.reverse()
	);

	onMount(loadNames);
	async function loadNames() {
		try {
			const [people, terminals, apps, things] = await Promise.all([client.profiles(), client.terminalRecords(), client.apps(), client.thingRights()]);
			names = {
				people: Object.fromEntries(people.map((p) => [`profil:${p.id}`, p.name])),
				terminals: Object.fromEntries(terminals.map((t) => [t.id, t.name])),
				apps: Object.fromEntries(apps.map((a) => [a.id, a.app])),
				things: Object.fromEntries(things.map((t) => [t.id, t.title || t.id]))
			};
		} catch (e) {
			error = m.load_error({ detail: detail(e) });
			readFailed = true;
		}
	}
	const again = () => (loadNames(), reads++);

	// The day's lines, again when the day changes: a local day spans two UTC days at most.
	$effect(() => {
		void reads;
		const from = new Date(`${dayValue}T00:00`);
		if (isNaN(from.getTime())) return;
		const to = new Date(from);
		to.setDate(to.getDate() + 1);
		client.journal(from.getTime() / 1000, to.getTime() / 1000).then(
			(l) => ((lines = l), (error = ''), (readFailed = false)),
			(e) => ((error = m.load_error({ detail: detail(e) })), (readFailed = true))
		);
	});

	// A line's detail, and what its session got or tried.
	let shown = $state<JournalLine | null>(null);
	let same = $state<JournalLine[]>([]);
	async function open(l: JournalLine) {
		shown = l;
		same = [];
		const session = sessionOf(l);
		if (session) same = await client.journalSession(session).catch(() => []);
	}

	// Erasing whole days: up to yesterday, by the coordinator's validated order.
	let erasing = $state(false);
	let until = $state(daysAgo(31));
	let all = $state('comfort');
	async function erase(e: SubmitEvent) {
		e.preventDefault();
		erasing = false;
		try {
			// The order's day is a UTC day: the coordinator and auth keep UTC days.
			await act('eraseAuthJournal', { until, all: all === 'all' });
			status = m.journal_erase_done({ until: longDay(until) });
			reads++;
		} catch (err) {
			error = m.edit_failed({ detail: detail(err) });
			readFailed = false;
		}
	}
</script>

<PageHeader title={m.nav_journal()} intro={m.journal_intro()} />
<p role="status" class="flex items-center gap-3 rounded-lg bg-success/15 px-4 py-3 font-semibold text-success empty:hidden">
	{#if status}<CircleCheckIcon class="size-6 shrink-0" aria-hidden="true" />{status}{/if}
</p>
<LoadError {error} retry={readFailed ? again : undefined} />

<form class="flex flex-wrap items-end gap-4 rounded-xl border bg-card p-4" onsubmit={(e) => e.preventDefault()}>
	<div class="grid gap-1.5">
		<Label for="j-day">{m.journal_day()}</Label>
		<Input id="j-day" type="date" class="w-auto" bind:value={dayValue} max={iso(new Date())} />
	</div>
	<div class="grid gap-1.5">
		<Label for="j-sort">{m.journal_sort()}</Label>
		<NativeSelect.Root id="j-sort" bind:value={sort}>
			{#each sorts as [v, text] (v)}<NativeSelect.Option value={v}>{text()}</NativeSelect.Option>{/each}
		</NativeSelect.Root>
	</div>
	<div class="grid min-w-56 flex-1 gap-1.5">
		<Label for="j-search">{m.journal_search()}</Label>
		<Input id="j-search" type="search" placeholder={m.journal_search_hint()} bind:value={search} />
	</div>
	<div class="flex h-11 items-center gap-2.5">
		<Checkbox id="j-refused" bind:checked={refusedOnly} />
		<Label for="j-refused" class="font-normal">{m.journal_refused_only()}</Label>
	</div>
</form>

<p class="text-muted-foreground" aria-live="polite">{m.journal_count({ count: rows.length })}</p>

{#if rows.length === 0}
	<p class="rounded-xl border bg-card p-6 text-muted-foreground">{m.journal_none()}</p>
{:else}
	<div class="overflow-x-auto rounded-xl border bg-card">
		<Table.Root class="min-w-[760px]">
			<caption class="sr-only">{m.journal_caption({ day: longDay(dayValue) })}</caption>
			<Table.Header>
				<Table.Row>
					<Table.Head class="w-20">{m.journal_time()}</Table.Head>
					<Table.Head>{m.journal_who()}</Table.Head>
					<Table.Head>{m.journal_what()}</Table.Head>
					<Table.Head>{m.journal_result()}</Table.Head>
					<Table.Head>{m.journal_kept()}</Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each rows as { line, d } (line.id)}
					<Table.Row>
						<Table.Cell class="align-top tabular-nums">{time(line.at)}</Table.Cell>
						<Table.Cell class="align-top whitespace-normal">
							<span class="font-bold">{d.who}</span>{#if d.where}<br /><span class="text-sm text-muted-foreground">{d.where}</span>{/if}
						</Table.Cell>
						<Table.Cell class="align-top whitespace-normal">
							<button type="button" class="min-h-11 text-left font-semibold underline underline-offset-4" onclick={() => open(line)}>{d.what}</button>
							{#if d.on}<br /><span class="text-sm text-muted-foreground">{d.on}</span>{/if}
						</Table.Cell>
						<Table.Cell class="align-top whitespace-normal">
							{#if d.refused}
								<span class="inline-flex rounded-full bg-warning/15 px-2.5 py-0.5 text-sm font-bold text-warning">{m.journal_refused()}</span>
								{#if d.why}<br /><span class="text-sm text-muted-foreground">{d.why}</span>{/if}
							{:else}
								<span class="text-muted-foreground">{m.journal_done()}</span>
							{/if}
						</Table.Cell>
						<Table.Cell class="align-top text-muted-foreground">{d.keep}</Table.Cell>
					</Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
	</div>
{/if}
<p class="text-sm text-muted-foreground">{m.journal_footer()}</p>
<Button variant="outline" class="justify-self-start border-destructive text-destructive" onclick={() => (erasing = true)}>{m.journal_erase()}</Button>

<Dialog.Root open={shown !== null} onOpenChange={(o) => !o && (shown = null)}>
	<Dialog.Content class="sm:max-w-xl">
		{#if shown}
			{@const d = describe(shown, names)}
			<Dialog.Header>
				{#if d.refused}<span class="w-fit rounded-full bg-warning/15 px-2.5 py-0.5 text-sm font-bold text-warning">{m.journal_refused()}</span>{/if}
				<Dialog.Title class="text-xl">{d.who} · {d.what}</Dialog.Title>
				<Dialog.Description>{new Date(shown.at * 1000).toLocaleString(getLocale(), { dateStyle: 'full', timeStyle: 'medium' })}</Dialog.Description>
			</Dialog.Header>
			<dl class="grid grid-cols-[9rem_minmax(0,1fr)] gap-x-4 gap-y-2 rounded-lg border p-4">
				{#if d.where}<dt class="text-muted-foreground">{m.journal_from()}</dt><dd>{d.where}</dd>{/if}
				{#if d.on}<dt class="text-muted-foreground">{m.journal_on()}</dt><dd>{d.on}</dd>{/if}
				{#if d.why}<dt class="text-muted-foreground">{m.journal_why()}</dt><dd>{d.why}</dd>{/if}
				<dt class="text-muted-foreground">{m.journal_noted_by()}</dt><dd>{d.by}</dd>
				<dt class="text-muted-foreground">{m.journal_kept()}</dt><dd>{d.keep}</dd>
			</dl>
			{#if same.length > 1}
				<section aria-labelledby="j-same" class="grid gap-2">
					<h2 id="j-same" class="font-bold">{m.journal_same()}</h2>
					<p class="text-sm text-muted-foreground">{m.journal_same_intro()}</p>
					<ol class="divide-y rounded-lg border">
						{#each same as l (l.id)}
							{@const s = describe(l, names)}
							<li class="grid grid-cols-[4rem_minmax(0,1fr)] gap-3 px-4 py-2.5 {l.id === shown.id ? 'bg-muted font-bold' : ''}">
								<span class="tabular-nums text-muted-foreground">{time(l.at)}</span>
								<span>{s.what}{s.on ? ` — ${s.on}` : ''}{s.refused ? ` — ${m.journal_refused().toLowerCase()}` : ''}{l.id === shown.id ? ` ${m.journal_this_line()}` : ''}</span>
							</li>
						{/each}
					</ol>
				</section>
			{/if}
			<details class="text-sm text-muted-foreground">
				<summary class="flex min-h-11 cursor-pointer items-center font-semibold text-foreground">{m.journal_tech()}</summary>
				<p class="font-mono break-all">{[shown.type, shown.reason, shown.source, shown.subject, shown.object, shown.jti, shown.detail].filter(Boolean).join(' · ')}</p>
			</details>
			<Dialog.Footer><Button variant="outline" onclick={() => (shown = null)}>{m.journal_back()}</Button></Dialog.Footer>
		{/if}
	</Dialog.Content>
</Dialog.Root>

<Dialog.Root bind:open={erasing}>
	<Dialog.Content class="sm:max-w-lg">
		<form class="grid gap-5" onsubmit={erase}>
			<Dialog.Header>
				<Dialog.Title class="text-xl">{m.journal_erase_title()}</Dialog.Title>
				<Dialog.Description>{m.journal_erase_intro()}</Dialog.Description>
			</Dialog.Header>
			<div class="grid gap-1.5">
				<Label for="j-until">{m.journal_erase_until()}</Label>
				<Input id="j-until" type="date" class="w-auto" bind:value={until} max={daysAgo(1)} required />
			</div>
			<fieldset class="grid gap-3">
				<legend class="mb-2 font-bold">{m.journal_erase_which()}</legend>
				<RadioGroup.Root bind:value={all} class="grid gap-3">
					<div class="flex items-start gap-3">
						<RadioGroup.Item value="comfort" id="j-comfort" aria-describedby="j-comfort-help" class="mt-1" />
						<div><Label for="j-comfort">{m.journal_erase_comfort()}</Label><p id="j-comfort-help" class="text-sm text-muted-foreground">{m.journal_erase_comfort_help()}</p></div>
					</div>
					<div class="flex items-start gap-3">
						<RadioGroup.Item value="all" id="j-all" aria-describedby="j-all-help" class="mt-1" />
						<div><Label for="j-all">{m.journal_erase_all()}</Label><p id="j-all-help" class="text-sm text-muted-foreground">{m.journal_erase_all_help()}</p></div>
					</div>
				</RadioGroup.Root>
			</fieldset>
			<p class="rounded-lg bg-warning/15 px-4 py-3 text-warning">{m.journal_erase_warning()}</p>
			<Dialog.Footer>
				<Button type="button" variant="outline" onclick={() => (erasing = false)}>{m.journal_cancel()}</Button>
				<Button type="submit" variant="destructive">{m.journal_erase_go()}</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
