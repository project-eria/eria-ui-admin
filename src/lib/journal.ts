// The journal as the admin reads it (AUTH-DESIGN §4.5, step 5e-6): each
// line said in plain words — people, screens, apps and Things by their
// record's name, never the technical terms (§4.8).
import type { JournalLine } from './client/eria.ts';
import { m } from './paraglide/messages.js';

export type Sort = 'all' | 'sessions' | 'commands' | 'admin' | 'devices';

const sorts: [Sort, string[]][] = [
	['commands', ['guard.command', 'guard.confirmable', 'guard.denied', 'relay.denied', 'token.confirm']],
	['devices', ['guard.', 'thing.td', 'thing.alert', 'document.', 'revocation.ack']],
	['sessions', ['session.', 'relay.', 'admin.request', 'admin.validate', 'secret.fail', 'token.', 'proof.']]
];

/** Where a line goes among the filters; everything else is administration. */
export function sortOf(type: string): Sort {
	for (const [sort, prefixes] of sorts) if (prefixes.some((p) => type === p || (p.endsWith('.') && type.startsWith(p)))) return sort;
	return 'admin';
}

/** Names by record: profil:<id>, term:<id>, app:<id>, and the Things' ids. */
export interface Names {
	people: Record<string, string>;
	terminals: Record<string, string>;
	apps: Record<string, string>;
	things: Record<string, string>;
}

export interface Described {
	/** True: `what` is a verb phrase said after `who` ("Léo opens a session").
	 * False: `what` stands alone ("Person created"), and `who` is only shown
	 * when the line names somebody. */
	verb: boolean;
	/** The line names who did it (else `who` is only the one that noted it). */
	named: boolean;
	who: string;
	where: string;
	what: string;
	on: string;
	by: string; // who noted it
	refused: boolean;
	why: string;
	keep: string;
}

type Says = (p?: Record<string, string>) => string;
const say = (key: string): Says | undefined => (m as unknown as Record<string, Says>)[key];

// The types auth and the Things write with their actor: said as verb phrases.
const verbs = ['session.', 'secret.fail', 'admin.', 'token.', 'proof.', 'relay.', 'guard.', 'revocation.ack'];
const isVerb = (type: string) => verbs.some((p) => type === p || (p.endsWith('.') && type.startsWith(p)));

/** A described line in one sentence: "Léo uses « open » on Garage door", "Person created". */
export function sentence(d: Described): string {
	const on = d.on ? ` ${m.journal_sentence_on({ name: d.on })}` : '';
	if (d.verb) return `${d.who} ${d.what}${on}`;
	return `${d.named ? `${d.who} · ` : ''}${d.what}${d.on ? ` — ${d.on}` : ''}`;
}

/** A subject, object or source by its record's name. */
export function nameOf(id: string | undefined, n: Names): string {
	if (!id) return '';
	if (id.startsWith('profil:')) return n.people[id] ?? m.journal_unknown();
	if (id.startsWith('term:')) return n.terminals[id.slice(5)] ?? m.journal_unknown();
	if (id.startsWith('app:')) return n.apps[id.slice(4)] ?? id.slice(4);
	if (id === 'coordinateur') return m.journal_coordinator();
	if (id === 'auth') return m.journal_house();
	if (id.startsWith('eria-ui-server-')) return id.endsWith('exterieur') ? m.journal_server_out() : m.journal_server_in();
	return n.things[id] ?? id;
}

/** Why a request was refused: the step of the decision, in words. */
export function why(reason: string | undefined): string {
	if (!reason) return '';
	const step = /^step (\d)$/.exec(reason)?.[1];
	return say(step ? `journal_step_${step}` : `journal_reason_${reason}`)?.() ?? reason;
}

/** The session a line belongs to: from its token's jti (<session>.<rank>), or its detail. */
export function sessionOf(l: JournalLine): string {
	if (l.jti && l.jti.includes('.')) return l.jti.slice(0, l.jti.lastIndexOf('.'));
	return /^session ([A-Za-z0-9_-]+)/.exec(l.detail ?? '')?.[1] ?? '';
}

export function describe(l: JournalLine, n: Names): Described {
	const words = (l.detail ?? '').split(' ');
	const subject = nameOf(l.subject, n);
	// The Things' lines: the Thing, and the function ("action open").
	const thingLine = l.type.startsWith('guard.') || l.type === 'relay.denied';
	const fn = thingLine && words.length >= 2 && ['action', 'property', 'event'].includes(words[0]) ? words[1] : '';
	const what =
		(l.type === 'guard.mode' ? say(`journal_mode_${l.object}`)?.() : undefined) ??
		say(`journal_type_${l.type.replaceAll('.', '_')}`)?.({ fn, object: nameOf(l.object, n), detail: l.detail ?? '' }) ??
		l.type;
	const shown = what || m.journal_unknown();
	let where = l.object?.startsWith('term:') ? nameOf(l.object, n) : '';
	if (words.includes('outside')) where = [where, m.journal_outside()].filter(Boolean).join(', ');
	const on = thingLine && l.type !== 'guard.mode' && l.object && !l.object.startsWith('term:') ? nameOf(l.object, n) : '';
	return {
		verb: isVerb(l.type),
		named: !!subject,
		who: subject || (l.result === 'denied' ? m.journal_unknown() : nameOf(l.source, n)),
		where,
		what: shown,
		on,
		by: nameOf(l.source, n),
		refused: l.result === 'denied',
		why: why(l.reason),
		keep: l.keep >= 365 ? m.journal_keep_year() : m.journal_keep_month()
	};
}

/** The filters of the journal screen: what people did, what the software did, what the admin did. */
export type Kind = 'people' | 'software' | 'admin';
export const kindOf = (type: string): Kind => ({ sessions: 'people', commands: 'people', devices: 'software', admin: 'admin', all: 'admin' })[sortOf(type)] as Kind;

/** An event of the coordinator's own journal (nodes, modules, devices), in words. */
export function describeEvent(event: string, subject: string): { who: string; what: string; failed: boolean } {
	// A module's subject is "app@node".
	const [who, node] = subject.split('@');
	return {
		who: who || m.journal_coordinator(),
		what: say(`journal_event_${event}`)?.({ node: node ?? '' }) ?? event,
		failed: ['nodeDown', 'appBlocked', 'deployFailed'].includes(event)
	};
}
