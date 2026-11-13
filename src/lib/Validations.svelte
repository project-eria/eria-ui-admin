<script lang="ts">
	// The admin's phone (AUTH-DESIGN §3.5): the admin requests waiting for its
	// validation (an admin session, an order to the coordinator), polled while the
	// app is open. Face ID signs one; iOS shows
	// what it validates, written by the Rust side from auth's own list. A
	// phone that is no validator gets a refusal: polled slowly, nothing shown.
	// ponytail: polling, a wake-up by ntfy when the app is closed comes later.
	import { onMount } from 'svelte';
	import ScanFaceIcon from '@lucide/svelte/icons/scan-face';
	import ShieldAlertIcon from '@lucide/svelte/icons/shield-alert';
	import * as Card from '#lib/components/ui/card/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { client, type Validation } from './client/eria.ts';
	import { orderDetails, orderGrants, orderSummary } from './order.ts';
	import { grantLabel } from './grants.ts';
	import { m } from './paraglide/messages.js';

	let pending = $state<Validation[]>([]);
	let ignored = $state<string[]>([]);
	let busy = $state(false);
	let status = $state('');
	let error = $state('');
	const shown = $derived(pending.filter((v) => !ignored.includes(v.request)));
	const facts = (v: Validation) => JSON.parse(v.facts ?? '{}') as Record<string, unknown>;
	const minutes = (v: Validation) => Math.max(1, Math.round((v.expires - Date.now() / 1000) / 60));

	onMount(() => {
		let timer: ReturnType<typeof setTimeout>;
		let stopped = false;
		const poll = async () => {
			let wait = 3000;
			try {
				pending = await client.validations();
			} catch {
				pending = [];
				wait = 30000; // no validator, or offline
			}
			if (!stopped) timer = setTimeout(poll, wait);
		};
		void client.hasBio().then((bio) => {
			if (bio) void poll();
		});
		return () => {
			stopped = true;
			clearTimeout(timer);
		};
	});

	async function approve(v: Validation) {
		busy = true;
		error = '';
		try {
			await client.validateAdmin(v.request);
			status = v.kind === 'order' ? m.validation_order_done() : m.validation_done({ origin: v.origin });
			pending = pending.filter((p) => p.request !== v.request);
		} catch (err) {
			error = m.validation_failed({ detail: err instanceof Error ? err.message : String(err) });
		} finally {
			busy = false;
		}
	}
</script>

<p role="status" class="sr-only">{status}</p>
{#each shown as v (v.request)}
	<Card.Root class="border-2 border-warning">
		<Card.Header>
			<Card.Title>
				<h2 class="flex items-center gap-2 text-lg font-bold">
					<ShieldAlertIcon class="size-5 text-warning" aria-hidden="true" />{v.kind === 'order' ? m.validation_order_heading() : m.validation_heading()}
				</h2>
			</Card.Title>
			<Card.Description>{m.validation_expires({ minutes: minutes(v) })}</Card.Description>
		</Card.Header>
		<Card.Content class="grid gap-2">
			{#if v.kind === 'order'}
				<p>{m.validation_order_text({ origin: v.origin })}</p>
				<div class="grid gap-2 rounded-lg bg-muted p-3">
					<p class="text-lg font-bold">{orderSummary(v.verb ?? '', facts(v))}</p>
					{#if orderDetails(facts(v)).length}
						<dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1" aria-label={m.order_details()}>
							{#each orderDetails(facts(v)) as [name, value] (name)}
								<dt class="text-muted-foreground">{name}</dt>
								<dd class="font-mono">{value}</dd>
							{/each}
						</dl>
					{/if}
				</div>
				{#if orderGrants(facts(v)).added.length}
					<!-- What Face ID signs: the grant as the version writes it, in words. -->
					<div class="grid gap-1 rounded-lg bg-warning/10 p-3">
						<p class="font-semibold text-warning">{m.order_grants_added()}</p>
						<ul class="grid gap-1">
							{#each orderGrants(facts(v)).added as g (g)}<li class="text-lg font-bold">{grantLabel(g)}</li>{/each}
						</ul>
					</div>
				{/if}
				<p class="font-semibold">{m.validation_order_warn()}</p>
			{:else}
				<p class="text-lg">{m.validation_text({ origin: v.origin })}</p>
				<p class="font-semibold">{m.validation_warn()}</p>
			{/if}
			<p class="font-semibold text-destructive empty:hidden" role="alert">{error}</p>
		</Card.Content>
		<Card.Footer class="flex-wrap justify-between gap-2">
			<Button variant="outline" disabled={busy} onclick={() => (ignored = [...ignored, v.request])}>{m.validation_ignore()}</Button>
			<Button disabled={busy} onclick={() => approve(v)}><ScanFaceIcon />{m.validation_approve()}</Button>
		</Card.Footer>
	</Card.Root>
{/each}
