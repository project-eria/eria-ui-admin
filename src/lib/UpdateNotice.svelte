<script lang="ts">
	// A version of the app the admin published (AUTH-DESIGN §3.4): checked by
	// the Rust side (descriptor signed by the house, above this version,
	// package's sha256), then installed when the person says so: the app
	// restarts.
	import { onMount } from 'svelte';
	import DownloadIcon from '@lucide/svelte/icons/download';
	import { Button } from '#lib/components/ui/button/index.js';
	import { client } from './client/eria.ts';
	import { m } from './paraglide/messages.js';

	let version = $state<string | null>(null);
	let busy = $state(false);
	let error = $state('');

	onMount(() => {
		client.onUpdate = (v) => (version = v);
		client.updateReady().then((v) => (version ??= v), () => {});
	});

	async function install() {
		busy = true;
		error = '';
		try {
			await client.installUpdate();
		} catch (err) {
			error = m.update_failed({ detail: err instanceof Error ? err.message : String(err) });
			busy = false;
		}
	}
</script>

{#if version}
	<section aria-labelledby="update-title" class="flex flex-wrap items-center gap-3 rounded-xl border bg-card px-4 py-3">
		<DownloadIcon class="size-6 shrink-0 text-primary" aria-hidden="true" />
		<div class="grid min-w-56 flex-1 gap-0.5">
			<h2 id="update-title" class="font-bold">{m.update_ready({ version })}</h2>
			<p class="text-muted-foreground">{m.update_ready_text()}</p>
			<div role="alert" class="empty:hidden">{#if error}<p class="font-semibold text-destructive">{error}</p>{/if}</div>
		</div>
		<Button onclick={install} disabled={busy}>{m.update_install()}</Button>
	</section>
{/if}
