// What an object still asks of the admin about its rights: one word for the
// Objets list, the rules themselves being set on its sheet. First match wins,
// from what blocks the object most.
import type { AppRecord, ThingRights } from './client/eria.ts';

export type RightsTodo =
	| { kind: 'unknown' | 'new' | 'unsigned' | 'cut' | 'models' | 'ok' }
	| { kind: 'open' | 'pending'; n: number };

/** A function nobody ruled: no rule of its own, and no default that opens it. */
const unruled = (t: ThingRights, key: string) => !t.rules[key] && !t.defaults[key]?.l.some((l) => l !== 0);

export function rightsTodo(t: ThingRights | undefined, apps: AppRecord[]): RightsTodo {
	if (!t) return { kind: 'unknown' }; // auth never saw its description
	if (!t.adopted) return { kind: 'new' };
	if (!t.app) return { kind: 'unsigned' };
	if (apps.find((a) => a.id === t.app)?.kid === '') return { kind: 'cut' };
	if (t.types.join() !== t.seenTypes.join()) return { kind: 'models' };
	const open = t.functions.filter((k) => unruled(t, k)).length;
	if (open) return { kind: 'open', n: open };
	const pending = (t.groups ?? []).reduce((n, g) => n + g.pending.length, 0);
	if (pending) return { kind: 'pending', n: pending };
	return { kind: 'ok' };
}

/** Whether the admin has something to do about it. */
export const needsRights = (todo: RightsTodo) => todo.kind !== 'ok' && todo.kind !== 'unknown';
