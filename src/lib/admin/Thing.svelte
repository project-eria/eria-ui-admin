<script lang="ts">
	// One Thing in the explorer (admin, lot 20a, design screen 10 of lot 21):
	// tabs for its properties (one row each: read, follow, write folded under
	// the row), actions, events (live journal) and raw TD. Read, written and
	// invoked straight at the addresses of its TD (eria-ui-admin, Rust side);
	// following live goes through the server, when reached. Pushed values are
	// not announced (A11Y-DECISIONS: no live updates); command results are.
	import { onDestroy, onMount } from 'svelte';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import CopyIcon from '@lucide/svelte/icons/copy';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import * as Breadcrumb from '#lib/components/ui/breadcrumb/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import * as Tabs from '#lib/components/ui/tabs/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Toggle } from '#lib/components/ui/toggle/index.js';
	import { client, type ThingInfo } from '#lib/client/eria.ts';
	import { app } from '#lib/state.svelte.ts';
	import SchemaField from '#lib/SchemaField.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { detail } from '#lib/errors.ts';
	import { clock } from '#lib/time.ts';

	type Form = { href: string; op?: string | string[] };
	type Affordance = { title?: string; description?: string; type?: string; unit?: string; readOnly?: boolean; observable?: boolean; safe?: boolean; input?: object; data?: object; uriVariables?: object; forms?: Form[] };

	const id = $derived(decodeURIComponent(page.params.id!));
	let info = $state<ThingInfo>();
	let td = $state<Record<string, unknown>>();
	let error = $state('');
	let status = $state('');
	let forgetting = $state(false);
	// Action waiting for its confirmation; the name stays while the dialog closes.
	let invoking = $state('');
	let confirmOpen = $state(false);
	let cancelInvoke = $state<HTMLElement | null>(null);

	let values = $state<Record<string, unknown>>({});
	let edits = $state<Record<string, unknown>>({});
	let writing = $state<string | null>(null); // property whose write row is open
	let inputs = $state<Record<string, unknown>>({});
	let results = $state<Record<string, string>>({});
	let events = $state<{ at: string; name: string; value: string }[]>([]);
	let following = $state(new Set<string>());
	const stops = new Map<string, () => void>();

	const props = $derived(Object.entries((td?.properties ?? {}) as Record<string, Affordance>));
	const actions = $derived(Object.entries((td?.actions ?? {}) as Record<string, Affordance>));
	const eventList = $derived(Object.entries((td?.events ?? {}) as Record<string, Affordance>));
	const actionTitle = (name: string) => (name ? (((td?.actions ?? {}) as Record<string, Affordance>)[name]?.title ?? name) : '');
	const show = (v: unknown) => (v === undefined ? '—' : typeof v === 'string' ? v : JSON.stringify(v));

	onMount(async () => {
		try {
			// The list's entry is the one source of its state (critique F20): the
			// sheet says what the Objets list says. The TD's address comes with the link.
			const listed = (await client.adminThings().catch(() => [])).find((t) => t.id === id);
			const url = page.url.searchParams.get('td') ?? listed?.url;
			if (!url) throw new Error(m.thing_not_found());
			td = await client.adminTd(url);
			info = { id, title: String(td.title ?? id), url, online: listed?.online ?? true, hidden: listed?.hidden ?? false, manual: listed?.manual ?? page.url.searchParams.has('manual') };
			// Values shown at once rather than « — » until « Lire »; quiet when it does not answer.
			if (info.online) for (const [name, p] of props) if (!p.uriVariables) void read(name, true);
		} catch (e) {
			error = m.load_error({ detail: detail(e) });
		}
	});

	/** The HTTP address of an affordance for `op`, resolved against the TD's. */
	function href(a: Affordance, op: string): string {
		const forms = (a.forms ?? []).map((f) => ({ ...f, url: new URL(f.href, String(td?.base ?? info!.url)) }));
		const http = forms.filter((f) => f.url.protocol === 'http:' || f.url.protocol === 'https:');
		const form = http.find((f) => [f.op ?? []].flat().includes(op)) ?? http[0];
		if (!form) throw new Error(m.thing_no_http());
		return form.url.toString();
	}
	const affordance = (kind: 'properties' | 'actions', name: string) => ((td?.[kind] ?? {}) as Record<string, Affordance>)[name];
	onDestroy(() => stops.forEach((stop) => stop()));

	async function read(name: string, quiet = false) {
		try {
			values[name] = await client.thingCall('GET', href(affordance('properties', name), 'readproperty'));
		} catch (e) {
			if (!quiet) results[`p:${name}`] = m.command_failed({ label: name, detail: detail(e) });
		}
	}

	function setFollow(kind: 'p' | 'e', name: string, on: boolean) {
		const k = `${kind}:${name}`;
		stops.get(k)?.();
		stops.delete(k);
		if (on && kind === 'p') stops.set(k, client.observe(id, name, (v) => (values[name] = v)));
		if (on && kind === 'e') {
			stops.set(
				k,
				client.subscribe(id, name, (v) => {
					events = [{ at: clock(Date.now() / 1000, true), name, value: show(v) }, ...events].slice(0, 50);
				})
			);
		}
		following = new Set(stops.keys());
	}

	async function write(e: SubmitEvent, name: string) {
		e.preventDefault();
		try {
			await client.thingCall('PUT', href(affordance('properties', name), 'writeproperty'), $state.snapshot(edits[name]));
			results[`p:${name}`] = m.thing_written({ name });
			writing = null;
		} catch (err) {
			results[`p:${name}`] = m.command_failed({ label: name, detail: detail(err) });
		}
	}

	// WoT: an action is unsafe unless its description says `safe` (no effect on the world).
	function ask(e: SubmitEvent, name: string, a: Affordance) {
		e.preventDefault();
		if (a.safe) void invoke(name);
		else (invoking = name), (confirmOpen = true);
	}

	async function invoke(name: string) {
		try {
			const out = await client.thingCall('POST', href(affordance('actions', name), 'invokeaction'), $state.snapshot(inputs[name]));
			results[`a:${name}`] = m.thing_invoked({ name, result: show(out) });
		} catch (err) {
			results[`a:${name}`] = m.command_failed({ label: name, detail: detail(err) });
		}
	}

	async function copy(text: string) {
		await navigator.clipboard.writeText(text);
		status = m.copied();
	}

	async function forget() {
		try {
			await client.adminForgetThing(info!.url);
			await goto('/things');
		} catch (e) {
			error = m.edit_failed({ detail: detail(e) });
		}
	}
