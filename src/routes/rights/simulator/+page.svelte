<script lang="ts">
	// Administration screen: only in eria-ui-admin (see ../+page.svelte).
	const screen = import.meta.env.MODE === 'admin' ? import('#lib/admin/Simulator.svelte') : null;
</script>

{#if screen}{#await screen then { default: Screen }}<Screen />{/await}{/if}
