<script lang="ts">
	// The guided restore of auth (design « Restaurer auth », AUTH-DESIGN
	// §4.2): shown when auth no longer answers. Two orders validated on the
	// admin's phone: the backup to eria-auth on a node (the old one known
	// stopped), then the fingerprint the admin read on that node itself.
	// The coordinator's copy of the new key is never shown before it is typed.
	import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
	import CircleIcon from '@lucide/svelte/icons/circle';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { act, coordinator } from './coordinator.svelte.ts';
	import { ago, dateTime } from '#lib/time.ts';
	import { m } from '#lib/paraglide/messages.js';

	let { lastBackup, coordinatorNode, onerror }: { lastBackup?: number; coordinatorNode?: string; onerror: (text: string) => void } = $props();

	interface Report {
		node: string;
		nodes?: string[] | null;
		missedNodes?: string[] | null;
		devices?: string[] | null;
		missedDevices?: string[] | null;
	}
	type Step =
		| { at: 'choose'; node: string; stopped: boolean }
		| { at: 'fingerprint'; node: string; typed: string }
		| { at: 'done'; report: Report }
		| { at: 'differs'; node: string; typed: string; received: string };
	let step = $state<Step | null>(null);
	const detail = (e: unknown) => (e instanceof Error ? e.message : String(e));
	const AUTH = 'eria-auth';

	// The node where auth ran: one with eria-auth that is down.
	const old = $derived(
		Object.entries(coordinator.nodes).find(([, n]) => n.apps?.[AUTH] && n.status === 'down')?.[0] ?? ''
	);
	// Candidates: reachable, eria-auth deployed there, never the coordinator's node.
	const candidates = $derived(
		Object.entries(coordinator.nodes)
			.filter(([name, n]) => n.status !== 'down' && n.apps?.[AUTH] && name !== coordinatorNode)
			.map(([name]) => name)
			.sort()
	);

	function open() {
		step = { at: 'choose', node: candidates[0] ?? '', stopped: false };
	}

	async function restore(e: SubmitEvent) {
		e.preventDefault();
		if (step?.at !== 'choose') return;
		const { node, stopped } = step;
		step = null;
		try {
			await act('restoreAuth', { node, old, stopped });
			step = { at: 'fingerprint', node, typed: '' };
		} catch (err) {
			onerror(m.command_failed({ label: m.restore_title(), detail: detail(err) }));
		}
	}

	async function sign(e: SubmitEvent) {
		e.preventDefault();
		if (step?.at !== 'fingerprint') return;
		const { node } = step;
		const typed = step.typed.trim();
		step = null;
		try {
			const report = (await act('authKeyset', { node, fingerprint: typed })) as Report;
			step = { at: 'done', report };
		} catch (err) {
			// The coordinator names the key it received once they differ, never before.
			const received = /answered (\S+),/.exec(detail(err))?.[1];
			if (received) step = { at: 'differs', node, typed, received };
			else onerror(m.command_failed({ label: m.restore_title(), detail: detail(err) }));
		}
	}

	const list = (v?: string[] | null) => v ?? [];
</script>

<section aria-labelledby="restore-down" class="grid gap-3 rounded-xl border-2 border-warning bg-warning/10 px-5 py-4">
	<div class="flex flex-wrap items-start justify-between gap-3">
		<div class="grid min-w-0 flex-[1_1_420px] gap-1">
			<h3 id="restore-down" class="text-lg font-bold text-warning">{m.restore_down_title()}</h3>
			<p>{m.restore_down_text()}</p>
		</div>
		<Button onclick={open}>{m.restore_open()}</Button>
	</div>
	<dl class="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-5 gap-y-1.5">
		<dt class="text-muted-foreground">{m.restore_last_backup()}</dt>
		<dd>{lastBackup ? `${dateTime(lastBackup / 1000)} (${ago(lastBackup / 1000)})` : m.restore_no_backup()}</dd>
	</dl>
	<p class="text-sm text-muted-foreground">{m.restore_wait_hint()}</p>
