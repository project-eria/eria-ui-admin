<script lang="ts">
	// Start: the Devices screen (the layout keeps it behind the admin session).
	import { goto } from '$app/navigation';
	import { app } from '#lib/state.svelte.ts';

	$effect(() => {
		if (app.admin) void goto('/things', { replace: true });
	});
</script>
