<script lang="ts">
	// Pages one may edit: every page for the admin (shared ones are assigned
	// to terminals in Terminals), one's own otherwise; and creating a new one.
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { client, type Page } from '#lib/client/eria.ts';
	import { app } from '#lib/state.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';

	let pages = $state<Page[]>([]);
	let title = $state('');
	let shared = $state(false);
	let error = $state('');
	const isAdmin = $derived(app.me?.level === 0);

	const groups = $derived([
		...(isAdmin ? [{ heading: m.screens_shared(), list: pages.filter((p) => p.shared) }] : []),
		{ heading: m.screens_mine(), list: pages.filter((p) => !p.shared) }
	]);

	onMount(async () => {
		try {
			pages = await client.pages();
		} catch (err) {
			error = m.load_error({ detail: err instanceof Error ? err.message : String(err) });
		}
	});

	async function create(e: SubmitEvent) {
		e.preventDefault();
		if (!title.trim()) {
			error = m.edit_title_required();
			return;
		}
		try {
			const page = await client.savePage({ title, shared, elements: [], options: {} });
			await goto(`/page/${page.id}?edit`);
		} catch (err) {
			error = m.edit_failed({ detail: err instanceof Error ? err.message : String(err) });
		}
	}
</script>

<h1>{m.nav_screens()}</h1>

{#each groups as group (group.heading)}
	<h2>{group.heading}</h2>
	{#if group.list.length === 0}
		<p class="muted">{m.screens_none()}</p>
	{:else}
		<ul>
			{#each group.list as s (s.id)}
				<li><a href="/page/{s.id}">{s.title}</a></li>
			{/each}
		</ul>
	{/if}
{/each}

<h2>{m.screen_new()}</h2>
<form onsubmit={create}>
	<label>{m.screen_title()} <input bind:value={title} required autocomplete="off" /></label>
	{#if isAdmin}
		<label class="check"><input type="checkbox" bind:checked={shared} /> {m.screen_shared()}</label>
	{/if}
	<p class="error" role="alert">{error}</p>
	<button type="submit">{m.screen_create()}</button>
</form>

<style>
	h1 {
		font-size: 1.75rem;
		margin-block: 0.5rem 1rem;
	}
	h2 {
		font-size: 1.25rem;
		margin-block: 1.5rem 0.5rem;
	}
	ul {
		padding-inline-start: 1.25rem;
	}
	li {
		min-block-size: 2.75rem;
		display: list-item;
		line-height: 2.75rem;
	}
	a {
		color: var(--eria-ink);
		font-weight: 600;
	}
	.muted {
		color: var(--eria-muted);
	}
	form {
		display: grid;
		gap: 0.75rem;
		max-inline-size: 28rem;
	}
	label {
		display: grid;
		gap: 0.25rem;
		font-weight: 600;
	}
	label.check {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		min-block-size: 2.75rem;
	}
	label.check input {
		inline-size: 1.25rem;
		block-size: 1.25rem;
	}
	input:not([type='checkbox']) {
		min-block-size: 2.75rem;
		padding: 0.375rem 0.75rem;
		border: 1px solid var(--eria-line);
		border-radius: calc(var(--eria-radius) - 0.25rem);
		background: var(--eria-surface);
		color: var(--eria-ink);
		font: inherit;
		font-weight: 400;
	}
	.error {
		margin: 0;
		color: var(--eria-danger);
		font-weight: 600;
	}
	button {
		justify-self: start;
		min-block-size: 2.75rem;
		padding-inline: 1.25rem;
		border: 0;
		border-radius: calc(var(--eria-radius) - 0.25rem);
		background: var(--eria-ink);
		color: var(--eria-surface);
		font: inherit;
		font-weight: 600;
		cursor: pointer;
	}
</style>
