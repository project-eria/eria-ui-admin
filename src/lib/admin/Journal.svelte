<script lang="ts">
	// Journal (admin session, AUTH-DESIGN §4.5, step 5e-6): one day in one
	// timeline, said in plain words — auth's journal (people, terminals,
	// administration, Things) and the coordinator's own events (nodes, modules,
	// devices; only its latest, it keeps them in memory). A line's detail with
	// what its session got or tried; whole days erased by an order the admin
	// validates on the phone, here and in the coordinator's copy. Each reading
	// is journaled by auth.
	import { onMount } from 'svelte';
	import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import ChevronLeftIcon from '@lucide/svelte/icons/chevron-left';
	import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
	import SearchIcon from '@lucide/svelte/icons/search';
	import * as InputGroup from '#lib/components/ui/input-group/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';
	import * as RadioGroup from '#lib/components/ui/radio-group/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { client, type JournalLine } from '#lib/client/eria.ts';
	import { describe, describeEvent, kindOf, sentence, sessionOf, type Kind, type Names } from '#lib/journal.ts';
	import { act, coordinator, follow } from './coordinator/coordinator.svelte.ts';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { m } from '#lib/paraglide/messages.js';
	import { detail } from '#lib/errors.ts';
	import { clock, day } from '#lib/time.ts';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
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
	const dayOf = (unix: number) => day(unix);
	const longDay = (value: string) => new Date(`${value}T12:00`).toLocaleDateString(getLocale(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

	let dayValue = $state(iso(new Date()));
	// How far back the list goes from the day shown: a question like « when
	// did Anne last open the garage? » spans days (critique F29).
	let span = $state('1');
	const spanDays = $derived(Number(span) || 1);
	let filter = $state('all');
	let search = $state('');
	let lines = $state<JournalLine[]>([]);
	let names = $state<Names>({ people: {}, terminals: {}, apps: {}, things: {} });
	let error = $state('');
	let status = $state('');
	let reads = $state(0); // bumped to read the day again
	let loaded = $state(false);
	let readFailed = $state(false); // the error is a read: trying again makes sense

	const today = $derived(dayValue === iso(new Date()));
	// The first day read: the day shown, or as many days before as asked.
	const firstDay = $derived.by(() => {
		const d = new Date(`${dayValue}T12:00`);
		d.setDate(d.getDate() - (spanDays - 1));
		return isNaN(d.getTime()) ? dayValue : iso(d);
	});
	function shift(days: number) {
		const d = new Date(`${dayValue}T12:00`);
		d.setDate(d.getDate() + days);
		dayValue = iso(d);
	}

	// One row whatever its journal: auth's line (it opens a detail) or a coordinator event.
	type Row = { key: string; at: number; who: string; what: string; where: string; trouble: '' | 'refused' | 'failed'; why: string; kind: Kind; line?: JournalLine };
	const all = $derived<Row[]>(
		[
			...lines.map((line): Row => {
				const d = describe(line, names);
				// The actor in bold when the line names one, then the rest of its sentence.
				const lead = d.verb || d.named ? d.who : '';
				return { key: `a${line.id}`, at: line.at, who: lead, what: lead ? sentence(d).slice(lead.length) : sentence(d), where: d.where, trouble: d.refused ? 'refused' : '', why: d.why, kind: kindOf(line.type), line };
			}),
			...coordinator.events
				.map((ev, i) => ({ ev, i, at: Date.parse(ev.time) / 1000 }))
				.filter(({ at }) => iso(new Date(at * 1000)) <= dayValue && iso(new Date(at * 1000)) >= firstDay)
				.map(({ ev, i, at }): Row => {
					const d = describeEvent(ev.event, ev.subject);
					return { key: `c${i}${ev.time}`, at, who: d.who, what: ` ${d.what}`, where: '', trouble: d.failed ? 'failed' : '', why: '', kind: 'software' };
				})
		]
			.filter((r) => !search.trim() || [r.who, r.where, r.what].some((t) => t.toLowerCase().includes(search.trim().toLowerCase())))
			// Newest first, as the admin looks for what just happened.
			.sort((a, b) => b.at - a.at)
	);
	const rows = $derived(all.filter((r) => filter === 'all' || (filter === 'trouble' ? r.trouble : r.kind === filter)));
	const count = (f: (r: Row) => unknown) => all.filter(f).length;

	onMount(follow); // the coordinator's events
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
		const from = new Date(`${firstDay}T00:00`);
		const to = new Date(`${dayValue}T00:00`);
		if (isNaN(from.getTime()) || isNaN(to.getTime())) return;
		to.setDate(to.getDate() + 1);
		// The day before stays out of the way while this one is read.
		loaded = false;
		lines = [];
		client.journal(from.getTime() / 1000, to.getTime() / 1000).then(
			(l) => ((lines = l), (error = ''), (readFailed = false), (loaded = true)),
			(e) => ((error = m.load_error({ detail: detail(e) })), (readFailed = true), (loaded = true))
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
	let which = $state('comfort');
	async function erase(e: SubmitEvent) {
		e.preventDefault();
		erasing = false;
		try {
			// The order's day is a UTC day: the coordinator and auth keep UTC days.
			await act('eraseAuthJournal', { until, all: which === 'all' });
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

<div class="flex flex-wrap items-center gap-x-4 gap-y-2">
	<div class="flex items-center gap-1">
		<Button variant="outline" size="icon" aria-label={m.journal_prev()} onclick={() => shift(-1)}><ChevronLeftIcon /></Button>
		<Input type="date" class="w-auto" bind:value={dayValue} max={iso(new Date())} aria-label={m.journal_caption({ day: today ? m.journal_today() : longDay(dayValue) })} />
		<Button variant="outline" size="icon" aria-label={m.journal_next()} disabled={today} onclick={() => shift(1)}><ChevronRightIcon /></Button>
		{#if !today}<Button variant="outline" onclick={() => (dayValue = iso(new Date()))}>{m.journal_today()}</Button>{/if}
	</div>
	<NativeSelect.Root bind:value={span} aria-label={m.journal_span()}>
		<NativeSelect.Option value="1">{m.journal_span_day()}</NativeSelect.Option>
		<NativeSelect.Option value="7">{m.journal_span_week()}</NativeSelect.Option>
		<NativeSelect.Option value="30">{m.journal_span_month()}</NativeSelect.Option>
	</NativeSelect.Root>
	<InputGroup.Root class="w-72 max-w-full">
		<InputGroup.Addon><SearchIcon aria-hidden="true" /></InputGroup.Addon>
		<InputGroup.Input type="search" placeholder={m.journal_search_hint()} aria-label={m.journal_search_label()} bind:value={search} />
	</InputGroup.Root>
</div>

{#snippet n(value: number, alarm = false)}<span class={['ml-1.5 tabular-nums', alarm && value > 0 ? 'font-bold text-destructive' : 'text-muted-foreground', 'in-data-[state=on]:text-current']}>{value}</span>{/snippet}
<ToggleGroup.Root type="single" variant="outline" value={filter} onValueChange={(v) => (filter = v || 'all')} aria-label={m.journal_filter()} class="flex-wrap">
	<ToggleGroup.Item value="all">{m.journal_all()}{@render n(all.length)}</ToggleGroup.Item>
	<ToggleGroup.Item value="trouble">{m.journal_trouble()}{@render n(count((r) => r.trouble), true)}</ToggleGroup.Item>
	<ToggleGroup.Item value="people">{m.journal_people()}{@render n(count((r) => r.kind === 'people'))}</ToggleGroup.Item>
	<ToggleGroup.Item value="software">{m.journal_software()}{@render n(count((r) => r.kind === 'software'))}</ToggleGroup.Item>
	<ToggleGroup.Item value="admin">{m.journal_admin()}{@render n(count((r) => r.kind === 'admin'))}</ToggleGroup.Item>
</ToggleGroup.Root>
<p class="sr-only" aria-live="polite">{m.journal_count({ count: rows.length })}</p>

{#snippet said(r: Row)}{#if r.who}<span class="font-semibold">{r.who}</span>{/if}{r.what}{/snippet}

{#if rows.length === 0}
	<p class="rounded-xl border bg-card p-6 text-muted-foreground">{#if loaded}{m.journal_none()}{:else}<span class="flex items-center gap-2"><Spinner aria-hidden="true" />{m.loading()}</span>{/if}</p>
{:else}
	<div class="overflow-hidden rounded-xl border bg-card">
		<Table.Root>
			<caption class="sr-only">{m.journal_caption({ day: longDay(dayValue) })}</caption>
			<Table.Header>
				<Table.Row>
					<Table.Head class="w-20">{m.journal_time()}</Table.Head>
					<Table.Head>{m.journal_happened()}</Table.Head>
					<Table.Head class="hidden md:table-cell">{m.journal_where()}</Table.Head>
					<Table.Head>{m.journal_result()}</Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each rows as r (r.key)}
					<Table.Row>
						<Table.Cell class="align-top text-muted-foreground tabular-nums whitespace-normal">{#if spanDays > 1}<span class="block">{dayOf(r.at)}</span>{/if}{time(r.at)}</Table.Cell>
						<Table.Head scope="row" class="py-2 align-top font-normal whitespace-normal">
							{#if r.line}
								{@const line = r.line}
								<button type="button" class="group/line flex min-h-(--control-h-sm) w-full items-center gap-2 text-left underline-offset-4 hover:underline focus-visible:underline" onclick={() => open(line)}>
									<span class="flex-1">{@render said(r)}</span><ChevronRightIcon class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" /><span class="sr-only">{m.journal_detail()}</span>
								</button>
							{:else}
								{@render said(r)}
							{/if}
						</Table.Head>
						<Table.Cell class="hidden align-top whitespace-normal text-muted-foreground md:table-cell">{r.where || '—'}</Table.Cell>
						<Table.Cell class="align-top whitespace-normal">
							{#if r.trouble}
								<span class="inline-flex rounded-lg bg-destructive/10 px-2.5 py-0.5 font-semibold text-destructive">{r.trouble === 'refused' ? m.journal_refused() : m.journal_failed()}</span>
								{#if r.why}<span class="text-muted-foreground">{' · '}{r.why}</span>{/if}
							{:else}
								<span class="text-muted-foreground">{m.journal_done()}</span>
							{/if}
						</Table.Cell>
					</Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
	</div>
{/if}
<!-- Rare and without return: beside what is kept, not at the head of the screen (critique F30). -->
<div class="flex flex-wrap items-center gap-x-4 gap-y-2">
	<p class="max-w-prose flex-1 text-sm text-muted-foreground">{m.journal_footer()}</p>
	<Button variant="outline" size="sm" onclick={() => (erasing = true)}>{m.journal_erase()}</Button>
</div>

<Dialog.Root open={shown !== null} onOpenChange={(o) => !o && (shown = null)}>
	<Dialog.Content class="sm:max-w-xl">
		{#if shown}
			{@const d = describe(shown, names)}
			<Dialog.Header>
				{#if d.refused}<span class="w-fit rounded-lg bg-destructive/10 px-2.5 py-0.5 text-sm font-semibold text-destructive">{m.journal_refused()}</span>{/if}
				<Dialog.Title class="text-xl">{sentence(d)}</Dialog.Title>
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
								<span>{sentence(s)}{s.refused ? ` — ${m.journal_refused().toLowerCase()}` : ''}{l.id === shown.id ? ` ${m.journal_this_line()}` : ''}</span>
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
				<RadioGroup.Root bind:value={which} class="grid gap-3">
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
