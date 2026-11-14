<script lang="ts">
	// Profils › Niveaux (admin session): the names of the levels 1 to 9, kept
	// by auth (AUTH-DESIGN §2.1), shown wherever a level appears. Display
	// only: the tokens and the rules carry the number; 0 is the administration.
	import { onMount } from 'svelte';
	import * as Table from '#lib/components/ui/table/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { client } from '#lib/client/eria.ts';
	import { levelNames, setLevelNames } from '#lib/levels.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';

	const detail = (e: unknown) => (e instanceof Error ? e.message : String(e));
	let error = $state('');
	let names = $state<string[]>([]);
	let levelsStatus = $state('');
	let levelsError = $state('');
	async function saveLevels(e: SubmitEvent) {
		e.preventDefault();
		levelsStatus = levelsError = '';
		const list = names.map((n, i) => ({ level: i, name: n.trim() })).filter((l) => l.level > 0 && l.name);
		try {
			await client.adminCall('PUT', '/v1/config/levels', list);
			setLevelNames(list);
			levelsStatus = m.levels_saved();
		} catch (err) {
			levelsError = m.levels_failed({ detail: detail(err) });
		}
	}


	onMount(async () => {
		try {
			setLevelNames(await client.levels());
		} catch (e) {
			error = m.load_error({ detail: detail(e) });
		}
		names = Array.from({ length: 10 }, (_, i) => levelNames[i] ?? '');
	});
</script>

<div class="grid gap-1">
	<h1 class="text-2xl font-bold">{m.levels_heading()}</h1>
	<p class="text-muted-foreground">{m.levels_help()}</p>
</div>
<div role="alert">{#if error}<p class="font-semibold text-destructive">{error}</p>{/if}</div>

<div class="rounded-lg border bg-card p-5">
	<form onsubmit={saveLevels} class="grid gap-3">
		<Table.Root>
			<Table.Header>
				<Table.Row>
					<Table.Head class="w-24">{m.profile_level()}</Table.Head>
					<Table.Head>{m.levels_name()}</Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				<Table.Row>
					<Table.Head scope="row">0</Table.Head>
					<Table.Cell>{m.level_admin()} <span class="text-muted-foreground">({m.levels_fixed()})</span></Table.Cell>
				</Table.Row>
				{#each names.slice(1) as _, j (j)}
					{@const i = j + 1}
					<Table.Row>
						<Table.Head scope="row">{i}</Table.Head>
						<Table.Cell>
							<Input id="level-{i}" bind:value={names[i]} maxlength={32} autocomplete="off" class="max-w-xs" aria-label={m.levels_name_of({ level: i })} aria-describedby="levels-help-empty" />
						</Table.Cell>
					</Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
		<p id="levels-help-empty" class="text-sm text-muted-foreground">{m.levels_empty()}</p>
		<div class="flex flex-wrap items-center gap-3">
			<Button type="submit">{m.levels_save()}</Button>
			<p role="status" class="font-semibold text-success empty:hidden">{levelsStatus}</p>
		</div>
		<p role="alert" class="font-semibold text-destructive empty:hidden">{levelsError}</p>
	</form>
</div>
