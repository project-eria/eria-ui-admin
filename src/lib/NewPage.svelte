<script lang="ts">
	// « Nouvelle page » (board 6C): a page of the profile shown, in its theme and
	// aspect; only its layout, then its title, are asked. Opened from the Pages
	// dialog and the App menu (app.newPage).
	import { goto } from '$app/navigation';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as RadioGroup from '#lib/components/ui/radio-group/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { client } from './client/eria';
	import { app, shownProfile, startPage } from './state.svelte.ts';
	import { aspects } from './themes';
	import { layoutsOf } from './theme';
	import { m } from './paraglide/messages.js';

	const steps = [m.wizard_layout, m.wizard_title];
	let step = $state(0);
	let layout = $state('');
	let title = $state('');
	let error = $state('');
	let stepHeading = $state<HTMLElement | null>(null);

	const profile = $derived(shownProfile());
	// ponytail: without profiles (an older server), the start page's theme and aspect.
	const theme = $derived(profile?.theme ?? startPage()?.theme ?? '');
	const aspect = $derived(profile?.aspect ?? startPage()?.aspect ?? 'ardoise');
	const manifest = $derived(theme ? app.themes[theme] : undefined);
	const themeName = $derived(theme ? (manifest?.name ?? theme) : 'Base');
	const aspectName = $derived(theme ? (manifest?.aspects?.find((a) => a.id === aspect)?.name ?? aspect) : (aspects.find((a) => a.id === aspect)?.name() ?? aspect));
	const layouts = $derived(
		theme
			? (manifest ? layoutsOf(manifest) : []).map((id) => ({ id, name: id.charAt(0).toUpperCase() + id.slice(1), help: '' }))
			: [
					{ id: 'grid', name: m.page_layout_grid(), help: m.page_layout_grid_help() },
					{ id: 'columns', name: m.page_layout_columns(), help: m.page_layout_columns_help() }
				]
	);

	// Each opening starts over, at the first layout.
	$effect(() => {
		if (!app.newPage) return;
		step = 0;
		title = '';
		error = '';
		layout = layouts[0]?.id ?? '';
	});

	// The step heading takes the focus, so a screen reader hears where it is.
	async function go(to: number) {
		step = to;
		error = '';
		await Promise.resolve();
		stepHeading?.focus();
	}

	async function create(e: SubmitEvent) {
		e.preventDefault();
		if (step === 0) return go(1);
		if (!title.trim()) return void (error = m.edit_title_required());
		try {
			const page = await client.savePage({ title: title.trim(), theme, aspect, layout, elements: [], options: {}, terminalProfile: profile?.id });
			app.newPage = false;
			await goto(`/page/${page.id}?edit`);
		} catch (err) {
			error = m.edit_failed({ detail: err instanceof Error ? err.message : String(err) });
		}
	}
</script>

<Dialog.Root bind:open={app.newPage}>
	<Dialog.Content class="sm:max-w-lg">
		<form onsubmit={create} class="grid gap-4" novalidate>
			<Dialog.Header>
				<Dialog.Title>{m.screen_new()}</Dialog.Title>
				<ol class="flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground">
					{#each steps as s, i (i)}
						<li aria-current={i === step ? 'step' : undefined} class={i === step ? 'font-semibold text-foreground' : ''}>
							{i + 1}. {s()}{#if i < step}<span aria-hidden="true"> ✓</span><span class="sr-only"> {m.wizard_done()}</span>{/if}
						</li>
					{/each}
				</ol>
			</Dialog.Header>
			<p class="rounded-md bg-muted p-3">
				{profile ? m.page_new_profile({ name: profile.name, theme: themeName, aspect: aspectName }) : `${themeName} · ${aspectName}`}
			</p>

			{#if step === 0}
				<Field.Set>
					<Field.Legend bind:ref={stepHeading} tabindex={-1}>{m.wizard_layout()}</Field.Legend>
					<RadioGroup.Root bind:value={layout} class="grid gap-2">
						{#each layouts as l (l.id)}
							<Label for="layout-{l.id}" class="flex items-center gap-3 rounded-lg border border-input p-3 font-normal has-data-checked:border-primary has-data-checked:ring-1 has-data-checked:ring-primary">
								<RadioGroup.Item value={l.id} id="layout-{l.id}" aria-describedby={l.help ? `layout-${l.id}-help` : undefined} />
								<span class="grid">
									<span class="font-semibold">{l.name}</span>
									{#if l.help}<span id="layout-{l.id}-help" class="text-muted-foreground">{l.help}</span>{/if}
								</span>
							</Label>
						{/each}
					</RadioGroup.Root>
				</Field.Set>
				<p class="text-muted-foreground">{m.wizard_fixed()}</p>
			{:else}
				<Field.Field data-invalid={error ? true : undefined}>
					<Field.Label for="new-title">{m.screen_title()}</Field.Label>
					<Input id="new-title" bind:value={title} required autocomplete="off" aria-describedby="new-title-error" aria-invalid={error ? true : undefined} />
				</Field.Field>
			{/if}
			<p id="new-title-error" role="alert" class="font-semibold text-destructive empty:hidden">{error}</p>

			<Dialog.Footer>
				{#if step > 0}<Button type="button" variant="outline" onclick={() => go(0)}>{m.wizard_back()}</Button>{:else}<Button type="button" variant="outline" onclick={() => (app.newPage = false)}>{m.edit_cancel()}</Button>{/if}
				<Button type="submit" disabled={step === 0 && !layout}>{step === 0 ? m.wizard_next() : m.screen_create()}</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
