<script lang="ts">
	// Terminals (admin, PLAN §5.5): name, type, aspect of the Base theme, and
	// the shared pages each one shows, in order. Found by their short code.
	import { onMount, tick } from 'svelte';
	import { client, type Page, type Terminal } from '#lib/client/eria.ts';
	import { aspects } from '#lib/themes.ts';
	import { m } from '#lib/paraglide/messages.js';

	const types = ['watch', 'phone', 'tablet', 'wall-tablet', 'desktop', 'tv'];
	const typeName = (t: string) => (m as unknown as Record<string, () => string>)[`type_${t.replace('-', '_')}`]?.() ?? t;

	type ThemeInfo = Awaited<ReturnType<typeof client.themes>>[number];
	let themes = $state<ThemeInfo[]>([]);
	let terminals = $state<Terminal[]>([]);
	let shared = $state<Page[]>([]);
	let status = $state('');
	let error = $state('');

	onMount(load);

	async function load() {
		try {
			[terminals, shared, themes] = await Promise.all([
				client.terminals(),
				client.pages().then((l) => l.filter((p) => p.shared)),
				client.themes()
			]);
		} catch (e) {
			error = m.load_error({ detail: e instanceof Error ? e.message : String(e) });
		}
	}

	function togglePage(t: Terminal, id: string, on: boolean) {
		t.pages = on ? [...t.pages, id] : t.pages.filter((p) => p !== id);
	}

	async function move(t: Terminal, i: number, delta: -1 | 1) {
		const j = i + delta;
		if (j < 0 || j >= t.pages.length) return;
		[t.pages[i], t.pages[j]] = [t.pages[j], t.pages[i]];
		status = m.card_moved({ name: titleOf(t.pages[j]), position: j + 1, total: t.pages.length });
		await tick();
		document.getElementById(`${delta < 0 ? 'up' : 'down'}-${t.id}-${t.pages[j]}`)?.focus();
	}

	// Aspects of the chosen theme: Base's, or those of its theme.json.
	const aspectsOf = (theme: string) =>
		theme ? (themes.find((t) => t.id === theme)?.aspects ?? []).map((a) => ({ id: a.id, name: () => a.name })) : aspects;

	const titleOf = (id: string) => shared.find((p) => p.id === id)?.title ?? id;

	async function save(e: SubmitEvent, t: Terminal) {
		e.preventDefault();
		error = '';
		try {
			const { id, name, type, theme, aspect, pages } = $state.snapshot(t);
			Object.assign(t, await client.configureTerminal({ id, name, type, theme, aspect, pages }));
			status = m.terminal_saved({ name: t.name || t.code });
		} catch (err) {
			error = m.edit_failed({ detail: err instanceof Error ? err.message : String(err) });
		}
	}

	async function forget(t: Terminal) {
		if (!confirm(m.terminal_confirm_forget({ name: t.name || t.code }))) return;
		try {
			await client.forgetTerminal(t.id);
			terminals = terminals.filter((x) => x.id !== t.id);
			status = m.terminal_forgotten({ name: t.name || t.code });
		} catch (err) {
			error = m.edit_failed({ detail: err instanceof Error ? err.message : String(err) });
		}
	}
</script>

<h1>{m.nav_terminals()}</h1>
<p class="vh" role="status">{status}</p>
<div role="alert">{#if error}<p class="error">{error}</p>{/if}</div>

{#each terminals as t (t.id)}
	<section aria-labelledby="t-{t.id}">
		<h2 id="t-{t.id}">{t.name || m.terminal_unnamed()} <span class="code">{t.code}</span></h2>
		<p class="muted">{m.terminal_last_seen({ date: new Date(t.lastSeen * 1000).toLocaleString() })}</p>
		<form onsubmit={(e) => save(e, t)}>
			<div class="fields">
				<label>{m.terminal_name()} <input bind:value={t.name} autocomplete="off" /></label>
				<label
					>{m.terminal_type()}
					<select bind:value={t.type}>
						<option value="">{m.terminal_type_auto({ type: t.detectedType ? typeName(t.detectedType) : '?' })}</option>
						{#each types as type (type)}<option value={type}>{typeName(type)}</option>{/each}
					</select>
				</label>
				<label
					>{m.terminal_theme()}
					<select bind:value={t.theme} onchange={() => (t.aspect = '')}>
						<option value="">{m.theme_base()}</option>
						{#each themes as th (th.id)}
							<option value={th.id} disabled={!!th.error}
								>{th.error ? m.theme_broken({ name: th.id }) : th.report ? th.name : m.pack_unverified({ name: th.name })}</option
							>
						{/each}
					</select>
				</label>
				<label
					>{m.terminal_aspect()}
					<select bind:value={t.aspect}>
						{#each aspectsOf(t.theme) as a, i (a.id)}<option value={i === 0 ? '' : a.id}>{a.name()}</option>{/each}
					</select>
				</label>
			</div>
			<fieldset>
				<legend>{m.terminal_pages()}</legend>
				{#if shared.length === 0}<p class="muted">{m.terminal_no_shared_pages()}</p>{/if}
				{#each shared as p (p.id)}
					<label class="check">
						<input type="checkbox" checked={t.pages.includes(p.id)} onchange={(e) => togglePage(t, p.id, e.currentTarget.checked)} />
						{p.title}
					</label>
				{/each}
			</fieldset>
			{#if t.pages.length > 1}
				<h3>{m.terminal_order()}</h3>
				<ol>
					{#each t.pages as id, i (id)}
						<li>
							<span>{titleOf(id)}</span>
							<button id="up-{t.id}-{id}" type="button" aria-disabled={i === 0} onclick={() => move(t, i, -1)}
								>{m.card_up()}<span class="vh"> {titleOf(id)}</span></button
							>
							<button id="down-{t.id}-{id}" type="button" aria-disabled={i === t.pages.length - 1} onclick={() => move(t, i, 1)}
								>{m.card_down()}<span class="vh"> {titleOf(id)}</span></button
							>
						</li>
					{/each}
				</ol>
			{/if}
			<div class="buttons">
				<button type="submit" class="primary">{m.edit_save()}<span class="vh"> {t.name || t.code}</span></button>
				<button type="button" class="danger" onclick={() => forget(t)}>{m.terminal_forget()}<span class="vh"> {t.name || t.code}</span></button>
			</div>
		</form>
	</section>
{/each}

<style>
	h1 {
		font-size: 1.75rem;
		margin-block: 0.5rem 1rem;
	}
	section {
		margin-block-end: 1.5rem;
		padding: 1rem;
		border: 1px solid var(--eria-line);
		border-radius: var(--eria-radius);
		background: var(--eria-surface);
	}
	h2 {
		font-size: 1.25rem;
		margin: 0;
	}
	h3 {
		font-size: 1rem;
	}
	.code {
		margin-inline-start: 0.5rem;
		letter-spacing: 0.15em;
		color: var(--eria-muted);
	}
	.muted {
		color: var(--eria-muted);
	}
	.error {
		color: var(--eria-danger);
		font-weight: 600;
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
		font-weight: 400;
	}
	fieldset {
		border: 0;
		margin: 0.75rem 0 0;
		padding: 0;
	}
	legend {
		font-weight: 600;
	}
	ol {
		display: grid;
		gap: 0.25rem;
		padding-inline-start: 1.5rem;
	}
	ol li span {
		margin-inline-end: 0.5rem;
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
	label.check input {
		min-block-size: auto;
		inline-size: 1.25rem;
		block-size: 1.25rem;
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
</style>
