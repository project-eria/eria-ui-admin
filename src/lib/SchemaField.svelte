<script lang="ts">
	// A value typed from a WoT data schema: a field per simple type (or per
	// property of a simple object), JSON text for anything else.
	import * as Field from '#lib/components/ui/field/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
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
		<Field.Field>
			<Field.Label for={fid}>{name}</Field.Label>
			<NativeSelect.Root id={fid} value={String(current ?? '')} onchange={(e) => setField(key, s, e.currentTarget.value)}>
				<NativeSelect.Option value="" disabled>{m.card_choose()}</NativeSelect.Option>
				{#each s.enum as option (String(option))}<NativeSelect.Option value={String(option)}>{String(option)}</NativeSelect.Option>{/each}
			</NativeSelect.Root>
		</Field.Field>
	{:else if s.type === 'boolean'}
		<Field.Field orientation="horizontal">
			<Checkbox id={fid} checked={current === true} onCheckedChange={(checked) => setField(key, s, checked)} />
			<Label for={fid}>{name}</Label>
		</Field.Field>
	{:else}
		<Field.Field>
			<Field.Label for={fid}>{name}{s.unit ? ` (${s.unit})` : ''}</Field.Label>
			<Input
				id={fid}
				type={s.type === 'number' || s.type === 'integer' ? 'number' : 'text'}
				step={s.type === 'integer' ? 1 : 'any'}
				min={s.minimum}
				max={s.maximum}
				value={current ?? ''}
				oninput={(e) => setField(key, s, e.currentTarget.value)}
				autocomplete="off"
			/>
		</Field.Field>
	{/if}
{/snippet}

{#if asObject}
	<Field.Set class="rounded-md border border-input p-3">
		<Field.Legend variant="label">{label}</Field.Legend>
		<Field.Group class="gap-3">
			{#each Object.entries(schema.properties!) as [key, s] (key)}
				{@render field(`${id}-${key}`, (s.title ?? key) + (schema.required?.includes(key) ? ' *' : ''), s, (value as Record<string, unknown>)?.[key], key)}
			{/each}
		</Field.Group>
	</Field.Set>
{:else if simple(schema)}
	{@render field(id, label, schema, value, null)}
{:else}
	<Field.Field data-invalid={jsonError ? true : undefined}>
		<Field.Label for={id}>{label} <span class="font-normal text-muted-foreground">(JSON)</span></Field.Label>
		<Textarea
			{id}
			rows={4}
			spellcheck="false"
			class="font-mono"
			value={text}
			oninput={(e) => setJson(e.currentTarget.value)}
			aria-invalid={jsonError ? 'true' : undefined}
			aria-describedby="{id}-error"
		/>
		<p class="font-semibold text-destructive empty:hidden" id="{id}-error">{jsonError}</p>
	</Field.Field>
{/if}
