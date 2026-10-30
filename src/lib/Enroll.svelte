<script lang="ts">
	// Enrollment (AUTH-DESIGN §1.2): this terminal is not known to auth yet.
	// Type the code shown by the administration; then wait for the admin to
	// confirm. eria-ui-admin also offers the first admin of a new house (the
	// one-time code of `eria-auth bootstrap`).
	// ponytail: functional screens, to be designed with the rest (lot 1e).
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import { client } from './client/eria.ts';
	import { app } from './state.svelte.ts';
	import { ADMIN } from './mode.ts';
	import { m } from './paraglide/messages.js';

	let code = $state('');
	let error = $state('');
	let busy = $state(false);

	async function enroll(e: SubmitEvent) {
		e.preventDefault();
		busy = true;
		error = '';
		try {
			await client.enroll(code);
			app.enrollment = 'pending';
		} catch {
			error = m.enroll_refused();
		} finally {
			busy = false;
		}
	}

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
	{#if app.enrollment === 'pending'}
		<Card.Root class="w-full max-w-md">
			<Card.Header><Card.Title><h1 class="text-xl font-bold">{m.enroll_pending_heading()}</h1></Card.Title></Card.Header>
			<Card.Content><p role="status" class="flex items-center gap-2"><Spinner />{m.enroll_pending_text()}</p></Card.Content>
		</Card.Root>
	{:else}
		<Card.Root class="w-full max-w-md">
			<form onsubmit={enroll} novalidate class="grid gap-6">
				<Card.Header>
					<Card.Title><h1 class="text-xl font-bold">{m.enroll_heading()}</h1></Card.Title>
					<Card.Description>{m.enroll_text()}</Card.Description>
				</Card.Header>
				<Card.Content>
					<Field.Field data-invalid={error ? true : undefined}>
						<Field.Label for="enroll-code">{m.enroll_code()}</Field.Label>
						<Input
							id="enroll-code"
							bind:value={code}
							autocomplete="one-time-code"
							autocapitalize="characters"
							spellcheck="false"
							aria-describedby="enroll-help enroll-error"
							aria-invalid={error ? 'true' : undefined}
						/>
						<Field.Description id="enroll-help">{m.enroll_code_help()}</Field.Description>
						<p id="enroll-error" class="font-semibold text-destructive empty:hidden" role="alert">{error}</p>
					</Field.Field>
				</Card.Content>
				<Card.Footer><Button type="submit" disabled={busy}>{m.enroll_submit()}</Button></Card.Footer>
			</form>
		</Card.Root>

		{#if ADMIN}
			<Card.Root class="w-full max-w-md">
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
	{/if}
</div>
