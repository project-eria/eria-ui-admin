<script lang="ts">
	// The enrollment code of a terminal (AUTH-DESIGN §1.2, design « Écrans
	// terminaux »): shown big, in two groups like the 8 boxes the terminal
	// fills, with what is left of its 10 minutes. The list it comes from is
	// polled: once the terminal typed it, the dialog tells when and asks the
	// admin to check before confirming or refusing.
	import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
	import ClockIcon from '@lucide/svelte/icons/clock';
	import LoaderIcon from '@lucide/svelte/icons/loader-circle';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import type { Enrollment, TerminalRecord } from '#lib/client/eria.ts';
	import { ago } from '#lib/time.ts';
	import { m } from '#lib/paraglide/messages.js';

	let {
		enrollment,
		record,
		summary,
		onnewcode,
		onconfirm,
		onrefuse,
		onclose
	}: {
		enrollment: Enrollment | null;
		/** The terminal as the list last read it. */
		record?: TerminalRecord;
		/** Kind, room, floor. */
		summary: string;
		onnewcode: () => void;
		onconfirm: () => void;
		onrefuse: () => void;
		onclose: () => void;
	} = $props();

	let now = $state(Date.now() / 1000);
	$effect(() => {
		const timer = setInterval(() => (now = Date.now() / 1000), 1000);
		return () => clearInterval(timer);
	});

	const typed = $derived(record?.status === 'pending' && record.enrolled ? record.enrolled : 0);
	// Once typed, the focus goes to the news, not to a button the content
	// change would have landed on (« Refuser »).
	let news = $state<HTMLElement | null>(null);
	$effect(() => {
		if (typed && news) news.focus();
	});
	const minutes = $derived(enrollment ? Math.ceil((enrollment.expires - now) / 60) : 0);
	const time = (unix: number) => new Date(unix * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
</script>

<Dialog.Root open={enrollment !== null} onOpenChange={(open) => !open && onclose()}>
	<Dialog.Content class="gap-5 sm:max-w-lg">
		{#if enrollment && record}
			<Dialog.Header>
				<Dialog.Title class="text-xl">{m.enroll_dialog_heading({ name: record.name })}</Dialog.Title>
				<Dialog.Description>{summary}</Dialog.Description>
			</Dialog.Header>
			{#if typed}
				<p role="status" tabindex="-1" bind:this={news} class="flex items-center gap-3 rounded-lg bg-success/15 px-4 py-3 font-semibold text-success">
					<CircleCheckIcon class="size-6 shrink-0" aria-hidden="true" />{m.enroll_typed({ time: time(typed), when: ago(typed, now) })}
				</p>
				<div class="grid gap-3">
					<h3 class="text-lg font-bold">{m.enroll_check()}</h3>
					<ul class="grid list-disc gap-1.5 pl-6">
						<li>{m.enroll_check_you({ time: time(typed) })}</li>
						<li>{m.enroll_check_screen()}</li>
					</ul>
					{#if record.device}
						<dl class="grid grid-cols-[auto_1fr] gap-x-4 rounded-lg bg-muted px-4 py-3">
							<dt class="text-muted-foreground">{m.enroll_device()}</dt>
							<dd>{record.device}</dd>
						</dl>
					{/if}
					<p class="text-sm text-muted-foreground">{m.enroll_refuse_hint()}</p>
				</div>
				<Dialog.Footer class="sm:justify-between">
					<Button variant="outline" class="border-destructive text-destructive" onclick={onrefuse}>{m.terminal_refuse()}</Button>
					<Button onclick={onconfirm}>{m.enroll_confirm()}</Button>
				</Dialog.Footer>
			{:else}
				<div class="grid justify-items-center gap-2 rounded-xl bg-muted px-4 py-5">
					<p class="text-muted-foreground">{m.enroll_code_label()}</p>
					<p class="flex gap-5 font-mono text-5xl font-bold tracking-[0.15em]">
						<span class="sr-only">{enrollment.code.split('').join(' ')}</span>
						<span aria-hidden="true">{enrollment.code.slice(0, 4)}</span><span aria-hidden="true">{enrollment.code.slice(4)}</span>
					</p>
					<p class={['flex items-center gap-1.5', minutes > 0 ? 'text-muted-foreground' : 'font-semibold text-destructive']}>
						<ClockIcon class="size-4" aria-hidden="true" />{minutes > 0 ? m.enroll_valid({ minutes }) : m.enroll_expired()}
					</p>
				</div>
				<ol class="grid list-decimal gap-1.5 pl-6">
					<li>{m.enroll_step1()}</li>
					<li>{m.enroll_step2()}</li>
					<li>{m.enroll_step3()}</li>
				</ol>
				<p role="status" class="flex items-center gap-2.5 rounded-lg border border-dashed border-input px-4 py-3 text-muted-foreground">
					<LoaderIcon class="size-5 motion-safe:animate-spin" aria-hidden="true" />{m.enroll_waiting()}
				</p>
				<Dialog.Footer class="sm:justify-between">
					<Button variant="outline" onclick={onnewcode}>{m.terminal_new_code()}</Button>
					<Button onclick={onclose}>{m.enroll_close()}</Button>
				</Dialog.Footer>
			{/if}
		{/if}
	</Dialog.Content>
</Dialog.Root>
