<script lang="ts">
	// Base frame (lot 21, design screen 1): a sidebar with the house's pages
	// and their management (eria-ui-app), or the administration (eria-ui-admin,
	// level 0 only), a header with the breadcrumb and the connection state,
	// persistent error alerts. A page in another theme draws the whole window,
	// with the app's own menu to come back.
	import '@fontsource-variable/atkinson-hyperlegible-next';
	import '../app.css';
	import '../widgets';
	import { onMount } from 'svelte';
	import { getVersion } from '@tauri-apps/api/app';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import HouseIcon from '@lucide/svelte/icons/house';
	import GlobeIcon from '@lucide/svelte/icons/globe';
	import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
	import LayoutGridIcon from '@lucide/svelte/icons/layout-grid';
	import FilesIcon from '@lucide/svelte/icons/files';
	import MonitorIcon from '@lucide/svelte/icons/monitor';
	import BoxesIcon from '@lucide/svelte/icons/boxes';
	import ScrollTextIcon from '@lucide/svelte/icons/scroll-text';
	import UsersIcon from '@lucide/svelte/icons/users';
	import ShieldCheckIcon from '@lucide/svelte/icons/shield-check';
	import CpuIcon from '@lucide/svelte/icons/cpu';
	import NetworkIcon from '@lucide/svelte/icons/network';
	import PackageIcon from '@lucide/svelte/icons/package';
	import ChevronsUpDownIcon from '@lucide/svelte/icons/chevrons-up-down';
	import LogInIcon from '@lucide/svelte/icons/log-in';
	import ServerIcon from '@lucide/svelte/icons/server';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import SettingsIcon from '@lucide/svelte/icons/settings';
	import * as Sidebar from '#lib/components/ui/sidebar/index.js';
	import * as Breadcrumb from '#lib/components/ui/breadcrumb/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import * as Avatar from '#lib/components/ui/avatar/index.js';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Separator } from '#lib/components/ui/separator/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import LockIcon from '@lucide/svelte/icons/lock';
	import Server from '#lib/Server.svelte';
	import BottomBar from '#lib/BottomBar.svelte';
	import DisplayOptions from '#lib/DisplayOptions.svelte';
	import Notices from '#lib/Notices.svelte';
	import { applyDisplay } from '#lib/display.svelte.ts';
	import EyeIcon from '@lucide/svelte/icons/eye';
	import {
		app,
		canEditProfile,
		canManagePages,
		canShowProfiles,
		changeServer,
		currentServer,
		locate,
		pagesOf,
		profileOf,
		PROFILE_FORMATS,
		shownProfile,
		showAspect,
		signOut,
		start,
		startPage,
		switchServer,
		terminalProfile,
		themeOf
	} from '#lib/state.svelte.ts';
	import { formatName } from '#lib/profiles.ts';
	import MonitorSmartphoneIcon from '@lucide/svelte/icons/monitor-smartphone';
	import Enroll from '#lib/Enroll.svelte';
	import { client } from '#lib/client/eria.ts';
	import { Input } from '#lib/components/ui/input/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { colorVar } from '#lib/servers.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { build } from '#lib/build.ts';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { initials, levelLabel } from '#lib/time.ts';
	import { ADMIN } from '#lib/mode.ts';
	import OrderDialog from '#lib/admin/OrderDialog.svelte';
	import Validations from '#lib/Validations.svelte';
	import BioNotice from '#lib/BioNotice.svelte';
	import UpdateNotice from '#lib/UpdateNotice.svelte';
	import { contextName, ignoreFor, resume, ruleName, situation } from '#lib/situation.svelte.ts';
	import NewPage from '#lib/NewPage.svelte';
	import PagesPlan from '#lib/PagesPlan.svelte';
	import AdminSessionWatch from '#lib/AdminSessionWatch.svelte';
	import type { WidgetErrorDetail } from '../widgets/base';

	let { children } = $props();

	const signedIn = $derived(ADMIN ? app.admin : app.me != null && (app.me.level ?? 9) < 9);
	// eria-ui-admin: the admin session; eria-ui-app: the parents, who manage the pages.
	const isAdmin = $derived(ADMIN ? app.admin : canManagePages());
	// Who may change the server: the admin; in eria-ui-app, a terminal not
	// enrolled yet (it reaches nothing) or a signed-in parent (level 1). A
	// screen in a hallway, with nobody or a child signed in, keeps its server.
	const canSwitch = $derived(ADMIN ? isAdmin : ['none', 'pending', 'expired'].includes(app.enrollment ?? '') || canManagePages());
	// This terminal is not enrolled with auth yet, or waits for the admin.
	const enrolling = $derived(!!app.server && (app.enrollment === 'none' || app.enrollment === 'pending' || app.enrollment === 'expired'));
	const server = $derived(currentServer());
	// The choice screen: no server chosen; eria-ui-admin: no coordinator, or another one asked.
	const choosing = $derived(ADMIN ? app.choosing || (app.server !== undefined && !server) : app.server === null);
	const title = ADMIN ? m.admin_title : m.app_title;
	// Level 0 screens: the pages' management here, the rest in eria-ui-admin.
	const adminLinks = [
		{ href: '/terminals', label: m.nav_terminals, icon: MonitorIcon },
		{ href: '/apps', label: m.nav_apps, icon: BoxesIcon },
		{ href: '/profiles', label: m.nav_profiles, icon: UsersIcon },
		{ href: '/rights', label: m.nav_rights, icon: ShieldCheckIcon },
		{ href: '/things', label: m.nav_things, icon: CpuIcon },
		{ href: '/journal', label: m.nav_journal, icon: ScrollTextIcon },
		{ href: '/coordinator', label: m.nav_coordinator, icon: NetworkIcon },
		{ href: '/catalog', label: m.nav_catalog, icon: PackageIcon },
		{ href: '/servers', label: m.nav_coordinators, icon: ServerIcon }
	];
	const admin = $derived(
		ADMIN ? (isAdmin ? adminLinks : adminLinks.filter((l) => coordinatorLinks.includes(l.href))) : []
	);
	// The pages of the profile shown (every page with an older server), its start page first.
	const profile = $derived(shownProfile());
	const pages = $derived.by(() => {
		if (ADMIN) return [];
		const home = startPage()?.id;
		const list = profile ? pagesOf(profile.id) : app.pages;
		return [...list]
			.sort((a, b) => Number(b.id === home) - Number(a.id === home))
			.map((p) => ({ href: `/page/${p.id}`, label: () => p.title, icon: p.id === home ? HouseIcon : LayoutGridIcon }));
	});
	/** The page shown may be edited here: by a parent, or this terminal's owner (its profile). */
	const canEditShown = $derived.by(() => {
		const shown = app.pages.find((p) => p.id === page.params.id);
		return !!shown && canEditProfile(profileOf(shown));
	});
	/** A parent shows another profile than this terminal's (to make or change it). */
	const otherProfile = $derived(!!profile && profile.id !== terminalProfile()?.id);
	function showProfile(id: string) {
		app.shownProfile = id === terminalProfile()?.id ? '' : id;
		void goto('/');
	}
	/** The other app's screens, not reachable from this one. */
	const elsewhere = ADMIN ? [{ href: '/page' }] : adminLinks;
	// eria-ui-admin shows nothing but the sign-in without the admin session,
	// except the list of coordinators, to choose one: the coordinator's own screens ask
	// it with the admin token (§3.5).
	const coordinatorLinks = ['/servers'];
	const onCoordinator = $derived(coordinatorLinks.some((h) => path === h || path.startsWith(`${h}/`)));
	const gated = $derived(ADMIN && !isAdmin && !onCoordinator);

	// The breadcrumb, and a unique window title per screen (WCAG 2.4.2).
	const path = $derived(page.url.pathname);
	const inAdmin = $derived(admin.some((l) => path === l.href || path.startsWith(`${l.href}/`)));
	const current = $derived(
		[...pages, ...admin, { href: '/login', label: m.sign_in }].find((l) => path === l.href || path.startsWith(`${l.href}/`))
	);
	// A screen under another one: a third crumb, its parent a link.
	const subpages = [
		{ href: '/terminals/profiles', label: m.nav_terminal_profiles },
		{ href: '/rights/models', label: m.models_heading },
		{ href: '/rights/simulator', label: m.rights_sim },
		{ href: '/profiles/levels', label: m.levels_heading }
	];
	const sub = $derived(subpages.find((l) => path === l.href || path.startsWith(`${l.href}/`)));

	// The look follows the page shown; the rest of the app is Ardoise, automatic.
	$effect(() => {
		const id = path.match(/^\/page\/([^/]+)/)?.[1];
		// The sign-in page wears the aspect of the terminal's start page (its theme may dress it).
		showAspect(id ? app.pages.find((p) => p.id === id) : path === '/login' && !ADMIN ? startPage() : undefined);
	});
	$effect(() => {
		if (elsewhere.some((l) => path === l.href || path.startsWith(`${l.href}/`))) void goto('/', { replace: true });
	});

	// The sidebar state is remembered on this terminal (shadcn's cookie).
	const sidebarOpen = typeof document !== 'undefined' ? !document.cookie.includes('sidebar_state=false') : true;


	// Failed commands reported by widgets, shown until dismissed.
	let errors = $state<{ id: number; label: string; detail: string }[]>([]);
	let nextId = 0;

	onMount(() => {
		document.documentElement.lang = getLocale();
		// Dev in a plain browser (a11y checks): a pretend Rust side and house.
		if (import.meta.env.DEV && !('__TAURI_INTERNALS__' in window)) void import('#lib/client/mock.ts').then((mock) => (mock.mockRust(), start()));
		else start();
		const onError = (e: Event) => {
			const { label, message, type } = (e as CustomEvent<WidgetErrorDetail>).detail;
			// A refusal: the Thing decided on this profile (AUTH-DESIGN §2.9).
			errors.push({ id: nextId++, label, detail: type === 'refused' ? m.access_denied() : message });
		};
		document.addEventListener('eria-error', onError);
		return () => document.removeEventListener('eria-error', onError);
	});

	// Display options of this terminal: open from the app menu (theme pages) or the sidebar.
	let displayOpen = $state(false);
	onMount(() => applyDisplay());

	// The App menu shows the UI's version, and (app only) looks for a newer one on demand.
	let uiVersion = $state('');
	type UpdateCheck = { state: 'idle' | 'checking' | 'none' | 'ready' | 'failed'; version?: string; detail?: string };
	let update = $state<UpdateCheck>({ state: 'idle' });
	onMount(() => {
		getVersion().then((v) => (uiVersion = v), () => {}); // none in the browser (pretend house)
		if (!ADMIN) client.updateReady().then((v) => v && (update = { state: 'ready', version: v }), () => {});
	});
	/** The menu stays open: its item says what happened, and installs once a version is ready. */
	async function checkUpdate(e: Event) {
		e.preventDefault();
		if (update.state === 'checking') return;
		if (update.state === 'ready') {
			return void client.installUpdate().catch((err: unknown) => (update = { state: 'failed', detail: err instanceof Error ? err.message : String(err) }));
		}
		update = { state: 'checking' };
		try {
			const v = await client.checkUpdate();
			update = v ? { state: 'ready', version: v } : { state: 'none' };
		} catch (err) {
			update = { state: 'failed', detail: err instanceof Error ? err.message : String(err) };
		}
	}
	// The home page's content chosen by the context (CONTEXT-PAGES-DESIGN §3): its rule and the active contexts.
	const shownRule = $derived(ruleName(situation.shown));
	// The sleep screen of a rule (not while editing a page or signing in).
	const sleeping = $derived(!ADMIN && !!situation.shown?.sleep && !page.url.searchParams.has('edit') && path !== '/login');
	let clock = $state(new Date());
	$effect(() => {
		if (!sleeping) return;
		clock = new Date();
		const tick = setInterval(() => (clock = new Date()), 30_000);
		return () => clearInterval(tick);
	});
	const activesText = $derived(
		situation.actives === null
			? m.situation_unknown()
			: situation.actives.length
				? m.situation_actives({ list: situation.actives.map(contextName).join(', ') })
				: m.situation_none()
	);
	const ignoringUntil = $derived(
		situation.ignoreUntil > Date.now() ? new Date(situation.ignoreUntil).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''
	);
	const updateText = $derived(
		update.state === 'checking'
			? m.update_checking()
			: update.state === 'none'
				? m.update_none({ version: uiVersion })
				: update.state === 'ready'
					? m.update_install_version({ version: update.version ?? '' })
					: update.state === 'failed'
						? m.update_check_failed({ detail: update.detail ?? '' })
						: m.update_check()
	);

	// eria-ui-admin: the server of the coordinator in use, typed when not found.
	let typedServer = $state('');
	let typedError = $state('');
	async function useTypedServer(e: SubmitEvent) {
		e.preventDefault();
		try {
			await client.setServerUrl(typedServer.trim());
			typedError = '';
			await locate();
			app.server = currentServer()?.url || null;
		} catch (err) {
			typedError = err instanceof Error ? err.message : String(err);
		}
	}

	async function leave() {
		await signOut();
		await goto('/');
	}
