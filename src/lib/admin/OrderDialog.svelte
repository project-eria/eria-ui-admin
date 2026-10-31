<script lang="ts">
	// An order to the master (deploy, accept, write a config) waits for the
	// YubiKey (AUTH-DESIGN §3.5, design « Moment YubiKey »): what it does and
	// its fingerprints (8 hex characters in two groups, to recognise them; the
	// full sha256 is signed), then the YubiKey's PIN and a touch. The key has
	// no screen of its own: it signs what this computer shows.
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import YubikeyPrompt from '#lib/YubikeyPrompt.svelte';
	import { client } from '#lib/client/eria.ts';
	import { master } from './master/master.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';

	let busy = $state(false);

	const order = $derived(master.order);
	const text = (v: unknown) => (v == null ? '' : String(v));
	const short = (v: unknown) => text(v).slice(0, 4) + ' ' + text(v).slice(4, 8);

	const summary = $derived.by(() => {
		if (!order) return '';
		const f = order.facts;
		const says = (m as unknown as Record<string, (p: Record<string, string>) => string>)[`order_${order.verb}`];
		const params = { app: text(f.app), version: text(f.version), device: text(f.device), node: text(f.node) };
		return says ? says(params) : order.verb;
	});

	// The signed facts, fingerprints shortened: artifacts by platform, sha256, configHash.
	const details = $derived.by(() => {
		if (!order) return [];
		const f = order.facts;
		const rows: [string, string][] = [];
		for (const [platform, a] of Object.entries((f.assets ?? {}) as Record<string, { sha256: string }>)) rows.push([platform, short(a.sha256)]);
		if (f.sha256) rows.push(['sha256', short(f.sha256)]);
		if (f.configHash) rows.push(['config', short(f.configHash)]);
		return rows;
	});

	async function cancel() {
		const o = order!;
		master.order = null;
		await client.masterForget(o.id);
		o.failed(new Error(m.order_cancelled()));
	}

	async function sign(pin: string) {
		const o = order!;
		const out = await client.masterValidate(o.id, pin);
		master.done = m.order_done({ summary });
		master.order = null;
		o.done(out);
	}
</script>

<Dialog.Root open={order !== null} onOpenChange={(open) => !open && !busy && cancel()}>
	<!-- Above the dialog it comes from (the catalog's, the console's). -->
	<Dialog.Content class="z-[60] gap-5 sm:max-w-lg" overlayClass="z-[60]" showCloseButton={false}>
		{#if order}
			<Dialog.Header>
				<Dialog.Title class="text-xl">{m.order_heading()}</Dialog.Title>
				<Dialog.Description>{m.order_text()}</Dialog.Description>
			</Dialog.Header>
			<div class="grid gap-2 rounded-lg bg-muted p-4">
				<p class="text-lg font-bold">{summary}</p>
				{#if details.length}
					<dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1" aria-label={m.order_details()}>
						{#each details as [name, value] (name)}
							<dt class="text-muted-foreground">{name}</dt>
							<dd class="font-mono">{value}</dd>
						{/each}
					</dl>
				{/if}
			</div>
			<YubikeyPrompt {sign} back={{ label: m.edit_cancel(), run: cancel }} bind:busy />
		{/if}
	</Dialog.Content>
</Dialog.Root>
