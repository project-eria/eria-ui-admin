<script lang="ts">
	// A short row of steps (design « Moment YubiKey »): done ones in green
	// with a check, the current one filled, the next ones outlined. `warn`
	// marks the current step in the warning colour (the key not touched).
	import CheckIcon from '@lucide/svelte/icons/check';
	import { m } from './paraglide/messages.js';

	let { steps, current, warn = false }: { steps: string[]; current: number; warn?: boolean } = $props();
</script>

<ol aria-label={m.yk_steps()} class={['flex', steps.length > 2 ? 'gap-1.5 text-sm' : 'gap-2']}>
	{#each steps as label, i (i)}
		<li
			aria-current={i === current ? 'step' : undefined}
			class={[
				'flex flex-1 items-center gap-2 rounded-full py-2 font-semibold',
				steps.length > 2 ? 'px-2.5' : 'px-3',
				i < current && 'bg-success/15 text-success',
				i === current && !warn && 'bg-primary text-primary-foreground',
				i === current && warn && 'border-2 border-warning text-warning',
				i > current && 'border border-input font-normal text-muted-foreground'
			]}
		>
			{#if i < current}
				<CheckIcon class="size-5 shrink-0" aria-hidden="true" />
			{:else}
				<span
					aria-hidden="true"
					class={[
						'grid size-6 shrink-0 place-items-center rounded-full text-sm font-bold',
						i === current && !warn && 'bg-primary-foreground text-primary',
						i === current && warn && 'bg-warning text-primary-foreground',
						i > current && 'border border-input'
					]}>{i + 1}</span
				>
			{/if}
			{label}
		</li>
	{/each}
</ol>