</script>

<svelte:head>
	<title>
		{choosing ? `${ADMIN ? m.coordinator_heading() : m.server_heading()} – ${title()}` : current ? `${sub ? `${sub.label()} – ` : ''}${current.label()} – ${title()}` : title()}
	</title>
</svelte:head>

{#snippet userMenu()}
	{#if ADMIN && app.admin}
		<DropdownMenu.Root>
			<DropdownMenu.Trigger>
				{#snippet child({ props })}
					<Sidebar.MenuButton {...props} size="lg">
						<LockIcon />
						<span class="truncate font-semibold">{m.admin_session_heading()}</span>
						<ChevronsUpDownIcon class="ml-auto" />
					</Sidebar.MenuButton>
				{/snippet}
			</DropdownMenu.Trigger>
			<DropdownMenu.Content side="top" align="start" class="min-w-56">
				<DropdownMenu.Item onSelect={leave}>{m.admin_sign_out()}</DropdownMenu.Item>
			</DropdownMenu.Content>
		</DropdownMenu.Root>
	{:else if app.me && !ADMIN}
		<DropdownMenu.Root>
			<DropdownMenu.Trigger>
				{#snippet child({ props })}
					<Sidebar.MenuButton {...props} size="lg">
						<Avatar.Root class="size-8 rounded-full">
							<Avatar.Fallback>{initials(app.me!.name)}</Avatar.Fallback>
						</Avatar.Root>
						<span class="grid flex-1 text-left leading-tight">
							<span class="truncate font-semibold">{app.me!.name}</span>
							<span class="truncate text-xs text-muted-foreground">{levelLabel(app.me!.level ?? 9)}</span>
						</span>
						<ChevronsUpDownIcon class="ml-auto" />
					</Sidebar.MenuButton>
				{/snippet}
			</DropdownMenu.Trigger>
			<DropdownMenu.Content side="top" align="start" class="min-w-56">
				<DropdownMenu.Label>{app.me.name} · {levelLabel(app.me.level ?? 9)}</DropdownMenu.Label>
				<DropdownMenu.Separator />
				<DropdownMenu.Group>
					<DropdownMenu.Item onSelect={leave}>{m.sign_out()}</DropdownMenu.Item>
				</DropdownMenu.Group>
			</DropdownMenu.Content>
		</DropdownMenu.Root>
	{:else}
		<Sidebar.MenuButton isActive={path === '/login'}>
			{#snippet child({ props })}
				<a href="/login" {...props}><LogInIcon /><span>{m.sign_in()}</span></a>
			{/snippet}
		</Sidebar.MenuButton>
	{/if}
{/snippet}

{#snippet brand()}
	<img src={ADMIN ? "/admin-icon.svg" : "/app-icon.svg"} alt="" class="size-8 shrink-0 rounded-lg" />
	<span class="grid flex-1 text-left leading-tight">
		<span class="truncate font-semibold">{title()}</span>
		<span class="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
			{#if server}
				<span class="size-2.5 shrink-0 rounded-full" style="background: {colorVar(server.color)}" aria-hidden="true"></span>
				<span class="truncate">{server.name}</span>
			{:else}
				<span class="truncate">{app.terminal?.name || app.server}</span>
			{/if}
		</span>
	</span>
{/snippet}

{#snippet links(items: { href: string; label: () => string; icon: typeof HouseIcon }[])}
	<Sidebar.Menu>
		{#each items as link (link.href)}
			{@const active = path === link.href || path.startsWith(`${link.href}/`)}
			<Sidebar.MenuItem>
				<Sidebar.MenuButton isActive={active} tooltipContent={link.label()}>
					{#snippet child({ props })}
						<a href={link.href} aria-current={path === link.href ? 'page' : undefined} {...props}><link.icon /><span>{link.label()}</span></a>
					{/snippet}
				</Sidebar.MenuButton>
				{@const subs = subpages.filter((sp) => sp.href.startsWith(`${link.href}/`))}
				{#if subs.length}
					<Sidebar.MenuSub>
						{#each subs as sp (sp.href)}
							{@const here = path === sp.href || path.startsWith(`${sp.href}/`)}
							<Sidebar.MenuSubItem>
								<Sidebar.MenuSubButton href={sp.href} isActive={here} aria-current={here ? 'page' : undefined}>
									<span>{sp.label()}</span>
								</Sidebar.MenuSubButton>
							</Sidebar.MenuSubItem>
						{/each}
					</Sidebar.MenuSub>
				{/if}
			</Sidebar.MenuItem>
		{/each}
	</Sidebar.Menu>
{/snippet}

{#snippet connecting()}
	<Card.Root class="w-full max-w-md">
		<Card.Header>
			<Card.Title>{ADMIN ? (server?.name ?? m.connecting()) : m.connecting()}</Card.Title>
			<Card.Description class="font-mono break-all">{ADMIN ? server?.coordinatorUrl : app.server}</Card.Description>
		</Card.Header>
		<Card.Content class="flex flex-col gap-3">
			{#if ADMIN && !app.server}
				<!-- eria-ui-admin: the coordinator in use has no server found yet. -->
				<p role="status" class="flex items-center gap-2"><Spinner />{m.admin_server_searching()}</p>
				<p>{m.admin_server_none()}</p>
				<form onsubmit={useTypedServer} class="grid gap-2" novalidate>
					<Field.Field data-invalid={typedError ? true : undefined}>
						<Field.Label for="typed-server">{m.admin_server_address()}</Field.Label>
						<Input
							id="typed-server"
							type="url"
							inputmode="url"
							spellcheck="false"
							bind:value={typedServer}
							aria-describedby="typed-server-help typed-server-error"
							aria-invalid={typedError ? 'true' : undefined}
						/>
						<Field.Description id="typed-server-help">{m.server_address_help()}</Field.Description>
						<p id="typed-server-error" class="font-semibold text-destructive empty:hidden" role="alert">{typedError}</p>
					</Field.Field>
					<Button type="submit" variant="outline" class="justify-self-start">{m.admin_server_use()}</Button>
				</form>
			{:else}
				<p role="status" class="flex items-center gap-2"><Spinner />{m.connecting_to({ server: app.server ?? '' })}</p>
			{/if}
			<!-- Always in the DOM so the message is announced when it appears. -->
			<div role="alert">
				{#if app.refused}
					<Alert.Root variant="destructive"><Alert.Description>{m.server_incompatible({ status: app.refused })}</Alert.Description></Alert.Root>
				{/if}
			</div>
		</Card.Content>
		<!-- A server that never answers must not trap the terminal: the other
		     saved ones stay one click away. -->
		{#if app.saved.length > 1}
			<Card.Content>
				<h2 class="mb-2 text-sm font-semibold">{ADMIN ? m.nav_coordinators() : m.nav_servers()}</h2>
				<ul class="grid gap-2">
					{#each app.saved.filter((s) => !s.current) as s (s.id)}
						<li class="flex items-center gap-2">
							<span class="size-3 shrink-0 rounded-full" style="background: {colorVar(s.color)}" aria-hidden="true"></span>
							<span class="grid min-w-0 flex-1">
								<span class="font-semibold break-words">{s.name}</span>
								<span class="font-mono text-xs break-all text-muted-foreground">{ADMIN ? s.coordinatorUrl : s.url}</span>
							</span>
							<Button size="sm" variant="outline" onclick={() => switchServer(s.id)} aria-label="{m.server_use()} {s.name}">{m.server_use()}</Button>
						</li>
					{/each}
				</ul>
			</Card.Content>
		{/if}
		<Card.Footer>
			<Button variant="outline" onclick={changeServer}>{ADMIN ? m.coordinator_heading() : m.server_change()}</Button>
		</Card.Footer>
	</Card.Root>
{/snippet}

{#if choosing}
	<Server />
{:else if !ADMIN && enrolling}
	<main id="content" class="grid min-h-svh place-items-center p-4"><Enroll /></main>
{:else if !ADMIN && app.me === undefined && app.server && app.pages.length === 0}
	<main id="content" class="grid min-h-svh place-items-center p-4">
		{@render connecting()}
	</main>
{:else if app.server || ADMIN}
	<!-- The page stays at the same place in both modes: a theme page asking for
	     the whole window must not be destroyed and rebuilt by the switch. -->
	{#if app.fullscreen}
	<!-- A theme page draws the window; the way back to the app (sign-in,
	     administration, terminal code) belongs to the app, never to the theme. -->
	<DropdownMenu.Root>
		<DropdownMenu.Trigger>
			{#snippet child({ props })}
				<Button {...props} class="fixed right-4 bottom-4 z-10 rounded-full shadow-lg">{m.app_menu()}</Button>
			{/snippet}
		</DropdownMenu.Trigger>
		<DropdownMenu.Content side="top" align="end" class="min-w-56">
			{#if uiVersion}<DropdownMenu.Label class="font-mono">{m.ui_version({ name: title(), version: uiVersion })}</DropdownMenu.Label>{/if}
			{#if !ADMIN && uiVersion}
				<DropdownMenu.Item onSelect={checkUpdate} aria-disabled={update.state === 'checking' ? 'true' : undefined}>{updateText}</DropdownMenu.Item>
				<span role="status" class="sr-only">{update.state === 'idle' ? '' : updateText}</span>
			{/if}
			{#if !ADMIN && situation.shown}
				<DropdownMenu.Separator />
				<DropdownMenu.Label>
					{m.situation_label({ rule: shownRule })}
					<span class="block font-normal text-muted-foreground">{activesText}</span>
				</DropdownMenu.Label>
				{#if ignoringUntil}
					<DropdownMenu.Item onSelect={resume}>{m.situation_resume({ time: ignoringUntil })}</DropdownMenu.Item>
				{:else if situation.shown.id !== 'incident'}
					<DropdownMenu.Sub>
						<DropdownMenu.SubTrigger>{m.situation_ignore()}</DropdownMenu.SubTrigger>
						<DropdownMenu.SubContent>
							{#each [15, 60, 180] as minutes (minutes)}
								<DropdownMenu.Item onSelect={() => ignoreFor(minutes)}>{m.situation_ignore_for({ minutes })}</DropdownMenu.Item>
							{/each}
						</DropdownMenu.SubContent>
					</DropdownMenu.Sub>
				{/if}
			{/if}
			<DropdownMenu.Separator />
			<DropdownMenu.Group>
				<DropdownMenu.Item onSelect={() => (displayOpen = true)}>{m.display_options()}</DropdownMenu.Item>
			</DropdownMenu.Group>
			<DropdownMenu.Separator />
			<DropdownMenu.Group>
				{#if signedIn}
					{#if !ADMIN && page.params.id && path.startsWith('/page/') && canEditShown}
						<!-- A theme page has no frame, hence no "Edit" button of its own. -->
						<DropdownMenu.Item onSelect={() => goto(`/page/${page.params.id}?edit`)}>{m.edit_page()}</DropdownMenu.Item>
					{/if}
					{#if isAdmin}
						<DropdownMenu.Item onSelect={() => (app.newPage = true)}>{m.page_new()}</DropdownMenu.Item>
						<DropdownMenu.Item onSelect={() => (app.pagesPlan = true)}>{m.nav_screens()}</DropdownMenu.Item>
					{/if}
					<DropdownMenu.Item onSelect={() => goto('/')}>{m.nav_home()}</DropdownMenu.Item>
					<DropdownMenu.Item onSelect={leave}>{m.sign_out()}</DropdownMenu.Item>
				{:else}
					<DropdownMenu.Item onSelect={() => goto('/login')}>{m.sign_in()}</DropdownMenu.Item>
				{/if}
			</DropdownMenu.Group>
		</DropdownMenu.Content>
	</DropdownMenu.Root>
	{:else}
	<a class="sr-only z-50 rounded-md bg-primary px-4 py-2 text-primary-foreground focus:not-sr-only focus:fixed focus:top-2 focus:left-2" href="#content"
		>{m.skip_to_content()}</a
	>
	{/if}
	<Sidebar.Provider open={sidebarOpen} class={app.fullscreen ? 'contents' : ''}>
		{#if !app.fullscreen}
		<Sidebar.Root collapsible="icon">
			<!-- One landmark for the whole sidebar: brand, pages, this terminal, profile. -->
			<nav aria-label={m.nav_label()} class="flex min-h-0 flex-1 flex-col">
			<Sidebar.Header>
				<Sidebar.Menu>
					<Sidebar.MenuItem>
						<!-- The server in use, for everyone; who may switch does it from here (NETWORK-PLAN §3.6). -->
						{#if canSwitch && app.saved.length}
							<DropdownMenu.Root>
								<DropdownMenu.Trigger>
									{#snippet child({ props })}
										<Sidebar.MenuButton {...props} size="lg">
											{@render brand()}
											<span class="sr-only">, {m.server_switch_hint()}</span>
											<ChevronsUpDownIcon class="ml-auto" />
										</Sidebar.MenuButton>
									{/snippet}
								</DropdownMenu.Trigger>
								<DropdownMenu.Content align="start" class="min-w-64">
									<DropdownMenu.Label>{ADMIN ? m.nav_coordinators() : m.nav_servers()}</DropdownMenu.Label>
									<DropdownMenu.RadioGroup value={server?.id} onValueChange={(id) => id && id !== server?.id && void switchServer(id)}>
										{#each app.saved as s (s.id)}
											<DropdownMenu.RadioItem value={s.id} class="gap-2">
												<span class="size-3 shrink-0 rounded-full" style="background: {colorVar(s.color)}" aria-hidden="true"></span>
												<span class="break-words">{s.name}</span>
											</DropdownMenu.RadioItem>
										{/each}
									</DropdownMenu.RadioGroup>
									<DropdownMenu.Separator />
									<DropdownMenu.Group>
										<DropdownMenu.Item onSelect={() => (ADMIN ? goto('/servers?add') : changeServer())}><PlusIcon />{m.server_add_more()}</DropdownMenu.Item>
										{#if ADMIN}<DropdownMenu.Item onSelect={() => goto('/servers')}><SettingsIcon />{m.server_manage()}</DropdownMenu.Item>{/if}
									</DropdownMenu.Group>
								</DropdownMenu.Content>
							</DropdownMenu.Root>
						{:else}
							<Sidebar.MenuButton size="lg">
								{#snippet child({ props })}
									<a href="/" {...props}>{@render brand()}</a>
								{/snippet}
							</Sidebar.MenuButton>
						{/if}
					</Sidebar.MenuItem>
				</Sidebar.Menu>
			</Sidebar.Header>
			<Sidebar.Content>
					{#if !ADMIN && canShowProfiles() && profile}
						<!-- A parent on a desktop shows the other profiles, to make or change them. -->
						<Sidebar.Group>
							<Sidebar.GroupLabel id="shown-profile-label">{m.profile_shown()}</Sidebar.GroupLabel>
							<DropdownMenu.Root>
								<DropdownMenu.Trigger>
									{#snippet child({ props })}
										<Sidebar.MenuButton
											{...props}
											size="lg"
											aria-describedby="shown-profile-label"
											class={otherProfile ? 'border border-warning bg-warning/10' : 'border'}
										>
											<MonitorSmartphoneIcon />
											<span class="grid min-w-0 text-start leading-tight">
												<span class="truncate font-semibold">{profile.name}</span>
												<span class="truncate text-xs text-muted-foreground">
													{otherProfile ? m.profile_other() : m.profile_this_terminal()} · {formatName(profile.format)}
												</span>
											</span>
											<ChevronsUpDownIcon class="ml-auto" />
										</Sidebar.MenuButton>
									{/snippet}
								</DropdownMenu.Trigger>
								<DropdownMenu.Content align="start" class="min-w-72">
									<DropdownMenu.RadioGroup value={profile.id} onValueChange={(id) => id && showProfile(id)}>
										{#each PROFILE_FORMATS as format (format)}
											{@const list = app.terminalProfiles.filter((p) => p.format === format)}
											{#if list.length}
												<DropdownMenu.Label class="text-xs text-muted-foreground">{formatName(format)}</DropdownMenu.Label>
												{#each list as p (p.id)}
													<DropdownMenu.RadioItem value={p.id} class="gap-2">
														<span class="break-words">{p.name}</span>
														{#if p.id === terminalProfile()?.id}<span class="ml-auto rounded-full bg-muted px-2 text-xs">{m.profile_this_terminal()}</span>{/if}
													</DropdownMenu.RadioItem>
												{/each}
											{/if}
										{/each}
									</DropdownMenu.RadioGroup>
									</DropdownMenu.Content>
							</DropdownMenu.Root>
							{#if otherProfile}
								<button class="mt-1 min-h-9 px-2 text-start text-sm text-muted-foreground underline group-data-[collapsible=icon]:hidden" onclick={() => showProfile('')}>
									{m.profile_back()}
								</button>
							{/if}
						</Sidebar.Group>
					{/if}
					{#if pages.length}
						<Sidebar.Group>
							<Sidebar.GroupLabel>{m.nav_house()}</Sidebar.GroupLabel>
							{@render links(pages)}
						</Sidebar.Group>
					{/if}
					{#if admin.length}
						<Sidebar.Group>
							<Sidebar.GroupLabel>{m.nav_admin()}</Sidebar.GroupLabel>
							{@render links(admin)}
						</Sidebar.Group>
					{:else if !ADMIN && isAdmin}
						<!-- The pages' management: a dialog over the page, never a screen of its own. -->
						<Sidebar.Group>
							<Sidebar.GroupLabel>{m.nav_manage()}</Sidebar.GroupLabel>
							<Sidebar.Menu>
								<Sidebar.MenuItem>
									<Sidebar.MenuButton onclick={() => (app.pagesPlan = true)} aria-haspopup="dialog" tooltipContent={m.nav_screens()}>
										<FilesIcon /><span>{m.nav_screens()}</span>
									</Sidebar.MenuButton>
								</Sidebar.MenuItem>
							</Sidebar.Menu>
						</Sidebar.Group>
					{/if}
			</Sidebar.Content>
			<Sidebar.Footer>
				{#if app.terminal}
					<p class="truncate px-2 font-mono text-xs text-muted-foreground group-data-[collapsible=icon]:hidden">
						{m.this_terminal({ code: app.terminal.name })}
					</p>
				{/if}
				<p class="truncate px-2 font-mono text-xs text-muted-foreground group-data-[collapsible=icon]:hidden">
					{m.app_build({ version: build.version, commit: build.commit })}{build.dev ? ' · dev' : ''}
				</p>
				<Sidebar.Menu>
					<Sidebar.MenuItem>
						<Sidebar.MenuButton onclick={() => (displayOpen = true)} tooltipContent={m.display_options()}>
							<EyeIcon /><span>{m.display_options()}</span>
						</Sidebar.MenuButton>
					</Sidebar.MenuItem>
					<Sidebar.MenuItem>{@render userMenu()}</Sidebar.MenuItem>
				</Sidebar.Menu>
			</Sidebar.Footer>
			</nav>
			<Sidebar.Rail />
		</Sidebar.Root>
		{/if}
		<Sidebar.Inset class={app.fullscreen ? 'contents' : ''}>
			{#if !app.fullscreen}
			<header class="flex h-14 shrink-0 items-center gap-2 border-b bg-card px-4">
				<Sidebar.Trigger aria-label={m.sidebar_toggle()} />
				<Separator orientation="vertical" class="mr-2 data-[orientation=vertical]:h-4" />
				<Breadcrumb.Root>
					<Breadcrumb.List>
						<Breadcrumb.Item class="hidden md:block">{ADMIN ? m.nav_admin() : inAdmin ? m.nav_manage() : m.nav_house()}</Breadcrumb.Item>
						{#if current}
							<Breadcrumb.Separator class="hidden md:block" />
							{#if sub}
								<Breadcrumb.Item><Breadcrumb.Link href={current.href}>{current.label()}</Breadcrumb.Link></Breadcrumb.Item>
								<Breadcrumb.Separator />
								<Breadcrumb.Item><Breadcrumb.Page>{sub.label()}</Breadcrumb.Page></Breadcrumb.Item>
							{:else}
								<Breadcrumb.Item><Breadcrumb.Page>{current.label()}</Breadcrumb.Page></Breadcrumb.Item>
							{/if}
						{/if}
					</Breadcrumb.List>
				</Breadcrumb.Root>
				<div class="ml-auto flex items-center gap-2">
					<Notices />
					<Badge role="status" variant="outline" class="gap-1.5">
						<span class={['size-2 rounded-full', app.connected ? 'bg-success' : 'bg-warning']} aria-hidden="true"></span>
						<!-- Which eria-ui-server: the inner one (house) or the outer one (VPN); the text says it too. -->
						{#if app.connected}{#if app.outside}<GlobeIcon aria-hidden="true" />{:else}<HouseIcon aria-hidden="true" />{/if}{/if}
						{app.connected ? (app.outside ? m.connected_outside() : m.connected()) : m.reconnecting_short()}
					</Badge>
				</div>
			</header>
			{/if}
			<!-- Always a flex column, full screen only drops the spacing: WebKitGTK kept the padded
			     width when this switched from flex to block, a 2rem strip right of theme pages. -->
			<main id="content" tabindex="-1" class={['flex flex-1 flex-col', !app.fullscreen && 'gap-4 p-4 pb-24 md:pb-4']}>
				<!-- Always in the DOM so screen readers pick up what gets added. Toasts at the top
				     centre, over the page and its dialogs, so nothing moves (a theme may draw its own: THEMES.md). -->
				<div role="alert" class="pointer-events-none fixed inset-x-0 top-4 z-[60] mx-auto flex w-[min(30rem,calc(100%-2rem))] flex-col gap-2 empty:hidden *:pointer-events-auto *:shadow-lg">
					{#each errors as error (error.id)}
						<Alert.Root variant="destructive" class="border-destructive/50">
							<CircleAlertIcon />
							<Alert.Title>{m.command_failed_title({ label: error.label })}</Alert.Title>
							<Alert.Description>{error.detail}</Alert.Description>
							<Alert.Action>
								<Button size="sm" variant="outline" onclick={() => (errors = errors.filter((x) => x.id !== error.id))}>{m.dismiss()}</Button>
							</Alert.Action>
						</Alert.Root>
					{/each}
					{#each Object.entries(app.themeErrors) as [id, detail] (id)}
						<Alert.Root><Alert.Description>{m.theme_refused({ detail: `${id}: ${detail}` })}</Alert.Description></Alert.Root>
					{/each}
				</div>
				<!-- The admin's phone: requests to validate with Face ID, above everything. -->
				<UpdateNotice />
				<!-- Said at each switch of the home page's content (never at start). -->
				<p role="status" class="sr-only">{situation.announce}</p>
				{#if sleeping}
					<!-- A rule marked « Écran de veille » (CONTEXT-PAGES-DESIGN §3.4): a dark screen and its
					     sentence instead of the page; the App menu stays above it (sign-in, « Ignorer »). -->
					<section class="fixed inset-0 z-[9] grid place-content-center gap-3 bg-black p-6 text-center text-neutral-200" aria-labelledby="sleep-text">
						<h1 id="sleep-text" class="text-2xl font-semibold">{situation.shown?.sleepText || m.sleep_default()}</h1>
						<p class="text-neutral-400"><time datetime={clock.toISOString()}>{clock.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time></p>
					</section>
				{/if}
				{#if !ADMIN && isAdmin}<PagesPlan /><NewPage />{/if}
				{#if ADMIN}<AdminSessionWatch />{/if}
				{#if !ADMIN}<BioNotice /><Validations />{/if}
				{#if ADMIN && enrolling}
					<Enroll />
				{:else if gated && path !== '/login' && !app.connected}
					{@render connecting()}
				{:else if gated && path !== '/login'}
					<Empty.Root>
						<Empty.Header>
							<Empty.Media variant="icon"><LockIcon /></Empty.Media>
							<Empty.Title><h1 class="text-2xl font-bold">{m.admin_only_heading()}</h1></Empty.Title>
							<Empty.Description>{m.admin_only_text()}</Empty.Description>
						</Empty.Header>
						<Empty.Content>
							{#if signedIn}
								<Button onclick={leave}>{m.sign_out()}</Button>
							{:else}
								<Button href="/login">{m.sign_in()}</Button>
							{/if}
						</Empty.Content>
					</Empty.Root>
				{:else}
					{@render children()}
				{/if}
			</main>
			{#if !app.fullscreen}<BottomBar pages={ADMIN ? admin : pages} {path} />{/if}
		</Sidebar.Inset>
	</Sidebar.Provider>
	<DisplayOptions bind:open={displayOpen} />
	{#if ADMIN}<OrderDialog />{/if}
{/if}
