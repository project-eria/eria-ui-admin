<script lang="ts">
	// A server's name and color (NETWORK-PLAN §3.6): a fixed palette of named
	// colors, the chosen one written out, and how the server will show in the
	// list. The color only helps recognize a server; its name always goes with it.
	import { RadioGroup as RadioGroupPrimitive } from 'bits-ui';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { colorName, colorVar, palette } from './servers';
	import { m } from './paraglide/messages.js';

	let {
		name = $bindable(''),
		color = $bindable('blue'),
		error = '',
		/** Help under the name field (e.g. where the proposed name comes from). */
		help = '',
		id = 'server'
	}: { name?: string; color?: string; error?: string; help?: string; id?: string } = $props();

	let input = $state<HTMLInputElement | null>(null);

	export function focusName() {
		input?.focus();
	}
</script>

<Field.Field data-invalid={error ? true : undefined}>
	<Field.Label for="{id}-name">{m.server_name()}</Field.Label>
	<Input
		id="{id}-name"
		bind:ref={input}
		bind:value={name}
		maxlength={40}
		autocomplete="off"
		aria-describedby="{help ? `${id}-name-help ` : ''}{id}-name-error"
		aria-invalid={error ? 'true' : undefined}
	/>
	{#if help}<Field.Description id="{id}-name-help">{help}</Field.Description>{/if}
	<p class="font-semibold text-destructive empty:hidden" id="{id}-name-error" role="alert">{error}</p>
</Field.Field>
<Field.Set>
	<Field.Legend variant="label">{m.server_color()}</Field.Legend>
	<RadioGroupPrimitive.Root bind:value={color} class="flex flex-wrap gap-3 p-1">
		{#each palette as c (c)}
			<RadioGroupPrimitive.Item
				value={c}
				aria-label={colorName(c)}
				class="size-(--control-h) rounded-full border-2 border-transparent outline-offset-4 data-checked:ring-2 data-checked:ring-foreground data-checked:ring-offset-2 data-checked:ring-offset-background"
				style="background: {colorVar(c)}"
			/>
		{/each}
	</RadioGroupPrimitive.Root>
	<p>{m.server_color_chosen({ color: '' })}<strong>{colorName(color)}</strong></p>
</Field.Set>
<div class="flex items-center gap-3 rounded-lg bg-muted p-3">
	<span class="size-3.5 shrink-0 rounded-full" style="background: {colorVar(color)}" aria-hidden="true"></span>
	<span class="min-w-0 font-semibold break-words">{name.trim() || '…'}</span>
	<span class="text-sm text-muted-foreground">— {m.server_preview()}</span>
</div>
