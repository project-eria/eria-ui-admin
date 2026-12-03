import { describe, expect, it } from 'vitest';
import { todo } from './todo.ts';
import type { TerminalRecord, ThingInfo, ThingRights } from './client/eria.ts';

const right = (id: string, more: Partial<ThingRights> = {}) => ({ id, title: id, app: 'a', types: ['Lamp'], seenTypes: ['Lamp'], adopted: true, ...more }) as ThingRights;
const coordinator = (more = {}) => ({ error: '', nodes: {}, devices: {}, catalog: { apps: {} }, deployments: {}, ...more });

describe('todo', () => {
	it('is empty when nothing waits', () => {
		expect(todo({ coordinator: coordinator(), terminals: [], requests: [], rights: [right('l')], things: [] })).toEqual({ blocks: [], agree: [], watch: [] });
	});

	it('sorts by severity', () => {
		const out = todo({
			coordinator: coordinator({
				nodes: { pi: { url: '', status: 'down', apps: { knx: { state: 'failed' } } } },
				devices: { esp: { status: 'configured' } }
			}),
			terminals: [{ name: 'iPhone', bioPending: { since: 0, print: '', kid: '', key: '' } } as TerminalRecord],
			requests: [{ id: 'r', created: 0, expires: 0 }],
			rights: [right('new', { adopted: false, title: 'Teleinfo' }), right('moved', { seenTypes: ['Door'] }), right('bare', { app: '' })],
			things: [{ id: 'g', title: 'Garage', online: false, hidden: false } as ThingInfo, { id: 'h', title: 'Hidden', online: false, hidden: true } as ThingInfo]
		});
		expect(out.blocks).toEqual([
			{ kind: 'node', node: 'pi' },
			{ kind: 'app', app: 'knx', node: 'pi' }
		]);
		expect(out.agree).toEqual([
			{ kind: 'bio', terminal: 'iPhone' },
			{ kind: 'enroll', count: 1 },
			{ kind: 'unclassified', names: ['Teleinfo'] },
			{ kind: 'models', count: 1 },
			{ kind: 'devices', count: 1 }
		]);
		expect(out.watch).toEqual([
			{ kind: 'unsigned', count: 1 },
			{ kind: 'offline', names: ['Garage'] }
		]);
	});

	it('an unreachable coordinator replaces what it would have told', () => {
		const out = todo({ coordinator: coordinator({ error: 'timeout', devices: { esp: { status: 'configured' } } }) });
		expect(out.blocks).toEqual([{ kind: 'coordinator', detail: 'timeout' }]);
		expect(out.agree).toEqual([]);
	});
});
