<script lang="ts">
	import Loader2Icon from '@lucide/svelte/icons/loader-2';
	import { cn } from "#lib/utils.js";
	import type { SVGAttributes } from "svelte/elements";

	let {
		class: className,
		// ERIA: decorative by default (always next to a text that says what
		// happens); still when motion is reduced.
		role = undefined,
		// we add name, color, and stroke for compatibility with different icon libraries props.
		// only forward them when set, otherwise `stroke: undefined` overrides the icon's `currentColor`
		name,
		color,
		stroke,
		className: legacyClassName,
		"aria-label": ariaLabel = undefined,
		...restProps
	}: SVGAttributes<SVGSVGElement> = $props();
</script>

<Loader2Icon {role} {...name != null ? { name } : {}} {...color != null ? { color } : {}} {...stroke != null ? { stroke } : {}} {...legacyClassName != null ? { className: legacyClassName } : {}} aria-label={ariaLabel} aria-hidden={ariaLabel ? undefined : true} class={cn("size-4 animate-spin motion-reduce:animate-none", className)} {...restProps} />
