<script lang="ts">
	// Narrow window (design screen 1): the first four pages, then "More",
	// which opens the sidebar as a drawer. Hidden from md up.
	import EllipsisIcon from '@lucide/svelte/icons/ellipsis';
	import { useSidebar } from '#lib/components/ui/sidebar/index.js';
	import { m } from './paraglide/messages.js';
	import type { Component } from 'svelte';

	let { pages, path }: { pages: { href: string; label: () => string; icon: Component }[]; path: string } = $props();
	const sidebar = useSidebar();
</script>

<nav aria-label={m.nav_bottom()} class="fixed inset-x-0 bottom-0 z-10 flex justify-around border-t bg-card pb-2 md:hidden">
	{#each pages.slice(0, 4) as link (link.href)}
		{@const active = path === link.href || path.startsWith(`${link.href}/`)}
		<a
			href={link.href}
			aria-current={active ? 'page' : undefined}
			class={[
				'grid min-h-11 min-w-16 justify-items-center gap-0.5 px-2 pt-2 text-xs font-semibold',
				active ? 'text-foreground shadow-[inset_0_3px_0_var(--foreground)] forced-colors:underline' : 'text-muted-foreground'
			]}><link.icon aria-hidden="true" class="size-5" /><span class="max-w-20 truncate">{link.label()}</span></a
		>
	{/each}
	<button type="button" class="grid min-h-11 min-w-16 justify-items-center gap-0.5 px-2 pt-2 text-xs font-semibold text-muted-foreground" onclick={() => sidebar.setOpenMobile(true)}
		><EllipsisIcon aria-hidden="true" class="size-5" /><span>{m.nav_more()}</span></button
	>
</nav>
