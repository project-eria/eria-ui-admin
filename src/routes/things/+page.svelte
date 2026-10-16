<script lang="ts">
	// Things explorer (admin, lot 20a): every Thing the server knows, hidden
	// ones included, and adding one that no mDNS announces.
	import { onMount } from 'svelte';
	import { client, type ThingInfo } from '#lib/client/eria.ts';
	import { m } from '#lib/paraglide/messages.js';

	let things = $state<ThingInfo[]>([]);
	let address = $state('');
	let error = $state('');
	let status = $state('');
	let busy = $state(false);

	onMount(load);

	async function load() {
		try {
			things = await client.things();
			error = '';
		} catch (e) {
			error = m.load_error({ detail: e instanceof Error ? e.message : String(e) });
		}
	}

	async function add(e: SubmitEvent) {
		e.preventDefault();
		if (!address.trim()) {
			error = m.thing_address_required();
			return;
		}
		busy = true;
		try {
			const { id } = await client.addThing(address);
			address = '';
			await load();
			status = m.thing_added({ id });
		} catch (err) {
			error = m.edit_failed({ detail: err instanceof Error ? err.message : String(err) });
		} finally {
			busy = false;
		}
	}
</script>

<div class="head">
	<h1>{m.nav_things()}</h1>
	<button type="button" onclick={load}>{m.refresh()}</button>
</div>
<p class="vh" role="status">{status}</p>
<div role="alert">{#if error}<p class="error">{error}</p>{/if}</div>

<ul class="things">
	{#each things as t (t.id)}
		<li>
			<a href="/things/{encodeURIComponent(t.id)}">{t.title}</a>
			<span class="id">{t.id}</span>
			<span class="tags">
				<span>{t.online ? m.thing_online() : m.thing_offline()}</span>
				{#if t.hidden}<span>{m.thing_hidden()}</span>{/if}
				{#if t.manual}<span>{m.thing_manual()}</span>{/if}
			</span>
		</li>
	{/each}
</ul>

<h2>{m.thing_add()}</h2>
<form onsubmit={add}>
	<label for="address">{m.thing_address()}</label>
	<input id="address" bind:value={address} autocomplete="off" spellcheck="false" aria-describedby="address-help" />
	<p id="address-help" class="help">{m.thing_address_help()}</p>
	<button type="submit" disabled={busy}>{m.thing_add()}</button>
</form>

<style>
	.head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		margin-block: 0.5rem 1rem;
	}
	h1 {
		font-size: 1.75rem;
		margin: 0;
	}
	h2 {
		font-size: 1.25rem;
	}
	.things {
		display: grid;
		gap: 0.5rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.things li {
		display: grid;
		gap: 0.125rem;
		padding: 0.625rem 0.875rem;
		border: 1px solid var(--eria-line);
		border-radius: var(--eria-radius);
		background: var(--eria-surface);
		overflow-wrap: anywhere;
	}
	.things a {
		font-weight: 600;
		color: var(--eria-ink);
	}
	.id,
	.help {
		color: var(--eria-muted);
	}
	.tags {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}
	.tags span {
		padding-inline: 0.5rem;
		border: 1px solid var(--eria-line);
		border-radius: 1rem;
	}
	form {
		display: grid;
		gap: 0.375rem;
		max-inline-size: 32rem;
	}
	label {
		font-weight: 600;
	}
	.help {
		margin: 0;
	}
	.error {
		color: var(--eria-danger);
		font-weight: 600;
	}
	button,
	input {
		min-block-size: 2.75rem;
		padding: 0.375rem 0.75rem;
		border: 1px solid var(--eria-line);
		border-radius: calc(var(--eria-radius) - 0.25rem);
		background: var(--eria-surface);
		color: var(--eria-ink);
		font: inherit;
	}
	button {
		cursor: pointer;
		justify-self: start;
	}
</style>
