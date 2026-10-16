<script lang="ts">
	// First start: choose eria-ui-server, found on the LAN or typed.
	import { tick } from 'svelte';
	import { app, chooseServer } from './state.svelte.ts';
	import { m } from './paraglide/messages.js';

	let selected = $state('');
	let typed = $state('');
	let error = $state('');
	let busy = $state(false);
	let input: HTMLInputElement;

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		const url = typed.trim() || selected;
		if (!url) {
			error = m.server_choose();
			return;
		}
		busy = true;
		error = '';
		try {
			await chooseServer(url);
		} catch (err) {
			error = m.server_refused({ detail: String(err) });
			await tick();
			input.focus();
		} finally {
			busy = false;
		}
	}
</script>

<main id="content" class="server">
	<h1>{m.server_heading()}</h1>
	<form onsubmit={submit} novalidate>
		<!-- Always in the DOM so new servers are announced. -->
		<div role="status">
			{#if app.servers.length === 0}<p class="help">{m.server_searching()}</p>{/if}
		</div>
		{#if app.servers.length > 0}
			<fieldset>
				<legend>{m.server_found()}</legend>
				<div class="servers">
					{#each app.servers as server (server.url)}
						<label class="choice">
							<input type="radio" name="server" value={server.url} bind:group={selected} />
							<span>{server.name} <span class="url">{server.url}</span></span>
						</label>
					{/each}
				</div>
			</fieldset>
		{/if}

		<label for="address">{m.server_address()}</label>
		<input
			id="address"
			bind:this={input}
			bind:value={typed}
			type="url"
			inputmode="url"
			autocomplete="url"
			spellcheck="false"
			aria-describedby="address-help address-error"
			aria-invalid={error ? 'true' : undefined}
		/>
		<p id="address-help" class="help">{m.server_address_help()}</p>

		<p class="error" id="address-error" role="alert">{error}</p>

		<button type="submit" disabled={busy}>{m.server_submit()}</button>
	</form>
</main>

<style>
	.server {
		max-inline-size: 32rem;
		margin-inline: auto;
		padding: 2rem 1rem;
	}
	h1 {
		font-size: 1.75rem;
		margin-block-end: 1.5rem;
	}
	fieldset {
		border: 0;
		margin: 0 0 1.5rem;
		padding: 0;
	}
	legend,
	label[for='address'] {
		display: block;
		font-weight: 600;
		margin-block-end: 0.5rem;
	}
	.servers {
		display: grid;
		gap: 0.5rem;
	}
	/* The whole card is the radio's label: a big touch target. */
	.choice {
		display: flex;
		align-items: center;
		gap: 0.625rem;
		min-block-size: 3.5rem;
		padding: 0.5rem 0.875rem;
		border: 1px solid var(--eria-line);
		border-radius: var(--eria-radius);
		background: var(--eria-surface);
		font-weight: 600;
		cursor: pointer;
		overflow-wrap: anywhere;
	}
	.choice:has(:checked) {
		border: 2px solid var(--eria-ink);
	}
	.choice input {
		flex: none;
		inline-size: 1.25rem;
		block-size: 1.25rem;
		margin: 0;
		accent-color: var(--eria-ink);
	}
	.url {
		display: block;
		color: var(--eria-muted);
		font-weight: 400;
	}
	#address {
		box-sizing: border-box;
		inline-size: 100%;
		min-block-size: 3rem;
		padding: 0.5rem 0.75rem;
		border: 1px solid var(--eria-line);
		border-radius: calc(var(--eria-radius) - 0.25rem);
		background: var(--eria-surface);
		color: var(--eria-ink);
		font: inherit;
	}
	#address[aria-invalid='true'] {
		border: 2px solid var(--eria-danger);
	}
	.help {
		margin: 0.375rem 0 0;
		color: var(--eria-muted);
	}
	.error {
		min-block-size: 1.5rem;
		margin: 1rem 0;
		color: var(--eria-danger);
		font-weight: 600;
	}
	button {
		min-block-size: 3rem;
		padding-inline: 1.5rem;
		border: 0;
		border-radius: calc(var(--eria-radius) - 0.25rem);
		background: var(--eria-ink);
		color: var(--eria-surface);
		font: inherit;
		font-weight: 600;
		cursor: pointer;
	}
</style>
