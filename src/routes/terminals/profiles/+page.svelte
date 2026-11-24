<script lang="ts">
	// Administration screen: only in eria-ui-admin (see routes/terminals).
	const screen = import.meta.env.MODE === 'admin' ? import('#lib/admin/TerminalProfiles.svelte') : null;
</script>

{#if screen}{#await screen then { default: Screen }}<Screen />{/await}{/if}
