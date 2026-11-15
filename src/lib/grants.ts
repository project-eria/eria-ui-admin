// Grants as the admin reads them (AUTH-DESIGN §2.6, step 4d): the closed
// grammar <thing|room>:<selector>:<read|write|invoke|*> in plain words, and
// what one covers today among the adopted Things. A room grant, or *, never
// covers a confirmable command: only the exact thing:<id>:<op> does.
import type { Rule, ThingRights } from './client/eria.ts';
import { m } from './paraglide/messages.js';

export interface ParsedGrant {
	scope: 'thing' | 'room';
	selector: string; // a Thing id (it may hold ":") or a room
	op: 'read' | 'write' | 'invoke' | '*';
}

export function parseGrant(g: string): ParsedGrant | null {
	const parts = g.split(':');
	const scope = parts.shift();
	const op = parts.pop();
	const selector = parts.join(':');
	if ((scope !== 'thing' && scope !== 'room') || !selector || !['read', 'write', 'invoke', '*'].includes(op ?? '')) return null;
	return { scope, selector, op: op as ParsedGrant['op'] };
}

export const grantOps = ['read', 'write', 'invoke', '*'] as const;
export const opLabel = (op: string) =>
	(<Record<string, () => string>>{ read: m.grant_op_read, write: m.grant_op_write, invoke: m.grant_op_invoke, '*': m.grant_op_all })[op]?.() ?? op;

/** "room:garage:*" → "Pièce garage · tout"; a Thing by its title when known. */
export function grantLabel(g: string, things: ThingRights[] = []): string {
	const p = parseGrant(g);
	if (!p) return g;
	const what = p.scope === 'room' ? m.grant_room({ room: p.selector }) : things.find((t) => t.id === p.selector)?.title || p.selector;
	return `${what} · ${opLabel(p.op)}`;
}

/** A function key: kind/name/op, the name may hold "/" (astral's today/sunrise). */
export function splitKey(key: string) {
	const parts = key.split('/');
	return { kind: parts[0], name: parts.slice(1, -1).join('/'), op: parts[parts.length - 1] };
}

/** "property/on/write" → "modifier". */
export function functionVerb(key: string) {
	const { kind, op } = splitKey(key);
	return (<Record<string, () => string>>{ read: kind === 'event' ? m.rights_op_event : m.rights_op_read, write: m.rights_op_write, invoke: m.rights_op_invoke })[op]?.() ?? op;
}

/** "property/on/write" → "on · modifier". */
export function functionLabel(key: string) {
	return `${splitKey(key).name} · ${functionVerb(key)}`;
}

const ruleOf = (t: ThingRights, key: string): Rule | undefined => t.effective?.[key] ?? t.rules[key] ?? t.defaults[key];
const confirmable = (r?: Rule) => !!r?.c && r.c !== 'never';

export interface Coverage {
	thing: ThingRights;
	keys: string[]; // the functions it covers
	confirmable: string[]; // matched, confirmable: covered by an exact grant only
}

/** What a grant covers today, Thing by Thing. */
export function covered(g: string, things: ThingRights[]): Coverage[] {
	const p = parseGrant(g);
	if (!p) return [];
	const out: Coverage[] = [];
	for (const t of things) {
		if (!t.adopted || (p.scope === 'thing' ? t.id !== p.selector : !t.zones.includes(p.selector))) continue;
		const c: Coverage = { thing: t, keys: [], confirmable: [] };
		for (const key of t.functions) {
			if (p.op !== '*' && splitKey(key).op !== p.op) continue;
			if (!confirmable(ruleOf(t, key))) {
				c.keys.push(key);
				continue;
			}
			c.confirmable.push(key);
			if (p.scope === 'thing' && p.op !== '*') c.keys.push(key);
		}
		if (c.keys.length || c.confirmable.length) out.push(c);
	}
	return out;
}

/** Whether a grant covers a confirmable command today (a service then gets 5 min tokens). */
export const coversConfirmable = (g: string, things: ThingRights[]) =>
	parseGrant(g)?.scope === 'thing' && covered(g, things).some((c) => c.keys.some((k) => c.confirmable.includes(k)));
