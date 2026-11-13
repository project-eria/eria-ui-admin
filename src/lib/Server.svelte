<script lang="ts">
	// First start (design screen 1 of lot 21, NETWORK-PLAN §3.6): choose
	// eria-ui-server, then give it a name and a color. Later servers are added
	// from the administration (« Serveurs »). eria-ui-admin chooses a coordinator
	// instead, found on any ERIA network; its server is found from it.
	import { onMount, tick } from 'svelte';
	import HexagonIcon from '@lucide/svelte/icons/hexagon';
	import * as Card from '#lib/components/ui/card/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import ServerPicker from './ServerPicker.svelte';
	import ServerIdentity from './ServerIdentity.svelte';
	import { app, cancelServerChange, chooseCoordinator, chooseServer, currentServer, findCoordinators, previous } from './state.svelte.ts';
	import { ADMIN } from './mode.ts';
	import { freeColor, proposedName } from './servers';
	import { m } from './paraglide/messages.js';

	let step = $state<1 | 2>(1);
	let selected = $state('');
	let typed = $state('');
	let manual = $state(false);
	let error = $state('');
	let name = $state('');
	let color = $state('blue');
	let nameError = $state('');
	let busy = $state(false);
	let picker = $state<ServerPicker>();
	let heading = $state<HTMLElement | null>(null);

	const list = $derived(ADMIN ? app.coordinators : app.servers);
	// Coordinators are searched now and then while the screen is open.
	onMount(() => {
		if (!ADMIN) return;
		void findCoordinators();
		const timer = setInterval(findCoordinators, 15_000);
		return () => clearInterval(timer);
	});

	async function next(e: SubmitEvent) {
		e.preventDefault();
		const url = picker!.url();
		if (!url) {
			error = ADMIN ? m.coordinator_choose() : m.server_choose();
			picker!.focusAddress();
			return;
		}
		error = '';
		const found = list.find((s) => s.url === url && !manual);
		const bare = url.replace(/\/+$/, '');
		const saved = app.saved.find((s) => (ADMIN ? s.coordinatorUrl === bare : s.url === bare));
		name = saved?.name ?? (found ? proposedName(found) : hostOf(url));
		color = saved?.color ?? freeColor(app.saved.map((s) => s.color));
		await show(2);
	}

	async function use(e: SubmitEvent) {
		e.preventDefault();
		if (!name.trim()) {
			nameError = m.server_name_required();
			return;
		}
		nameError = '';
		busy = true;
		try {
			const url = picker ? picker.url() : selected;
			await (ADMIN ? chooseCoordinator(url, name.trim(), color) : chooseServer(url, name.trim(), color));
		} catch (err) {
			error = m.server_refused({ detail: String(err) });
			await show(1);
			picker?.focusAddress();
		} finally {
			busy = false;
		}
	}

	/** A wizard step moves the focus to its heading (A11Y-DECISIONS). */
	async function show(s: 1 | 2) {
		step = s;
		await tick();
		heading?.focus();
	}

	function hostOf(url: string) {
		try {
			return new URL(url).hostname;
		} catch {
			return url;
		}
	}
</script>

<main id="content" class="grid min-h-svh place-items-center p-4">
	<Card.Root class="w-full max-w-md">
		<form onsubmit={step === 1 ? next : use} novalidate class="grid gap-6">
			<Card.Header>
				<div class="flex items-center gap-3">
					<span class="grid size-9 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground" aria-hidden="true"><HexagonIcon /></span>
					<div class="grid gap-1">
						<Card.Title>
							<h1 class="text-xl font-bold" tabindex="-1" bind:this={heading}>{step === 1 ? (ADMIN ? m.coordinator_heading() : m.server_heading()) : m.server_step_name()}</h1>
						</Card.Title>
						<p class="text-sm text-muted-foreground" aria-current="step">{m.server_step({ step })}</p>
					</div>
				</div>
			</Card.Header>
			<Card.Content class="grid gap-4">
				<!-- Kept while naming, so going back finds the choice as it was. -->
				<div class={['grid gap-4', step === 2 && 'hidden']}>
					<ServerPicker bind:this={picker} servers={list} bind:selected bind:typed bind:manual {error} id="first" kind={ADMIN ? 'coordinator' : 'server'} />
				</div>
				{#if step === 2}
					<ServerIdentity bind:name bind:color error={nameError} help={m.server_name_help()} id="first" />
				{/if}
			</Card.Content>
			<Card.Footer class="flex-wrap gap-2">
				{#if step === 1}
					<!-- Opened from "Change server": the way back to the one in use. -->
					{#if ADMIN ? currentServer() : previous.server}<Button type="button" variant="outline" class="flex-1" onclick={cancelServerChange}>{m.cancel()}</Button>{/if}
					<Button type="submit" class="flex-1">{m.wizard_next()}</Button>
				{:else}
					<Button type="button" variant="outline" class="flex-1" onclick={() => show(1)}>{m.wizard_back()}</Button>
					<Button type="submit" class="flex-1" disabled={busy}>{#if busy}<Spinner />{/if}{ADMIN ? m.coordinator_submit() : m.server_submit()}</Button>
				{/if}
			</Card.Footer>
		</form>
	</Card.Root>
</main>
