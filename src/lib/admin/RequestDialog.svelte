<script lang="ts">
	// Enrolling a terminal from its request (AUTH-DESIGN §1.2, design « Écrans
	// terminaux », sens inverse): the admin types the 5 characters shown on the
	// terminal's screen into that very request, which proves the terminal is
	// before their eyes. A new terminal gets its settings here; enrolling an
	// existing one again keeps its record. The terminal is active at once.
	import { tick, untrack } from 'svelte';
	import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import * as InputOTP from '#lib/components/ui/input-otp/index.js';
	import * as NativeSelect from '#lib/components/ui/native-select/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import { client, type PendingRequest, type Profile, type TerminalRecord } from '#lib/client/eria.ts';
	import { clock, levelLabel } from '#lib/time.ts';
	import { m } from '#lib/paraglide/messages.js';
	import ZoneInput from './ZoneInput.svelte';

	let {
		open,
		requests,
		request = '',
		existing = null,
		profiles,
		onclose,
		ondone
	}: {
		open: boolean;
		requests: PendingRequest[];
		/** The request chosen in the list ("" : chosen here). */
		request?: string;
		/** The terminal enrolled again (null: a new one). */
		existing?: TerminalRecord | null;
		profiles: Profile[];
		onclose: () => void;
		ondone: (t: TerminalRecord) => void;
	} = $props();

	const kinds = ['fixed', 'phone', 'computer'] as const;
	const kindName = (k: string) => (m as unknown as Record<string, () => string>)[`terminal_kind_${k}`]?.() ?? k;
	const time = (unix: number) => clock(unix);
	const describe = (r: PendingRequest) => [m.request_title({ time: time(r.created) }), r.device].filter(Boolean).join(' · ');

	let chosen = $state('');
	let code = $state('');
	let error = $state('');
	let busy = $state(false);
	let codeInput = $state<HTMLInputElement | null>(null);
	let draft = $state({ name: '', type: 'fixed' as TerminalRecord['type'], zone: '', floor: 1, roomOnly: false, owner: 0 });

	// Each opening starts afresh; the list, polled every 3 s, never resets what is typed.
	$effect(() => {
		if (!open) return;
		untrack(() => {
			chosen = request || requests[0]?.id || '';
			code = '';
			error = '';
			draft = { name: '', type: 'fixed', zone: '', floor: 1, roomOnly: false, owner: 0 };
			step = 1;
		});
	});
	const current = $derived(requests.find((r) => r.id === chosen));

	// A new terminal in two steps (critique F38): the code first, while the
	// request lasts; then its settings. Both go to auth at once, at the end.
	let step = $state(1);
	async function submit(e: SubmitEvent) {
		e.preventDefault();
		if (!existing && step === 1) {
			if (code.length < 5 || !chosen) return;
			step = 2;
			await tick();
			document.getElementById('req-name')?.focus();
			return;
		}
		busy = true;
		error = '';
		const fixed = draft.type === 'fixed';
		try {
			const t = await client.enroll(
				chosen,
				code,
				existing
					? { existing: existing.id }
					: {
							terminal: {
								name: draft.name.trim(),
								type: draft.type,
								zone: fixed ? draft.zone.trim() : '',
								floor: draft.floor,
								roomOnly: fixed && draft.roomOnly,
								owner: draft.type === 'phone' ? draft.owner : 0
							}
						}
			);
			ondone(t);
		} catch (err) {
			const text = err instanceof Error ? err.message : String(err);
			error = text === 'not found' ? m.enroll_admin_gone() : text === 'wrong code' ? m.enroll_admin_wrong() : text;
			code = '';
			step = 1; // back to the code: it is what was refused
		} finally {
			busy = false;
		}
		if (error) {
			await tick();
			codeInput?.focus(); // type it again at once
		}
	}
</script>

