<script lang="ts">
	// The YubiKey moment (design « Moment YubiKey », AUTH-DESIGN §3.5): its PIV
	// PIN, then a touch while it blinks; shared by the opening of the
	// administration and the orders to the coordinator. `before` are the steps
	// already done (the passphrase). The key has no screen: it signs what this
	// computer shows, which the caller displays above.
	import { tick } from 'svelte';
	import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
	import ClockIcon from '@lucide/svelte/icons/clock';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import Steps from './Steps.svelte';
	import { client } from './client/eria.ts';
	import { m } from './paraglide/messages.js';

	let {
		before = [],
		sign,
		back,
		action,
		busy = $bindable(false)
	}: {
		before?: string[];
		/** Signs with the PIN; rejects with a `yubikey:…` code, or a message. */
		sign: (pin: string) => Promise<void>;
		back: { label: string; run: () => void };
		/** The submit button, naming what is signed; « Continuer » by default. */
		action?: string;
		busy?: boolean;
	} = $props();

	let phase = $state<'pin' | 'touch' | 'absent' | 'timeout' | 'blocked'>('pin');
	let pin = $state('');
	let error = $state('');
	let pinInput = $state<HTMLInputElement | null>(null);

	const steps = $derived([...before, phase === 'touch' || phase === 'timeout' ? m.yk_step_pin_done() : m.yk_step_pin(), m.yk_step_touch()]);
	const current = $derived(before.length + (phase === 'touch' || phase === 'timeout' ? 1 : 0));

	async function again() {
		phase = 'pin';
		error = '';
		await tick();
		pinInput?.focus();
	}

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		busy = true;
		error = '';
		client.onYubikeyTouch = () => (phase = 'touch');
		try {
			await sign(pin);
		} catch (err) {
			const code = err instanceof Error ? err.message : String(err);
			const tries = /^yubikey:pin:(\d+)$/.exec(code);
			if (code === 'yubikey:absent') phase = 'absent';
			else if (code === 'yubikey:timeout') phase = 'timeout';
			else if (code === 'yubikey:blocked' || tries?.[1] === '0') phase = 'blocked';
			else {
				phase = 'pin';
				error = !tries ? code : tries[1] === '1' ? m.yk_wrong_pin_last() : m.yk_wrong_pin({ count: tries[1] });
				await tick();
				pinInput?.focus();
			}
		} finally {
			client.onYubikeyTouch = () => {};
			pin = '';
			busy = false;
		}
	}
</script>

<div class="grid gap-5">
	<Steps {steps} {current} warn={phase === 'timeout'} />

	{#if phase === 'pin'}
		<form onsubmit={submit} novalidate class="grid gap-5">
			<Field.Field data-invalid={error ? true : undefined}>
				<Field.Label for="yk-pin">{m.admin_login_pin()}</Field.Label>
				<Input
					id="yk-pin"
					type="password"
					inputmode="numeric"
					autocomplete="off"
					class="h-11 text-lg tracking-[0.4em]"
					bind:value={pin}
					bind:ref={pinInput}
					aria-describedby={error ? 'yk-error' : 'yk-help'}
					aria-invalid={error ? 'true' : undefined}
				/>
				{#if !error}<Field.Description id="yk-help">{m.yk_pin_help()}</Field.Description>{/if}
				<p id="yk-error" role="alert" class="flex items-start gap-2 font-semibold text-destructive empty:hidden">
					{#if error}<CircleAlertIcon class="mt-0.5 size-5 shrink-0" aria-hidden="true" />{error}{/if}
				</p>
			</Field.Field>
			<div class="flex justify-end gap-2">
				<Button type="button" variant="outline" disabled={busy} onclick={back.run}>{back.label}</Button>
				<Button type="submit" disabled={busy || pin === ''}>{action ?? m.admin_login_next()}</Button>
			</div>
		</form>
	{:else if phase === 'touch'}
		<div class="grid justify-items-center gap-4 py-2 text-center">
			<svg aria-hidden="true" width="300" height="120" viewBox="0 0 300 120" class="max-w-full">
				<rect x="10" y="44" width="56" height="32" rx="3" class="fill-muted stroke-muted-foreground" stroke-width="2" />
				<rect x="62" y="30" width="200" height="60" rx="14" class="fill-primary" />
				<circle cx="214" cy="60" r="34" fill="none" class="stroke-ring opacity-35 motion-safe:animate-ping" style="transform-origin: 214px 60px" stroke-width="3" />
				<circle cx="214" cy="60" r="26" fill="none" class="stroke-ring" stroke-width="4" />
				<circle cx="214" cy="60" r="17" fill="#c9a227" />
			</svg>
			<div role="status" class="grid gap-1">
				<p class="text-xl font-bold">{m.yk_touch_now()}</p>
				<p class="text-muted-foreground">{m.yk_touch_help()}</p>
			</div>
			<p class="text-sm text-muted-foreground">{m.yk_touch_note()}</p>
		</div>
	{:else if phase === 'absent'}
		<div class="grid justify-items-center gap-2 py-2 text-center" role="alert">
			<svg aria-hidden="true" width="300" height="110" viewBox="0 0 300 110" class="max-w-full">
				<rect x="4" y="30" width="60" height="50" rx="6" class="fill-muted stroke-muted-foreground" stroke-width="2" />
				<rect x="22" y="47" width="24" height="16" rx="2" class="fill-card stroke-muted-foreground" stroke-width="2" />
				<path d="M78 55h34" class="stroke-muted-foreground" stroke-width="2.5" stroke-dasharray="5 6" stroke-linecap="round" />
				<path d="M104 47l10 8-10 8" fill="none" class="stroke-muted-foreground" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" />
				<rect x="126" y="39" width="46" height="32" rx="3" class="fill-muted stroke-muted-foreground" stroke-width="2" />
				<rect x="168" y="25" width="126" height="60" rx="14" class="fill-primary" />
				<circle cx="250" cy="55" r="17" fill="#c9a227" />
			</svg>
			<p class="text-xl font-bold">{m.yk_absent()}</p>
			<p class="text-muted-foreground">{m.yk_absent_help()}</p>
		</div>
		<div class="flex justify-end gap-2">
			<Button type="button" variant="outline" onclick={back.run}>{back.label}</Button>
			<Button type="button" onclick={again}>{m.yk_plugged()}</Button>
		</div>
	{:else}
		<div role="alert" class={['flex items-start gap-3 rounded-lg p-4', phase === 'timeout' ? 'bg-warning/10 text-warning' : 'bg-destructive/10 text-destructive']}>
			{#if phase === 'timeout'}<ClockIcon class="size-6 shrink-0" aria-hidden="true" />{:else}<CircleAlertIcon class="size-6 shrink-0" aria-hidden="true" />{/if}
			<div class="grid gap-1">
				<p class="text-lg font-bold">{phase === 'timeout' ? m.yk_timeout() : m.yk_blocked()}</p>
				{#if phase === 'timeout'}<p>{m.yk_timeout_help()}</p>{/if}
			</div>
		</div>
		<div class="flex justify-end gap-2">
			<Button type="button" variant="outline" onclick={back.run}>{back.label}</Button>
			{#if phase === 'timeout'}<Button type="button" onclick={again}>{m.yk_retry()}</Button>{/if}
		</div>
	{/if}
</div>
