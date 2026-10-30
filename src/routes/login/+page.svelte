<script lang="ts">
	// Signing in: the terminal's pages stay visible without it (read only).
	// eria-ui-admin: opening the administration (passphrase, then YubiKey).
	import Login from '#lib/Login.svelte';
	import AdminLogin from '#lib/AdminLogin.svelte';
	import { ADMIN } from '#lib/mode.ts';
</script>

{#if ADMIN}<AdminLogin />{:else}<Login />{/if}
