<script lang="ts">
	// A value typed from a WoT data schema: a field per simple type (or per
	// property of a simple object), JSON text for anything else.
	import { m } from './paraglide/messages.js';

	type Schema = {
		type?: string;
		title?: string;
		enum?: unknown[];
		minimum?: number;
		maximum?: number;
		unit?: string;
		properties?: Record<string, Schema>;
		required?: string[];
	};

	let { schema, id, label, value = $bindable() }: { schema: Schema; id: string; label: string; value: unknown } = $props();

	const simple = (s: Schema) => s.enum !== undefined || ['boolean', 'number', 'integer', 'string'].includes(s.type ?? '');
	const asObject = $derived(schema.type === 'object' && schema.properties && Object.values(schema.properties).every(simple));
	let text = $state(value === undefined ? '' : JSON.stringify(value, null, 2));
	let jsonError = $state('');

	function setJson(t: string) {
		text = t;
		try {
			value = t.trim() === '' ? undefined : JSON.parse(t);
			jsonError = '';
		} catch {
			jsonError = m.json_invalid();
		}
	}

	function setField(key: string | null, s: Schema, raw: string | boolean) {
		const v =
			typeof raw === 'boolean' ? raw : s.type === 'number' || s.type === 'integer' ? (raw === '' ? undefined : Number(raw)) : raw;
		if (key === null) value = v;
		else value = { ...((value as Record<string, unknown>) ?? {}), [key]: v };
	}
</script>

{#snippet field(fid: string, name: string, s: Schema, current: unknown, key: string | null)}
	{#if s.enum}
		<label for={fid}>{name}</label>
		<select id={fid} value={current ?? ''} onchange={(e) => setField(key, s, e.currentTarget.value)}>
			<option value="" disabled>{m.card_choose()}</option>
			{#each s.enum as option (String(option))}<option value={option}>{String(option)}</option>{/each}
		</select>
	{:else if s.type === 'boolean'}
		<label class="check" for={fid}>
			<input id={fid} type="checkbox" checked={current === true} onchange={(e) => setField(key, s, e.currentTarget.checked)} />
			{name}
		</label>
	{:else}
		<label for={fid}>{name}{s.unit ? ` (${s.unit})` : ''}</label>
		<input
			id={fid}
			type={s.type === 'number' || s.type === 'integer' ? 'number' : 'text'}
			step={s.type === 'integer' ? 1 : 'any'}
			min={s.minimum}
			max={s.maximum}
			value={current ?? ''}
			oninput={(e) => setField(key, s, e.currentTarget.value)}
			autocomplete="off"
		/>
	{/if}
{/snippet}

{#if asObject}
	<fieldset>
		<legend>{label}</legend>
		{#each Object.entries(schema.properties!) as [key, s] (key)}
			<div class="row">
				{@render field(`${id}-${key}`, (s.title ?? key) + (schema.required?.includes(key) ? ' *' : ''), s, (value as Record<string, unknown>)?.[key], key)}
			</div>
		{/each}
	</fieldset>
{:else if simple(schema)}
	<div class="row">{@render field(id, label, schema, value, null)}</div>
{:else}
	<div class="row">
		<label for={id}>{label} <span class="muted">(JSON)</span></label>
		<textarea
			{id}
			rows="4"
			spellcheck="false"
			value={text}
			oninput={(e) => setJson(e.currentTarget.value)}
			aria-invalid={jsonError ? 'true' : undefined}
			aria-describedby="{id}-error"
		></textarea>
		<p class="error" id="{id}-error">{jsonError}</p>
	</div>
{/if}

<style>
	fieldset {
		display: grid;
		gap: 0.5rem;
		margin: 0;
		padding: 0.5rem 0.75rem;
		border: 1px solid var(--eria-line);
		border-radius: calc(var(--eria-radius) - 0.25rem);
	}
	legend {
		font-weight: 600;
	}
	.row {
		display: grid;
		gap: 0.25rem;
	}
	label {
		font-weight: 600;
	}
	label.check {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		min-block-size: 2.75rem;
	}
	label.check input {
		inline-size: 1.25rem;
		block-size: 1.25rem;
	}
	input:not([type='checkbox']),
	select,
	textarea {
		min-block-size: 2.75rem;
		padding: 0.375rem 0.75rem;
		border: 1px solid var(--eria-line);
		border-radius: calc(var(--eria-radius) - 0.25rem);
		background: var(--eria-surface);
		color: var(--eria-ink);
		font: inherit;
	}
	textarea {
		font-family: ui-monospace, monospace;
	}
	textarea[aria-invalid='true'] {
		border: 2px solid var(--eria-danger);
	}
	.muted {
		color: var(--eria-muted);
		font-weight: 400;
	}
	.error {
		margin: 0;
		color: var(--eria-danger);
		font-weight: 600;
	}
	.error:empty {
		display: none;
	}
</style>
