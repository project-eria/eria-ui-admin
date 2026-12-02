<script lang="ts">
	// An order to the coordinator (deploy, accept, write a config) waits for a
	// validation (AUTH-DESIGN §3.5, design « Moment YubiKey »): what it does
	// and its fingerprints, then Face ID on the admin's phone, which shows
	// the order itself, or the YubiKey's PIN and a touch. The key has no
	// screen of its own: it signs what this computer shows.
	import LoaderIcon from '@lucide/svelte/icons/loader-circle';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import YubikeyPrompt from '#lib/YubikeyPrompt.svelte';
	import { client } from '#lib/client/eria.ts';
	import { orderDetails, orderGrants, orderSummary } from '#lib/order.ts';
	import { covered, functionLabel, grantLabel } from '#lib/grants.ts';
	import type { ThingRights } from '#lib/client/eria.ts';
	import { coordinator } from './coordinator/coordinator.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';

	let busy = $state(false);

	const order = $derived(coordinator.order);
	const summary = $derived(order ? orderSummary(order.verb, order.facts) : '');
	const details = $derived(order ? orderDetails(order.facts) : []);
	// A version asking more grants: what they cover today (step 4d).
	const grants = $derived(order ? orderGrants(order.facts) : { added: [], kept: [], reopen: [] });
	let things = $state<ThingRights[]>([]);
	$effect(() => {
		if (grants.added.length) client.thingRights().then((t) => (things = t), () => {});
	});

	function finish(out: unknown) {
		const o = order!;
		coordinator.done = m.order_done({ summary });
		coordinator.order = null;
		o.done(out);
	}

	// Meanwhile the admin's phone may sign it: the coordinator runs it at once.
	$effect(() => {
		const o = order;
		if (!o?.phone) return;
		// One poll at a time: once signed, the call also runs the order, which
		// can outlast the interval (a deployment restarting auth). A second
		// poll meanwhile found the order gone and showed a failure.
		let polling = false;
		const timer = setInterval(async () => {
			if (busy || polling) return; // the YubiKey is signing, or a poll runs
			polling = true;
			try {
				const out = await client.coordinatorPhone(o.id, o.phone!);
				if (out !== null && coordinator.order === o) {
					clearInterval(timer);
					finish(out);
				}
			} catch (err) {
				// Gone at auth (expired), or refused by the coordinator.
				clearInterval(timer);
				if (coordinator.order === o) {
					coordinator.order = null;
					o.failed(err instanceof Error ? err : new Error(String(err)));
				}
			} finally {
				polling = false;
			}
		}, 2000);
		return () => clearInterval(timer);
	});

	async function cancel() {
		const o = order!;
		coordinator.order = null;
		await client.coordinatorForget(o.id);
		o.failed(new Error(m.order_cancelled()));
	}

	async function sign(pin: string) {
		const o = order!;
		let out: unknown;
		try {
			out = await client.coordinatorValidate(o.id, pin);
		} catch (err) {
			// The YubiKey's own errors stay in its prompt (PIN, touch, none on
			// this computer: the phone may still sign). Any other comes from
			// the coordinator once the signature is checked: the order is spent,
			// it goes back to the screen that asked for it.
			const text = String(err);
			if (text.startsWith('yubikey:') || text.startsWith('no YubiKey') || coordinator.order !== o) throw err;
			coordinator.order = null;
			o.failed(err instanceof Error ? err : new Error(String(err)));
			return;
		}
		finish(out);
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
			{#if grants.reopen.length}
				<p class="rounded-lg border-2 border-warning bg-warning/10 p-4 font-bold text-warning">
					{m.order_grants_reopen({ grants: grants.reopen.map((r) => (r.app ? `${r.app} · ` : '') + grantLabel(r.grant, things)).join(', ') })}
				</p>
			{/if}
			{#if grants.added.length}
				<div class="grid gap-3 rounded-lg border-2 border-warning bg-warning/10 p-4">
					<p class="font-bold text-warning">{m.order_grants_heading({ count: grants.added.length })}</p>
					{#each grants.added as g (g)}
						{@const cov = covered(g, things)}
						<div class="grid gap-1">
							<p class="font-bold">{grantLabel(g, things)}</p>
							{#if cov.length}
								<ul class="grid list-disc gap-1 pl-5">
									{#each cov as c (c.thing.id)}
										<li>{c.thing.title || c.thing.id} — {c.keys.length ? c.keys.map(functionLabel).join(', ') : m.order_grant_only_confirmable()}</li>
									{/each}
								</ul>
							{:else}
								<p>{m.grant_covers_none()}</p>
							{/if}
						</div>
					{/each}
					<p class="text-sm text-muted-foreground">{m.grant_room_grows()}</p>
				</div>
				{#if grants.kept.length}
					<details class="rounded-lg border px-4">
						<summary class="flex min-h-(--control-h) cursor-pointer items-center font-semibold">{m.order_grants_kept({ count: grants.kept.length })}</summary>
						<ul class="grid gap-1 pb-3">{#each grants.kept as g (g)}<li>{grantLabel(g, things)}</li>{/each}</ul>
					</details>
				{/if}
				<p class="rounded-lg bg-muted px-4 py-3">{m.order_grants_accept()}</p>
			{/if}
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
