<script lang="ts">
	// A failed read and, when it can be read again, a way to try (critique F31).
	import { Button } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/paraglide/messages.js';

	let { error, retry }: { error: string; retry?: () => void } = $props();
</script>

<div role="alert" class="empty:hidden">{#if error}<p class="font-semibold text-destructive">{error}</p>{/if}</div>
{#if error && retry}<Button variant="outline" class="justify-self-start" onclick={retry}>{m.retry()}</Button>{/if}
