<script lang="ts">
	// The app's versions (design « Écrans versions de l'app », AUTH-DESIGN
	// §3.4, step 5g-3): those the build put on the coordinator, from the one
	// offered to the computers up; publishing one is an order the admin
	// validates on the phone or with the YubiKey, its packages' fingerprints
	// in the facts. The folders the coordinator left out are shown with why.
	import { onMount } from 'svelte';
	import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
	import * as Table from '#lib/components/ui/table/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { client } from '#lib/client/eria.ts';
	import { platformLabel } from '#lib/order.ts';
	import { act } from './coordinator.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';

	interface Version {
		version: string;
		published: boolean;
		targets: Record<string, { sha256: string }>;
	}

	let versions = $state<Version[]>([]);
	let rejected = $state<{ folder: string; reason: string }[]>([]);
	let status = $state('');
	let error = $state('');
	const short = (sha: string) => sha.slice(0, 4) + ' ' + sha.slice(4, 8);
	const detail = (e: unknown) => (e instanceof Error ? e.message : String(e));

	// The one offered (the highest published), and those above it: the
	// older ones can never be installed from here.
	const offered = $derived(versions.find((v) => v.published));
	const shown = $derived(offered ? versions.slice(0, versions.indexOf(offered) + 1) : versions);

	onMount(load);

	async function load() {
		try {
			const out = (await client.coordinatorAction('readAppReleases')) as { versions: Version[] | null; rejected: typeof rejected | null };
			versions = out.versions ?? [];
			rejected = out.rejected ?? [];
			error = '';
		} catch (e) {
			error = m.load_error({ detail: detail(e) });
		}
	}

	async function publish(version: string) {
		try {
			await act('publishAppRelease', { version });
			status = m.release_published({ version });
			await load();
		} catch (e) {
			error = m.command_failed({ label: version, detail: detail(e) });
		}
	}
</script>

<div class="grid gap-4">
	<div class="grid gap-1">
		<h2 class="text-lg font-bold">{m.release_title()}</h2>
		<p class="text-muted-foreground">{m.release_intro()}</p>
	</div>
	<p role="status" class="flex items-center gap-3 rounded-lg bg-success/15 px-4 py-3 font-semibold text-success empty:hidden">
		{#if status}<CircleCheckIcon class="size-6 shrink-0" aria-hidden="true" />{status}{/if}
	</p>
	<div role="alert" class="empty:hidden">{#if error}<p class="font-semibold text-destructive">{error}</p>{/if}</div>

	<div class="flex flex-wrap items-center gap-4 rounded-xl border bg-card px-5 py-4">
		<div class="grid flex-1 basis-72 gap-0.5">
			<span class="font-semibold text-muted-foreground">{m.release_offered()}</span>
			<b class="text-2xl">{offered?.version ?? '—'}</b>
		</div>
		<p class="flex-1 basis-72 text-muted-foreground">{m.release_phones()}</p>
	</div>

	{#if shown.length}
		<div class="overflow-x-auto rounded-xl border bg-card">
			<Table.Root class="min-w-[640px]">
				<caption class="sr-only">{m.release_caption()}</caption>
				<Table.Header>
					<Table.Row>
						<Table.Head>{m.release_version()}</Table.Head>
						<Table.Head>{m.release_computers()}</Table.Head>
						<Table.Head>{m.release_state()}</Table.Head>
						<Table.Head><span class="sr-only">{m.coordinator_actions()}</span></Table.Head>
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#each shown as v (v.version)}
						<Table.Row>
							<Table.Head scope="row" class="align-top font-bold">{v.version}</Table.Head>
							<Table.Cell class="align-top">
								<dl class="grid grid-cols-[max-content_max-content] gap-x-4 gap-y-1">
									{#each Object.entries(v.targets).sort() as [target, f] (target)}
										<dt>{platformLabel(target)}</dt>
										<dd class="font-mono">{short(f.sha256)}</dd>
									{/each}
								</dl>
							</Table.Cell>
							<Table.Cell class="align-top">
								{#if v === offered}
									<span class="inline-flex rounded-full bg-success/15 px-2.5 py-0.5 font-bold text-success">{m.release_state_offered()}</span>
								{:else}
									<span class="inline-flex rounded-full bg-muted px-2.5 py-0.5 font-semibold">{m.release_state_new()}</span>
								{/if}
							</Table.Cell>
							<Table.Cell class="text-right align-top">
								{#if !v.published}<Button onclick={() => publish(v.version)}>{m.release_publish()}<span class="sr-only"> {v.version}</span></Button>{/if}
							</Table.Cell>
						</Table.Row>
					{/each}
				</Table.Body>
			</Table.Root>
		</div>
	{:else}
		<p class="rounded-xl border bg-card p-5 text-muted-foreground">{m.release_none()}</p>
	{/if}

	{#each rejected as r (r.folder)}
		<section aria-labelledby="rejected-{r.folder}" class="grid gap-1 rounded-xl border-2 border-warning bg-warning/10 px-4 py-3">
			<h3 id="rejected-{r.folder}" class="font-bold text-warning">{m.release_rejected({ folder: r.folder })}</h3>
			<p class="break-words">{r.reason}</p>
		</section>
	{/each}

	<p class="text-sm text-muted-foreground">{m.release_where()}</p>
</div>
