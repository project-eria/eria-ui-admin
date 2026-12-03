<script lang="ts">
	// Base frame (lot 21, design screen 1): a sidebar with the administration
	// (level 0 only: anyone else only sees the sign-in), a header with the
	// breadcrumb and the connection state.
	import '@fontsource-variable/atkinson-hyperlegible-next';
	import '../app.css';
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import HouseIcon from '@lucide/svelte/icons/house';
	import InboxIcon from '@lucide/svelte/icons/inbox';
	import GlobeIcon from '@lucide/svelte/icons/globe';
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
	import LockIcon from '@lucide/svelte/icons/lock';
	import EyeIcon from '@lucide/svelte/icons/eye';
	import * as Sidebar from '#lib/components/ui/sidebar/index.js';
	import * as Breadcrumb from '#lib/components/ui/breadcrumb/index.js';
	import { crumb } from '#lib/crumb.svelte.ts';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Separator } from '#lib/components/ui/separator/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Empty from '#lib/components/ui/empty/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import Server from '#lib/Server.svelte';
	import BottomBar from '#lib/BottomBar.svelte';
	import DisplayOptions from '#lib/DisplayOptions.svelte';
	import Notices from '#lib/Notices.svelte';
	import Enroll from '#lib/Enroll.svelte';
	import OrderDialog from '#lib/admin/OrderDialog.svelte';
	import AdminSessionWatch from '#lib/AdminSessionWatch.svelte';
	import { applyDisplay } from '#lib/display.svelte.ts';
	import { applyAspect } from '#lib/themes.ts';
	import { app, changeServer, currentServer, locate, signOut, start, switchServer } from '#lib/state.svelte.ts';
	import { client } from '#lib/client/eria.ts';
	import { colorVar } from '#lib/servers.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { build } from '#lib/build.ts';
	import { getLocale } from '#lib/paraglide/runtime.js';

	let { children } = $props();

	// This computer is not enrolled with auth yet, or waits for the admin.
	const enrolling = $derived(!!app.server && (app.enrollment === 'none' || app.enrollment === 'pending' || app.enrollment === 'expired'));
	const server = $derived(currentServer());
	// The choice screen: no coordinator, or another one asked.
	const choosing = $derived(app.choosing || (app.server !== undefined && !server));
	const title = m.admin_title;
	// Screens in three groups: the house itself, the software running it, this
	// computer. The first four also fill the bottom bar of a narrow window;
	// « À traiter » opens first (routes/+page.svelte).
	const adminGroups = [
		{
			label: m.nav_group_house,
			links: [
				{ href: '/todo', label: m.nav_todo, icon: InboxIcon },
				{ href: '/things', label: m.nav_things, icon: CpuIcon },
				{ href: '/rights', label: m.nav_rights, icon: ShieldCheckIcon },
				{ href: '/profiles', label: m.nav_profiles, icon: UsersIcon },
				{ href: '/terminals', label: m.nav_terminals, icon: MonitorIcon },
				{ href: '/journal', label: m.nav_journal, icon: ScrollTextIcon }
			]
		},
		{
			label: m.nav_group_software,
			links: [
				{ href: '/coordinator', label: m.nav_coordinator, icon: NetworkIcon },
				{ href: '/apps', label: m.nav_apps, icon: BoxesIcon },
				{ href: '/catalog', label: m.nav_catalog, icon: PackageIcon }
			]
		},
		{ label: m.nav_group_computer, links: [{ href: '/servers', label: m.nav_coordinators, icon: ServerIcon }] }
	];
	// Nothing but the sign-in without the admin session, except the list of
	// coordinators, to choose one: the coordinator's own screens ask it with the
	// admin token (§3.5).
	const coordinatorLinks = ['/servers'];
	const groups = $derived(
		app.admin
			? adminGroups
			: adminGroups.map((g) => ({ ...g, links: g.links.filter((l) => coordinatorLinks.includes(l.href)) })).filter((g) => g.links.length)
	);
	const links = $derived(groups.flatMap((g) => g.links));
	const path = $derived(page.url.pathname);
	const onCoordinator = $derived(coordinatorLinks.some((h) => path === h || path.startsWith(`${h}/`)));
	const gated = $derived(!app.admin && !onCoordinator);

	// The breadcrumb, and a unique window title per screen (WCAG 2.4.2).
	const current = $derived([...links, { href: '/login', label: m.sign_in }].find((l) => path === l.href || path.startsWith(`${l.href}/`)));
	// A screen under another one: a third crumb, its parent a link.
	const subpages = [
		{ href: '/terminals/profiles', label: m.nav_terminal_profiles },
		{ href: '/rights/models', label: m.models_heading },
		{ href: '/rights/simulator', label: m.rights_sim },
		{ href: '/profiles/levels', label: m.levels_heading }
	];
	// The group of the current screen heads the breadcrumb.
	const currentGroup = $derived(groups.find((g) => g.links.some((l) => l.href === current?.href)));
	// A sheet under its list (an object): the third crumb is its name.
	const sub = $derived(
		subpages.find((l) => path === l.href || path.startsWith(`${l.href}/`)) ?? (crumb.label && current && path !== current.href ? { href: path, label: () => crumb.label } : undefined)
	);

	// The sidebar state is remembered on this computer (shadcn's cookie).
	const sidebarOpen = typeof document !== 'undefined' ? !document.cookie.includes('sidebar_state=false') : true;
	// Display options of this computer, from the sidebar.
	let displayOpen = $state(false);

	onMount(() => {
		document.documentElement.lang = getLocale();
		applyAspect(''); // Ardoise, automatic
		applyDisplay();
		// Dev in a plain browser (a11y checks): a pretend Rust side and house.
		if (import.meta.env.DEV && !('__TAURI_INTERNALS__' in window)) void import('#lib/client/mock.ts').then((mock) => (mock.mockRust(), start()));
		else start();
	});

	// The server of the coordinator in use, typed when not found.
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
		{choosing ? `${m.coordinator_heading()} – ${title()}` : current ? `${sub ? `${sub.label()} – ` : ''}${current.label()} – ${title()}` : title()}
	</title>
