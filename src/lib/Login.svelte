<script lang="ts">
	// Sign-in (design screen 3 of lot 21): pick your profile on a tile, type
	// your PIN in masked boxes; on touch terminals a keypad fills them. Always
	// sent with « Valider », never on the last digit.
	import { onMount, tick } from 'svelte';
	import { goto } from '$app/navigation';
	import * as Avatar from '#lib/components/ui/avatar/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as RadioGroup from '#lib/components/ui/radio-group/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import ScanFaceIcon from '@lucide/svelte/icons/scan-face';
	import PinField from './PinField.svelte';
	import { client, OpError, type Profile } from './client/eria.ts';
	import { isTouch } from './state.svelte.ts';
	import { initials } from './time.ts';
	import { m } from './paraglide/messages.js';

	let profiles = $state<Profile[]>([]);
	let selected = $state('');
	let pin = $state('');
	let error = $state('');
	let busy = $state(false);
	let pinInput = $state<HTMLInputElement | null>(null);
	// A phone signs its owner in with Face ID or Touch ID, never a PIN (AUTH-DESIGN §2.5).
	let bio = $state<boolean | null>(null);
	// Face ID changed: a new key waits for the admin (BioNotice says so); no PIN either.
	let waiting = $state(false);

	async function loginBio() {
		busy = true;
		error = '';
		try {
			await client.loginBio();
			await goto('/');
		} catch (err) {
			const text = err instanceof Error ? err.message : String(err);
			error = text.includes('no bio key') ? m.login_bio_changed() : m.login_bio_failed();
		} finally {
			busy = false;
		}
	}
	const keypad = $derived(isTouch());

	onMount(async () => {
		const state = (await client.bioState().catch(() => null))?.state;
		bio = state === 'active';
		waiting = state === 'pending' || state === 'refused';
		if (bio || waiting) return;
		try {
			profiles = await client.signInProfiles();
			if (profiles.length === 1) selected = String(profiles[0].id);
		} catch (e) {
			error = m.load_error({ detail: e instanceof Error ? e.message : String(e) });
		}
	});

	const press = (digit: string) => pin.length < 4 && (pin += digit);

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		if (!selected) {
			error = m.login_choose_profile();
			return;
		}
		busy = true;
		error = '';
		try {
			await client.login(Number(selected), pin);
			await goto('/');
		} catch (err) {
			const refused = err instanceof OpError && err.type === 'refused';
			error =
				refused && err.retryAfter > 0
					? m.login_locked({ minutes: Math.max(1, Math.ceil(err.retryAfter / 60)) })
					: refused
						? m.login_wrong_pin()
						: m.load_error({ detail: String(err) });
			pin = '';
			await tick();
			pinInput?.focus();
		} finally {
			busy = false;
		}
	}
</script>

{#if bio}
	<div class="grid place-items-center py-6">
		<Card.Root class="w-full max-w-md">
			<Card.Header><Card.Title><h1 class="text-xl font-bold">{m.login_heading()}</h1></Card.Title></Card.Header>
			<Card.Content class="grid justify-items-center gap-4 text-center">
				<ScanFaceIcon class="size-16 text-muted-foreground" aria-hidden="true" />
				<p class="text-lg">{m.login_bio_text()}</p>
				<p class="font-semibold text-destructive empty:hidden" role="alert">{error}</p>
			</Card.Content>
			<Card.Footer><Button class="w-full" size="lg" disabled={busy} onclick={loginBio}><ScanFaceIcon />{m.login_bio_button()}</Button></Card.Footer>
		</Card.Root>
	</div>
{:else if bio === false && !waiting}
	<div class="grid place-items-center py-6">
		<Card.Root class="w-full max-w-md">
			<form onsubmit={submit} novalidate class="grid gap-6">
				<Card.Header><Card.Title><h1 class="text-xl font-bold">{m.login_heading()}</h1></Card.Title></Card.Header>
				<Card.Content class="grid gap-5">
					<Field.Set>
						<Field.Legend variant="label">{m.login_profile()}</Field.Legend>
						<RadioGroup.Root bind:value={selected} class="grid grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] gap-2">
							{#each profiles as profile (profile.id)}
								<Label
									for="profile-{profile.id}"
									class="relative grid justify-items-center gap-1.5 rounded-lg border border-input p-3 text-center has-data-checked:border-primary has-data-checked:ring-1 has-data-checked:ring-primary"
								>
									<RadioGroup.Item value={String(profile.id)} id="profile-{profile.id}" class="absolute top-2 left-2" />
									<Avatar.Root class="size-11"><Avatar.Fallback class="text-base" aria-hidden="true">{initials(profile.name)}</Avatar.Fallback></Avatar.Root>
									<span class="font-semibold break-words">{profile.name}</span>
								</Label>
							{/each}
						</RadioGroup.Root>
					</Field.Set>

					<Field.Field data-invalid={error ? true : undefined}>
						<Field.Label for="pin">{m.login_pin()}</Field.Label>
						<PinField id="pin" bind:value={pin} bind:ref={pinInput} describedby="pin-help pin-error" invalid={!!error} />
						<Field.Description id="pin-help">{m.login_pin_help()}</Field.Description>
						<!-- Always in the DOM so the message is announced when it appears. -->
						<p class="font-semibold text-destructive empty:hidden" id="pin-error" role="alert">{error}</p>
					</Field.Field>

					{#if keypad}
						<p class="sr-only" role="status">{pin ? m.pin_count({ count: pin.length }) : ''}</p>
						<div class="grid grid-cols-3 gap-2" role="group" aria-label={m.pin_keypad()}>
							{#each ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as d (d)}
								<Button type="button" variant="outline" size="lg" class="text-lg" onclick={() => press(d)}>{d}</Button>
							{/each}
							<Button type="button" variant="ghost" size="lg" onclick={() => (pin = pin.slice(0, -1))}>{m.pin_erase()}</Button>
							<Button type="button" variant="outline" size="lg" class="text-lg" onclick={() => press('0')}>0</Button>
							<Button type="submit" size="lg" disabled={busy}>{m.pin_submit()}</Button>
						</div>
					{/if}
				</Card.Content>
				{#if !keypad}
					<Card.Footer><Button type="submit" class="w-full" disabled={busy}>{m.pin_submit()}</Button></Card.Footer>
				{/if}
			</form>
		</Card.Root>
	</div>
{/if}
