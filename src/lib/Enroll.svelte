<script lang="ts">
	// Enrollment (AUTH-DESIGN §1.2, design « Écrans terminaux », sens inverse):
	// this terminal asks auth to enroll and shows the code it got; the admin
	// types it in Terminals and the terminal opens by itself. The code names
	// this request only: showing it enrolls nothing else. eria-ui-admin also
	// offers the first admin of a new house (the one-time code of
	// `eria-auth bootstrap`).
	import { onMount } from 'svelte';
	import ClockIcon from '@lucide/svelte/icons/clock';
	import LoaderIcon from '@lucide/svelte/icons/loader-circle';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { client, type EnrollmentRequest } from './client/eria.ts';
	import { app } from './state.svelte.ts';
	import { ADMIN } from './mode.ts';
	import { m } from './paraglide/messages.js';

	let request = $state<EnrollmentRequest | null>(null);
	let error = $state('');
	let busy = $state(false);
	let now = $state(Date.now() / 1000);
	const minutes = $derived(request ? Math.max(1, Math.round((request.expires - now) / 60)) : 0);

	async function ask() {
		busy = true;
		error = '';
		try {
			request = await client.askEnrollment();
			app.enrollment = 'pending';
		} catch (err) {
			error = m.enroll_ask_failed({ detail: err instanceof Error ? err.message : String(err) });
		} finally {
			busy = false;
		}
	}

	onMount(() => {
		const timer = setInterval(() => (now = Date.now() / 1000), 15000);
		// A request asked before this screen opened (restart of the interface).
		void client.enrollmentRequest().then((open) => {
			request = open;
			// Only when the Rust side said so: never on an unknown or a pending state.
			if (!open && app.enrollment === 'none') void ask();
		});
		return () => clearInterval(timer);
	});

	let boot = $state({ code: '', passphrase: '', yubikey: '', computer: '' });
	let bootError = $state('');
	async function bootstrap(e: SubmitEvent) {
		e.preventDefault();
		busy = true;
		bootError = '';
		try {
			await client.bootstrap(boot.code, boot.passphrase, boot.yubikey, boot.computer);
			app.enrollment = 'pending'; // until the first token
		} catch (err) {
			bootError = err instanceof Error ? err.message : String(err);
		} finally {
			busy = false;
		}
	}
</script>

<div class="grid justify-items-center gap-6 py-6">
	<Card.Root class="w-full max-w-lg">
		<Card.Header>
			<Card.Title><h1 class="text-2xl font-bold">{m.enroll_heading()}</h1></Card.Title>
		</Card.Header>
		<Card.Content class="grid gap-5">
			{#if app.enrollment === 'expired'}
				<div role="alert" class="flex items-start gap-3 rounded-lg bg-warning/10 p-4 text-warning">
					<ClockIcon class="size-6 shrink-0" aria-hidden="true" />
					<div class="grid gap-1">
						<p class="text-lg font-bold">{m.enroll_expired_title()}</p>
						<p>{m.enroll_expired_text()}</p>
					</div>
				</div>
				<Button class="justify-self-end" disabled={busy} onclick={ask}>{m.enroll_ask_again()}</Button>
			{:else if request}
				<p class="text-lg">{m.enroll_text()}</p>
				<div class="grid justify-items-center gap-2 rounded-xl bg-muted px-4 py-5">
					<p class="font-mono text-5xl font-bold tracking-[0.2em] sm:text-6xl">
						<span class="sr-only">{request.code.split('').join(' ')}</span><span aria-hidden="true">{request.code}</span>
					</p>
					<p class="flex items-center gap-1.5 text-muted-foreground"><ClockIcon class="size-4" aria-hidden="true" />{m.enroll_code_left({ minutes })}</p>
				</div>
				<p role="status" class="flex items-center gap-2.5 rounded-lg border border-dashed border-input px-4 py-3 text-muted-foreground">
					<LoaderIcon class="size-5 motion-safe:animate-spin" aria-hidden="true" />{m.enroll_waiting_admin()}
				</p>
				<p class="text-sm text-muted-foreground">{m.enroll_code_note()}</p>
			{:else}
				<p role="status" class="flex items-center gap-2.5 text-muted-foreground">
					<LoaderIcon class="size-5 motion-safe:animate-spin" aria-hidden="true" />{m.enroll_asking()}
				</p>
			{/if}
			<p role="alert" class="font-semibold text-destructive empty:hidden">{error}</p>
			{#if error}<Button class="justify-self-end" disabled={busy} onclick={ask}>{m.enroll_ask_again()}</Button>{/if}
		</Card.Content>
	</Card.Root>

	{#if ADMIN}
		<Card.Root class="w-full max-w-lg">
			<form onsubmit={bootstrap} novalidate class="grid gap-6">
				<Card.Header>
					<Card.Title><h2 class="text-xl font-bold">{m.bootstrap_heading()}</h2></Card.Title>
					<Card.Description>{m.bootstrap_text()}</Card.Description>
				</Card.Header>
				<Card.Content class="grid gap-4">
					<Field.Field>
						<Field.Label for="boot-code">{m.bootstrap_code()}</Field.Label>
						<Input id="boot-code" bind:value={boot.code} autocomplete="one-time-code" spellcheck="false" />
					</Field.Field>
					<Field.Field>
						<Field.Label for="boot-pass">{m.bootstrap_passphrase()}</Field.Label>
						<Input id="boot-pass" type="password" autocomplete="new-password" bind:value={boot.passphrase} aria-describedby="boot-pass-help" />
						<Field.Description id="boot-pass-help">{m.bootstrap_passphrase_help()}</Field.Description>
					</Field.Field>
					<Field.Field>
						<Field.Label for="boot-yk">{m.bootstrap_yubikey()}</Field.Label>
						<Textarea id="boot-yk" rows={4} class="font-mono text-xs" spellcheck="false" bind:value={boot.yubikey} aria-describedby="boot-yk-help" />
						<Field.Description id="boot-yk-help">{m.bootstrap_yubikey_help()}</Field.Description>
					</Field.Field>
					<Field.Field>
						<Field.Label for="boot-computer">{m.bootstrap_computer()}</Field.Label>
						<Input id="boot-computer" bind:value={boot.computer} />
					</Field.Field>
					<p class="font-semibold text-destructive empty:hidden" role="alert">{bootError}</p>
				</Card.Content>
				<Card.Footer><Button type="submit" variant="outline" disabled={busy}>{m.bootstrap_submit()}</Button></Card.Footer>
			</form>
		</Card.Root>
	{/if}
</div>
