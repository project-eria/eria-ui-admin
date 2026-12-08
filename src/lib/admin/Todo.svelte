<script lang="ts">
	// « À traiter », the home screen (critique F4): what waits for the admin,
	// gathered from the other screens' data and sorted by severity. Each line
	// says what and why, and leads to the screen where to act; nothing is done
	// from here, so the confirmations stay where they are.
	import { onMount, type Component } from 'svelte';
	import OctagonAlertIcon from '@lucide/svelte/icons/octagon-alert';
	import NetworkIcon from '@lucide/svelte/icons/network';
	import ServerOffIcon from '@lucide/svelte/icons/server-off';
	import BoxesIcon from '@lucide/svelte/icons/boxes';
	import ScanFaceIcon from '@lucide/svelte/icons/scan-face';
	import MonitorSmartphoneIcon from '@lucide/svelte/icons/monitor-smartphone';
	import CpuIcon from '@lucide/svelte/icons/cpu';
	import LayersIcon from '@lucide/svelte/icons/layers';
	import HardDriveIcon from '@lucide/svelte/icons/hard-drive';
	import PackageIcon from '@lucide/svelte/icons/package';
	import ShieldAlertIcon from '@lucide/svelte/icons/shield-alert';
	import WifiOffIcon from '@lucide/svelte/icons/wifi-off';
	import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import { client, type PendingRequest, type TerminalRecord, type ThingInfo, type ThingRights } from '#lib/client/eria.ts';
	import { coordinator, follow } from './coordinator/coordinator.svelte.ts';
	import { todo, type TodoItem } from '#lib/todo.ts';
	import { m } from '#lib/paraglide/messages.js';

	let terminals = $state<TerminalRecord[]>();
	let requests = $state<PendingRequest[]>();
	let rights = $state<ThingRights[]>();
	let things = $state<ThingInfo[]>();
	let loaded = $state(false);

	// Each source on its own: one failing read leaves only its lines out.
	async function load() {
		const quiet = <T,>(p: Promise<T>) => p.catch(() => undefined);
		[terminals, requests, rights, things] = await Promise.all([
			quiet(client.terminalRecords()),
			quiet(client.enrollmentRequests()),
			quiet(client.thingRights()),
			quiet(client.adminThings())
		]);
		loaded = true;
	}

	// ponytail: polled like Terminaux (5 s, the coordinator's own pace).
	onMount(() => {
		const stop = follow();
		void load();
		const timer = setInterval(load, 5000);
		return () => (clearInterval(timer), stop());
	});

	const levels = $derived(todo({ coordinator: coordinator.found ? coordinator : undefined, terminals, requests, rights, things }));
	const count = $derived(levels.blocks.length + levels.agree.length);
	const empty = $derived(!levels.blocks.length && !levels.agree.length && !levels.watch.length);

	// The house in three lines when nothing waits.
	const nodes = $derived(Object.values(coordinator.nodes));
	const running = $derived(nodes.flatMap((n) => Object.values(n.apps ?? {})).filter((a) => a.state === 'running' || a.state === 'healthy').length);

	type Line = { icon: Component; fact: string; why: string; go: string; href: string };
	const list = (names: string[]) => names.join(', ');
	// The same tests as todo.ts, to name the one object a line is about.
	const newcomers = $derived((rights ?? []).filter((t) => !t.adopted));
	const silent = $derived((things ?? []).filter((t) => !t.online && !t.hidden));
	const only = (l: unknown[]) => l.length === 1;
	function line(i: TodoItem): Line {
		switch (i.kind) {
			case 'coordinator':
				return { icon: NetworkIcon, fact: m.todo_coordinator(), why: m.todo_coordinator_why(), go: m.todo_go_coordinator(), href: '/apps' };
			// The lines below land on what they name: the one object, else the list filtered (critique F20).
			case 'node':
				return { icon: ServerOffIcon, fact: m.todo_node({ node: i.node }), why: m.todo_node_why(), go: m.todo_go_coordinator(), href: '/apps?filter=todo' };
			case 'app':
				return { icon: BoxesIcon, fact: m.todo_app({ app: i.app, node: i.node }), why: m.todo_app_why(), go: m.todo_go_coordinator(), href: '/apps?filter=todo' };
			case 'bio':
				return { icon: ScanFaceIcon, fact: m.todo_bio({ terminal: i.terminal }), why: m.todo_bio_why(), go: m.todo_go_terminals(), href: '/terminals#bio' };
			case 'enroll':
				return { icon: MonitorSmartphoneIcon, fact: m.todo_enroll({ count: i.count }), why: m.todo_enroll_why(), go: m.todo_go_terminals(), href: '/terminals#requests' };
			case 'unclassified':
				return { icon: CpuIcon, fact: m.todo_unclassified({ count: i.names.length, names: list(i.names) }), why: m.todo_unclassified_why({ count: i.names.length }), go: m.todo_go_rights(), href: only(newcomers) ? `/things/${encodeURIComponent(newcomers[0].id)}?tab=rights` : '/things?filter=todo' };
			case 'models':
				return { icon: LayersIcon, fact: m.todo_models({ count: i.count }), why: m.todo_models_why({ count: i.count }), go: m.todo_go_rights(), href: '/things?filter=todo' };
			case 'devices':
				return { icon: HardDriveIcon, fact: m.todo_devices({ count: i.count }), why: m.todo_devices_why({ count: i.count }), go: m.todo_go_devices(), href: '/settings/coordinator?tab=devices' };
			case 'updates':
				return { icon: PackageIcon, fact: m.todo_updates({ count: i.names.length }), why: list(i.names), go: m.todo_go_catalog(), href: '/apps/catalog?filter=updates' };
			case 'unsigned':
				return { icon: ShieldAlertIcon, fact: m.todo_unsigned({ count: i.count }), why: m.todo_unsigned_why({ count: i.count }), go: m.todo_go_rights(), href: '/things?filter=todo' };
			case 'offline':
				return { icon: WifiOffIcon, fact: m.todo_offline({ count: i.names.length, names: list(i.names) }), why: m.todo_offline_why({ count: i.names.length }), go: m.todo_go_things(), href: only(silent) ? `/things/${encodeURIComponent(silent[0].id)}` : '/things?filter=offline' };
		}
	}

	const sections = $derived(
		[
			{ id: 'todo-blocks', title: m.todo_blocks(), help: m.todo_blocks_help(), strong: true, items: levels.blocks },
			{ id: 'todo-agree', title: m.todo_agree(), help: m.todo_agree_help(), strong: false, items: levels.agree },
			{ id: 'todo-watch', title: m.todo_watch(), help: m.todo_watch_help(), strong: false, items: levels.watch }
		].filter((s) => s.items.length)
	);
