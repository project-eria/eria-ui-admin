<script lang="ts">
	// Sign-in (design screen 3 of lot 21): pick your profile on a tile, type
	// your PIN in masked boxes; on touch terminals a keypad fills them. Always
	// sent with « Valider », never on the last digit.
	// When the terminal's start page has a theme with a `login` stylesheet, the
	// app writes its own plain markup (`.eria-login`, THEMES.md « Sign-in ») in
	// two steps, profile then code, and the theme dresses it with CSS only: no
	// theme code ever runs where the PIN is typed.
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
	import { app, aspectOf, isTouch, startPage, themeOf } from './state.svelte.ts';
	import { themeBase } from './theme.ts';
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

	// The theme's dress, if any (else the Base page below).
	const theme = $derived.by(() => {
		const start = startPage();
		const manifest = start ? themeOf(start) : undefined;
		if (!start || !manifest?.login) return null;
		const aspect = manifest.aspects?.find((a) => a.id === aspectOf(start)) ?? manifest.aspects?.[0];
		return { css: `${themeBase()}${manifest.id}/${manifest.login}`, aspect: aspect?.id ?? '' };
	});
	// A dressed page draws the whole window, as a theme page.
	$effect(() => {
		if (!theme) return;
		app.fullscreen = true;
		return () => (app.fullscreen = false);
	});
	let step = $state<'profile' | 'pin'>('profile');
	// The keypad's digits change place at each display (and after a wrong code).
	let order = $state(shuffled());
	function shuffled() {
		const d = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
		for (let i = d.length - 1; i > 0; i--) {
			const j = Math.floor(Math.random() * (i + 1));
			[d[i], d[j]] = [d[j], d[i]];
		}
		return d;
	}
	const chosen = $derived(profiles.findIndex((p) => String(p.id) === selected));

	async function choose(id: string) {
		selected = id;
		pin = '';
		error = '';
		order = shuffled();
		step = 'pin';
		await tick();
		pinInput?.focus();
	}
	async function back() {
		step = 'profile';
		error = '';
		await tick();
		document.getElementById(`profile-${selected}`)?.focus();
	}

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
			if (profiles.length === 1) {
				selected = String(profiles[0].id);
				step = 'pin';
			}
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
			order = shuffled();
			await tick();
			pinInput?.focus();
		} finally {
			busy = false;
		}
	}
</script>

<svelte:head>
	{#if theme}<link rel="stylesheet" href={theme.css} />{/if}
</svelte:head>

{#if theme}
	<!-- Markup of the app, dressed by the theme's CSS (THEMES.md « Sign-in »): stable classes,
	     `data-step`, `--i` (a profile's place) and `--k` (a key's place). -->
	<div class="eria-login" data-step={bio ? 'bio' : step} data-aspect={theme.aspect} style="--count:{profiles.length}">
		{#if bio}
			<span class="eria-login-logo" aria-hidden="true"></span>
			<h1 class="eria-login-title">{m.login_heading()}</h1>
			<button class="eria-login-bio" disabled={busy} onclick={loginBio}>
				<ScanFaceIcon aria-hidden="true" /><span>{m.login_bio_button()}</span>
			</button>
			<p class="eria-login-help">{m.login_bio_text()}</p>
			<p class="eria-login-error" role="alert">{error}</p>
		{:else if bio === false && !waiting && step === 'profile'}
			<span class="eria-login-logo" aria-hidden="true"></span>
			<h1 class="eria-login-title">{m.login_heading()}</h1>
			<ul class="eria-login-profiles">
				{#each profiles as profile, i (profile.id)}
					<li style="--i:{i}">
						<button id="profile-{profile.id}" class="eria-login-profile" onclick={() => choose(String(profile.id))}>
							<span class="eria-login-initials" aria-hidden="true">{initials(profile.name)}</span>
							<span class="eria-login-name">{profile.name}</span>
						</button>
					</li>
				{/each}
			</ul>
			<p class="eria-login-error" role="alert">{error}</p>
		{:else if bio === false && !waiting}
			<form class="eria-login-pin" onsubmit={submit} novalidate>
				<span class="eria-login-chosen" style="--i:{chosen}" aria-hidden="true">{initials(profiles[chosen]?.name ?? '')}</span>
				<h1 class="eria-login-title">{profiles[chosen]?.name}</h1>
				<label class="eria-login-label" for="pin">{m.login_pin()}</label>
				<span class="eria-login-code">
					<!-- The real field: a password field (never spoken), its value never in an attribute. -->
					<input
						id="pin"
						class="eria-login-input"
						type="password"
						inputmode="numeric"
						autocomplete="current-password"
						maxlength="4"
						bind:value={pin}
						bind:this={pinInput}
						oninput={() => (pin = pin.replace(/\D/g, '').slice(0, 4))}
						aria-describedby="pin-help pin-error"
						aria-invalid={error ? true : undefined}
					/>
					<span class="eria-login-dots" aria-hidden="true">
						{#each [0, 1, 2, 3] as i (i)}<span class="eria-login-dot" data-on={i < pin.length || undefined}></span>{/each}
					</span>
				</span>
				<p class="eria-login-help" id="pin-help">{m.login_pin_help()}</p>
				<p class="eria-login-error" id="pin-error" role="alert">{error}</p>
				<p class="sr-only" role="status">{pin ? m.pin_count({ count: pin.length }) : ''}</p>
				<div class="eria-login-keypad" role="group" aria-label={m.pin_keypad()}>
					{#each order as d, k (d)}
						<button type="button" class="eria-login-key" style="--k:{k}" onclick={() => press(d)}>{d}</button>
					{/each}
					<button type="button" class="eria-login-key" data-key="erase" style="--k:10" onclick={() => (pin = pin.slice(0, -1))}>{m.pin_erase()}</button>
					<button type="submit" class="eria-login-key" data-key="submit" style="--k:11" disabled={busy}>{m.pin_submit()}</button>
				</div>
				{#if profiles.length > 1}
					<button type="button" class="eria-login-back" onclick={back}>{m.login_change_profile()}</button>
				{/if}
			</form>
		{/if}
	</div>
{:else if bio}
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
