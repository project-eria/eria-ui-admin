<script lang="ts">
	// Notifications in Base (lib/notices.svelte.ts): a bell button in the header
	// with the unread count, opening a Sheet that lists them (A11Y-DECISIONS,
	// Sheet for a side panel). Closing it marks what it showed as read.
	import BellIcon from '@lucide/svelte/icons/bell';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import * as Sheet from '#lib/components/ui/sheet/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { markRead, unreadCount, visibleNotices, type Notice } from './notices.svelte.ts';
	import { m } from './paraglide/messages.js';
	import { getLocale } from './paraglide/runtime.js';

	let open = $state(false);
	const list = $derived(visibleNotices());
	const unread = $derived(unreadCount());
	const name = $derived(unread === 0 ? m.notices() : `${m.notices()}, ${unread === 1 ? m.notices_unread_one() : m.notices_unread({ n: unread })}`);

	const source: Record<Notice['source'], () => string> = { admin: m.notice_source_admin, house: m.notice_source_house, system: m.notice_source_system };

	function ago(iso: string) {
		const s = Math.round((new Date(iso).getTime() - Date.now()) / 1000);
		const rtf = new Intl.RelativeTimeFormat(getLocale(), { numeric: 'auto' });
		const a = Math.abs(s);
		if (a < 60) return rtf.format(0, 'minute');
		if (a < 3600) return rtf.format(Math.round(s / 60), 'minute');
		if (a < 86400) return rtf.format(Math.round(s / 3600), 'hour');
		return rtf.format(Math.round(s / 86400), 'day');
	}

	function changed(o: boolean) {
		if (!o) markRead(list.filter((n) => !n.read).map((n) => n.id));
	}
</script>

<Button variant="ghost" size="icon" class="relative" aria-label={name} aria-haspopup="dialog" onclick={() => (open = true)}>
	<BellIcon aria-hidden="true" />
	{#if unread}
		<span aria-hidden="true" class="absolute -top-0.5 -right-0.5 grid min-w-4 place-items-center rounded-full bg-primary px-1 text-[0.65rem] leading-4 font-bold text-primary-foreground">{unread}</span>
	{/if}
</Button>

<Sheet.Root bind:open onOpenChange={changed}>
	<Sheet.Content side="right" class="flex flex-col gap-0 overflow-hidden">
		<Sheet.Header class="border-b">
			<Sheet.Title>{m.notices()}</Sheet.Title>
			<Sheet.Description>{unread === 0 ? m.notices_all_read() : unread === 1 ? m.notices_unread_one() : m.notices_unread({ n: unread })}</Sheet.Description>
		</Sheet.Header>
		{#if list.length}
			<ul class="flex-1 overflow-y-auto">
				{#each list as n (n.id)}
					<li class="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 border-b px-4 py-3">
						<span
							aria-hidden="true"
							class={[
								'row-span-3 grid size-9 place-items-center rounded-full border',
								n.severity === 'alert' && 'border-destructive text-destructive',
								n.severity === 'warning' && 'border-warning text-warning'
							]}
						>
							{#if n.severity === 'info'}<BellIcon class="size-4" />{:else}<TriangleAlertIcon class="size-4" />{/if}
						</span>
						<span class="flex flex-wrap items-center gap-x-2 text-xs">
							{#if !n.read}<span aria-hidden="true" class="size-2 rounded-full bg-primary"></span><span class="sr-only">{m.notice_unread()},</span>{/if}
							<span class="font-bold tracking-wider text-muted-foreground uppercase">{source[n.source]()}</span>
							{#if n.severity !== 'info'}
								<span class={['font-bold', n.severity === 'alert' ? 'text-destructive' : 'text-warning']}>
									{n.severity === 'alert' ? m.notice_alert() : m.notice_warning()}
								</span>
							{/if}
							{#if n.resolved}<span class="text-muted-foreground">{m.notice_resolved()}</span>{/if}
							<time class="ml-auto text-muted-foreground" datetime={n.at}>{ago(n.at)}</time>
						</span>
						<h3 class="font-semibold">{n.title}</h3>
						{#if n.body}<p class="text-sm text-muted-foreground">{n.body}</p>{/if}
					</li>
				{/each}
			</ul>
		{:else}
			<p class="grid flex-1 place-items-center text-muted-foreground">{m.notices_none()}</p>
		{/if}
		<Sheet.Footer class="flex-row justify-between border-t">
			<Button variant="outline" disabled={!unread} onclick={() => markRead(list.filter((n) => !n.read).map((n) => n.id))}>{m.notices_mark_all()}</Button>
			<Sheet.Close>
				{#snippet child({ props })}<Button {...props}>{m.display_done()}</Button>{/snippet}
			</Sheet.Close>
		</Sheet.Footer>
	</Sheet.Content>
</Sheet.Root>
