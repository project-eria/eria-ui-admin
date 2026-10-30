<script lang="ts">
	// PIN entry (lot 21): one masked box per digit, 4 digits (AUTH-DESIGN §3.3). The real
	// field underneath stays a single input: paste and password managers work,
	// and it is a password field, so screen readers never speak the digits.
	import * as InputOTP from '#lib/components/ui/input-otp/index.js';

	let {
		id,
		value = $bindable(''),
		describedby,
		invalid = false,
		autocomplete = 'current-password',
		ref = $bindable(null)
	}: { id: string; value?: string; describedby?: string; invalid?: boolean; autocomplete?: 'current-password' | 'new-password'; ref?: HTMLInputElement | null } = $props();
</script>

<InputOTP.Root
	inputId={id}
	bind:value
	bind:inputRef={ref}
	maxlength={4}
	pattern="^[0-9]*$"
	inputmode="numeric"
	type="password"
	{autocomplete}
	aria-describedby={describedby}
	aria-invalid={invalid || undefined}
>
	{#snippet children({ cells })}
		<InputOTP.Group>
			{#each cells as cell, i (i)}
				<InputOTP.Slot {cell} masked aria-invalid={invalid || undefined} />
			{/each}
		</InputOTP.Group>
	{/snippet}
</InputOTP.Root>
