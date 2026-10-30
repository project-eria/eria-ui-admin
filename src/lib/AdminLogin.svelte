<script lang="ts">
	// Opening the administration (AUTH-DESIGN §3.5): the level 0 passphrase
	// typed here, then the YubiKey's signature (its PIV PIN, then a touch).
	// The admin token stays on the Rust side.
	// ponytail: functional screen, to be designed with the rest (lot 1g).
	import { goto } from '$app/navigation';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import { client } from './client/eria.ts';
	import { app } from './state.svelte.ts';
	import { m } from './paraglide/messages.js';

	let passphrase = $state('');
	let request = $state('');
	let pin = $state('');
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

	async function validate(e: SubmitEvent) {
		e.preventDefault();
		busy = true;
		error = '';
		try {
			await client.adminValidate(request, pin);
			app.admin = true;
			await goto('/');
		} catch (err) {
			error = err instanceof Error ? err.message : String(err);
			needsKey = error.includes('no YubiKey');
		} finally {
			pin = '';
			busy = false;
		}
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
	<Card.Root class="w-full max-w-md">
		<Card.Header><Card.Title><h1 class="text-xl font-bold">{m.admin_login_heading()}</h1></Card.Title></Card.Header>
		{#if !request}
			<form onsubmit={open} novalidate class="grid gap-6">
				<Card.Content>
					<Field.Field data-invalid={error ? true : undefined}>
						<Field.Label for="passphrase">{m.admin_login_passphrase()}</Field.Label>
						<Input id="passphrase" type="password" autocomplete="current-password" bind:value={passphrase} aria-describedby="admin-error" />
					</Field.Field>
				</Card.Content>
				<Card.Footer><Button type="submit" disabled={busy}>{m.admin_login_next()}</Button></Card.Footer>
			</form>
		{:else if needsKey}
			<form onsubmit={setKey} novalidate class="grid gap-6">
				<Card.Content>
					<Field.Field>
						<Field.Label for="yk-pem">{m.bootstrap_yubikey()}</Field.Label>
						<Textarea id="yk-pem" rows={4} class="font-mono text-xs" spellcheck="false" bind:value={pem} aria-describedby="yk-help" />
						<Field.Description id="yk-help">{m.admin_login_no_yubikey()}</Field.Description>
					</Field.Field>
				</Card.Content>
				<Card.Footer><Button type="submit">{m.admin_login_set_yubikey()}</Button></Card.Footer>
			</form>
		{:else}
			<form onsubmit={validate} novalidate class="grid gap-6">
				<Card.Content class="grid gap-3">
					<p>{m.admin_login_yubikey()}</p>
					<Field.Field data-invalid={error ? true : undefined}>
						<Field.Label for="yk-pin">{m.admin_login_pin()}</Field.Label>
						<Input id="yk-pin" type="password" inputmode="numeric" autocomplete="off" bind:value={pin} aria-describedby="admin-error" />
					</Field.Field>
					{#if busy}<p role="status" class="flex items-center gap-2"><Spinner />{m.admin_login_waiting()}</p>{/if}
				</Card.Content>
				<Card.Footer><Button type="submit" disabled={busy}>{m.admin_login_validate()}</Button></Card.Footer>
			</form>
		{/if}
		<Card.Content><p id="admin-error" class="font-semibold text-destructive empty:hidden" role="alert">{error}</p></Card.Content>
	</Card.Root>
</div>
