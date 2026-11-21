<script lang="ts">
	// Choosing one of a theme's icons (THEMES.md, `icons`): the current one and a
	// button that unfolds a search field and the icons found, drawn by the
	// theme's own icon element. Each icon is a toggle button named by its name.
	import { tick } from 'svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { m } from './paraglide/messages.js';

	/** Icons shown at once: the search narrows them. */
	const MAX = 60;

	let {
		id,
		tag,
		value,
		label,
		none,
		onchange
	}: {
		id: string;
		/** The theme's icon element: a `name` attribute, its class lists `names`. */
		tag: string;
		value: string;
		/** What is chosen, for the button's name (« Icône Salon »). */
		label: string;
		/** Name of the empty choice (« Selon l'appareil », « Aucune »). */
		none: string;
		onchange: (name: string) => void;
	} = $props();

	let open = $state(false);
	let query = $state('');
	let search = $state<HTMLInputElement | null>(null);

	const names = $derived(((customElements.get(tag) as unknown as { names?: string[] } | undefined)?.names ?? []) as string[]);
	const found = $derived.by(() => {
		const q = query.trim().toLowerCase().replace(/\s+/g, '-');
		return q ? names.filter((n) => n.includes(q)) : names;
	});

	async function toggle() {
		open = !open;
		if (!open) return;
		await tick();
		search?.focus();
	}
	function choose(name: string) {
		onchange(name);
		open = false;
		document.getElementById(id)?.focus();
	}
</script>

<div class="grid gap-2">
	<Button {id} variant="outline" class="justify-start gap-2" aria-expanded={open} aria-controls="{id}-panel" onclick={toggle}>
		{#if value}<svelte:element this={tag} {...{ name: value }} aria-hidden="true" style="inline-size:1.5rem;block-size:1.5rem"></svelte:element>{/if}
		<span>{value || none}</span>
		<span class="sr-only">, {m.icon_choose({ name: label })}</span>
	</Button>
	{#if open}
		<div id="{id}-panel" class="grid gap-2 rounded-lg border p-2">
			<label for="{id}-search" class="text-sm font-medium">{m.icon_search()}</label>
			<Input id="{id}-search" type="search" bind:ref={search} bind:value={query} autocomplete="off" aria-describedby="{id}-count" />
			<p id="{id}-count" class="text-sm text-muted-foreground" aria-live="polite">
				{found.length > MAX ? m.icon_many({ n: found.length, max: MAX }) : m.icon_found({ n: found.length })}
			</p>
			<ul class="grid grid-cols-[repeat(auto-fill,minmax(2.75rem,1fr))] gap-1">
				<li>
					<button class="grid min-h-11 w-full place-items-center rounded-md border text-xs hover:bg-accent aria-pressed:ring-2 aria-pressed:ring-primary" aria-pressed={!value} onclick={() => choose('')}>{none}</button>
				</li>
				{#each found.slice(0, MAX) as name (name)}
					<li>
						<button
							class="grid min-h-11 w-full place-items-center rounded-md border hover:bg-accent aria-pressed:ring-2 aria-pressed:ring-primary"
							aria-pressed={value === name}
							aria-label={name}
							title={name}
							onclick={() => choose(name)}
						>
							<svelte:element this={tag} {...{ name }} aria-hidden="true" style="inline-size:1.5rem;block-size:1.5rem"></svelte:element>
						</button>
					</li>
				{/each}
			</ul>
		</div>
	{/if}
</div>
