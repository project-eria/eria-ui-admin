<script lang="ts">
	// The themes' versions (AUTH-DESIGN §3.6): those the coordinator downloaded
	// from the themes' CI; publishing one is an order the admin validates, its
	// archive's fingerprint in the facts. eria-ui-server then serves it.
	import { onMount } from 'svelte';
	import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
	import * as Table from '#lib/components/ui/table/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { client } from '#lib/client/eria.ts';
	import { act } from './coordinator.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { detail } from '#lib/errors.ts';

	interface Theme {
		id: string;
		published?: string;
		versions: { version: string; sha256: string }[];
	}

	let themes = $state<Theme[]>([]);
	let status = $state('');
	let error = $state('');
	const short = (sha: string) => sha.slice(0, 4) + ' ' + sha.slice(4, 8);

	onMount(load);

	async function load() {
		try {
			const out = (await client.coordinatorAction('readThemeReleases')) as { themes: Theme[] | null };
			themes = out.themes ?? [];
			error = '';
		} catch (e) {
			error = m.load_error({ detail: detail(e) });
		}
	}

	async function publish(id: string, version: string) {
		try {
			await act('publishTheme', { id, version });
			status = m.themes_published({ theme: id, version });
			await load();
		} catch (e) {
			error = m.command_failed({ label: `${id} ${version}`, detail: detail(e) });
		}
	}
</script>

<div class="grid gap-4">
	<div class="grid gap-1">
		<h2 class="text-lg font-bold">{m.themes_title()}</h2>
		<p class="text-muted-foreground">{m.themes_intro()}</p>
	</div>
	<p role="status" class="flex items-center gap-3 rounded-lg bg-success/15 px-4 py-3 font-semibold text-success empty:hidden">
		{#if status}<CircleCheckIcon class="size-6 shrink-0" aria-hidden="true" />{status}{/if}
	</p>
	<div role="alert" class="empty:hidden">{#if error}<p class="font-semibold text-destructive">{error}</p>{/if}</div>

	{#each themes as t (t.id)}
		<section aria-labelledby="theme-{t.id}" class="grid gap-3">
			<div class="flex flex-wrap items-center gap-4 rounded-xl border bg-card px-5 py-4">
				<h3 id="theme-{t.id}" class="flex-1 basis-40 text-xl font-bold">{t.id}</h3>
				<div class="grid flex-1 basis-72 gap-0.5">
					<span class="font-semibold text-muted-foreground">{m.themes_served()}</span>
					<b class="text-2xl">{t.published ?? '—'}</b>
				</div>
			</div>
			<div class="overflow-x-auto rounded-xl border bg-card">
				<Table.Root class="min-w-[520px]">
					<caption class="sr-only">{m.themes_caption({ theme: t.id })}</caption>
					<Table.Header>
						<Table.Row>
							<Table.Head>{m.release_version()}</Table.Head>
							<Table.Head>sha256</Table.Head>
							<Table.Head>{m.release_state()}</Table.Head>
							<Table.Head><span class="sr-only">{m.coordinator_actions()}</span></Table.Head>
						</Table.Row>
					</Table.Header>
					<Table.Body>
						{#each t.versions as v (v.version)}
							<Table.Row>
								<Table.Head scope="row" class="font-bold">{v.version}</Table.Head>
								<Table.Cell class="font-mono">{short(v.sha256)}</Table.Cell>
								<Table.Cell>
									{#if v.version === t.published}
										<span class="inline-flex rounded-full bg-success/15 px-2.5 py-0.5 font-bold text-success">{m.themes_state_served()}</span>
									{:else}
										<span class="inline-flex rounded-full bg-muted px-2.5 py-0.5 font-semibold">{m.release_state_new()}</span>
									{/if}
								</Table.Cell>
								<Table.Cell class="text-right">
									{#if v.version !== t.published}<Button onclick={() => publish(t.id, v.version)}>{m.release_publish()}<span class="sr-only"> {t.id} {v.version}</span></Button>{/if}
								</Table.Cell>
							</Table.Row>
						{/each}
					</Table.Body>
				</Table.Root>
			</div>
		</section>
	{:else}
		<p class="rounded-xl border bg-card p-5 text-muted-foreground">{m.themes_none()}</p>
	{/each}

	<p class="text-sm text-muted-foreground">{m.themes_where()}</p>
</div>
