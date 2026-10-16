<script lang="ts">
	// Start: the first page of the terminal, or a notice when it has none
	// (PLAN §5.0: the admin assigns pages to each terminal).
	import { goto } from '$app/navigation';
	import { app } from '#lib/state.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';

	$effect(() => {
		if (app.pages.length > 0) void goto(`/page/${app.pages[0].id}`, { replaceState: true });
	});
</script>

{#if app.pages.length === 0}
	<h1>{m.not_configured_heading()}</h1>
	<p>{m.not_configured_text()}</p>
	{#if app.terminal}
		<p class="code">{m.terminal_code()} <strong>{app.terminal.code}</strong></p>
	{/if}
{/if}

<style>
	h1 {
		font-size: 1.75rem;
		margin-block: 0.5rem 1.25rem;
	}
	.code strong {
		font-size: 1.5rem;
		letter-spacing: 0.15em;
	}
</style>
