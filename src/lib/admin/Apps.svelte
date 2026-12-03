<script lang="ts">
	// Apps (admin session, design « Écrans apps »): the app keys the coordinator
	// registered with auth (AUTH-DESIGN §1.3, step 3) — the apps an agent
	// installed and the ESP32 accepted by the admin (registered under their own
	// name). Cutting an app retires its key and its tokens; the Things of a cut
	// app can be freed for its replacement. The two eria-ui-server have no app
	// key (their certificate is their identity): shown, never cut here. Each
	// app's grants on the Things of others (step 4d): accepted with the order
	// that deployed its version; seen, revoked and given back in its panel
	// (AppGrants, step 6f).
	import { onMount } from 'svelte';
	import EllipsisIcon from '@lucide/svelte/icons/ellipsis';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
	import * as Table from '#lib/components/ui/table/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { client, type AppRecord, type ThingRights } from '#lib/client/eria.ts';
	import AppGrants from './AppGrants.svelte';
	import { follow, coordinator } from './coordinator/coordinator.svelte.ts';
	import { ago } from '#lib/time.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { detail } from '#lib/errors.ts';
	import PageHeader from '#lib/PageHeader.svelte';

	// An app renews its token every 10 minutes: a day of silence is news.
	const STALE = 86400;

	let apps = $state<AppRecord[]>([]);
	let things = $state<ThingRights[]>([]); // what the grants cover
	let servers = $state({ interieur: 0, exterieur: 0 });
	let status = $state('');
	let error = $state('');
	let cutting = $state<AppRecord | null>(null);
	let releasing = $state<AppRecord | null>(null);
	let granting = $state<AppRecord | null>(null); // the app whose rights panel is open
	const refusedOf = (a: AppRecord) => coordinator.deployments[a.app]?.refused?.length ?? 0;

	const isDevice = (a: AppRecord) => a.node === a.app;
	const cut = (a: AppRecord) => a.kid === '';
	const stale = (a: AppRecord) => a.lastToken > 0 && Date.now() / 1000 - a.lastToken > STALE;
	// The kid's first 8 characters, in two groups: what the admin compares.
	const print = (kid: string) => kid.slice(0, 8).replace(/(.{4})(?=.)/, '$1 ');

	onMount(() => {
		load();
		const timer = setInterval(load, 10000);
		const stop = follow(); // the deployments: revoked rights (step 6f)
		return () => {
			clearInterval(timer);
			stop();
		};
	});

	async function load() {
		try {
			[apps, servers, things] = await Promise.all([client.apps(), client.relayTokens(), client.thingRights().catch(() => things)]);
			error = '';
		} catch (e) {
			error = m.load_error({ detail: detail(e) });
		}
	}

	async function retire() {
		const a = cutting!;
		cutting = null;
		try {
			await client.retireApp(a.id);
			status = m.app_cut_done({ name: a.app });
			await load();
		} catch (e) {
			error = m.edit_failed({ detail: detail(e) });
		}
	}

	async function release() {
		const a = releasing!;
		releasing = null;
		try {
			const count = await client.releaseApp(a.id);
			status = m.app_release_done({ name: a.app, count });
			await load();
		} catch (e) {
			error = m.edit_failed({ detail: detail(e) });
		}
	}
</script>

