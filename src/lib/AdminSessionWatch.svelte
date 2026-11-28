<script lang="ts">
	// eria-ui-admin: the admin session's limits said before they bite
	// (AUTH-DESIGN §3.5: 5 min without a gesture, 2 h at most; 8 h / 24 h in dev). A warning
	// after 3 min without a gesture offers to stay signed in; 10 min before
	// the 2 h, a notice gives the closing time; once closed, why, and a way
	// to open it again.
	import { untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { app } from '#lib/state.svelte.ts';
	import { client } from '#lib/client/eria.ts';
	import { m } from '#lib/paraglide/messages.js';

	// Dev build: eria-dummy's auth runs in dev mode (ERIA_AUTH_DEV_ADMIN), 8 h idle / 24 h.
	const DEV = import.meta.env.DEV;
	const IDLE = (DEV ? 8 * 60 : 5) * 60_000;
	const WARN_IDLE = IDLE - 2 * 60_000; // the gesture reaches auth within a minute
	const MAX = (DEV ? 24 : 2) * 3600_000;
	const MAX_NOTICE = 10 * 60_000;

	let now = $state(Date.now());
	let openedAt = $state<number | null>(null);
	let error = $state('');

	$effect(() => {
		const t = setInterval(() => (now = Date.now()), 5_000);
		return () => clearInterval(t);
	});
	// A gesture hides the warning at once, not at the next tick; shown, the
	// gesture (a key too, not only the button) is told to auth right away:
	// near the 5 min, the next renewal could come too late.
	$effect(() => {
		void app.lastGesture;
		const shown = untrack(() => warnIdle);
		now = Date.now();
		if (shown) client.adminKeepAlive().catch(() => (error = m.admin_keep_failed()));
	});
	// When the session opens (or is found open at start), its opening time.
	$effect(() => {
		if (!app.admin) {
			openedAt = null;
			return;
		}
		client
			.adminOpened()
			.then((s) => (openedAt = s == null ? null : Date.now() - s * 1000))
			.catch(() => {});
	});

	const idleLeft = $derived(Math.max(0, Math.ceil((app.lastGesture + IDLE - now) / 60_000)));
	const warnIdle = $derived(app.admin && now - app.lastGesture >= WARN_IDLE);
	const closesAt = $derived(openedAt == null ? null : openedAt + MAX);
	const maxSoon = $derived(app.admin && closesAt != null && now >= closesAt - MAX_NOTICE);
	const time = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

	async function stay() {
		app.lastGesture = Date.now();
		try {
			await client.adminKeepAlive();
			error = '';
		} catch {
			error = m.admin_keep_failed();
		}
	}
	function reopen() {
		app.adminEnded = '';
		void goto('/login');
	}
</script>

{#if maxSoon && closesAt != null}
	<p role="status" class="rounded-lg bg-warning/10 px-4 py-3 text-warning">{m.admin_max_soon({ time: time(closesAt) })}</p>
{/if}

<Dialog.Root open={warnIdle} onOpenChange={(o) => !o && stay()}>
	<Dialog.Content class="sm:max-w-md">
		<Dialog.Header>
			<Dialog.Title>{m.admin_idle_heading()}</Dialog.Title>
			<Dialog.Description>{m.admin_idle_text({ n: idleLeft })}</Dialog.Description>
		</Dialog.Header>
		<div role="alert">{#if error}<p class="font-semibold text-destructive">{error}</p>{/if}</div>
		<Dialog.Footer>
			<Button onclick={stay}>{m.admin_stay()}</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>

<Dialog.Root open={app.adminEnded !== ''} onOpenChange={(o) => !o && (app.adminEnded = '')}>
	<Dialog.Content class="sm:max-w-md">
		<Dialog.Header>
			<Dialog.Title>{m.admin_ended_heading()}</Dialog.Title>
			<Dialog.Description>{app.adminEnded === 'max' ? m.admin_ended_max() : m.admin_ended_idle()}</Dialog.Description>
		</Dialog.Header>
		<Dialog.Footer>
			<Button variant="outline" onclick={() => (app.adminEnded = '')}>{m.close_action()}</Button>
			<Button onclick={reopen}>{m.admin_reopen()}</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
