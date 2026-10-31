<script lang="ts">
	// An order to the master (deploy, accept, write a config) waits for the
	// YubiKey (AUTH-DESIGN §3.5): what it does, its artifacts' fingerprints
	// (8 hex characters, to recognise them; the full sha256 is signed), then
	// the YubiKey's PIN and a touch. The YubiKey has no screen of its own: it
	// signs what this computer shows.
	// ponytail: functional screen, to be designed with the rest (lot 1g).
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import { client } from '#lib/client/eria.ts';
	import { master } from './master/master.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';

	let pin = $state('');
	let error = $state('');
	let busy = $state(false);

	const order = $derived(master.order);
	const text = (v: unknown) => (v == null ? '' : String(v));
	const short = (v: unknown) => text(v).slice(0, 8);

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

	function close() {
		master.order = null;
		pin = '';
		error = '';
	}

	async function cancel() {
		const o = order!;
		close();
		await client.masterForget(o.id);
		o.failed(new Error(m.order_cancelled()));
	}

	async function validate(e: SubmitEvent) {
		e.preventDefault();
		const o = order!;
		busy = true;
		error = '';
		try {
			const out = await client.masterValidate(o.id, pin);
			close();
			o.done(out);
		} catch (err) {
			error = err instanceof Error ? err.message : String(err);
		} finally {
			pin = '';
			busy = false;
		}
	}
</script>

<Dialog.Root open={order !== null} onOpenChange={(open) => !open && !busy && cancel()}>
	<!-- Above the dialog it comes from (the catalog's, the console's). -->
	<Dialog.Content class="z-[60] sm:max-w-md" overlayClass="z-[60]">
		{#if order}
			<form onsubmit={validate} novalidate class="grid gap-4">
				<Dialog.Header>
					<Dialog.Title>{m.order_heading()}</Dialog.Title>
					<Dialog.Description>{m.order_text()}</Dialog.Description>
				</Dialog.Header>
				<p class="text-lg font-semibold">{summary}</p>
				{#if details.length}
					<dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1" aria-label={m.order_details()}>
						{#each details as [name, value] (name)}
							<dt class="text-muted-foreground">{name}</dt>
							<dd class="font-mono">{value}</dd>
						{/each}
					</dl>
				{/if}
				<Field.Field data-invalid={error ? true : undefined}>
					<Field.Label for="order-pin">{m.admin_login_pin()}</Field.Label>
					<Input id="order-pin" type="password" inputmode="numeric" autocomplete="off" bind:value={pin} aria-describedby="order-error" aria-invalid={error ? 'true' : undefined} />
				</Field.Field>
				{#if busy}<p role="status" class="flex items-center gap-2"><Spinner />{m.admin_login_waiting()}</p>{/if}
				<p id="order-error" class="font-semibold text-destructive empty:hidden" role="alert">{error}</p>
				<Dialog.Footer>
					<Button type="button" variant="outline" disabled={busy} onclick={cancel}>{m.edit_cancel()}</Button>
					<Button type="submit" disabled={busy}>{m.order_validate()}</Button>
				</Dialog.Footer>
			</form>
		{/if}
	</Dialog.Content>
</Dialog.Root>
