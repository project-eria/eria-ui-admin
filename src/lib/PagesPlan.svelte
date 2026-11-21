<script lang="ts">
	// Map of the pages (App menu, Pages screen), for every theme: from the start
	// page, each page under the first one that opens it (its navigation elements
	// and groups of links), the pages no other opens apart. Choosing a page shows
	// what it is and its actions: open, edit, delete (asked first, with the links
	// that will go).
	import { goto } from '$app/navigation';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { app, deletePageAndLinks, startPage } from './state.svelte.ts';
	import { pagePlan, type PlanPage } from './theme';
	import { m } from './paraglide/messages.js';

	type Node = { page: PlanPage; children: Node[] };

	let chosen = $state('');
	let deleting = $state(false);
	let error = $state('');

	const plan = $derived(app.pagesPlan ? pagePlan(app.pages, startPage()?.id) : []);
	const byId = (id: string) => plan.find((p) => p.id === id);
	/** Titles of the pages that open this one. */
	const from = (id: string) => plan.filter((p) => p.links.includes(id)).map((p) => `« ${p.title} »`);
	const layoutName = (p: PlanPage) => (p.theme ? p.layout : p.layout === 'columns' ? m.page_layout_columns() : m.page_layout_grid());

	const tree = $derived.by((): { root: Node | null; lone: PlanPage[] } => {
		const start = plan.find((p) => p.start) ?? plan[0];
		if (!start) return { root: null, lone: [] };
		const seen = new Set([start.id]);
		const build = (p: PlanPage): Node => {
			const kids: PlanPage[] = [];
			for (const id of p.links) {
				const k = byId(id);
				if (k && !seen.has(k.id)) {
					seen.add(k.id);
					kids.push(k);
				}
			}
			return { page: p, children: kids.map(build) };
		};
		const root = build(start);
		return { root, lone: plan.filter((p) => !seen.has(p.id)) };
	});
	const current = $derived(byId(chosen));

	function leave(to: string) {
		app.pagesPlan = false;
		void goto(to);
	}

	async function remove() {
		const id = chosen;
		try {
			await deletePageAndLinks(id);
			chosen = '';
			if (location.pathname === `/page/${id}`) leave('/');
		} catch (e) {
			error = m.edit_failed({ detail: e instanceof Error ? e.message : String(e) });
		}
	}
</script>

{#snippet card(p: PlanPage)}
	<button
		class="grid min-h-11 min-w-36 rounded-lg border border-input bg-card px-3 py-2 text-start hover:bg-accent aria-pressed:border-primary aria-pressed:ring-2 aria-pressed:ring-primary"
		aria-pressed={chosen === p.id}
		onclick={() => (chosen = p.id)}
	>
		{#if p.start}<span class="text-xs font-semibold text-primary">{m.home_page_badge()}</span>{/if}
		<span class="font-semibold">{p.title}</span>
		<span class="text-sm text-muted-foreground">{layoutName(p)}</span>
	</button>
{/snippet}

{#snippet node(n: Node)}
	<li class="flex flex-wrap items-start gap-3">
		{@render card(n.page)}
		{#if n.children.length}
			<ul class="grid gap-3 border-s border-dashed border-input ps-3">
				{#each n.children as c (c.page.id)}{@render node(c)}{/each}
			</ul>
		{/if}
	</li>
{/snippet}

<Dialog.Root bind:open={app.pagesPlan} onOpenChange={(o) => o && ((chosen = ''), (error = ''))}>
	<Dialog.Content class="flex max-h-[85svh] w-[min(1000px,90vw)] flex-col gap-0 p-0 sm:max-w-none">
		<Dialog.Header class="border-b p-4">
			<Dialog.Title>{m.pages_plan()}</Dialog.Title>
			<Dialog.Description>{m.pages_plan_help()}</Dialog.Description>
		</Dialog.Header>
		<div class="min-h-0 flex-1 overflow-y-auto p-4">
			{#if tree.root}<ul>{@render node(tree.root)}</ul>{/if}
			{#if tree.lone.length}
				<section aria-labelledby="plan-lone" class="mt-6">
					<h3 id="plan-lone" class="mb-2 font-semibold">{m.pages_plan_lone()}</h3>
					<ul class="flex flex-wrap gap-3">{#each tree.lone as p (p.id)}<li>{@render card(p)}</li>{/each}</ul>
				</section>
			{/if}
		</div>
		<div class="flex flex-wrap items-center gap-2 border-t p-4">
			{#if current}
				<section aria-label={current.title} class="mr-auto flex flex-wrap items-center gap-2">
					<p>
						<strong>{current.title}</strong> · {layoutName(current)}{#if from(current.id).length} · {m.pages_plan_from({ pages: from(current.id).join(', ') })}{/if}
					</p>
					<Button variant="outline" onclick={() => leave(`/page/${current.id}`)}>{m.pages_plan_open()}</Button>
					<Button variant="outline" onclick={() => leave(`/page/${current.id}?edit`)}>{m.edit_page()}</Button>
					<Button variant="outline" class="border-destructive text-destructive" onclick={() => (deleting = true)}>{m.screen_delete()}</Button>
				</section>
			{:else}
				<span class="mr-auto"></span>
			{/if}
			<Button onclick={() => leave('/pages?new')}>{m.screen_new()}</Button>
			<div role="alert" class="w-full empty:hidden">{#if error}<p class="font-semibold text-destructive">{error}</p>{/if}</div>
		</div>
	</Dialog.Content>
</Dialog.Root>

<AlertDialog.Root bind:open={deleting}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{m.screen_confirm_delete({ title: current?.title ?? '' })}</AlertDialog.Title>
			<AlertDialog.Description>
				{m.pages_delete_text()}
				{#if current && from(current.id).length}{m.pages_delete_links({ pages: from(current.id).join(', ') })}{/if}
			</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{m.edit_cancel()}</AlertDialog.Cancel>
			<AlertDialog.Action variant="destructive" onclick={remove}>{m.screen_delete()}</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
