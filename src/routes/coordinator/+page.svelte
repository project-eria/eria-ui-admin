<script lang="ts">
	// Administration screen: only in eria-ui-admin. The mode test stays inline
	// (not ADMIN from #lib/mode.ts) so the build drops the import from eria-ui-app.
	const screen = import.meta.env.MODE === 'admin' ? import('#lib/admin/Coordinator.svelte') : null;
</script>

{#if screen}{#await screen then { default: Screen }}<Screen />{/await}{/if}