<PageHeader title={m.nav_apps()} intro={m.apps_intro()} />
<p role="status" class="flex items-center gap-3 rounded-lg bg-success/15 px-4 py-3 font-semibold text-success empty:hidden">
	{#if status}<CircleCheckIcon class="size-6 shrink-0" aria-hidden="true" />{status}{/if}
</p>
<div role="alert" class="empty:hidden">{#if error}<p class="font-semibold text-destructive">{error}</p>{/if}</div>

<section aria-labelledby="apps" class="grid gap-3">
	<h2 id="apps" class="text-lg font-bold">{m.apps_heading({ modules: apps.filter((a) => a.node !== a.app).length, devices: apps.filter((a) => a.node === a.app).length })}</h2>
	<div class="overflow-x-auto rounded-xl border bg-card">
		<Table.Root>
			<Table.Header>
				<Table.Row>
					<Table.Head>{m.app_col()}</Table.Head>
					<Table.Head>{m.app_node()}</Table.Head>
					<Table.Head>{m.app_key()}</Table.Head>
					<Table.Head>{m.app_activity()}</Table.Head>
					<Table.Head>{m.app_grants()}</Table.Head>
					<Table.Head class="text-right">{m.app_things()}</Table.Head>
					<Table.Head><span class="sr-only">{m.coordinator_actions()}</span></Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each apps as a (a.id)}
					<Table.Row>
						<Table.Head scope="row" class="font-bold">
							{a.app}{#if isDevice(a)}<span class="font-normal text-muted-foreground"> · {m.app_device()}</span>{/if}
						</Table.Head>
						<Table.Cell>{isDevice(a) ? '—' : a.node}</Table.Cell>
						<Table.Cell class="font-mono">{cut(a) ? '—' : print(a.kid)}</Table.Cell>
						<Table.Cell>
							{#if cut(a)}
								<span class="inline-flex items-center gap-2 rounded-full bg-destructive/10 px-2.5 py-1 font-semibold text-destructive">{m.app_cut()}</span>
							{:else if isDevice(a)}
								<span class="text-muted-foreground">{m.app_device_no_token()}</span>
							{:else if a.lastToken === 0}
								<span class="text-muted-foreground">{m.app_no_token()}</span>
							{:else if stale(a)}
								<span class="inline-flex items-center gap-2 rounded-full bg-warning/10 px-2.5 py-1 font-semibold text-warning">
									<TriangleAlertIcon class="size-4" aria-hidden="true" />{m.app_stale({ when: ago(a.lastToken) })}
								</span>
							{:else}
								<span class="inline-flex items-center gap-2 font-semibold text-success"><span class="size-2.5 rounded-full bg-success" aria-hidden="true"></span>{m.app_active()}</span>
								<span class="text-muted-foreground"> · {m.app_token({ when: ago(a.lastToken) })}</span>
							{/if}
						</Table.Cell>
						<Table.Cell>
							{#if a.grants?.length || refusedOf(a)}
								<Button variant="link" class="h-auto min-h-(--control-h) p-0 text-base font-semibold underline" onclick={() => (granting = a)}>
									{m.app_grants_count({ count: a.grants?.length ?? 0 })}{#if refusedOf(a)}{' · '}{m.app_grants_revoked_count({ count: refusedOf(a) })}{/if}
									<span class="sr-only"> — {m.app_grants_of({ name: a.app })}</span>
								</Button>
							{:else}
								<span class="text-muted-foreground">{isDevice(a) ? m.app_grants_device() : m.app_grants_none()}</span>
							{/if}
						</Table.Cell>
						<Table.Cell class="text-right">{#if a.things}<a href="/rights" class="font-semibold underline underline-offset-4">{a.things}</a>{:else}0{/if}</Table.Cell>
						<Table.Cell class="text-right">
							{#if !cut(a) || a.things}
								<DropdownMenu.Root>
									<DropdownMenu.Trigger>
										{#snippet child({ props })}
											<Button {...props} variant="ghost" size="icon" aria-label={m.app_actions({ name: a.app })}><EllipsisIcon /></Button>
										{/snippet}
									</DropdownMenu.Trigger>
									<DropdownMenu.Content align="end">
										<DropdownMenu.Group>
											{#if cut(a)}
												<DropdownMenu.Item onSelect={() => (releasing = a)}>{m.app_release()}</DropdownMenu.Item>
											{:else}
												<DropdownMenu.Item variant="destructive" onSelect={() => (cutting = a)}>{m.app_cut_action()}</DropdownMenu.Item>
											{/if}
										</DropdownMenu.Group>
									</DropdownMenu.Content>
								</DropdownMenu.Root>
							{/if}
						</Table.Cell>
					</Table.Row>
				{:else}
					<Table.Row><Table.Cell colspan={7} class="text-muted-foreground">{m.apps_none()}</Table.Cell></Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
	</div>
	<p class="max-w-prose text-sm text-muted-foreground">{m.apps_note()} {m.apps_grants_note()}</p>
</section>

<section aria-labelledby="servers" class="grid gap-3">
	<h2 id="servers" class="text-lg font-bold">{m.apps_servers()}</h2>
	<div class="grid gap-3 rounded-xl border bg-card px-5 py-4">
		<div class="flex flex-wrap gap-x-6 gap-y-2">
			{#each [['interieur', m.apps_server_in()], ['exterieur', m.apps_server_out()]] as [key, label] (key)}
				{@const at = servers[key as 'interieur' | 'exterieur']}
				<p>
					<strong>{label}</strong> ·
					{#if at}<span class="font-semibold text-success">{m.app_active()}</span><span class="text-muted-foreground"> · {m.app_token({ when: ago(at) })}</span>
					{:else}<span class="text-muted-foreground">{m.apps_server_none()}</span>{/if}
				</p>
			{/each}
		</div>
		<p>{m.apps_servers_grants()}</p>
		<p class="text-muted-foreground">{m.apps_servers_text()} <code class="font-mono text-foreground">restore-auth --compromise</code>.</p>
	</div>
</section>

<AppGrants bind:app={granting} {things} />

<AlertDialog.Root open={cutting !== null} onOpenChange={(o) => !o && (cutting = null)}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{m.app_cut_heading({ name: cutting?.app ?? '' })}</AlertDialog.Title>
			<AlertDialog.Description>
				{#if cutting}{m.app_cut_on({ node: cutting.node })} <span class="font-mono text-foreground">{print(cutting.kid)}</span>{/if}
			</AlertDialog.Description>
		</AlertDialog.Header>
		<ul class="grid list-disc gap-2 pl-5">
			<li>{m.app_cut_1()}</li>
			<li>{m.app_cut_2()}</li>
			<li>{m.app_cut_3({ count: cutting?.things ?? 0 })}</li>
			<li>{m.app_cut_4()}</li>
		</ul>
		<p class="rounded-lg bg-muted px-4 py-3">{m.app_cut_hint()}</p>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{m.edit_cancel()}</AlertDialog.Cancel>
			<AlertDialog.Action variant="destructive" onclick={retire}>{m.app_cut_action()}</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>

<AlertDialog.Root open={releasing !== null} onOpenChange={(o) => !o && (releasing = null)}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{m.app_release_heading({ name: releasing?.app ?? '' })}</AlertDialog.Title>
			<AlertDialog.Description>{m.app_release_count({ count: releasing?.things ?? 0 })}</AlertDialog.Description>
		</AlertDialog.Header>
		<ul class="grid list-disc gap-2 pl-5">
			<li>{m.app_release_1()}</li>
			<li>{m.app_release_2()}</li>
			<li>{m.app_release_3()}</li>
		</ul>
		<p class="rounded-lg bg-muted px-4 py-3">{m.app_release_hint()}</p>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{m.edit_cancel()}</AlertDialog.Cancel>
			<AlertDialog.Action onclick={release}>{m.app_release_button({ count: releasing?.things ?? 0 })}</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
