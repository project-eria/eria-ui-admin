<script lang="ts">
	// A page in the Base theme (PLAN §5.00): its functions on a grid or in
	// columns, and its edit mode. Editing works on a draft saved in one go;
	// widgets are inert meanwhile.
	import { onMount, tick } from 'svelte';
	import { page } from '$app/state';
	import { beforeNavigate, goto } from '$app/navigation';
	import { client, OpError, type Element, type Page, type Service } from '#lib/client/eria.ts';
	import { app } from '#lib/state.svelte.ts';
	import {
		actionable,
		baseOf,
		elementName,
		elementSpec,
		multiReading,
		serviceElement,
		serviceOf,
		sizeOf,
		variantsOf,
		withBase,
		type BaseOptions
	} from '#lib/elements.ts';
	import { m } from '#lib/paraglide/messages.js';
	import ThemePage from '#lib/ThemePage.svelte';
	import type { Variant } from '../../../widgets/base';
	import { propertyName } from '../../../widgets/capabilities';

	// The page from the terminal's resources, else asked to the server (a
	// shared page the admin edits without it being on this terminal).
	let fetched = $state<Page | null>(null);
	let missing = $state(false);
	const stored = $derived(app.pages.find((p) => p.id === page.params.id) ?? (fetched?.id === page.params.id ? fetched : undefined));
	onMount(load);

	async function load() {
		missing = false;
		if (app.pages.some((p) => p.id === page.params.id)) return;
		try {
			fetched = await client.page(page.params.id!);
		} catch {
			missing = true;
		}
	}

	let draft = $state<Page | null>(null); // edit mode when set
	const editing = $derived(draft !== null);
	const shown = $derived(draft ?? stored);
	const elements = $derived((shown?.elements ?? []).filter((e) => editing || !e.hidden));
	const columns = $derived((shown?.options?.base?.layout ?? 'grid') === 'columns');
	const dirty = $derived(draft !== null && JSON.stringify(draft) !== JSON.stringify(stored));
	const canEdit = $derived(app.me != null && (app.me.level ?? 9) < 9 && (!stored?.shared || app.me.level === 0));

	let announce = $state(''); // polite live region
	let error = $state('');
	let conflict = $state(false);
	let editButton = $state<HTMLButtonElement>();
	let editHeading = $state<HTMLHeadingElement>();

	const variantName: Record<Variant, () => string> = { tile: m.variant_tile, full: m.variant_full, value: m.variant_value };
	const capabilityName = (cap: string) => (m as unknown as Record<string, () => string>)[`cap_${cap}`]?.() ?? cap;
	const name = (e: Element) => elementName(e, app.services);
	const list = () => draft!.elements;

	// Coming from "create a page": open the edit mode at once.
	$effect(() => {
		if (stored && canEdit && !draft && page.url.searchParams.has('edit')) {
			void goto(`/page/${stored.id}`, { replaceState: true });
			void startEdit();
		}
	});

	// --- edit mode ---

	async function startEdit() {
		draft = structuredClone($state.snapshot(stored!)) as Page;
		error = '';
		conflict = false;
		announce = m.edit_started();
		await tick();
		editHeading?.focus();
	}

	async function stopEdit(message: string) {
		draft = null;
		error = '';
		conflict = false;
		announce = message;
		await tick();
		editButton?.focus();
	}

	async function save() {
		if (!draft!.title.trim()) {
			error = m.edit_title_required();
			return;
		}
		try {
			fetched = await client.savePage($state.snapshot(draft!) as Page);
			await stopEdit(m.edit_saved());
		} catch (e) {
			conflict = e instanceof OpError && e.message.includes('changed meanwhile');
			error = conflict ? m.edit_conflict() : m.edit_failed({ detail: e instanceof Error ? e.message : String(e) });
		}
	}

	async function reloadAfterConflict() {
		fetched = await client.page(draft!.id);
		await stopEdit(m.edit_reloaded());
	}

	async function deletePage() {
		if (!confirm(m.screen_confirm_delete({ title: stored!.title }))) return;
		try {
			await client.deletePage(stored!.id);
			draft = null;
			await goto('/pages');
		} catch (e) {
			error = m.edit_failed({ detail: e instanceof Error ? e.message : String(e) });
		}
	}

	// Moving keeps the focus on the button used, so it can be pressed again.
	async function move(i: number, delta: -1 | 1) {
		const all = list();
		const j = i + delta;
		if (j < 0 || j >= all.length) return;
		[all[i], all[j]] = [all[j], all[i]];
		announce = m.card_moved({ name: name(all[j]), position: j + 1, total: all.length });
		await tick();
		document.getElementById(`${delta < 0 ? 'up' : 'down'}-${all[j].id}`)?.focus();
	}

	async function remove(i: number) {
		const all = list();
		const [removed] = all.splice(i, 1);
		announce = m.card_removed({ name: name(removed) });
		await tick();
		const next = all[Math.min(i, all.length - 1)];
		(next ? document.getElementById(`set-${next.id}`) : document.getElementById('add-card'))?.focus();
	}

	beforeNavigate((nav) => {
		if (!dirty) return;
		if (nav.willUnload) nav.cancel(); // the window asks itself
		else if (!confirm(m.edit_leave())) nav.cancel();
	});

	// --- element dialog: settings of an element, or a new one ---

	let dialog = $state<HTMLDialogElement>();
	let target = $state<number | null>(null); // index edited; null = new element
	let form = $state<Element | null>(null);
	let newService = $state('');

	// showModal() after Svelte swapped the dialog content, or the element it
	// focused would be replaced and the focus lost.
	async function openSettings(i: number) {
		target = i;
		form = structuredClone($state.snapshot(list()[i])) as Element;
		await tick();
		dialog!.showModal();
	}

	// Esc or Cancel with unsaved settings: ask before losing them.
	const dialogDirty = () =>
		target !== null ? JSON.stringify($state.snapshot(form)) !== JSON.stringify($state.snapshot(list()[target])) : newService !== '';
	function closeDialog(e?: Event) {
		if (dialogDirty() && !confirm(m.card_discard())) {
			e?.preventDefault(); // keeps the dialog open (Esc)
			return;
		}
		dialog!.close();
	}

	async function openAdd() {
		target = null;
		form = null;
		newService = '';
		await tick();
		dialog!.showModal();
	}

	async function applyDialog(e: SubmitEvent) {
		e.preventDefault();
		let element: Element;
		if (target !== null) {
			element = form!;
			list()[target] = element;
			announce = m.card_updated({ name: name(element) });
		} else {
			const service = app.services.find((s) => s.id === newService);
			if (!service) return;
			element = serviceElement(service);
			list().push(element);
			announce = m.card_added({ name: name(element) });
		}
		dialog!.close();
		await tick();
		document.getElementById(`set-${element.id}`)?.focus();
	}

	// Services grouped by capability for the "add" list.
	const byCapability = $derived(
		Object.entries(
			app.services
				.filter((s) => s.capability !== 'generic')
				.reduce<Record<string, Service[]>>((groups, s) => {
					(groups[s.capability] ??= []).push(s);
					return groups;
				}, {})
		)
	);

	const setBase = (changes: BaseOptions) => form && (form = withBase(form, { ...baseOf(form), ...changes }));

	function setVariant(variant: Variant) {
		const service = form && serviceOf(form, app.services);
		if (service) setBase({ variant, size: variantsOf(service)[variant]![0] });
	}
