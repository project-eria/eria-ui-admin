// An order to the coordinator as the admin reads it (AUTH-DESIGN §3.5), on the
// computer and on the admin's phone alike: what it does, and its
// fingerprints shortened to 8 hex characters in two groups, to recognise
// them (the full sha256 is signed).
import { m } from './paraglide/messages.js';
import { dateTime, day } from './time.ts';

const text = (v: unknown) => (v == null ? '' : String(v));
const short = (v: unknown) => text(v).slice(0, 4) + ' ' + text(v).slice(4, 8);

export function orderSummary(verb: string, f: Record<string, unknown>): string {
	if (verb === 'setAppVersions') return m.order_setAppVersions({ count: ((f.apps ?? []) as unknown[]).length });
	const key = verb === 'eraseAuthJournal' && f.all === true ? 'order_eraseAuthJournalAll' : `order_${verb}`;
	const says = (m as unknown as Record<string, (p: Record<string, string>) => string>)[key];
	return says ? says({ app: text(f.app), version: text(f.version), device: text(f.device), node: text(f.node), until: text(f.until), theme: text(f.id) }) : verb;
}

/** An updater target in words: darwin-aarch64 → « Mac (Apple) ». */
export function platformLabel(target: string): string {
	const [os, arch] = target.split('-');
	const name = { darwin: 'Mac', windows: 'Windows', linux: 'Linux' }[os] ?? os;
	if (os === 'darwin') return `${name} (${arch === 'aarch64' ? 'Apple' : 'Intel'})`;
	return arch === 'x86_64' ? name : `${name} (${arch})`;
}

/** The signed facts, fingerprints shortened: artifacts by platform, sha256, configHash. */
export function orderDetails(f: Record<string, unknown>): [string, string][] {
	const rows: [string, string][] = [];
	// setAppVersions: each app, from its version to the new one, its first binary.
	for (const a of (f.apps ?? []) as Record<string, unknown>[]) {
		const first = Object.values((a.assets ?? {}) as Record<string, { sha256: string }>)[0];
		rows.push([text(a.app), `${text(a.from)} → ${text(a.version)}${first ? ` · ${short(first.sha256)}` : ''}`]);
	}
	for (const [platform, a] of Object.entries((f.assets ?? {}) as Record<string, { sha256: string }>)) rows.push([platform, short(a.sha256)]);
	if (f.sha256) rows.push(['sha256', short(f.sha256)]);
	// publishAppRelease: each computer's package (AUTH-DESIGN §3.4).
	for (const [target, sha] of Object.entries((f.targets ?? {}) as Record<string, string>).sort()) rows.push([platformLabel(target), short(sha)]);
	if (f.configHash) rows.push(['config', short(f.configHash)]);
	// acceptDevice: the device's app key, the one it shows now (step 3e).
	if (f.key) rows.push([m.device_key(), short(f.key)]);
	// activateNode, activateDevice: the auth keyset, by its date (a generation
	// is milliseconds); setNodeTime, setDeviceTime: the time sent.
	if (typeof f.generation === 'number') rows.push([m.activation_keys_row(), day(f.generation / 1000)]);
	if (typeof f.time === 'number') rows.push([m.activation_time_row(), dateTime(f.time)]);
	// restoreAuth: the backup by its date, and how the old node is known stopped;
	// authKeyset: the fingerprint as typed, whole (it is what gets compared).
	if (typeof f.backup === 'number') rows.push([m.restore_backup_row(), dateTime(f.backup / 1000)]);
	if (f.old && f.oldState !== 'none') {
		const node = text(f.old);
		rows.push([m.restore_old_row(), f.oldState === 'seen stopped' ? m.restore_old_seen({ node }) : m.restore_old_declared({ node })]);
	}
	if (f.fingerprint) rows.push([m.restore_fp_row(), text(f.fingerprint)]);
	// revokeAppGrants, restoreAppGrants: each right, whole (step 6f); an order
	// with a version shows its grants apart (orderGrants).
	if (!f.version && Array.isArray(f.grants)) for (const g of f.grants) rows.push([m.order_grant_row(), text(g)]);
	return rows;
}

/** deployApp, setAppVersion: the grants this version adds, accepted with the
 * order (step 4b), and those the deployment held already; reopen: those that
 * would give back all or part of a grant the admin revoked (step 6f), each
 * with its app in an update of several. */
export function orderGrants(f: Record<string, unknown>): { added: string[]; kept: string[]; reopen: { app: string; grant: string }[] } {
	// setAppVersions: each app's grants, named after the app that gets them.
	const list = f.apps as Record<string, unknown>[] | undefined;
	const each = list ?? [f];
	const name = (a: Record<string, unknown>, g: string) => (list ? `${text(a.app)} · ${g}` : g);
	const all = each.flatMap((a) => ((a.grants ?? []) as string[]).map((g) => name(a, g)));
	const added = each.flatMap((a) => ((a.grantsAdded ?? []) as string[]).map((g) => name(a, g)));
	const reopen = each.flatMap((a) => ((a.grantsReopen ?? []) as string[]).map((grant) => ({ app: list ? text(a.app) : '', grant })));
	return { added, kept: all.filter((g) => !added.includes(g)), reopen };
}
