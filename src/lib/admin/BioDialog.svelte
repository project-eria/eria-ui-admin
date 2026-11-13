<script lang="ts">
	// A phone's new Face ID key (AUTH-DESIGN §1.2, design « Écrans
	// terminaux », l'admin confirme): the admin compares the print with the
	// phone's and checks with its owner, since a thief who knows the passcode
	// would do the same. The admin's own phone takes the YubiKey, then its key
	// is registered with the coordinator by a local command, never through auth.
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import YubikeyPrompt from '#lib/YubikeyPrompt.svelte';
	import { client, type TerminalRecord } from '#lib/client/eria.ts';
	import { m } from '#lib/paraglide/messages.js';

	let {
		terminal,
		owner,
		onclose,
		ondone
	}: {
		terminal: TerminalRecord | null;
		/** The owner's name ("" : none). */
		owner: string;
		onclose: () => void;
		ondone: (text: string) => void;
	} = $props();

	let busy = $state(false);
	let error = $state('');
	// The admin's phone, once the YubiKey confirmed: the coordinator's command.
	let registering = $state(false);
	let copied = $state('');

	const pending = $derived(terminal?.bioPending);
	const print = $derived((pending?.print ?? '').replace(/(.{4})(?=.)/, '$1 '));
	const at = $derived(pending ? new Date(pending.since * 1000).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' }) : '');
	const command = $derived(
		pending && terminal ? `eria-coordinator admin-key add --name "${terminal.name} (Face ID)" --alg p256 --key ${pending.key} --expect ${pending.kid}` : ''
	);

	$effect(() => {
		if (!terminal) {
			registering = false;
			error = '';
			copied = '';
		}
	});

	async function run(f: () => Promise<void>) {
		busy = true;
		error = '';
		try {
			await f();
		} catch (err) {
			error = err instanceof Error ? err.message : String(err);
		} finally {
			busy = false;
		}
	}

	const confirm = () =>
		run(async () => {
			await client.confirmBio(terminal!.id);
			ondone(m.bio_done({ name: terminal!.name }));
		});
	const refuse = () =>
		run(async () => {
			await client.refuseBio(terminal!.id);
			ondone(m.bio_refused_done({ name: terminal!.name }));
		});
	async function sign(pin: string) {
		await client.confirmBio(terminal!.id, pin);
		registering = true;
	}
	async function copy() {
		await navigator.clipboard.writeText(command);
		copied = m.bio_copied();
	}
</script>

<Dialog.Root open={terminal !== null} onOpenChange={(o) => !o && !busy && onclose()}>
	<Dialog.Content class="max-h-[90svh] gap-5 overflow-y-auto sm:max-w-lg" showCloseButton={false}>
		{#if terminal && pending}
			<Dialog.Header>
				<Dialog.Title class="text-xl">{m.bio_dialog_heading({ name: terminal.name })}</Dialog.Title>
				<Dialog.Description>{terminal.validator ? m.bio_dialog_validator() : m.bio_dialog_same()}</Dialog.Description>
			</Dialog.Header>
			{#if !registering}
				<div role="note" class="flex items-start gap-2.5 rounded-lg bg-warning/10 px-4 py-3 text-warning">
					<TriangleAlertIcon class="mt-0.5 size-5 shrink-0" aria-hidden="true" />
					<p class="text-lg font-semibold">
						{terminal.validator ? m.bio_dialog_admin_ask() : owner ? m.bio_dialog_ask({ owner }) : m.bio_dialog_ask_none()}
					</p>
				</div>
			{/if}
			<dl class="grid grid-cols-[auto_1fr] items-baseline gap-x-4 gap-y-1.5 rounded-lg bg-muted px-4 py-3">
				<dt class="text-muted-foreground">{m.bio_changed_at()}</dt>
				<dd>{at}</dd>
				{#if owner}<dt class="text-muted-foreground">{m.bio_owner()}</dt>
					<dd>{owner}</dd>{/if}
				<dt class="text-muted-foreground">{m.bio_print_short()}</dt>
				<dd class="font-mono text-xl font-bold tracking-[0.1em]">{print}</dd>
			</dl>
			{#if terminal.validator}
				{#if registering}
					<div class="grid gap-2 rounded-lg border border-dashed border-input px-4 py-3">
						<p class="font-semibold">{m.bio_coordinator_heading()}</p>
						<p class="text-sm text-muted-foreground">{m.bio_coordinator_text()}</p>
						<pre class="rounded-md bg-foreground p-3 font-mono text-xs break-all whitespace-pre-wrap text-background">{command}</pre>
						<div class="flex flex-wrap items-center gap-3">
							<Button variant="outline" onclick={copy}>{m.bio_copy()}</Button>
							<p role="status" class="text-sm text-success empty:hidden">{copied}</p>
						</div>
					</div>
					<Dialog.Footer><Button onclick={() => ondone(m.bio_done({ name: terminal.name }))}>{m.bio_finish()}</Button></Dialog.Footer>
				{:else}
					<YubikeyPrompt {sign} back={{ label: m.bio_later(), run: onclose }} bind:busy />
					<p class="font-semibold text-destructive empty:hidden" role="alert">{error}</p>
					<Button variant="outline" class="justify-self-start border-destructive text-destructive" disabled={busy} onclick={refuse}>{m.bio_refuse()}</Button>
				{/if}
			{:else}
				<p>{m.bio_thief()}</p>
				<p class="text-sm text-muted-foreground">{m.bio_refuse_note()}</p>
				<p class="font-semibold text-destructive empty:hidden" role="alert">{error}</p>
				<Dialog.Footer class="flex-wrap gap-2 sm:justify-between">
					<Button variant="outline" class="border-destructive text-destructive" disabled={busy} onclick={refuse}>{m.bio_refuse()}</Button>
					<div class="flex flex-wrap gap-2">
						<Button variant="outline" disabled={busy} onclick={onclose}>{m.bio_later()}</Button>
						<Button disabled={busy} onclick={confirm}>{m.bio_confirm()}</Button>
					</div>
				</Dialog.Footer>
			{/if}
		{/if}
	</Dialog.Content>
</Dialog.Root>
