<script lang="ts">
	// Accepting the models some objects announce (adopt again): what would
	// change, said before, function by function; never blind. One object from
	// its sheet, or every object waiting from the Objets list.
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { client, type Rule, type ThingRights } from '#lib/client/eria.ts';
	import { functionLabel } from '#lib/grants.ts';
	import { detail } from '#lib/errors.ts';
	import { m } from '#lib/paraglide/messages.js';

	// things: the objects asked for, null closes; done and failed say the outcome.
	let { things = $bindable(null), done, failed }: { things: ThingRights[] | null; done: (text: string) => void; failed: (text: string) => void } = $props();

	const levelText = (l: number) => (l === 0 ? m.rights_nobody() : String(l));
	// The functions without an own rule whose default changes, from → to.
	const NONE_RULE: Rule = { l: [0, 0, 0] };
	function modelChanges(t: ThingRights) {
		return t.functions
			.filter((k) => !t.rules[k])
			.map((k) => ({ key: k, from: t.defaults[k] ?? NONE_RULE, to: t.seenDefaults?.[k] ?? NONE_RULE }))
			.filter((c) => JSON.stringify(c.from.l) !== JSON.stringify(c.to.l) || (c.from.c ?? '') !== (c.to.c ?? ''));
	}
	// Grouped for several devices: one line per function and change.
	function changeLines(list: ThingRights[]) {
		const lines = new Map<string, { key: string; from: Rule; to: Rule; n: number }>();
		for (const t of list)
			for (const c of modelChanges(t)) {
				const id = JSON.stringify([c.key, c.from, c.to]);
				const line = lines.get(id) ?? { ...c, n: 0 };
				line.n++;
				lines.set(id, line);
			}
		return [...lines.values()].sort((a, b) => a.key.localeCompare(b.key));
	}
	const ruleLine = (r: Rule) => (r.l.every((l) => l === 0) ? m.rights_nobody() : r.l.map(levelText).join(' · '));
	// An auth before 0.2.12 gives no preview: never accept blind.
	const noPreview = (list: ThingRights[]) => list.some((t) => t.seenDefaults === undefined);
	async function accept() {
		const list = things!;
		things = null;
		try {
			for (const t of list) await client.adoptThing(t.id);
			done(m.rights_models_accepted({ n: list.length }));
		} catch (e) {
			failed(m.rights_failed({ detail: detail(e) }));
		}
	}
</script>

<Dialog.Root open={things !== null} onOpenChange={(o) => !o && (things = null)}>
	<Dialog.Content class="sm:max-w-2xl">
		{#if things}
			{@const list = things}
			{@const lines = changeLines(list)}
			<Dialog.Header>
				<Dialog.Title>{m.rights_models_heading()}</Dialog.Title>
				<Dialog.Description>{list.length === 1 ? (list[0].title || list[0].id) : m.rights_models_text({ n: list.length })}</Dialog.Description>
			</Dialog.Header>
			{#if noPreview(list)}
				<p role="alert" class="font-semibold text-destructive">{m.rights_models_no_preview()}</p>
			{:else if lines.length}
				<p>{m.rights_models_changes()}</p>
				<div class="max-h-80 overflow-y-auto rounded-lg border">
					<table class="w-full text-left">
						<thead class="text-sm text-muted-foreground">
							<tr>
								<th scope="col" class="px-3 py-2 font-semibold">{m.rights_function()}</th>
								<th scope="col" class="px-3 py-2 font-semibold">{m.models_before()}</th>
								<th scope="col" class="px-3 py-2 font-semibold">{m.models_after()}</th>
								{#if list.length > 1}<th scope="col" class="px-3 py-2 font-semibold">{m.models_things()}</th>{/if}
							</tr>
						</thead>
						<tbody>
							{#each lines as l (JSON.stringify([l.key, l.from, l.to]))}
								<tr class="border-t">
									<th scope="row" class="px-3 py-2 font-semibold">{functionLabel(l.key)}</th>
									<td class="px-3 py-2">{ruleLine(l.from)}</td>
									<td class="px-3 py-2 font-semibold">{ruleLine(l.to)}</td>
									{#if list.length > 1}<td class="px-3 py-2">{l.n}</td>{/if}
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
				<p class="text-sm text-muted-foreground">{m.rights_models_kept()}</p>
			{:else}
				<p>{m.rights_models_nothing()}</p>
			{/if}
			<Dialog.Footer>
				<Button variant="outline" onclick={() => (things = null)}>{m.cancel()}</Button>
				<Button onclick={accept} disabled={noPreview(list)}>{m.rights_models_accept_ok()}</Button>
			</Dialog.Footer>
		{/if}
	</Dialog.Content>
</Dialog.Root>
