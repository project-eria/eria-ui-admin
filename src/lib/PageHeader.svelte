<script lang="ts">
	// The head of every screen (critique F21): its title and what it is for on
	// the left, its commands on the right; under them only on a narrow window.
	import type { Snippet } from 'svelte';

	let { title, intro, children }: { title: string; intro?: string; children?: Snippet } = $props();
</script>

<div class="flex flex-wrap items-start gap-x-4 gap-y-3">
	<div class="mr-auto grid min-w-0 flex-[1_1_26rem] gap-1">
		<h1 class="text-2xl font-bold">{title}</h1>
		{#if intro}<p class="max-w-prose text-muted-foreground">{intro}</p>{/if}
	</div>
	{#if children}<div class="flex flex-wrap gap-2">{@render children()}</div>{/if}
</div>
