<script lang="ts">
	// Settings: what is set once and belongs to no object, person, terminal or
	// module. One line per setting says its value now and opens it. « La
	// maison » is the coordinator's (admin session only); « Ce poste » is kept
	// on this computer and shows without a session, to choose a house and sign in.
	import { Button } from '#lib/components/ui/button/index.js';
	import DisplayOptions from '#lib/DisplayOptions.svelte';
	import PageHeader from '#lib/PageHeader.svelte';
	import { client } from '#lib/client/eria.ts';
	import { app, signOut } from '#lib/state.svelte.ts';
	import { display } from '#lib/display.svelte.ts';
	import { build } from '#lib/build.ts';
	import { ago } from '#lib/time.ts';
	import { coordinator, follow } from './coordinator/coordinator.svelte.ts';
	import { goto } from '$app/navigation';
	import { m } from '#lib/paraglide/messages.js';

	// A line: its value now, what waits (in the warning color), and its button:
	// a link, or an action of this page.
	type Line = { name: string; now: string; alert?: string; go: string; href?: string; run?: () => void };

	let displayOpen = $state(false);
	let lastBackup = $state(0);
	// The app's releases, newest first: the one offered is the highest published.
	let releases = $state<{ version: string; published?: boolean }[] | null>(null);
	const offered = $derived(releases?.find((v) => v.published)?.version);
	const newest = $derived(releases?.[0]?.version);
	// Once the session is known (it comes after the page on a reload).
	$effect(() => {
		if (!app.admin) return;
		client
			.coordinatorRead('activation')
			.then((h) => (lastBackup = (h as { lastBackup?: number } | null)?.lastBackup ?? 0))
			.catch(() => {});
		client
			.coordinatorAction('readAppReleases')
			.then((out) => (releases = (out as { versions: typeof releases }).versions ?? []))
			.catch(() => {});
		return follow();
	});

	const nodes = $derived(Object.entries(coordinator.nodes));
	const idle = $derived(nodes.filter(([, n]) => !n.activation).map(([name]) => name));
	const devices = $derived(Object.values(coordinator.devices));
	const waiting = $derived(devices.filter((d) => d.status === 'configured' || d.pending).length);
	const page = (tab: string) => `/settings/coordinator?tab=${tab}`;

	const house = $derived<Line[]>([
		{
			name: m.coordinator_address(),
			now: coordinator.url ? (coordinator.typed ? coordinator.url : m.settings_address_found({ url: coordinator.url })) : m.settings_address_search(),
			alert: coordinator.error ? m.settings_unreachable() : undefined,
			go: m.terminal_edit(),
			href: page('access')
		},
		{
			name: m.activation_title(),
			now: m.settings_activation_now({ count: nodes.length - idle.length, total: nodes.length }),
			alert: idle.length ? m.settings_activation_idle({ names: idle.join(', ') }) : undefined,
			go: m.settings_open(),
			href: page('activation')
		},
		{
			name: m.coordinator_devices(),
			now: m.settings_devices_now({ count: devices.length }),
			alert: waiting ? m.settings_devices_waiting({ count: waiting }) : undefined,
			go: m.settings_open(),
			href: page('devices')
		},
		{
			name: m.settings_releases(),
			now: releases === null ? m.settings_releases_now() : offered ? m.settings_releases_offered({ version: offered }) : m.settings_releases_none(),
			alert: newest && newest !== offered ? m.settings_releases_newer({ version: newest }) : undefined,
			go: m.settings_open(),
			href: page('app')
		},
		{ name: m.settings_backup(), now: lastBackup ? m.settings_backup_now({ when: ago(lastBackup) }) : m.settings_backup_none(), go: m.settings_open(), href: page('activation') }
	]);

	const word = (key: string) => (m as unknown as Record<string, () => string>)[key]?.() ?? '';
	const here = $derived<Line[]>([
		{ name: m.nav_coordinators(), now: app.saved.map((s) => (s.current ? m.settings_network_used({ name: s.name }) : s.name)).join(' · ') || m.settings_networks_none(), go: m.settings_manage(), href: '/settings/networks' },
		{
			name: m.display_options(),
			now: [word(`display_scheme_${display.scheme}`), `${m.display_text()} : ${word(`display_text_${display.text}`).toLowerCase()}`, `${m.display_motion()} : ${word(`display_motion_${display.motion}`).toLowerCase()}`].join(' · '),
			go: m.terminal_edit(),
			run: () => (displayOpen = true)
		},
		app.admin
			? { name: m.settings_session(), now: m.settings_session_open(), go: m.admin_sign_out(), run: () => void signOut().then(() => goto('/')) }
			: { name: m.settings_session(), now: m.settings_session_closed(), go: m.sign_in(), href: '/login' }
	]);
</script>

<PageHeader title={m.nav_settings()} intro={m.settings_intro()} />

{#snippet block(id: string, title: string, intro: string, lines: Line[])}
	<section aria-labelledby={id} class="grid gap-2">
		<div class="flex flex-wrap items-baseline gap-x-3">
			<h2 {id} class="text-lg font-bold">{title}</h2>
			<p class="text-muted-foreground">{intro}</p>
		</div>
		<ul class="divide-y rounded-xl border bg-card">
			{#each lines as l (l.name)}
				<li class="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3">
					<div class="min-w-56 flex-1">
						<p class="font-semibold">{l.name}</p>
						<p class="break-words text-muted-foreground">
							{l.now}{#if l.alert}{' · '}<span class="font-semibold text-warning">{l.alert}</span>{/if}
						</p>
					</div>
					<Button variant="outline" size="sm" href={l.href} onclick={l.run}>{l.go}<span class="sr-only"> : {l.name}</span></Button>
				</li>
			{/each}
			{#if id === 's-here'}
				<li class="px-4 py-3">
					<p class="font-semibold">{m.settings_terminal()}</p>
					<p class="text-muted-foreground">
						{[app.terminal?.name, m.app_build({ version: build.version, commit: build.commit }) + (build.dev ? ' · dev' : '')].filter(Boolean).join(' · ')}
					</p>
				</li>
			{/if}
		</ul>
	</section>
{/snippet}

<div class="grid gap-6">
	{#if app.admin}{@render block('s-house', m.settings_house(), m.settings_house_intro(), house)}{/if}
	{@render block('s-here', m.nav_group_computer(), m.settings_here_intro(), here)}
	{#if app.admin}
		<section aria-labelledby="s-danger" class="flex flex-wrap items-center gap-4 rounded-xl border border-destructive bg-card px-5 py-4">
			<div class="grid flex-[1_1_22rem] gap-1">
				<h2 id="s-danger" class="text-lg font-bold">{m.settings_danger()}</h2>
				<p class="text-muted-foreground">{m.settings_danger_text()}</p>
			</div>
			<Button variant="outline" class="border-destructive text-destructive" href="/terminals#revoke">{m.revoke_all_heading()}…</Button>
			<Button variant="outline" class="border-destructive text-destructive" href={page('activation')}>{m.settings_restore()}</Button>
		</section>
	{/if}
</div>

<DisplayOptions bind:open={displayOpen} />
