<script lang="ts">
	// Enrollment (AUTH-DESIGN §1.2, design « Écrans terminaux »): this terminal
	// is not known to auth yet. Type the code shown by the administration, in
	// 8 boxes like it is shown there; then wait for the admin's confirmation,
	// telling them the time it was typed. eria-ui-admin also offers the first
	// admin of a new house (the one-time code of `eria-auth bootstrap`).
	import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
	import LoaderIcon from '@lucide/svelte/icons/loader-circle';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as InputOTP from '#lib/components/ui/input-otp/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { client } from './client/eria.ts';
	import { app } from './state.svelte.ts';
	import { ADMIN } from './mode.ts';
	import { m } from './paraglide/messages.js';

	let code = $state('');
	let refused = $state(false);
	let busy = $state(false);
	// When the code was accepted, to tell the admin; unknown after a restart.
	let typedAt = $state('');

	async function enroll(e: SubmitEvent) {
		e.preventDefault();
		busy = true;
		refused = false;
		try {
			await client.enroll(code);
			typedAt = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
			app.enrollment = 'pending';
		} catch {
			refused = true;
			code = '';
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
		<Card.Root class="w-full max-w-lg">
			<Card.Content class="grid justify-items-center gap-5 text-center">
				<svg aria-hidden="true" width="120" height="120" viewBox="0 0 120 120">
					<circle cx="60" cy="60" r="52" class="fill-muted" />
					<rect x="34" y="30" width="52" height="60" rx="8" class="fill-card stroke-foreground" stroke-width="3" />
					<path d="M46 50h28M46 60h28M46 70h16" class="stroke-muted-foreground" stroke-width="3" stroke-linecap="round" />
					<circle cx="84" cy="84" r="16" class="fill-ring" />
					<path d="M84 76v8l5 3" fill="none" stroke="#ffffff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />
				</svg>
				<div role="status" class="grid gap-2">
					<h1 class="text-2xl font-bold">{m.enroll_pending_heading()}</h1>
					<p class="text-lg">{m.enroll_pending_text()}</p>
				</div>
				{#if typedAt}
					<div class="grid w-full gap-1 rounded-lg bg-muted p-4 text-left">
						<p class="font-semibold">{m.enroll_pending_time({ time: typedAt })}</p>
						<p class="text-muted-foreground">{m.enroll_pending_why()}</p>
					</div>
				{/if}
				<p class="flex items-center gap-2 text-muted-foreground">
					<LoaderIcon class="size-5 motion-safe:animate-spin" aria-hidden="true" />{m.enroll_pending_auto()}
				</p>
			</Card.Content>
		</Card.Root>
	{:else}
		<Card.Root class="w-full max-w-lg">
			<form onsubmit={enroll} novalidate class="grid gap-5">
				<Card.Header>
					<Card.Title><h1 class="text-2xl font-bold">{m.enroll_heading()}</h1></Card.Title>
				</Card.Header>
				<Card.Content class="grid gap-5">
					<div role="alert" class="empty:hidden">
						{#if refused}
							<div class="flex items-start gap-3 rounded-lg bg-destructive/10 p-4 text-destructive">
								<CircleAlertIcon class="size-6 shrink-0" aria-hidden="true" />
								<div class="grid gap-1.5 text-foreground">
									<p class="text-lg font-bold text-destructive">{m.enroll_refused()}</p>
									<p>{m.enroll_refused_text()}</p>
									<p class="font-semibold">{m.enroll_refused_warn()}</p>
								</div>
							</div>
						{/if}
					</div>
					{#if !refused}<p class="text-lg">{m.enroll_text()}</p>{/if}
					<Field.Field>
						<Field.Label for="enroll-code">{m.enroll_code()}</Field.Label>
						<InputOTP.Root
							inputId="enroll-code"
							bind:value={code}
							maxlength={8}
							pattern="^[A-Za-z0-9]*$"
							pasteTransformer={(text) => text.replace(/[^A-Za-z0-9]/g, '').toUpperCase()}
							inputmode="text"
							autocapitalize="characters"
							autocomplete="one-time-code"
							spellcheck="false"
							aria-describedby="enroll-help"
						>
							{#snippet children({ cells })}
								<InputOTP.Group>
									{#each cells.slice(0, 4) as cell, i (i)}<InputOTP.Slot {cell} class="h-12 w-8 font-mono text-xl font-bold uppercase sm:w-12 sm:text-2xl" />{/each}
								</InputOTP.Group>
								<InputOTP.Separator class="px-0.5 sm:px-1" />
								<InputOTP.Group>
									{#each cells.slice(4) as cell, i (i)}<InputOTP.Slot {cell} class="h-12 w-8 font-mono text-xl font-bold uppercase sm:w-12 sm:text-2xl" />{/each}
								</InputOTP.Group>
							{/snippet}
						</InputOTP.Root>
						<Field.Description id="enroll-help">{m.enroll_code_help()}</Field.Description>
					</Field.Field>
				</Card.Content>
				<Card.Footer class="justify-end"><Button type="submit" disabled={busy || code.length < 8}>{m.enroll_submit()}</Button></Card.Footer>
			</form>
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
	{/if}
</div>
