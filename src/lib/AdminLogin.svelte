<script lang="ts">
	// Opening the administration (AUTH-DESIGN §3.5, design « Moment
	// YubiKey »): the level 0 passphrase, then the admin's phone (Face ID) or
	// the YubiKey's PIN and a touch.
	// The admin token stays on the Rust side.
	import { goto } from '$app/navigation';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import LoaderIcon from '@lucide/svelte/icons/loader-circle';
	import Steps from './Steps.svelte';
	import YubikeyPrompt from './YubikeyPrompt.svelte';
	import { client } from './client/eria.ts';
	import { app } from './state.svelte.ts';
	import { m } from './paraglide/messages.js';

	let passphrase = $state('');
	let request = $state('');
	let pem = $state('');
	let error = $state('');
	let busy = $state(false);
	let needsKey = $state(false);

	async function open(e: SubmitEvent) {
		e.preventDefault();
		busy = true;
		error = '';
		try {
			request = (await client.adminOpen(passphrase)).request;
			passphrase = '';
		} catch (err) {
			error = err instanceof Error ? err.message : String(err);
		} finally {
			busy = false;
		}
	}

	// Meanwhile the admin's phone may validate it with Face ID: the session
	// opens as soon as it has.
	$effect(() => {
		if (!request) return;
		const asked = request;
		const timer = setInterval(async () => {
			if (await client.adminSessionReady(asked).catch(() => false)) {
				clearInterval(timer);
				app.admin = true;
				await goto('/');
			}
		}, 2000);
		return () => clearInterval(timer);
	});

	async function sign(pin: string) {
		try {
			await client.adminValidate(request, pin);
		} catch (err) {
			needsKey = String(err).includes('no YubiKey registered');
			throw err;
		}
		app.admin = true;
		await goto('/');
	}

	async function setKey(e: SubmitEvent) {
		e.preventDefault();
		try {
			await client.setYubikey(pem);
			needsKey = false;
			error = '';
		} catch (err) {
			error = err instanceof Error ? err.message : String(err);
		}
	}
</script>

<div class="grid place-items-center py-6">
	<Card.Root class="w-full max-w-xl">
		<Card.Header>
			<Card.Title><h1 class="text-2xl font-bold">{m.admin_login_heading()}</h1></Card.Title>
			<Card.Description>{m.admin_open_intro()}</Card.Description>
		</Card.Header>
		<Card.Content class="grid gap-5">
			{#if needsKey}
				<form onsubmit={setKey} novalidate class="grid gap-5">
					<Field.Field>
						<Field.Label for="yk-pem">{m.bootstrap_yubikey()}</Field.Label>
						<Textarea id="yk-pem" rows={4} class="font-mono text-xs" spellcheck="false" bind:value={pem} aria-describedby="yk-pem-help" />
						<Field.Description id="yk-pem-help">{m.admin_login_no_yubikey()}</Field.Description>
					</Field.Field>
					<Button type="submit" class="justify-self-end">{m.admin_login_set_yubikey()}</Button>
				</form>
			{:else if !request}
				<Steps steps={[m.admin_login_passphrase(), m.admin_step_validate()]} current={0} />
				<form onsubmit={open} novalidate class="grid gap-5">
					<Field.Field data-invalid={error ? true : undefined}>
						<Field.Label for="passphrase">{m.admin_login_passphrase()}</Field.Label>
						<Input id="passphrase" type="password" autocomplete="current-password" class="h-11" bind:value={passphrase} aria-describedby="admin-error" aria-invalid={error ? 'true' : undefined} />
					</Field.Field>
					<p id="admin-error" class="font-semibold text-destructive empty:hidden" role="alert">{error}</p>
					<Button type="submit" class="justify-self-end" disabled={busy || passphrase === ''}>{m.admin_login_next()}</Button>
				</form>
			{:else}
				<p role="status" class="flex items-center gap-2.5 rounded-lg border border-dashed border-input px-4 py-3">
					<LoaderIcon class="size-5 shrink-0 motion-safe:animate-spin" aria-hidden="true" />{m.admin_wait_phone()}
				</p>
				<h2 class="font-semibold">{m.admin_or_yubikey()}</h2>
				<YubikeyPrompt before={[m.admin_login_passphrase()]} {sign} back={{ label: m.admin_back(), run: () => (request = '') }} bind:busy />
			{/if}
		</Card.Content>
	</Card.Root>
</div>
