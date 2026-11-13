<script lang="ts">
	// Choosing a server (first start, and « Ajouter un serveur »): the ones
	// found on the LAN first, the first one preselected; typing an address is
	// folded away, and opens by itself when nothing is found.
	import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
	import * as Collapsible from '#lib/components/ui/collapsible/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as RadioGroup from '#lib/components/ui/radio-group/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import type { Found } from './client/eria';
	import { m } from './paraglide/messages.js';

	const SEARCH_MS = 5000;

	let {
		servers,
		selected = $bindable(''),
		typed = $bindable(''),
		manual = $bindable(false),
		error = '',
		/** Shown under the list (e.g. servers already added are left out). */
		note = '',
		id = 'server',
		/** eria-ui-admin chooses coordinators. */
		kind = 'server'
	}: { servers: Found[]; selected?: string; typed?: string; manual?: boolean; error?: string; note?: string; id?: string; kind?: 'server' | 'coordinator' } = $props();
	const t = $derived(
		kind === 'coordinator'
			? { searching: m.coordinators_searching, found: m.coordinators_found, address: m.coordinator_address, help: m.coordinator_address_example }
			: { searching: m.server_searching, found: m.server_found, address: m.server_address, help: m.server_address_help }
	);

	let input = $state<HTMLInputElement | null>(null);

	// The first server found is preselected.
	$effect(() => {
		if (!servers.some((s) => s.url === selected) && servers.length > 0) selected = servers[0].url;
	});
	// Nothing found after a while: offer the address field.
	$effect(() => {
		const t = setTimeout(() => {
			if (servers.length === 0) manual = true;
		}, SEARCH_MS);
		return () => clearTimeout(t);
	});

	/** The address chosen: the typed one when the field is open, else the selected one. */
	export const url = () => (manual && typed.trim()) || selected;

	export function focusAddress() {
		manual = true;
		queueMicrotask(() => input?.focus());
	}
</script>

<!-- Always in the DOM so new servers are announced. -->
<div role="status">
	{#if servers.length === 0}<p class="flex items-center gap-2 text-muted-foreground"><Spinner />{t.searching()}</p>{/if}
</div>
{#if servers.length > 0}
	<Field.Set>
		<Field.Legend variant="label">{t.found()}</Field.Legend>
		<RadioGroup.Root bind:value={selected} class="grid gap-2">
			{#each servers as server, i (server.url)}
				<Label
					for="{id}-{i}"
					class="flex items-center gap-3 rounded-lg border border-input p-3 font-normal has-data-checked:border-primary has-data-checked:ring-1 has-data-checked:ring-primary"
				>
					<RadioGroup.Item value={server.url} id="{id}-{i}" />
					<span class="grid min-w-0">
						<span class="font-semibold">{server.name}</span>
						<span class="font-mono break-all text-muted-foreground">{server.url}</span>
					</span>
				</Label>
			{/each}
		</RadioGroup.Root>
		{#if note}<Field.Description>{note}</Field.Description>{/if}
	</Field.Set>
{/if}
<Collapsible.Root bind:open={manual}>
	<Collapsible.Trigger>
		{#snippet child({ props })}
			<Button {...props} variant="ghost" class="px-1">
				<ChevronRightIcon class={['transition-transform motion-reduce:transition-none', manual && 'rotate-90']} />{m.server_manual()}
			</Button>
		{/snippet}
	</Collapsible.Trigger>
	<Collapsible.Content class="pt-2">
		<Field.Field data-invalid={error ? true : undefined}>
			<Field.Label for="{id}-address">{t.address()}</Field.Label>
			<Input
				id="{id}-address"
				bind:ref={input}
				bind:value={typed}
				type="url"
				inputmode="url"
				autocomplete="url"
				spellcheck="false"
				aria-describedby="{id}-address-help {id}-address-error"
				aria-invalid={error ? 'true' : undefined}
			/>
			<Field.Description id="{id}-address-help">{t.help()}</Field.Description>
		</Field.Field>
	</Collapsible.Content>
</Collapsible.Root>
<p class="font-semibold text-destructive empty:hidden" id="{id}-address-error" role="alert">{error}</p>
