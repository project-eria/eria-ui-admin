// The eria-manager master as the admin screens see it (lot 20): its
// properties, re-read every 5 s while a screen needs them, and its actions
// (the master token is added on the Rust side).
import { client } from '../../client/eria';
import type { AppCatalog, CatalogInfo, DeploymentInfo, DeviceInfo, JournalEvent, NodeInfo } from './types';

export const master = $state({
	id: '',
	found: false,
	hasToken: false,
	nodes: {} as Record<string, NodeInfo>,
	devices: {} as Record<string, DeviceInfo>,
	firmwares: {} as Record<string, CatalogInfo>,
	catalog: { apps: {} } as AppCatalog,
	deployments: {} as Record<string, DeploymentInfo>,
	/** Newest first, 50 at most. */
	events: [] as JournalEvent[],
	error: ''
});

const POLL_MS = 5000;
let users = 0;
let timer: ReturnType<typeof setInterval> | undefined;

const detail = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Starts following the master; returns the stop. Shared by the screens. */
export function follow(): () => void {
	if (users++ === 0) {
		void (async () => {
			try {
				const [info, has] = await Promise.all([client.master(), client.hasMasterToken()]);
				master.id = info.id;
				master.found = info.found;
				master.hasToken = has;
				await refresh();
			} catch (e) {
				master.error = detail(e);
			}
		})();
		timer = setInterval(refresh, POLL_MS);
	}
	return () => {
		if (--users === 0) clearInterval(timer);
	};
}

// ponytail: polled like ui-admin; observe the properties once the master
// makes them observable.
export async function refresh() {
	if (!master.found) return;
	const thing = client.thing(master.id);
	// Each property is independent: one failing read must not blank the rest.
	const read = (name: string, fallback: unknown) => thing.read(name).catch(() => fallback);
	try {
		const nodes = await thing.read('nodes');
		const [devices, firmwares, catalog, deployments, events] = await Promise.all([
			read('devices', {}),
			read('firmwares', {}),
			read('catalog', { apps: {} }),
			read('deployments', {}),
			read('events', [])
		]);
		master.nodes = (nodes ?? {}) as Record<string, NodeInfo>;
		master.devices = (devices ?? {}) as Record<string, DeviceInfo>;
		master.firmwares = (firmwares ?? {}) as Record<string, CatalogInfo>;
		master.catalog = { apps: {}, ...(catalog as Partial<AppCatalog>) };
		master.deployments = (deployments ?? {}) as Record<string, DeploymentInfo>;
		master.events = ((events ?? []) as JournalEvent[]).slice().reverse().slice(0, 50);
		master.error = '';
	} catch (e) {
		master.error = detail(e);
	}
}

/** Invokes a master action, then re-reads the master. */
export async function act(name: string, value: Record<string, unknown> = {}): Promise<unknown> {
	const out = await client.masterAction(name, value);
	await refresh();
	return out;
}

export async function saveToken(token: string) {
	await client.setMasterToken(token);
	master.hasToken = token.trim() !== '';
}