</script>

<div class="grid max-w-4xl gap-1">
	<h1 class="text-2xl font-bold">{m.nav_todo()}</h1>
	<p class="text-lg text-muted-foreground" role="status">
		{#if !loaded}<span class="flex items-center gap-2"><Spinner aria-hidden="true" />{m.todo_loading()}</span>
		{:else if count || levels.watch.length}{[[m.todo_blocks(), levels.blocks.length] as const, [m.todo_agree(), levels.agree.length] as const, [m.todo_watch(), levels.watch.length] as const].filter(([, n]) => n).map(([label, n]) => `${label} : ${n}`).join(' · ')}
		{:else}{m.todo_none()}{/if}
	</p>
</div>

{#if loaded && empty}
	<section aria-labelledby="todo-well" class="grid max-w-4xl gap-4 rounded-xl border bg-card px-6 py-5">
		<h2 id="todo-well" class="flex items-center gap-3 text-lg font-bold text-success">
			<CircleCheckIcon class="size-6 shrink-0" aria-hidden="true" />{m.todo_well()}
		</h2>
		<ul class="grid gap-1.5">
			{#if things}<li>{m.todo_well_things({ online: things.filter((t) => t.online).length, count: things.length })}</li>{/if}
			{#if nodes.length}<li>{m.todo_well_apps({ count: running, nodes: nodes.length })}</li>{/if}
		</ul>
	</section>
{/if}

{#each sections as section (section.id)}
	<section aria-labelledby={section.id} class="grid max-w-4xl gap-2">
		<div class="mt-2 flex flex-wrap items-baseline gap-x-3">
			<h2 id={section.id} class={['flex items-center gap-2 text-lg font-bold', section.strong && 'text-destructive']}>
				{#if section.strong}<OctagonAlertIcon class="size-5 shrink-0" aria-hidden="true" />{/if}{section.title}
			</h2>
			<p class="text-sm text-muted-foreground">{section.help}</p>
		</div>
		<ul class={['divide-y overflow-hidden rounded-xl border bg-card', section.strong && 'border-destructive bg-destructive/5']}>
			{#each section.items.map(line) as item, i (i)}
				<li class="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
					<item.icon class={['size-5 shrink-0', section.strong ? 'text-destructive' : 'text-muted-foreground']} aria-hidden="true" />
					<div class="grid min-w-0 flex-[1_1_20rem]">
						<p class="font-semibold break-words">{item.fact}</p>
						<p class="text-sm text-muted-foreground">{item.why}</p>
					</div>
					<Button variant={section.strong ? 'default' : 'outline'} href={item.href}>{item.go}<span class="sr-only"> : {item.fact}</span></Button>
				</li>
			{/each}
		</ul>
	</section>
{/each}