<Dialog.Root {open} onOpenChange={(o) => !o && !busy && onclose()}>
	<Dialog.Content class="max-h-[90svh] gap-5 overflow-x-hidden overflow-y-auto sm:max-w-lg">
		<Dialog.Header>
			<Dialog.Title class="text-xl">{existing ? m.reenroll_heading({ name: existing.name }) : m.enroll_admin_heading()}</Dialog.Title>
			{#if request && current}<Dialog.Description>{describe(current)}</Dialog.Description>{/if}
			{#if !existing && requests.length}<p class="text-sm text-muted-foreground">{m.server_step({ step })}</p>{/if}
		</Dialog.Header>
		{#if requests.length === 0}
			<p>{m.requests_none()}</p>
			<Dialog.Footer><Button onclick={onclose}>{m.enroll_close()}</Button></Dialog.Footer>
		{:else}
			<form onsubmit={submit} novalidate class="grid gap-5">
				{#if existing || step === 1}
				{#if !request}
					<Field.Field>
						<Field.Label for="req-pick">{m.enroll_admin_request()}</Field.Label>
						<NativeSelect.Root id="req-pick" bind:value={chosen} class="w-full">
							{#each requests as r (r.id)}<NativeSelect.Option value={r.id}>{describe(r)}</NativeSelect.Option>{/each}
						</NativeSelect.Root>
					</Field.Field>
				{/if}
				<Field.Field data-invalid={error ? true : undefined}>
					<Field.Label for="req-code">{m.enroll_admin_code()}</Field.Label>
					<InputOTP.Root
						inputId="req-code"
						bind:value={code}
						bind:inputRef={codeInput}
						maxlength={5}
						pattern="^[A-Za-z0-9]*$"
						pasteTransformer={(text) => text.replace(/[^A-Za-z0-9]/g, '').toUpperCase()}
						inputmode="text"
						autocapitalize="characters"
						autocomplete="off"
						spellcheck="false"
						aria-describedby={error ? 'req-error' : 'req-help'}
						aria-invalid={error ? 'true' : undefined}
					>
						{#snippet children({ cells })}
							<InputOTP.Group>
								{#each cells as cell, i (i)}<InputOTP.Slot {cell} class="size-12 font-mono text-2xl font-bold uppercase" aria-invalid={error ? 'true' : undefined} />{/each}
							</InputOTP.Group>
						{/snippet}
					</InputOTP.Root>
					{#if !error}<Field.Description id="req-help">{m.enroll_admin_code_help()}</Field.Description>{/if}
					<p id="req-error" role="alert" class="flex items-start gap-2 font-semibold text-destructive empty:hidden">
						{#if error}<CircleAlertIcon class="mt-0.5 size-5 shrink-0" aria-hidden="true" />{error}{/if}
					</p>
				</Field.Field>
				{/if}
				{#if !existing && step === 2}
					<Field.Group>
						<Field.Field>
							<Field.Label for="req-name">{m.terminal_name()}</Field.Label>
							<Input id="req-name" bind:value={draft.name} required autocomplete="off" />
						</Field.Field>
						<Field.Field>
							<Field.Label for="req-kind">{m.terminal_kind()}</Field.Label>
							<NativeSelect.Root id="req-kind" bind:value={draft.type} class="w-full">
								{#each kinds as k (k)}<NativeSelect.Option value={k}>{kindName(k)}</NativeSelect.Option>{/each}
							</NativeSelect.Root>
						</Field.Field>
						{#if draft.type === 'fixed'}
							<Field.Field>
								<Field.Label for="req-zone">{m.terminal_zone()}</Field.Label>
								<ZoneInput id="req-zone" bind:value={draft.zone} describedby="req-zone-help" />
								<Field.Description id="req-zone-help">{m.terminal_zone_help()}</Field.Description>
							</Field.Field>
							<Field.Field orientation="horizontal">
								<Switch id="req-room" bind:checked={draft.roomOnly} />
								<Field.Label for="req-room">{m.terminal_room_only()}</Field.Label>
							</Field.Field>
						{:else if draft.type === 'phone'}
							<Field.Field>
								<Field.Label for="req-owner">{m.terminal_owner()}</Field.Label>
								<NativeSelect.Root id="req-owner" value={String(draft.owner)} onchange={(e) => (draft.owner = Number(e.currentTarget.value))} class="w-full">
									<NativeSelect.Option value="0">{m.terminal_no_owner()}</NativeSelect.Option>
									{#each profiles as p (p.id)}<NativeSelect.Option value={String(p.id)}>{p.name}</NativeSelect.Option>{/each}
								</NativeSelect.Root>
							</Field.Field>
						{/if}
						<Field.Field>
							<Field.Label for="req-floor">{m.terminal_floor()}</Field.Label>
							<NativeSelect.Root id="req-floor" value={String(draft.floor)} onchange={(e) => (draft.floor = Number(e.currentTarget.value))} class="w-full" aria-describedby="req-floor-help">
								{#each [1, 2, 3, 4, 5, 6, 7, 8, 9] as f (f)}<NativeSelect.Option value={String(f)}>{levelLabel(f)}</NativeSelect.Option>{/each}
							</NativeSelect.Root>
							<Field.Description id="req-floor-help">{m.terminal_floor_help()}</Field.Description>
						</Field.Field>
					</Field.Group>
				{/if}
				<Dialog.Footer class="sm:justify-between">
					{#if !existing && step === 2}
						<Button type="button" variant="outline" disabled={busy} onclick={() => (step = 1)}>{m.wizard_back()}</Button>
						<Button type="submit" disabled={busy || draft.name.trim() === ''}>{m.enroll_admin_submit()}</Button>
					{:else}
						<Button type="button" variant="outline" disabled={busy} onclick={onclose}>{m.edit_cancel()}</Button>
						<Button type="submit" disabled={busy || code.length < 5 || !chosen}>{existing ? m.enroll_admin_submit() : m.wizard_next()}</Button>
					{/if}
				</Dialog.Footer>
			</form>
		{/if}
	</Dialog.Content>
</Dialog.Root>
