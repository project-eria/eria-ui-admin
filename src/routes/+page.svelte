<script lang="ts">
	// Start: « À traiter », what waits for the admin (the layout keeps it behind the admin session).
	import { goto } from '$app/navigation';
	import { app } from '#lib/state.svelte.ts';

	$effect(() => {
		if (app.admin) void goto('/todo', { replace: true });
	});
</script>
