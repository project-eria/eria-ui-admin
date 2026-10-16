<script lang="ts">
	// One Thing in the explorer (admin, lot 20a): its properties (read,
	// follow, write), actions (input from the schema), events and raw TD,
	// all through the channel. Reading pushed values is not announced
	// (A11Y-DECISIONS: no live updates); command results are.
	import { onDestroy, onMount } from 'svelte';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { client, type ThingInfo } from '#lib/client/eria.ts';
	import SchemaField from '#lib/SchemaField.svelte';
	import { m } from '#lib/paraglide/messages.js';

	type Affordance = { title?: string; description?: string; type?: string; unit?: string; readOnly?: boolean; observable?: boolean; input?: object; data?: object; uriVariables?: object };

	const id = $derived(decodeURIComponent(page.params.id!));
	let info = $state<ThingInfo>();
	let td = $state<Record<string, unknown>>();
	let error = $state('');
	let status = $state('');

	let values = $state<Record<string, unknown>>({});
	let edits = $state<Record<string, unknown>>({});
	let inputs = $state<Record<string, unknown>>({});
	let results = $state<Record<string, string>>({});
	let events = $state<Record<string, { at: string; value: string }[]>>({});
	const stops = new Map<string, () => void>();

	const props = $derived(Object.entries((td?.properties ?? {}) as Record<string, Affordance>));
	const actions = $derived(Object.entries((td?.actions ?? {}) as Record<string, Affordance>));
	const eventList = $derived(Object.entries((td?.events ?? {}) as Record<string, Affordance>));
	const show = (v: unknown) => (v === undefined ? '—' : typeof v === 'string' ? v : JSON.stringify(v));
	const detail = (e: unknown) => (e instanceof Error ? e.message : String(e));

	onMount(async () => {
		try {
			[td, info] = await Promise.all([client.td(id), client.things().then((l) => l.find((t) => t.id === id))]);
		} catch (e) {
			error = m.load_error({ detail: detail(e) });
		}
	});
	onDestroy(() => stops.forEach((stop) => stop()));

	async function read(name: string) {
		try {
			values[name] = await client.thing(id).read(name);
		} catch (e) {
			results[`p:${name}`] = m.command_failed({ label: name, detail: detail(e) });
		}
	}

	function toggleFollow(kind: 'p' | 'e', name: string) {
		const k = `${kind}:${name}`;
		const stop = stops.get(k);
		if (stop) {
			stop();
			stops.delete(k);
		} else if (kind === 'p') {
			stops.set(k, client.observe(id, name, (v) => (values[name] = v)));
		} else {
			stops.set(
				k,
				client.subscribe(id, name, (v) => {
					events[name] = [{ at: new Date().toLocaleTimeString(), value: show(v) }, ...(events[name] ?? [])].slice(0, 20);
				})
			);
		}
		following = new Set(stops.keys());
	}
	let following = $state(new Set<string>());

	async function write(e: SubmitEvent, name: string) {
		e.preventDefault();
		try {
			await client.thing(id).write(name, $state.snapshot(edits[name]));
			results[`p:${name}`] = m.thing_written({ name });
		} catch (err) {
			results[`p:${name}`] = m.command_failed({ label: name, detail: detail(err) });
		}
	}

	async function invoke(e: SubmitEvent, name: string) {
		e.preventDefault();
		try {
			const out = await client.thing(id).invoke(name, $state.snapshot(inputs[name]));
			results[`a:${name}`] = m.thing_invoked({ name, result: show(out) });
		} catch (err) {
			results[`a:${name}`] = m.command_failed({ label: name, detail: detail(err) });
		}
	}

	async function forget() {
		if (!confirm(m.thing_confirm_forget({ name: info?.title ?? id }))) return;
		try {
			await client.forgetThing(id);
			await goto('/things');
		} catch (e) {
			error = m.edit_failed({ detail: detail(e) });
		}
	}
</script>

