<script lang="ts">
	// « Règles de la page » (CONTEXT-PAGES-DESIGN §2.1): the ordered list of a page's rules; the
	// first whose contexts are all active wins. Incident stays first, « Par défaut » last (both
	// built in, not stored). Edits the draft's `options.base.rules`; saved with the page.
	import { tick } from 'svelte';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as Field from '#lib/components/ui/field/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import ArrowDownIcon from '@lucide/svelte/icons/arrow-down';
	import ArrowUpIcon from '@lucide/svelte/icons/arrow-up';
	import { newId } from './elements';
	import { contextName, situation } from './situation.svelte.ts';
	import type { Rule } from './situation';
	import { m } from './paraglide/messages.js';

	let { open = $bindable(false), rules = $bindable([]) }: { open?: boolean; rules?: Rule[] } = $props();

	// Contexts offered: those people choose (named), those active now, those already in a rule.
	const known = $derived([...new Set([...Object.keys(situation.labels), ...(situation.actives ?? []), ...rules.flatMap((r) => r.when)])].sort());

	let name = $state('');
	let chosen = $state<string[]>([]);
	let other = $state('');
	let error = $state('');
	let status = $state('');

	function add(e: SubmitEvent) {
		e.preventDefault();
		const when = [...new Set([...chosen, ...other.split(',').map((x) => x.trim()).filter(Boolean)])];
		if (!name.trim() || when.length === 0) return void (error = m.rules_add_missing());
		rules = [...rules, { id: newId(), label: name.trim(), when }];
		status = m.rules_added({ name: name.trim() });
		name = other = error = '';
		chosen = [];
	}

	async function move(i: number, by: -1 | 1) {
		const j = i + by;
		if (j < 0 || j >= rules.length) return;
		const next = [...rules];
		[next[i], next[j]] = [next[j], next[i]];
		rules = next;
		status = m.rules_moved({ name: next[j].label, n: j + 1, total: next.length });
		await tick();
		document.getElementById(`rule-${by < 0 ? 'up' : 'down'}-${j}`)?.focus();
	}

	function remove(i: number) {
		status = m.rules_removed({ name: rules[i].label });
		rules = rules.filter((_, k) => k !== i);
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
		<Dialog.Header>
			<Dialog.Title>{m.rules_title()}</Dialog.Title>
			<Dialog.Description>{m.rules_help()}</Dialog.Description>
		</Dialog.Header>
		<p class="sr-only" role="status">{status}</p>
		<ol class="grid gap-2">
			<li class="rounded-lg border border-dashed p-3 text-muted-foreground">{m.rules_incident()}</li>
			{#each rules as rule, i (rule.id)}
				<li class="grid gap-2 rounded-lg border p-3">
					<div class="flex flex-wrap items-end gap-2">
						<Field.Field class="min-w-48 flex-1">
							<Field.Label for="rule-name-{i}">{m.rules_name()}</Field.Label>
							<Input id="rule-name-{i}" bind:value={rules[i].label} autocomplete="off" />
						</Field.Field>
						<Button id="rule-up-{i}" variant="outline" size="icon" aria-disabled={i === 0} aria-label={m.rules_up({ name: rule.label })} onclick={() => move(i, -1)}>
							<ArrowUpIcon />
						</Button>
						<Button id="rule-down-{i}" variant="outline" size="icon" aria-disabled={i === rules.length - 1} aria-label={m.rules_down({ name: rule.label })} onclick={() => move(i, 1)}>
							<ArrowDownIcon />
						</Button>
						<Button variant="outline" class="border-destructive text-destructive" onclick={() => remove(i)}>
							{m.rules_remove()}<span class="sr-only"> {rule.label}</span>
						</Button>
					</div>
					<p class="text-muted-foreground">{m.rules_when({ list: rule.when.map(contextName).join(' + ') })}</p>
					<Field.Field orientation="horizontal">
						<Checkbox id="rule-sleep-{i}" bind:checked={() => rules[i].sleep ?? false, (on) => (rules[i] = { ...rules[i], sleep: on || undefined })} aria-describedby="rule-sleep-help-{i}" />
						<Field.Label for="rule-sleep-{i}">{m.rules_sleep()}</Field.Label>
					</Field.Field>
					<Field.Description id="rule-sleep-help-{i}">{m.rules_sleep_help()}</Field.Description>
					{#if rule.sleep}
						<Field.Field>
							<Field.Label for="rule-sleep-text-{i}">{m.rules_sleep_text()}</Field.Label>
							<Input id="rule-sleep-text-{i}" bind:value={() => rules[i].sleepText ?? '', (v) => (rules[i] = { ...rules[i], sleepText: v || undefined })} placeholder={m.sleep_default()} autocomplete="off" />
						</Field.Field>
					{/if}
				</li>
			{/each}
			<li class="rounded-lg border border-dashed p-3 text-muted-foreground">{m.rules_default()}</li>
		</ol>

		<form class="grid gap-3 rounded-lg border p-3" onsubmit={add} novalidate>
			<h3 class="font-semibold">{m.rules_add()}</h3>
			<Field.Field data-invalid={error ? true : undefined}>
				<Field.Label for="new-rule-name">{m.rules_name()}</Field.Label>
				<Input id="new-rule-name" bind:value={name} autocomplete="off" aria-describedby="new-rule-error" />
			</Field.Field>
			<Field.Set>
				<Field.Legend variant="label">{m.rules_contexts()}</Field.Legend>
				<Field.Description>{m.rules_contexts_help()}</Field.Description>
				{#each known as c (c)}
					<Field.Field orientation="horizontal">
						<Checkbox
							id="new-rule-{c}"
							checked={chosen.includes(c)}
							onCheckedChange={(on) => (chosen = on ? [...chosen, c] : chosen.filter((x) => x !== c))}
						/>
						<Field.Label for="new-rule-{c}">{contextName(c)}</Field.Label>
					</Field.Field>
				{/each}
				<Field.Field>
					<Field.Label for="new-rule-other">{m.rules_other()}</Field.Label>
					<Input id="new-rule-other" bind:value={other} autocomplete="off" aria-describedby="new-rule-other-help" />
					<Field.Description id="new-rule-other-help">{m.rules_other_help()}</Field.Description>
				</Field.Field>
			</Field.Set>
			<p id="new-rule-error" role="alert" class="font-semibold text-destructive empty:hidden">{error}</p>
			<div><Button type="submit" variant="outline">{m.rules_add()}</Button></div>
		</form>

		<Dialog.Footer>
			<Button onclick={() => (open = false)}>{m.close_dialog()}</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