</script>

{#if stored && app.themeManifest && !draft && !page.url.searchParams.has('edit')}
	<!-- The terminal's theme draws the page; editing happens in Base. -->
	<ThemePage page={stored} manifest={app.themeManifest} />
{:else if !stored}
	{#if missing}
		<h1>{m.screen_not_found()}</h1>
		<p><a href="/">{m.nav_home()}</a></p>
	{/if}
{:else}
	<div class="head">
		<h1>{shown!.title}</h1>
		{#if canEdit && !editing}
			<button bind:this={editButton} type="button" onclick={startEdit}>{m.edit_page()}</button>
		{/if}
	</div>

	<p class="vh" role="status">{announce}</p>

	{#if editing && draft}
		<section class="editbar" aria-labelledby="edit-heading">
			<h2 id="edit-heading" tabindex="-1" bind:this={editHeading}>{m.edit_heading()}</h2>
			<div class="fields">
				<label>{m.screen_title()} <input bind:value={draft.title} required autocomplete="off" /></label>
				<label
					>{m.page_layout()}
					<select
						value={draft.options?.base?.layout ?? 'grid'}
						onchange={(e) => (draft!.options = { ...draft!.options, base: { ...draft!.options?.base, layout: e.currentTarget.value } })}
					>
						<option value="grid">{m.page_layout_grid()}</option>
						<option value="columns">{m.page_layout_columns()}</option>
					</select>
				</label>
			</div>
			<div class="buttons">
				<button id="add-card" type="button" onclick={openAdd}>{m.card_add()}</button>
				<button type="button" class="primary" onclick={save}>{m.edit_save()}</button>
				<button type="button" onclick={() => stopEdit(m.edit_cancelled())}>{m.edit_cancel()}</button>
				<button type="button" class="danger" onclick={deletePage}>{m.screen_delete()}</button>
			</div>
			<div role="alert">
				{#if error}
					<p class="error">
						{error}
						{#if conflict}
							<button type="button" onclick={reloadAfterConflict}>{m.edit_reload()}</button>
						{/if}
					</p>
				{/if}
			</div>
		</section>
	{/if}

	{#if elements.length === 0}
		<p class="empty">{canEdit ? m.screen_empty_editable() : m.screen_empty()}</p>
	{/if}

	<ul class={columns ? 'columns' : 'card-grid'}>
		{#each elements as element, i (element.id)}
			{@const service = serviceOf(element, app.services)}
			{@const spec = service ? elementSpec(element, service) : undefined}
			{@const [w, h] = sizeOf(element)}
			<li class:editing style:grid-column={columns ? undefined : `span ${w}`} style:grid-row={columns ? undefined : `span ${h}`}>
				<div class="cell" inert={editing}>
					{#if element.type === 'app' && element.name === 'navigation'}
						<nav class="nav-widget" aria-label={name(element)}>
							<ul>
								{#each app.pages as p (p.id)}<li><a href="/page/{p.id}">{p.title}</a></li>{/each}
							</ul>
						</nav>
					{:else if spec}
						<svelte:element this={spec.tag} {...spec.props}></svelte:element>
					{:else}
						<!-- Gone from the network, or not shown by this theme. -->
						<div class="unavailable">
							<span class="label">{name(element)}</span>
							<span>{service || element.type === 'app' || element.type === 'event' ? m.element_unsupported() : m.card_unavailable()}</span>
						</div>
					{/if}
				</div>
				{#if editing}
					<div class="toolbar">
						<button id="set-{element.id}" type="button" onclick={() => openSettings(i)}
							>{m.card_settings()}<span class="vh"> {name(element)}</span></button
						>
						<button id="up-{element.id}" type="button" aria-disabled={i === 0} onclick={() => move(i, -1)}
							>{m.card_up()}<span class="vh"> {name(element)}</span></button
						>
						<button id="down-{element.id}" type="button" aria-disabled={i === elements.length - 1} onclick={() => move(i, 1)}
							>{m.card_down()}<span class="vh"> {name(element)}</span></button
						>
						<button type="button" onclick={() => remove(i)}>{m.card_remove()}<span class="vh"> {name(element)}</span></button>
					</div>
				{/if}
			</li>
		{/each}
	</ul>

	<!-- Esc handled on keydown: a second `cancel` in a row is not cancelable in Chromium. -->
	<dialog
		bind:this={dialog}
		aria-labelledby="card-dialog-title"
		oncancel={closeDialog}
		onkeydown={(e) => {
			if (e.key === 'Escape') {
				e.preventDefault();
				closeDialog();
			}
		}}
	>
		<form onsubmit={applyDialog}>
			{#if target !== null && form}
				{@const service = serviceOf(form, app.services)}
				{@const base = baseOf(form)}
				<h2 id="card-dialog-title">{m.card_settings_of({ name: name(form) })}</h2>
				<label
					>{m.card_label()}
					<input bind:value={form.label} placeholder={service?.label} autocomplete="off" aria-describedby="label-help" />
				</label>
				<p id="label-help" class="help">{m.card_label_help()}</p>
				<label class="check"><input type="checkbox" bind:checked={form.hidden} /> {m.element_hidden()}</label>
				{#if service && form.type === 'service'}
					{@const variants = variantsOf(service)}
					{@const variant = base.variant ?? (Object.keys(variants)[0] as Variant)}
					{@const [w, h] = sizeOf(form)}
					<label
						>{m.card_variant()}
						<select value={variant} onchange={(e) => setVariant(e.currentTarget.value as Variant)}>
							{#each Object.keys(variants) as v (v)}<option value={v}>{variantName[v as Variant]()}</option>{/each}
						</select>
					</label>
					<label
						>{m.card_size()}
						<select
							value={`${w}x${h}`}
							onchange={(e) => setBase({ size: e.currentTarget.value.split('x').map(Number) as [number, number] })}
						>
							{#each variants[variant] ?? [] as [vw, vh] (`${vw}x${vh}`)}
								<option value={`${vw}x${vh}`}>{m.card_size_value({ w: vw, h: vh })}</option>
							{/each}
						</select>
					</label>
					{#if multiReading(service)}
						<fieldset>
							<legend>{m.card_props()}</legend>
							{#each Object.keys(service.properties) as p (p)}
								<label class="check">
									<input
										type="checkbox"
										checked={!base.props?.length || base.props.includes(p)}
										onchange={(e) => {
											const all = Object.keys(service.properties);
											const current = base.props?.length ? base.props : all;
											const next = e.currentTarget.checked ? [...current, p] : current.filter((x) => x !== p);
											setBase({ props: all.filter((x) => next.includes(x)) });
										}}
									/>
									{propertyName(p)}
								</label>
							{/each}
						</fieldset>
					{/if}
					{#if actionable.has(service.capability)}
						<label class="check">
							<input
								type="checkbox"
								checked={base.confirm ?? service.capability === 'GarageDoor'}
								onchange={(e) => setBase({ confirm: e.currentTarget.checked })}
							/>
							{m.card_confirm()}
						</label>
					{/if}
				{/if}
				<div class="buttons">
					<button type="submit" class="primary">{m.card_apply()}</button>
					<button type="button" onclick={() => closeDialog()}>{m.edit_cancel()}</button>
				</div>
			{:else}
				<h2 id="card-dialog-title">{m.card_add()}</h2>
				<label
					>{m.card_service()}
					<select bind:value={newService} required>
						<option value="" disabled>{m.card_choose()}</option>
						{#each byCapability as [cap, services] (cap)}
							<optgroup label={capabilityName(cap)}>
								{#each services as s (s.id)}<option value={s.id}>{s.label}</option>{/each}
							</optgroup>
						{/each}
					</select>
				</label>
				<div class="buttons">
					<button type="submit" class="primary">{m.card_add()}</button>
					<button type="button" onclick={() => closeDialog()}>{m.edit_cancel()}</button>
				</div>
			{/if}
		</form>
	</dialog>
{/if}

<style>
	.head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		margin-block: 0.5rem 1.25rem;
	}
	h1 {
		font-size: 1.75rem;
		margin: 0;
	}
	button,
	input,
	select {
		min-block-size: 2.75rem;
		padding: 0.375rem 0.75rem;
		border: 1px solid var(--eria-line);
		border-radius: calc(var(--eria-radius) - 0.25rem);
		background: var(--eria-surface);
		color: var(--eria-ink);
		font: inherit;
	}
	button {
		cursor: pointer;
	}
	button[aria-disabled='true'] {
		cursor: not-allowed;
		color: var(--eria-muted);
	}
	.primary {
		background: var(--eria-ink);
		color: var(--eria-surface);
		border-color: transparent;
	}
	.danger {
		border-color: var(--eria-danger);
		color: var(--eria-danger);
	}
	.editbar {
		margin-block-end: 1.25rem;
		padding: 1rem;
		border: 2px dashed var(--eria-line);
		border-radius: var(--eria-radius);
		background: var(--eria-surface);
	}
	.editbar h2 {
		font-size: 1.125rem;
		margin-block-end: 0.75rem;
	}
	.fields,
	.buttons {
		display: flex;
		flex-wrap: wrap;
		gap: 0.75rem;
		align-items: end;
	}
	.buttons {
		margin-block-start: 0.75rem;
	}
	label {
		display: grid;
		gap: 0.25rem;
		font-weight: 600;
	}
	label.check {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		min-block-size: 2.75rem;
	}
	label.check input {
		min-block-size: auto;
		inline-size: 1.25rem;
		block-size: 1.25rem;
	}
	input,
	select {
		font-weight: 400;
	}
	.error {
		color: var(--eria-danger);
		font-weight: 600;
	}
	.empty,
	.help {
		color: var(--eria-muted);
	}
	.help {
		margin: 0;
	}
	li {
		display: flex;
		flex-direction: column;
		gap: 0.375rem;
	}
	.cell {
		flex: 1;
		min-block-size: 0;
	}
	.cell > :global(*) {
		block-size: 100%;
	}
	li.editing .cell {
		outline: 2px dashed var(--eria-line);
		outline-offset: 2px;
		border-radius: var(--eria-radius);
	}
	.toolbar {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem;
	}
	.toolbar button {
		flex: 1 1 auto;
		padding-inline: 0.5rem;
		font-size: 0.875rem;
	}
	.columns {
		columns: 18rem;
		column-gap: 0.75rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.columns > li {
		break-inside: avoid;
		margin-block-end: 0.75rem;
	}
	.nav-widget ul {
		display: grid;
		gap: 0.25rem;
		margin: 0;
		padding: 0.625rem 0.875rem;
		border: 1px solid var(--eria-line);
		border-radius: var(--eria-radius);
		background: var(--eria-surface);
		list-style: none;
	}
	.nav-widget a {
		display: block;
		min-block-size: 2.75rem;
		padding-block: 0.625rem;
		color: var(--eria-ink);
		font-weight: 600;
	}
	.unavailable {
		display: flex;
		flex-direction: column;
		justify-content: space-between;
		padding: 0.625rem 0.875rem;
		border: 1px dashed var(--eria-line);
		border-radius: var(--eria-radius);
		color: var(--eria-muted);
	}
	.unavailable .label {
		font-weight: 600;
		color: var(--eria-ink);
	}
	dialog {
		inline-size: min(30rem, calc(100vw - 2rem));
		padding: 1.25rem;
		border: 1px solid var(--eria-line);
		border-radius: var(--eria-radius);
		background: var(--eria-surface);
		color: var(--eria-ink);
	}
	dialog::backdrop {
		background: rgb(0 0 0 / 0.55);
	}
	dialog form {
		display: grid;
		gap: 0.75rem;
	}
	dialog h2 {
		font-size: 1.25rem;
	}
	fieldset {
		border: 0;
		margin: 0;
		padding: 0;
	}
	legend {
		font-weight: 600;
		margin-block-end: 0.25rem;
	}
</style>
