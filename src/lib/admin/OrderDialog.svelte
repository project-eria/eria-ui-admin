<script lang="ts">
	// An order to the master (deploy, accept, write a config) waits for a
	// validation (AUTH-DESIGN §3.5, design « Moment YubiKey »): what it does
	// and its fingerprints, then Face ID on the admin's phone, which shows
	// the order itself, or the YubiKey's PIN and a touch. The key has no
	// screen of its own: it signs what this computer shows.
	import LoaderIcon from '@lucide/svelte/icons/loader-circle';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import YubikeyPrompt from '#lib/YubikeyPrompt.svelte';
	import { client } from '#lib/client/eria.ts';
	import { orderDetails, orderSummary } from '#lib/order.ts';
	import { master } from './master/master.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';

	let busy = $state(false);

	const order = $derived(master.order);
	const summary = $derived(order ? orderSummary(order.verb, order.facts) : '');
	const details = $derived(order ? orderDetails(order.facts) : []);

	function finish(out: unknown) {
		const o = order!;
		master.done = m.order_done({ summary });
		master.order = null;
		o.done(out);
	}

	// Meanwhile the admin's phone may sign it: the master runs it at once.
	$effect(() => {
		const o = order;
		if (!o?.phone) return;
		const timer = setInterval(async () => {
			if (busy) return; // the YubiKey is signing
			try {
				const out = await client.masterPhone(o.id, o.phone!);
				if (out !== null && master.order === o) {
					clearInterval(timer);
					finish(out);
				}
			} catch (err) {
				// Gone at auth (expired), or refused by the master.
				clearInterval(timer);
				if (master.order === o) {
					master.order = null;
					o.failed(err instanceof Error ? err : new Error(String(err)));
				}
			}
		}, 2000);
		return () => clearInterval(timer);
	});

	async function cancel() {
		const o = order!;
		master.order = null;
		await client.masterForget(o.id);
		o.failed(new Error(m.order_cancelled()));
	}

	async function sign(pin: string) {
		finish(await client.masterValidate(order!.id, pin));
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
			{#if order.phone}
				<p role="status" class="flex items-center gap-2.5 rounded-lg border border-dashed border-input px-4 py-3">
					<LoaderIcon class="size-5 shrink-0 motion-safe:animate-spin" aria-hidden="true" />{m.order_wait_phone()}
				</p>
				<h3 class="font-semibold">{m.admin_or_yubikey()}</h3>
			{/if}
			<YubikeyPrompt {sign} back={{ label: m.edit_cancel(), run: cancel }} bind:busy />
		{/if}
	</Dialog.Content>
</Dialog.Root>
