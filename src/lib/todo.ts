// What waits for the admin (« À traiter », the home screen): gathered from the
// screens' own data, sorted by severity. The texts are the screen's; each item
// only says what it is and where to act.
import type { PendingRequest, TerminalRecord, ThingInfo, ThingRights } from './client/eria.ts';
import type { DeploymentInfo, DeviceInfo, NodeInfo, AppCatalog } from './admin/coordinator/types.ts';
import { catalogStatus, placements } from './admin/coordinator/catalog.ts';

export type TodoItem =
	| { kind: 'coordinator'; detail: string }
	| { kind: 'node'; node: string }
	| { kind: 'app'; app: string; node: string }
	| { kind: 'bio'; terminal: string }
	| { kind: 'enroll'; count: number }
	| { kind: 'unclassified'; names: string[] }
	| { kind: 'models'; count: number }
	| { kind: 'devices'; count: number }
	| { kind: 'updates'; names: string[] }
	| { kind: 'unsigned'; count: number }
	| { kind: 'offline'; names: string[] };

export interface TodoLevels {
	blocks: TodoItem[];
	agree: TodoItem[];
	watch: TodoItem[];
}

/** Each source is optional: what could not be read is simply left out. */
export interface TodoInput {
	coordinator?: {
		error: string;
		nodes: Record<string, NodeInfo>;
		devices: Record<string, DeviceInfo>;
		catalog: AppCatalog;
		deployments: Record<string, DeploymentInfo>;
	};
	terminals?: TerminalRecord[];
	requests?: PendingRequest[];
	rights?: ThingRights[];
	things?: ThingInfo[];
}

export function todo(input: TodoInput): TodoLevels {
	const blocks: TodoItem[] = [];
	const agree: TodoItem[] = [];
	const watch: TodoItem[] = [];
	const c = input.coordinator;

	if (c?.error) blocks.push({ kind: 'coordinator', detail: c.error });
	else if (c) {
		for (const [node, n] of Object.entries(c.nodes)) {
			if (n.status === 'down') blocks.push({ kind: 'node', node });
			for (const [app, a] of Object.entries(n.apps ?? {})) if (a.state === 'failed') blocks.push({ kind: 'app', app, node });
		}
	}

	for (const t of input.terminals ?? []) if (t.bioPending) agree.push({ kind: 'bio', terminal: t.name });
	if (input.requests?.length) agree.push({ kind: 'enroll', count: input.requests.length });
	const rights = input.rights ?? [];
	const unclassified = rights.filter((t) => !t.adopted);
	if (unclassified.length) agree.push({ kind: 'unclassified', names: unclassified.map((t) => t.title || t.id) });
	const adopted = rights.filter((t) => t.adopted);
	// Same test as Droits: the models announced differ from those adopted.
	const models = adopted.filter((t) => t.types.join() !== t.seenTypes.join()).length;
	if (models) agree.push({ kind: 'models', count: models });
	if (c && !c.error) {
		// Same tests as Orchestration (waiting devices) and Catalogue (updates).
		const devices = Object.values(c.devices).filter((d) => d.status === 'configured' || d.pending).length;
		if (devices) agree.push({ kind: 'devices', count: devices });
		const updates = Object.entries(c.catalog.apps)
			.filter(([name, app]) => catalogStatus(app, placements(name, c.nodes), c.deployments[name]).kind === 'update')
			.map(([name, app]) => app.title ?? name);
		if (updates.length) agree.push({ kind: 'updates', names: updates });
	}

	const unsigned = adopted.filter((t) => !t.app).length;
	if (unsigned) watch.push({ kind: 'unsigned', count: unsigned });
	const offline = (input.things ?? []).filter((t) => !t.online && !t.hidden);
	if (offline.length) watch.push({ kind: 'offline', names: offline.map((t) => t.title || t.id) });

	return { blocks, agree, watch };
}
