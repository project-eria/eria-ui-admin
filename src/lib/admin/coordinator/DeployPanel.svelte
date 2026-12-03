<script lang="ts">
	// Deploying one catalog app (lot 20c, from ui-admin): version, placement
	// (package tags, extra tags or one node), configuration, and for a deployed
	// app: change version or placement, edit the config, remove it. Shown in
	// the Catalogue's Dialog; every change asks in an AlertDialog (lot 21).
	// An ESP32 firmware goes to devices by their tags (DESIGN §12.5): no node.
	import { act, coordinator } from './coordinator.svelte.ts';
	import { deployableVersions, deviceCompat, isFirmware, latestStable, nodeCompat, placeholders, versionLess, type DeviceCompat, type NodeCompat } from './catalog';
	import type { CatalogApp, DeploymentInfo, DeviceInfo, NodeInfo, PlacementInfo } from './types';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import * as RadioGroup from '#lib/components/ui/radio-group/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import { m } from '../../paraglide/messages.js';
	import { day } from '#lib/time.ts';

	let {
		name,
		app,
		deployment,
		nodes,
		devices,
		ondone
	}: {
		name: string;
		app: CatalogApp;
		deployment?: DeploymentInfo;
		nodes: Record<string, NodeInfo>;
		devices: Record<string, DeviceInfo>;
		/** An action succeeded: the dialog holding the panel closes, its message shown there. */
		ondone?: (message: string) => void;
	} = $props();

	const versions = $derived(deployableVersions(app));
	// Form state seeded once: the 5 s refresh must not erase what is typed.
	// svelte-ignore state_referenced_locally
	let version = $state(deployment?.version ?? latestStable(app)?.version ?? versions[0]?.version ?? '');
	// svelte-ignore state_referenced_locally
	let mode = $state<'auto' | 'tags' | 'node'>(deployment?.placement?.node ? 'node' : deployment?.placement?.requires?.length ? 'tags' : 'auto');
	// svelte-ignore state_referenced_locally
	let extraTags = $state((deployment?.placement?.requires ?? []).join(' '));
	// svelte-ignore state_referenced_locally
	let pinned = $state(deployment?.placement?.node ?? '');
	// New deployment: the version's template; deployed app: loaded on demand.
	// svelte-ignore state_referenced_locally
	let config = $state<string | null>(deployment ? null : templateOf(version));
	let configTouched = $state(false);
	let message = $state('');
	let busy = $state(false);

	function templateOf(v: string): string {
		return app.versions.find((x) => x.version === v)?.configTemplate ?? '';
	}
	$effect(() => {
		if (!deployment && !configTouched) config = templateOf(version);
	});

	const selected = $derived(app.versions.find((v) => v.version === version));
	const withNotes = $derived(versions.filter((v) => v.notes?.trim()));
	// In the change from the deployed version (excluded) to the selected one
	const isNew = (v: string) =>
		deployment ? versionLess(deployment.version, v) && !versionLess(version, v) : v === version;
	const placement = $derived<PlacementInfo | undefined>(
		mode === 'node' ? (pinned ? { node: pinned } : undefined) : mode === 'tags' ? { requires: extraTags.split(/\s+/).filter(Boolean) } : undefined
	);
	const firmware = $derived(selected ? isFirmware(selected) : false);
	$effect(() => {
		if (firmware && mode === 'node') mode = 'auto';
	});
	const compat = $derived<NodeCompat[]>(selected && !firmware ? nodeCompat(nodes, selected, placement ?? {}) : []);
	const devCompat = $derived<DeviceCompat[]>(selected && firmware ? deviceCompat(devices, selected, placement ?? {}) : []);
	// The base firmware needs no device: it only takes the others back
	const baseFirmware = $derived(firmware && !!app.base);
	const targets = $derived(
		firmware
			? baseFirmware
				? ['base']
				: devCompat.filter((c) => !c.missing).map((c) => c.device)
			: compat.filter((c) => !c.reason && (mode !== 'node' || c.node === pinned)).map((c) => c.node)
	);
	const placementModes = $derived([
		{ v: 'auto', label: m.deploy_placement_package() },
		{ v: 'tags', label: m.deploy_placement_tags() },
		...(firmware ? [] : [{ v: 'node', label: m.deploy_placement_node() }])
	]);
	const todo = $derived(config === null ? [] : placeholders(config));

	function reasonText(c: NodeCompat): string {
		switch (c.reason?.kind) {
			case 'not-ready':
				return m.deploy_reason_not_ready();
			case 'missing-tags':
				return m.deploy_reason_missing({ tags: c.reason.detail ?? '' });
			case 'no-binary':
				return m.deploy_reason_arch({ arch: c.reason.detail ?? '' });
			default:
				return m.deploy_possible();
		}
	}

	function placementLabel(p?: PlacementInfo): string {
		if (p?.node) return m.deploy_placement_node_of({ node: p.node });
		if (p?.requires?.length) return m.deploy_placement_tags_of({ tags: p.requires.join(', ') });
		return m.deploy_placement_package();
	}

	// The change waiting for its confirmation.
	let asking = $state<{ text: string; label: string; destructive: boolean; run: () => void } | null>(null);
	const confirmThen = (text: string, label: string, run: () => void, destructive = false) => (asking = { text, label, destructive, run });

	async function run(action: string, value: Record<string, unknown>) {
		busy = true;
		try {
			await act(action, value);
			const done = coordinator.done || m.coordinator_done({ action, subject: name });
			coordinator.done = '';
			if (ondone) ondone(done);
			else message = done;
		} catch (e) {
			message = m.command_failed({ label: action, detail: e instanceof Error ? e.message : String(e) });
		} finally {
			busy = false;
		}
	}

	async function loadConfig() {
		try {
			config = (await act('readAppConfig', { app: name })) as string;
		} catch (e) {
			message = m.command_failed({ label: 'readAppConfig', detail: e instanceof Error ? e.message : String(e) });
		}
	}

	const id = (part: string) => `deploy-${part}-${name}`;
