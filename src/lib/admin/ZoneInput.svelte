<script lang="ts">
	// A room field that offers the rooms already given to objects (critique
	// F15): the terminal's room must match an object's to be « in the room »,
	// so it is picked rather than recalled. Free text stays allowed.
	import { onMount } from 'svelte';
	import { Input } from '#lib/components/ui/input/index.js';
	import { client } from '#lib/client/eria.ts';

	let { id, value = $bindable(), describedby }: { id: string; value: string; describedby?: string } = $props();
	let zones = $state<string[]>([]);

	onMount(() => {
		client
			.thingRights()
			.then((r) => (zones = [...new Set(r.flatMap((t) => t.zones ?? []))].sort()))
			.catch(() => {});
	});
</script>

<Input {id} bind:value autocomplete="off" list="{id}-rooms" aria-describedby={describedby} />
<datalist id="{id}-rooms">
	{#each zones as z (z)}<option value={z}></option>{/each}
</datalist>
