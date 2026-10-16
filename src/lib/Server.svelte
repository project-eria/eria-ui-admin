<script lang="ts">
	// First start (design screen 1 of lot 21): choose eria-ui-server. Servers
	// found on the LAN come first, the first one preselected; typing an address
	// is folded away, and opens by itself when nothing is found.
	import { tick } from 'svelte';
	import HexagonIcon from '@lucide/svelte/icons/hexagon';
	import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Collapsible from '#lib/components/ui/collapsible/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as RadioGroup from '#lib/components/ui/radio-group/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import { app, chooseServer } from './state.svelte.ts';
	import { m } from './paraglide/messages.js';

	const SEARCH_MS = 5000;

	let selected = $state('');
	let typed = $state('');
	let error = $state('');
	let busy = $state(false);
	let manual = $state(false);
	let input = $state<HTMLInputElement | null>(null);

	// The first server found is preselected.
	$effect(() => {
		if (!selected && app.servers.length > 0) selected = app.servers[0].url;
	});
	// Nothing found after a while: offer the address field.
	$effect(() => {
		const t = setTimeout(() => {
			if (app.servers.length === 0) manual = true;
		}, SEARCH_MS);
		return () => clearTimeout(t);
	});

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		const url = (manual && typed.trim()) || selected;
		if (!url) {
			error = m.server_choose();
			manual = true;
			await tick();
			input?.focus();
			return;
		}
		busy = true;
		error = '';
		try {
			await chooseServer(url);
		} catch (err) {
			error = m.server_refused({ detail: String(err) });
			manual = true;
			await tick();
			input?.focus();
		} finally {
			busy = false;
		}
	}
</script>

<main id="content" class="grid min-h-svh place-items-center p-4">
	<Card.Root class="w-full max-w-md">
		<form onsubmit={submit} novalidate class="grid gap-6">
			<Card.Header>
				<div class="flex items-center gap-3">
					<span class="grid size-9 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground" aria-hidden="true"><HexagonIcon /></span>
					<Card.Title><h1 class="text-xl font-bold">{m.server_heading()}</h1></Card.Title>
				</div>
			</Card.Header>
			<Card.Content class="grid gap-4">
				<!-- Always in the DOM so new servers are announced. -->
				<div role="status">
					{#if app.servers.length === 0}<p class="flex items-center gap-2 text-muted-foreground"><Spinner />{m.server_searching()}</p>{/if}
				</div>
				{#if app.servers.length > 0}
					<Field.Set>
						<Field.Legend variant="label">{m.server_found()}</Field.Legend>
						<RadioGroup.Root bind:value={selected} class="grid gap-2">
							{#each app.servers as server, i (server.url)}
								<Label
									for="server-{i}"
									class="flex items-center gap-3 rounded-lg border border-input p-3 font-normal has-data-checked:border-primary has-data-checked:ring-1 has-data-checked:ring-primary"
								>
									<RadioGroup.Item value={server.url} id="server-{i}" />
									<span class="grid min-w-0">
										<span class="font-semibold">{server.name}</span>
										<span class="font-mono break-all text-muted-foreground">{server.url}</span>
									</span>
								</Label>
							{/each}
						</RadioGroup.Root>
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
							<Field.Label for="address">{m.server_address()}</Field.Label>
							<Input
								id="address"
								bind:ref={input}
								bind:value={typed}
								type="url"
								inputmode="url"
								autocomplete="url"
								spellcheck="false"
								aria-describedby="address-help address-error"
								aria-invalid={error ? 'true' : undefined}
							/>
							<Field.Description id="address-help">{m.server_address_help()}</Field.Description>
						</Field.Field>
					</Collapsible.Content>
				</Collapsible.Root>
				<p class="font-semibold text-destructive empty:hidden" id="address-error" role="alert">{error}</p>
			</Card.Content>
			<Card.Footer>
				<Button type="submit" class="w-full" disabled={busy}>{#if busy}<Spinner />{/if}{m.server_submit()}</Button>
			</Card.Footer>
		</form>
	</Card.Root>
</main>