<p><a href="/things">{m.nav_things()}</a></p>
<h1>{info?.title ?? id}</h1>
<p class="muted">{id}{info ? ` — ${info.online ? m.thing_online() : m.thing_offline()}` : ''}{info?.hidden ? ` — ${m.thing_hidden()}` : ''}</p>
{#if info?.manual}<button type="button" class="danger" onclick={forget}>{m.thing_forget()}</button>{/if}
<p class="vh" role="status">{status}</p>
<div role="alert">{#if error}<p class="error">{error}</p>{/if}</div>

{#if td}
	<section aria-labelledby="h-props">
		<h2 id="h-props">{m.thing_properties()}</h2>
		{#if props.length === 0}<p class="muted">{m.thing_none()}</p>{/if}
		{#each props as [name, p] (name)}
			<article>
				<h3>{p.title ?? name} <span class="muted">{name}{p.type ? ` · ${p.type}` : ''}{p.unit ? ` · ${p.unit}` : ''}</span></h3>
				<p>{m.thing_value()} <strong>{show(values[name])}</strong></p>
				<div class="buttons">
					<button type="button" onclick={() => read(name)}>{m.thing_read()}<span class="vh"> {name}</span></button>
					{#if p.observable}
						<button type="button" aria-pressed={following.has(`p:${name}`)} onclick={() => toggleFollow('p', name)}
							>{m.thing_follow()}<span class="vh"> {name}</span></button
						>
					{/if}
				</div>
				{#if !p.readOnly && !p.uriVariables}
					<form onsubmit={(e) => write(e, name)}>
						<SchemaField schema={p} id="w-{name}" label={m.thing_new_value()} bind:value={edits[name]} />
						<button type="submit">{m.thing_write()}<span class="vh"> {name}</span></button>
					</form>
				{/if}
				<p class="result" role="status">{results[`p:${name}`] ?? ''}</p>
			</article>
		{/each}
	</section>

	<section aria-labelledby="h-actions">
		<h2 id="h-actions">{m.thing_actions()}</h2>
		{#if actions.length === 0}<p class="muted">{m.thing_none()}</p>{/if}
		{#each actions as [name, a] (name)}
			<article>
				<h3>{a.title ?? name} <span class="muted">{name}</span></h3>
				{#if a.description}<p>{a.description}</p>{/if}
				<form onsubmit={(e) => invoke(e, name)}>
					{#if a.input}<SchemaField schema={a.input} id="i-{name}" label={m.thing_input()} bind:value={inputs[name]} />{/if}
					<button type="submit">{m.thing_invoke()}<span class="vh"> {name}</span></button>
				</form>
				<p class="result" role="status">{results[`a:${name}`] ?? ''}</p>
			</article>
		{/each}
	</section>

	<section aria-labelledby="h-events">
		<h2 id="h-events">{m.thing_events()}</h2>
		{#if eventList.length === 0}<p class="muted">{m.thing_none()}</p>{/if}
		{#each eventList as [name, ev] (name)}
			<article>
				<h3>{ev.title ?? name} <span class="muted">{name}</span></h3>
				<button type="button" aria-pressed={following.has(`e:${name}`)} onclick={() => toggleFollow('e', name)}
					>{m.thing_follow()}<span class="vh"> {name}</span></button
				>
				<ol class="log">
					{#each events[name] ?? [] as occurrence, i (i)}<li><time>{occurrence.at}</time> {occurrence.value}</li>{/each}
				</ol>
			</article>
		{/each}
	</section>

	<details>
		<summary>{m.thing_td()}</summary>
		<pre>{JSON.stringify(td, null, 2)}</pre>
	</details>
{/if}

<style>
	h1 {
		font-size: 1.75rem;
		margin-block: 0.25rem;
		overflow-wrap: anywhere;
	}
	h2 {
		font-size: 1.25rem;
		margin-block-start: 1.5rem;
	}
	h3 {
		font-size: 1.0625rem;
		margin: 0;
		overflow-wrap: anywhere;
	}
	article {
		display: grid;
		gap: 0.5rem;
		margin-block-end: 0.75rem;
		padding: 0.75rem 1rem;
		border: 1px solid var(--eria-line);
		border-radius: var(--eria-radius);
		background: var(--eria-surface);
	}
	article p {
		margin: 0;
		overflow-wrap: anywhere;
	}
	form {
		display: grid;
		gap: 0.5rem;
		max-inline-size: 32rem;
	}
	.buttons {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}
	.muted {
		color: var(--eria-muted);
		font-weight: 400;
		overflow-wrap: anywhere;
	}
	.error {
		color: var(--eria-danger);
		font-weight: 600;
	}
	.result:empty {
		display: none;
	}
	button {
		justify-self: start;
		min-block-size: 2.75rem;
		padding: 0.375rem 0.75rem;
		border: 1px solid var(--eria-line);
		border-radius: calc(var(--eria-radius) - 0.25rem);
		background: var(--eria-surface);
		color: var(--eria-ink);
		font: inherit;
		cursor: pointer;
	}
	button[aria-pressed='true'] {
		background: var(--eria-ink);
		color: var(--eria-surface);
	}
	.danger {
		border-color: var(--eria-danger);
		color: var(--eria-danger);
	}
	.log {
		margin: 0;
		padding-inline-start: 1.25rem;
		overflow-wrap: anywhere;
	}
	details {
		margin-block-start: 1.5rem;
	}
	summary {
		min-block-size: 2.75rem;
		font-weight: 600;
		cursor: pointer;
	}
	/* No scrolling box: keyboard users reach it with the page's scroll. */
	pre {
		padding: 0.75rem;
		border: 1px solid var(--eria-line);
		border-radius: calc(var(--eria-radius) - 0.25rem);
		background: var(--eria-surface);
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
</style>