</svelte:head>

{#snippet userMenu()}
	{#if app.admin}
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
	{:else}
		<Sidebar.MenuButton isActive={path === '/login'}>
			{#snippet child({ props })}
				<a href="/login" {...props}><LogInIcon /><span>{m.sign_in()}</span></a>
			{/snippet}
		</Sidebar.MenuButton>
	{/if}
{/snippet}

{#snippet brand()}
	<img src="/admin-icon.svg" alt="" class="size-8 shrink-0 rounded-lg" />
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

{#snippet navLinks(items: { href: string; label: () => string; icon: typeof HouseIcon }[])}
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
			<Card.Title>{server?.name ?? m.connecting()}</Card.Title>
			<Card.Description class="font-mono break-all">{server?.coordinatorUrl}</Card.Description>
		</Card.Header>
		<Card.Content class="flex flex-col gap-3">
			{#if !app.server}
				<!-- The coordinator in use has no server found yet. -->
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
				<h2 class="mb-2 text-sm font-semibold">{m.nav_coordinators()}</h2>
				<ul class="grid gap-2">
					{#each app.saved.filter((s) => !s.current) as s (s.id)}
						<li class="flex items-center gap-2">
							<span class="size-3 shrink-0 rounded-full" style="background: {colorVar(s.color)}" aria-hidden="true"></span>
							<span class="grid min-w-0 flex-1">
								<span class="font-semibold break-words">{s.name}</span>
								<span class="font-mono text-xs break-all text-muted-foreground">{s.coordinatorUrl}</span>
							</span>
							<Button size="sm" variant="outline" onclick={() => switchServer(s.id)} aria-label="{m.server_use()} {s.name}">{m.server_use()}</Button>
						</li>
					{/each}
				</ul>
			</Card.Content>
		{/if}
		<Card.Footer>
			<Button variant="outline" onclick={changeServer}>{m.coordinator_heading()}</Button>
		</Card.Footer>
	</Card.Root>
{/snippet}

{#if choosing}
	<Server />
{:else}
	<a class="sr-only z-50 rounded-md bg-primary px-4 py-2 text-primary-foreground focus:not-sr-only focus:fixed focus:top-2 focus:left-2" href="#content"
		>{m.skip_to_content()}</a
	>
	<Sidebar.Provider open={sidebarOpen}>
		<Sidebar.Root collapsible="icon">
			<!-- One landmark for the whole sidebar: brand, screens, this computer, the admin session. -->
			<nav aria-label={m.nav_label()} class="flex min-h-0 flex-1 flex-col">
			<Sidebar.Header>
				<Sidebar.Menu>
					<Sidebar.MenuItem>
						<!-- The coordinator in use; the admin switches from here (NETWORK-PLAN §3.6). -->
						{#if app.admin && app.saved.length}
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
									<DropdownMenu.Label>{m.nav_coordinators()}</DropdownMenu.Label>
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
										<DropdownMenu.Item onSelect={() => goto('/servers?add')}><PlusIcon />{m.server_add_more()}</DropdownMenu.Item>
										<DropdownMenu.Item onSelect={() => goto('/servers')}><SettingsIcon />{m.server_manage()}</DropdownMenu.Item>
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
				{#each groups as group (group.label)}
					<Sidebar.Group>
						<Sidebar.GroupLabel>{group.label()}</Sidebar.GroupLabel>
						{@render navLinks(group.links)}
					</Sidebar.Group>
				{/each}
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
		<Sidebar.Inset class="min-w-0">
			<header class="flex h-14 shrink-0 items-center gap-2 border-b bg-card px-4">
				<Sidebar.Trigger aria-label={m.sidebar_toggle()} />
				<Separator orientation="vertical" class="mr-2 data-[orientation=vertical]:h-4" />
				<Breadcrumb.Root>
					<Breadcrumb.List>
						<Breadcrumb.Item class="hidden md:block">{(currentGroup?.label ?? m.nav_admin)()}</Breadcrumb.Item>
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
			<main id="content" tabindex="-1" class="flex flex-1 flex-col gap-4 p-4 pb-24 md:pb-4">
				<AdminSessionWatch />
				{#if enrolling}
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
							{#if app.admin}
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
			<BottomBar pages={links} {path} />
		</Sidebar.Inset>
	</Sidebar.Provider>
	<DisplayOptions bind:open={displayOpen} />
	<OrderDialog />
{/if}