</section>

<Dialog.Root open={step?.at === 'choose'} onOpenChange={(o) => !o && (step = null)}>
	<Dialog.Content>
		{#if step?.at === 'choose'}
			<form onsubmit={restore} class="grid gap-4">
				<Dialog.Header>
					<Dialog.Title>{m.restore_title()}</Dialog.Title>
					<Dialog.Description>{m.restore_text()}</Dialog.Description>
				</Dialog.Header>
				{#if candidates.length}
					<Field.Field>
						<Field.Label for="restore-node">{m.restore_node()}</Field.Label>
						<select id="restore-node" bind:value={step.node} required aria-describedby="restore-node-hint"
							class="h-11 rounded-md border border-input bg-background px-3 text-base">
							{#each candidates as c (c)}<option value={c}>{c}</option>{/each}
						</select>
						<Field.Description id="restore-node-hint">{m.restore_node_hint()}</Field.Description>
					</Field.Field>
				{:else}
					<p role="alert" class="font-semibold text-destructive">{m.restore_no_node()}</p>
				{/if}
				<dl class="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-5 gap-y-2">
					<dt class="text-muted-foreground">{m.restore_backup_row()}</dt>
					<dd>{lastBackup ? dateTime(lastBackup / 1000) : m.restore_no_backup()}</dd>
					<dt class="text-muted-foreground">{m.restore_lost_row()}</dt>
					<dd>{m.restore_lost()}</dd>
				</dl>
				{#if old}
					<div class="flex items-start gap-3 rounded-lg border-2 border-warning bg-warning/10 px-4 py-3">
						<input id="restore-stopped" type="checkbox" required bind:checked={step.stopped} class="mt-0.5 size-6 shrink-0 accent-primary" />
						<label for="restore-stopped">{m.restore_old_stopped({ node: old })}</label>
					</div>
				{/if}
				<p class="rounded-lg bg-muted px-4 py-3">{m.restore_next()}</p>
				<Dialog.Footer>
					<Button type="button" variant="outline" onclick={() => (step = null)}>{m.edit_cancel()}</Button>
					<Button type="submit" disabled={!candidates.length || !lastBackup}>{m.activation_ask_validate()}</Button>
				</Dialog.Footer>
			</form>
		{/if}
	</Dialog.Content>
</Dialog.Root>

<Dialog.Root open={step?.at === 'fingerprint'} onOpenChange={(o) => !o && (step = null)}>
	<Dialog.Content>
		{#if step?.at === 'fingerprint'}
			<form onsubmit={sign} class="grid gap-4">
				<Dialog.Header>
					<Dialog.Title>{m.order_restoreAuth({ node: step.node })}</Dialog.Title>
				</Dialog.Header>
				<ol class="grid gap-2">
					<li class="flex items-center gap-2"><CircleCheckIcon class="size-5 shrink-0 text-success" aria-hidden="true" />{m.restore_step_installed({ node: step.node })}</li>
					<li class="flex items-center gap-2"><CircleCheckIcon class="size-5 shrink-0 text-success" aria-hidden="true" />{m.restore_step_key({ node: step.node })}</li>
					<li class="flex items-center gap-2 font-bold"><CircleIcon class="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />{m.restore_step_fp()}</li>
				</ol>
				<div class="grid gap-2 rounded-lg bg-muted px-4 py-3">
					<p>{m.restore_fp_read({ node: step.node })}</p>
					<code class="rounded-md bg-foreground px-3 py-2 font-mono text-background">eria-auth fingerprint</code>
					<p class="text-muted-foreground">{m.restore_fp_why()}</p>
				</div>
				<Field.Field>
					<Field.Label for="restore-fp">{m.restore_fp_label({ node: step.node })}</Field.Label>
					<Input id="restore-fp" bind:value={step.typed} required minlength={12} autocomplete="off" spellcheck={false}
						class="font-mono" aria-describedby="restore-fp-hint" />
					<Field.Description id="restore-fp-hint">{m.restore_fp_hint()}</Field.Description>
				</Field.Field>
				<p>{m.restore_fp_after()}</p>
				<Dialog.Footer>
					<Button type="button" variant="outline" onclick={() => (step = null)}>{m.restore_abandon()}</Button>
					<Button type="submit">{m.restore_compare()}</Button>
				</Dialog.Footer>
			</form>
		{/if}
	</Dialog.Content>
</Dialog.Root>

<Dialog.Root open={step?.at === 'done'} onOpenChange={(o) => !o && (step = null)}>
	<Dialog.Content>
		{#if step?.at === 'done'}
			{@const r = step.report}
			{@const missed = [...list(r.missedNodes), ...list(r.missedDevices)]}
			<Dialog.Header>
				<Dialog.Title>{m.restore_done_title({ node: r.node })}</Dialog.Title>
				<Dialog.Description>{m.restore_done_text()}</Dialog.Description>
			</Dialog.Header>
			<table class="w-full border-collapse">
				<caption class="pb-1 text-left font-bold">{m.restore_delivery()}</caption>
				<tbody>
					<tr class="border-b">
						<th scope="row" class="py-2 pr-4 text-left font-semibold">{m.restore_nodes_row()}</th>
						<td class="py-2">{m.restore_count({ done: String(list(r.nodes).length), total: String(list(r.nodes).length + list(r.missedNodes).length) })}</td>
					</tr>
					<tr>
						<th scope="row" class="py-2 pr-4 text-left font-semibold">{m.restore_devices_row()}</th>
						<td class="py-2">{m.restore_count({ done: String(list(r.devices).length), total: String(list(r.devices).length + list(r.missedDevices).length) })}</td>
					</tr>
				</tbody>
			</table>
			{#if missed.length}
				<p class="rounded-lg border border-warning bg-warning/10 px-4 py-3 text-warning">{m.restore_missed({ list: missed.join(', ') })}</p>
			{/if}
			<p class="rounded-lg bg-muted px-4 py-3">{m.restore_keep_off()}</p>
			<Dialog.Footer>
				<Button onclick={() => (step = null)}>{m.restore_close()}</Button>
			</Dialog.Footer>
		{/if}
	</Dialog.Content>
</Dialog.Root>

<AlertDialog.Root open={step?.at === 'differs'} onOpenChange={(o) => !o && (step = null)}>
	<AlertDialog.Content>
		{#if step?.at === 'differs'}
			{@const s = step}
			<AlertDialog.Header>
				<AlertDialog.Title class="text-destructive">{m.restore_differs_title()}</AlertDialog.Title>
				<AlertDialog.Description>{m.restore_differs_text()}</AlertDialog.Description>
			</AlertDialog.Header>
			<dl class="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-2">
				<dt class="text-muted-foreground">{m.restore_typed({ node: s.node })}</dt>
				<dd class="font-mono [overflow-wrap:anywhere]">{s.typed}</dd>
				<dt class="text-muted-foreground">{m.restore_received()}</dt>
				<dd class="font-mono [overflow-wrap:anywhere]">{s.received}</dd>
			</dl>
			<div class="grid gap-1.5 rounded-lg border-2 border-destructive bg-destructive/10 px-4 py-3">
				<p><b>{m.restore_typo()}</b></p>
				<p>{m.restore_mitm({ node: s.node })}</p>
			</div>
			<AlertDialog.Footer>
				<AlertDialog.Cancel>{m.restore_close()}</AlertDialog.Cancel>
				<AlertDialog.Action onclick={() => (step = { at: 'fingerprint', node: s.node, typed: '' })}>{m.restore_again()}</AlertDialog.Action>
			</AlertDialog.Footer>
		{/if}
	</AlertDialog.Content>
</AlertDialog.Root>