</script>

<Breadcrumb.Root aria-label={m.thing_breadcrumb()}>
	<Breadcrumb.List>
		<Breadcrumb.Item><Breadcrumb.Link href="/things">{m.nav_things()}</Breadcrumb.Link></Breadcrumb.Item>
		<Breadcrumb.Separator />
		<Breadcrumb.Item><Breadcrumb.Page>{info?.title ?? id}</Breadcrumb.Page></Breadcrumb.Item>
	</Breadcrumb.List>
</Breadcrumb.Root>

<div class="flex flex-wrap items-start gap-3">
	<div class="mr-auto grid gap-1">
		<h1 class="flex flex-wrap items-center gap-2 text-2xl font-bold">
			{info?.title ?? id}
			{#if info}
				<Badge variant="outline" class="gap-1.5 text-sm font-normal"
					><span class={['size-2 rounded-full', info.online ? 'bg-success' : 'bg-destructive']} aria-hidden="true"></span>{info.online ? m.thing_online() : m.thing_offline()}</Badge
				>
				{#if info.hidden}<Badge variant="secondary" class="text-sm font-normal">{m.thing_hidden()}</Badge>{/if}
			{/if}
		</h1>
		<p class="flex flex-wrap items-center gap-1 font-mono break-all text-muted-foreground">
			{id}
			<Button variant="ghost" size="icon-sm" aria-label={m.copy_id()} onclick={() => copy(id)}><CopyIcon /></Button>
		</p>
	</div>
	{#if info?.manual}
		<Button variant="outline" class="border-destructive text-destructive" onclick={() => (forgetting = true)}>{m.thing_forget()}</Button>
	{/if}
</div>
<p class="sr-only" role="status">{status}</p>
<div role="alert">{#if error}<p class="font-semibold text-destructive">{error}</p>{/if}</div>

{#if td}
	<Tabs.Root value="props" class="gap-4">
		<Tabs.List class="h-auto flex-wrap">
			<Tabs.Trigger value="props">{m.thing_properties()} <span class="text-muted-foreground">{props.length}</span></Tabs.Trigger>
			<Tabs.Trigger value="actions">{m.thing_actions()} <span class="text-muted-foreground">{actions.length}</span></Tabs.Trigger>
			<Tabs.Trigger value="events">{m.thing_events()} <span class="text-muted-foreground">{eventList.length}</span></Tabs.Trigger>
			<Tabs.Trigger value="td">{m.thing_td()}</Tabs.Trigger>
		</Tabs.List>

		<Tabs.Content value="props">
			<Card.Root class="py-0">
				<Table.Root>
					<Table.Caption class="sr-only">{m.thing_properties()}</Table.Caption>
					<Table.Header>
						<Table.Row>
							<Table.Head>{m.thing_property()}</Table.Head>
							<Table.Head>{m.thing_value_col()}</Table.Head>
							<Table.Head><span class="sr-only">{m.coordinator_actions()}</span></Table.Head>
						</Table.Row>
					</Table.Header>
					<Table.Body>
						{#each props as [name, p] (name)}
							<Table.Row>
								<Table.Head scope="row" class="whitespace-normal">
									<span class="font-semibold">{p.title ?? name}</span>
									<span class="block font-mono text-xs font-normal text-muted-foreground">{name}{p.type ? ` · ${p.type}` : ''}{p.unit ? ` · ${p.unit}` : ''}</span>
								</Table.Head>
								<Table.Cell class="font-semibold break-all whitespace-normal tabular-nums">{show(values[name])}</Table.Cell>
								<Table.Cell>
									<span class="flex flex-wrap justify-end gap-1">
										<Button size="sm" variant="outline" onclick={() => read(name)}>{m.thing_read()}<span class="sr-only"> {name}</span></Button>
										{#if p.observable && app.connected}
											<Toggle size="sm" variant="outline" pressed={following.has(`p:${name}`)} onPressedChange={(on) => setFollow('p', name, on)}
												>{m.thing_follow()}<span class="sr-only"> {name}</span></Toggle
											>
										{/if}
										{#if !p.readOnly && !p.uriVariables}
											<Button size="sm" variant="outline" aria-expanded={writing === name} aria-controls="w-row-{name}" onclick={() => (writing = writing === name ? null : name)}
												>{m.thing_write()}<span class="sr-only"> {name}</span></Button
											>
										{/if}
									</span>
									<p class="text-right text-muted-foreground empty:hidden" role="status">{results[`p:${name}`] ?? ''}</p>
								</Table.Cell>
							</Table.Row>
							{#if writing === name}
								<Table.Row id="w-row-{name}" class="bg-muted/50 hover:bg-muted/50">
									<Table.Cell colspan={3} class="whitespace-normal">
										<form onsubmit={(e) => write(e, name)} class="flex flex-wrap items-end gap-2">
											<SchemaField schema={p} id="w-{name}" label={m.thing_new_value()} bind:value={edits[name]} />
											<Button type="submit">{m.thing_write()}<span class="sr-only"> {name}</span></Button>
											<Button type="button" variant="outline" onclick={() => (writing = null)}>{m.edit_cancel()}</Button>
										</form>
									</Table.Cell>
								</Table.Row>
							{/if}
						{:else}
							<Table.Row><Table.Cell colspan={3} class="text-muted-foreground">{m.thing_none()}</Table.Cell></Table.Row>
						{/each}
					</Table.Body>
				</Table.Root>
			</Card.Root>
		</Tabs.Content>

		<Tabs.Content value="actions" class="grid gap-3">
			{#each actions as [name, a] (name)}
				<Card.Root class="gap-3 py-4">
					<Card.Header class="px-4">
						<Card.Title><h2 class="text-base">{a.title ?? name} <span class="font-mono text-xs font-normal text-muted-foreground">{name}</span></h2></Card.Title>
						{#if a.description}<Card.Description>{a.description}</Card.Description>{/if}
					</Card.Header>
					<Card.Content class="px-4">
						<form onsubmit={(e) => ask(e, name, a)} class="flex flex-wrap items-end gap-2">
							{#if a.input}<SchemaField schema={a.input} id="i-{name}" label={m.thing_input()} bind:value={inputs[name]} />{/if}
							<Button type="submit">{m.thing_invoke()}<span class="sr-only"> {name}</span></Button>
						</form>
						<p class="mt-2 text-muted-foreground empty:hidden" role="status">{results[`a:${name}`] ?? ''}</p>
					</Card.Content>
				</Card.Root>
			{:else}
				<p class="text-muted-foreground">{m.thing_none()}</p>
			{/each}
		</Tabs.Content>

		<Tabs.Content value="events" class="grid gap-3">
			{#if eventList.length === 0}<p class="text-muted-foreground">{m.thing_none()}</p>{/if}
			{#if eventList.length && !app.connected}<p class="text-muted-foreground">{m.thing_follow_needs_server()}</p>{/if}
			<div class={['flex flex-wrap gap-2', !app.connected && 'hidden']}>
				{#each eventList as [name, ev] (name)}
					<Toggle variant="outline" pressed={following.has(`e:${name}`)} onPressedChange={(on) => setFollow('e', name, on)}
						>{m.thing_follow()} « {ev.title ?? name} »</Toggle
					>
				{/each}
			</div>
			{#if eventList.length > 0}
				<!-- No inner scroll box: the page's own scroll reaches every line. -->
				<ol class="grid gap-0.5 rounded-lg border bg-muted p-3 font-mono text-xs break-all" aria-label={m.thing_journal()}>
					{#each events as occurrence, i (i)}<li><time>{occurrence.at}</time> {occurrence.name} {occurrence.value}</li>{:else}<li class="text-muted-foreground">{m.thing_journal_empty()}</li>{/each}
				</ol>
			{/if}
		</Tabs.Content>

		<Tabs.Content value="td" class="grid gap-2">
			<Button variant="outline" class="justify-self-start" onclick={() => copy(JSON.stringify(td, null, 2))}><CopyIcon />{m.copy_td()}</Button>
			<pre class="rounded-lg border bg-muted p-3 font-mono text-xs break-all whitespace-pre-wrap">{JSON.stringify(td, null, 2)}</pre>
		</Tabs.Content>
	</Tabs.Root>
{/if}

<AlertDialog.Root bind:open={forgetting}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{m.thing_forget()}</AlertDialog.Title>
			<AlertDialog.Description>{m.thing_confirm_forget({ name: info?.title ?? id })}</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{m.edit_cancel()}</AlertDialog.Cancel>
			<AlertDialog.Action variant="destructive" onclick={forget}>{m.thing_forget()}</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>

<AlertDialog.Root bind:open={confirmOpen}>
	<!-- A command on the real house: the focus starts on Cancel (A11Y-DECISIONS). -->
	<AlertDialog.Content onOpenAutoFocus={(e) => (e.preventDefault(), cancelInvoke?.focus())}>
		<AlertDialog.Header>
			<AlertDialog.Title>{m.thing_invoke_heading({ action: actionTitle(invoking) })}</AlertDialog.Title>
			<AlertDialog.Description>{m.thing_invoke_text({ name: info?.title ?? id })}</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel bind:ref={cancelInvoke}>{m.edit_cancel()}</AlertDialog.Cancel>
			<AlertDialog.Action
				onclick={() => {
					confirmOpen = false;
					void invoke(invoking);
				}}>{m.thing_invoke()}</AlertDialog.Action
			>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
