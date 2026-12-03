<script lang="ts">
	// An app's rights on the Things of others (AUTH-DESIGN §2.6, step 6f,
	// design « Droits des apps »): those in force, revoked one by one or all
	// at once without redeploying the app, and those revoked, given back. Each
	// change is an order to the coordinator, validated on the admin's phone or
	// with the YubiKey (OrderDialog). A revoked right stays refused: a later
	// version of the app asking for it does not bring it back.
	import * as Sheet from '#lib/components/ui/sheet/index.js';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { grantLabel } from '#lib/grants.ts';
	import type { AppRecord, ThingRights } from '#lib/client/eria.ts';
	import { act, coordinator } from './coordinator/coordinator.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { detail } from '#lib/errors.ts';

	let { app = $bindable(), things }: { app: AppRecord | null; things: ThingRights[] } = $props();

	const deployment = $derived(app ? coordinator.deployments[app.app] : undefined);
	// In force: what the deployment accepted (auth holds the same once told);
	// an app not deployed from the catalog (an ESP32, the coordinator's own
	// key) shows what auth holds, read only.
	const inForce = $derived(deployment ? (deployment.grants ?? []) : (app?.grants ?? []));
	const refused = $derived(deployment?.refused ?? []);
	let revoking = $state<string[] | null>(null);
	let error = $state('');

	async function order(verb: 'revokeAppGrants' | 'restoreAppGrants', names: string[]) {
		error = '';
		try {
			await act(verb, { app: app!.app, names });
		} catch (e) {
			error = detail(e);
		}
	}

	async function revoke() {
		const names = revoking!;
		revoking = null;
		await order('revokeAppGrants', names);
	}
</script>

<Sheet.Root open={app !== null} onOpenChange={(o) => !o && (app = null)}>
	<Sheet.Content side="right" class="flex flex-col gap-5 overflow-y-auto sm:max-w-lg">
		{#if app}
			<Sheet.Header>
				<Sheet.Title class="text-xl">{m.app_grants_of({ name: app.app })}</Sheet.Title>
				<Sheet.Description>{deployment ? m.app_grants_version({ node: app.node, version: deployment.version }) : app.node}</Sheet.Description>
			</Sheet.Header>
			<div class="grid gap-5 px-4">
				<p>{m.app_grants_rule()}</p>
				<div role="alert" class="empty:hidden">{#if error}<p class="font-semibold text-destructive">{error}</p>{/if}</div>
				{#if !deployment}
					<p class="rounded-lg bg-muted px-4 py-3">{coordinator.found ? m.app_grants_not_deployed() : m.app_grants_no_coordinator()}</p>
				{/if}

				<section aria-labelledby="grants-in-force" class="grid gap-3">
					<h3 id="grants-in-force" class="font-bold">{m.app_grants_in_force({ count: inForce.length })}</h3>
					{#each inForce as g (g)}
						<div class="flex flex-wrap items-center gap-3 rounded-lg border p-3">
							<p class="min-w-60 flex-1 font-semibold">{grantLabel(g, things)}<span class="block font-mono text-sm font-normal break-all text-muted-foreground">{g}</span></p>
							{#if deployment}
								<Button variant="outline" class="border-destructive text-destructive" onclick={() => (revoking = [g])}>{m.app_grant_revoke()}<span class="sr-only">{' '}{grantLabel(g, things)}</span></Button>
							{/if}
						</div>
					{:else}
						<p class="text-muted-foreground">{m.app_grants_none()}</p>
					{/each}
				</section>

				{#if refused.length}
					<section aria-labelledby="grants-revoked" class="grid gap-3">
						<h3 id="grants-revoked" class="font-bold">{m.app_grants_revoked({ count: refused.length })}</h3>
						{#each refused as g (g)}
							<div class="flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-input bg-muted p-3">
								<p class="min-w-60 flex-1 font-semibold text-muted-foreground">{grantLabel(g, things)}<span class="block text-sm font-normal">{m.app_grant_revoked_note()}</span></p>
								<Button variant="outline" onclick={() => order('restoreAppGrants', [g])}>{m.app_grant_restore()}<span class="sr-only">{' '}{grantLabel(g, things)}</span></Button>
							</div>
						{/each}
					</section>
				{/if}
				<p class="text-sm text-muted-foreground">{m.app_grants_delays()}</p>
			</div>
			{#if deployment && inForce.length > 1}
				<Sheet.Footer class="flex-row flex-wrap items-center gap-3 border-t">
					<Button variant="outline" class="border-destructive text-destructive" onclick={() => (revoking = [...inForce])}>{m.app_grants_revoke_all()}</Button>
					<span class="flex-1 text-sm text-muted-foreground">{m.app_grants_revoke_all_note()}</span>
				</Sheet.Footer>
			{/if}
		{/if}
	</Sheet.Content>
</Sheet.Root>

<AlertDialog.Root open={revoking !== null} onOpenChange={(o) => !o && (revoking = null)}>
	<AlertDialog.Content>
		{#if revoking && app}
			<AlertDialog.Header>
				<AlertDialog.Title>
					{revoking.length === 1 ? m.app_revoke_heading({ grant: grantLabel(revoking[0], things), name: app.app }) : m.app_revoke_all_heading({ name: app.app, count: revoking.length })}
				</AlertDialog.Title>
			</AlertDialog.Header>
			<div class="grid gap-2">
				<h3 class="font-semibold">{m.app_revoke_loses()}</h3>
				<ul class="grid list-disc gap-1.5 pl-5">
					{#each revoking as g (g)}<li>{m.app_revoke_no_more({ grant: grantLabel(g, things) })}</li>{/each}
					<li>{m.app_revoke_depends()}</li>
					<li>{m.app_revoke_runs()}</li>
				</ul>
			</div>
			<p class="rounded-lg border bg-muted px-4 py-3">{m.app_revoke_delay()}</p>
			<p class="text-muted-foreground">{m.app_revoke_sticky()}</p>
			<p>{m.app_revoke_order()}</p>
			<AlertDialog.Footer>
				<AlertDialog.Cancel>{m.edit_cancel()}</AlertDialog.Cancel>
				<AlertDialog.Action variant="destructive" onclick={revoke}>{m.app_revoke_button()}</AlertDialog.Action>
			</AlertDialog.Footer>
		{/if}
	</AlertDialog.Content>
</AlertDialog.Root>