</script>

<div class="grid gap-4">
	{#if versions.length === 0}
		<p class="text-muted-foreground">{m.deploy_no_version()}</p>
	{:else}
		{#if deployment}
			<p>{m.deploy_current({ version: deployment.version, placement: placementLabel(deployment.placement) })}</p>
		{/if}

		<Field.Field>
			<Field.Label for={id('version')}>{m.coordinator_version()}</Field.Label>
			<NativeSelect.Root id={id('version')} class="w-full" bind:value={version}>
				{#each versions as v (v.version + v.source)}
					<NativeSelect.Option value={v.version}
						>{v.version}{v.source === 'local' ? ` (${m.deploy_local()})` : v.prerelease ? ` (${m.deploy_prerelease()})` : ''}{deployment?.version === v.version
							? ` — ${m.deploy_current_marker()}`
							: ''}</NativeSelect.Option
					>
				{/each}
			</NativeSelect.Root>
		</Field.Field>

		{#if withNotes.length}
			<section class="grid gap-1" aria-labelledby={id('notes')}>
				<h3 id={id('notes')} class="font-semibold">{m.deploy_notes()}</h3>
				{#each withNotes as v (v.version + v.source)}
					<!-- Open: what the selected version brings over the deployed one -->
					<details open={isNew(v.version)} class="rounded-md border px-3 py-2">
						<summary class="cursor-pointer font-semibold"
							>v{v.version}{#if v.date}{' · '}<time datetime={v.date}>{day(v.date)}</time>{/if}</summary
						>
						<p class="mt-2 whitespace-pre-wrap break-words">{v.notes}</p>
					</details>
				{/each}
			</section>
		{/if}

		<Field.Set>
			<Field.Legend variant="label">{m.deploy_placement()}</Field.Legend>
			<RadioGroup.Root bind:value={mode} class="grid gap-2">
				{#each placementModes as o (o.v)}
					<Field.Field orientation="horizontal">
						<RadioGroup.Item value={o.v} id={id(`mode-${o.v}`)} />
						<Label for={id(`mode-${o.v}`)} class="font-normal">{o.label}</Label>
					</Field.Field>
				{/each}
			</RadioGroup.Root>
			{#if mode === 'tags'}
				<Field.Field>
					<Field.Label for={id('tags')}>{m.coordinator_tags()}</Field.Label>
					<Input id={id('tags')} bind:value={extraTags} autocomplete="off" aria-describedby={id('tags-help')} />
					<Field.Description id={id('tags-help')}>{m.deploy_tags_help()}</Field.Description>
				</Field.Field>
			{/if}
			{#if mode === 'node'}
				<Field.Field>
					<Field.Label for={id('node')}>{m.deploy_node()}</Field.Label>
					<NativeSelect.Root id={id('node')} class="w-full" bind:value={pinned}>
						<NativeSelect.Option value="" disabled>{m.card_choose()}</NativeSelect.Option>
						{#each Object.keys(nodes).sort() as n (n)}<NativeSelect.Option value={n}>{n}</NativeSelect.Option>{/each}
					</NativeSelect.Root>
				</Field.Field>
			{/if}
		</Field.Set>

		{#if firmware}
			<section class="grid gap-1" aria-labelledby={id('devices')}>
				<h3 id={id('devices')} class="font-semibold">{m.deploy_devices()}</h3>
				{#if baseFirmware}
					<p class="text-muted-foreground">{m.deploy_base_help()}</p>
				{:else}
					<ul class="list-disc ps-5">
						{#each devCompat as c (c.device)}<li>
								<span class="font-semibold">{c.device}</span> — {c.missing ? m.deploy_reason_missing({ tags: c.missing }) : m.deploy_possible()}
							</li>{:else}<li>{m.deploy_no_device()}</li>{/each}
					</ul>
				{/if}
			</section>
		{:else}
			<section class="grid gap-1" aria-labelledby={id('nodes')}>
				<h3 id={id('nodes')} class="font-semibold">{m.deploy_nodes()}</h3>
				<ul class="list-disc ps-5">
					{#each compat as c (c.node)}<li><span class="font-semibold">{c.node}</span> — {reasonText(c)}</li>{/each}
				</ul>
			</section>
		{/if}

		{#if config !== null}
			<Field.Field data-invalid={todo.length ? true : undefined}>
				<Field.Label for={id('config')}>{m.deploy_config()}</Field.Label>
				<Textarea
					id={id('config')}
					rows={10}
					spellcheck="false"
					class="font-mono"
					bind:value={config}
					oninput={() => (configTouched = true)}
					aria-describedby={id('config-help')}
					aria-invalid={todo.length ? 'true' : undefined}
				/>
				<p id={id('config-help')} class={todo.length ? 'font-semibold text-destructive' : 'text-muted-foreground'}>
					{todo.length ? m.deploy_config_todo({ fields: todo.join(', ') }) : m.deploy_config_help()}
				</p>
			</Field.Field>
		{/if}

		<div class="flex flex-wrap gap-2">
			{#if !deployment}
				<Button disabled={busy || targets.length === 0 || todo.length > 0} onclick={() => run('deployApp', { app: name, version, placement, config })}
					>{m.deploy_go()}<span class="sr-only"> {name}</span></Button
				>
			{:else}
				{#if version !== deployment.version}
					<Button
						variant="outline"
						disabled={busy}
						onclick={() =>
							confirmThen(
								versionLess(version, deployment!.version) ? m.deploy_confirm_rollback({ version }) : m.deploy_confirm_version({ version }),
								m.deploy_change_version(),
								() => run('setAppVersion', { app: name, version })
							)}>{m.deploy_change_version()}<span class="sr-only"> {name}</span></Button
					>
				{/if}
				<Button
					variant="outline"
					disabled={busy}
					onclick={() => confirmThen(m.deploy_confirm_placement(), m.deploy_change_placement(), () => run('setAppPlacement', { app: name, placement: placement ?? null }))}
					>{m.deploy_change_placement()}<span class="sr-only"> {name}</span></Button
				>
				{#if config === null}
					<Button variant="outline" disabled={busy} onclick={loadConfig}>{m.deploy_edit_config()}<span class="sr-only"> {name}</span></Button>
				{:else}
					<Button
						variant="outline"
						disabled={busy || todo.length > 0}
						onclick={() =>
							confirmThen(m.deploy_confirm_config(), m.deploy_save_config(), async () => {
								await run('setAppConfig', { app: name, config });
								config = null;
							})}>{m.deploy_save_config()}<span class="sr-only"> {name}</span></Button
					>
				{/if}
				<Button
					variant="outline"
					class="border-destructive text-destructive"
					disabled={busy}
					onclick={() =>
						confirmThen(
							firmware ? m.deploy_confirm_remove_firmware({ app: name }) : m.deploy_confirm_remove({ app: name }),
							m.deploy_remove(),
							() => run('removeApp', { app: name }),
							true
						)}
					>{m.deploy_remove()}<span class="sr-only"> {name}</span></Button
				>
			{/if}
		</div>
	{/if}
	<p class="text-muted-foreground empty:hidden" role="status">{message}</p>
</div>

<AlertDialog.Root open={asking !== null} onOpenChange={(o) => !o && (asking = null)}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{asking?.label}</AlertDialog.Title>
			<AlertDialog.Description>{asking?.text}</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{m.edit_cancel()}</AlertDialog.Cancel>
			<AlertDialog.Action
				variant={asking?.destructive ? 'destructive' : 'default'}
				onclick={() => {
					const go = asking!.run;
					asking = null;
					go();
				}}>{asking?.label}</AlertDialog.Action
			>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
