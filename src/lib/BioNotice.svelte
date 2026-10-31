<script lang="ts">
	// A phone whose Face ID changed (AUTH-DESIGN §1.2, design « Écrans
	// terminaux », Face ID a changé): iOS voided its bio key, a new one waits
	// for the admin, whose screen shows the same print. Meanwhile the phone is
	// an ordinary screen. Polled while it waits; refused, it may ask again.
	import { onMount } from 'svelte';
	import ScanFaceIcon from '@lucide/svelte/icons/scan-face';
	import LoaderIcon from '@lucide/svelte/icons/loader-circle';
	import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
	import * as Card from '#lib/components/ui/card/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { client, type BioState } from './client/eria.ts';
	import { m } from './paraglide/messages.js';

	let bio = $state<BioState | null>(null);
	let confirmed = $state(false);
	let busy = $state(false);
	let error = $state('');
	const print = $derived((bio?.print ?? '').replace(/(.{4})(?=.)/, '$1 '));
	const since = $derived(bio?.since ? new Date(bio.since * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '');

	onMount(() => {
		let timer: ReturnType<typeof setTimeout>;
		let stopped = false;
		const poll = async () => {
			const was = bio?.state;
			bio = await client.bioState().catch(() => null);
			if (was === 'pending' && bio?.state === 'active') confirmed = true;
			if (!stopped && bio?.state === 'pending') timer = setTimeout(poll, 10000);
		};
		void poll();
		return () => {
			stopped = true;
			clearTimeout(timer);
		};
	});

	async function askAgain() {
		busy = true;
		error = '';
		try {
			bio = await client.bioRenew();
		} catch (err) {
			error = m.bio_ask_failed({ detail: err instanceof Error ? err.message : String(err) });
		} finally {
			busy = false;
		}
	}
</script>

<p role="status" class="flex items-start gap-2.5 rounded-xl bg-success/15 px-4 py-3 text-lg font-semibold text-success empty:hidden">
	{#if confirmed}<CircleCheckIcon class="mt-0.5 size-6 shrink-0" aria-hidden="true" />{m.bio_confirmed()}{/if}
</p>
{#if bio?.state === 'pending'}
	<Card.Root class="border-2 border-warning">
		<Card.Header>
			<Card.Title><h2 class="flex items-center gap-2 text-xl font-bold text-warning"><ScanFaceIcon class="size-6" aria-hidden="true" />{m.bio_changed_title()}</h2></Card.Title>
		</Card.Header>
		<Card.Content class="grid gap-3">
			<p class="text-lg">{bio.validator ? m.bio_admin_text() : m.bio_changed_text()}</p>
			<div class="grid gap-1 rounded-lg bg-muted p-3">
				<p class="text-sm text-muted-foreground">{m.bio_print()}</p>
				<p class="font-mono text-2xl font-bold tracking-[0.15em]">{print}</p>
			</div>
			<p>{bio.validator ? m.bio_admin_meanwhile() : m.bio_meanwhile()}</p>
			{#if bio.validator}
				<ol class="grid list-decimal gap-1 pl-6">
					<li>{m.bio_admin_step1()}</li>
					<li>{m.bio_admin_step2({ print })}</li>
					<li>{m.bio_admin_step3()}</li>
				</ol>
			{:else}
				<p class="text-sm text-muted-foreground">{m.bio_not_me()}</p>
			{/if}
			<p class="flex items-center gap-2.5 rounded-lg border border-dashed border-input px-4 py-3 text-muted-foreground">
				<LoaderIcon class="size-5 shrink-0 motion-safe:animate-spin" aria-hidden="true" />{m.bio_waiting({ time: since })}
			</p>
		</Card.Content>
	</Card.Root>
{:else if bio?.state === 'refused'}
	<Card.Root class="border-2 border-destructive">
		<Card.Header>
			<Card.Title><h2 class="flex items-center gap-2 text-xl font-bold text-destructive"><ScanFaceIcon class="size-6" aria-hidden="true" />{m.bio_refused_title()}</h2></Card.Title>
		</Card.Header>
		<Card.Content class="grid gap-3">
			<p class="text-lg">{m.bio_refused_text()}</p>
			<p class="font-semibold text-destructive empty:hidden" role="alert">{error}</p>
		</Card.Content>
		<Card.Footer><Button variant="outline" disabled={busy} onclick={askAgain}>{m.bio_ask_again()}</Button></Card.Footer>
	</Card.Root>
{/if}
