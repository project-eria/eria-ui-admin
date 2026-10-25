<script lang="ts">
	// Display options of this terminal (lib/display.svelte.ts): a Sheet, as the
	// other settings panels (A11Y-DECISIONS); each choice applies at once, so
	// closing never loses anything.
	import * as Sheet from '#lib/components/ui/sheet/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { display, isDefaultDisplay, resetDisplay, setDisplay, type Motion, type Scheme, type TextSize } from './display.svelte.ts';
	import { m } from './paraglide/messages.js';

	let { open = $bindable(false) }: { open?: boolean } = $props();

	const motions: { value: Motion; label: () => string }[] = [
		{ value: 'full', label: m.display_motion_full },
		{ value: 'calm', label: m.display_motion_calm },
		{ value: 'none', label: m.display_motion_none }
	];
	const schemes: { value: Scheme; label: () => string }[] = [
		{ value: 'aspect', label: m.display_scheme_aspect },
		{ value: 'light', label: m.display_scheme_light },
		{ value: 'dark', label: m.display_scheme_dark }
	];
	const sizes: { value: TextSize; label: () => string }[] = [
		{ value: 'normal', label: m.display_text_normal },
		{ value: 'large', label: m.display_text_large },
		{ value: 'xlarge', label: m.display_text_xlarge }
	];
</script>

{#snippet choices<T extends string>(id: string, legend: string, items: { value: T; label: () => string }[], value: T, set: (v: T) => void, help?: string)}
	<Field.Set>
		<Field.Legend variant="label" id="{id}-legend">{legend}</Field.Legend>
		<ToggleGroup.Root
			type="single"
			variant="outline"
			class="flex-wrap"
			{value}
			onValueChange={(v) => v && set(v as T)}
			aria-labelledby="{id}-legend"
			aria-describedby={help ? `${id}-help` : undefined}
		>
			{#each items as item (item.value)}
				<ToggleGroup.Item value={item.value}>{item.label()}</ToggleGroup.Item>
			{/each}
		</ToggleGroup.Root>
		{#if help}<Field.Description id="{id}-help">{help}</Field.Description>{/if}
	</Field.Set>
{/snippet}

<Sheet.Root bind:open>
	<Sheet.Content side="right" class="flex flex-col gap-4 overflow-y-auto">
		<Sheet.Header>
			<Sheet.Title>{m.display_title()}</Sheet.Title>
			<Sheet.Description>{m.display_description()}</Sheet.Description>
		</Sheet.Header>
		<Field.Group class="px-4">
			{@render choices('d-motion', m.display_motion(), motions, display.motion, (motion) => setDisplay({ motion }), m.display_motion_help())}
			{@render choices('d-scheme', m.display_scheme(), schemes, display.scheme, (scheme) => setDisplay({ scheme }))}
			{@render choices('d-text', m.display_text(), sizes, display.text, (text) => setDisplay({ text }))}
			<Field.Field orientation="horizontal">
				<Field.Content>
					<Field.Label for="d-contrast">{m.display_contrast()}</Field.Label>
					<Field.Description id="d-contrast-help">{m.display_contrast_help()}</Field.Description>
				</Field.Content>
				<Switch
					id="d-contrast"
					checked={display.contrast}
					onCheckedChange={(contrast) => setDisplay({ contrast })}
					aria-describedby="d-contrast-help"
				/>
			</Field.Field>
		</Field.Group>
		<Sheet.Footer class="mt-auto flex-row justify-between">
			<Button variant="outline" disabled={isDefaultDisplay()} onclick={resetDisplay}>{m.display_reset()}</Button>
			<Sheet.Close>
				{#snippet child({ props })}<Button {...props}>{m.display_done()}</Button>{/snippet}
			</Sheet.Close>
		</Sheet.Footer>
	</Sheet.Content>
</Sheet.Root>
