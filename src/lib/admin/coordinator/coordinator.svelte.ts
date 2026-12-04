// The eria-coordinator coordinator as the admin screens see it (lot 20): its
// properties, re-read every 5 s while a screen needs them, and its actions
// (the admin token is added on the Rust side, which reaches the coordinator
// directly on the LAN, found over mDNS or at a typed address). An order
// (deploy, accept, write a config) waits in `coordinator.order` until the admin
// validates it in OrderDialog, on their phone or with the YubiKey
// (AUTH-DESIGN §3.5).
import { m } from '#lib/paraglide/messages.js';
import { client } from '../../client/eria';
import type { AppCatalog, CatalogInfo, DeploymentInfo, DeviceInfo, JournalEvent, NodeInfo } from './types';
import { detail } from '../../errors';

export const coordinator = $state({
	id: 'urn:eria:coordinator:1',
	found: false,
	/** Where it was found, or typed. */
	url: '',
	typed: false,
	/** The order waiting for a validation, shown by OrderDialog. */
	order: null as Order | null,
	/** What the last validated order did, for the screen that asked it. */
	done: '',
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


/** Starts following the coordinator; returns the stop. Shared by the screens. */
export function follow(): () => void {
	if (users++ === 0) {
		void (async () => {
			try {
				await locate();
				await refresh();
			} catch (e) {
				coordinator.error = detail(e);
			}
		})();
		timer = setInterval(refresh, POLL_MS);
	}
	return () => {
		if (--users === 0) clearInterval(timer);
	};
}

/** Looks for the coordinator again (after its address changed). */
async function locate() {
	const info = await client.coordinatorInfo();
	coordinator.found = info.url !== null;
	coordinator.url = info.url ?? '';
	coordinator.typed = info.typed;
}

// ponytail: polled like ui-admin; observe the properties once the coordinator
// makes them observable.
/** What an order did, in a sentence (critique F12); an unknown one by its subject. */
export const done = (action: string, subject: string): string =>
	(m as unknown as Record<string, (p: { subject: string }) => string>)[`coordinator_done_${action}`]?.({ subject }) ?? m.coordinator_done({ subject });

export async function refresh() {
	if (!coordinator.found) return;
	// Each property is independent: one failing read must not blank the rest.
	const read = (name: string, fallback: unknown) => client.coordinatorRead(name).catch(() => fallback);
	try {
		const nodes = await client.coordinatorRead('nodes');
		const [devices, firmwares, catalog, deployments, events] = await Promise.all([
			read('devices', {}),
			read('firmwares', {}),
			read('catalog', { apps: {} }),
			read('deployments', {}),
			read('events', [])
		]);
		coordinator.nodes = (nodes ?? {}) as Record<string, NodeInfo>;
		coordinator.devices = (devices ?? {}) as Record<string, DeviceInfo>;
		coordinator.firmwares = (firmwares ?? {}) as Record<string, CatalogInfo>;
		coordinator.catalog = { apps: {}, ...(catalog as Partial<AppCatalog>) };
		coordinator.deployments = (deployments ?? {}) as Record<string, DeploymentInfo>;
		coordinator.events = ((events ?? []) as JournalEvent[]).slice().reverse().slice(0, 50);
		coordinator.error = '';
	} catch (e) {
		coordinator.error = detail(e);
	}
}

export interface Order {
	id: string;
	verb: string;
	/** What the signature covers, as the coordinator computed it. */
	facts: Record<string, unknown>;
	/** Its request at auth, for the admin's phone (null: YubiKey only). */
	phone: string | null;
	done: (out: unknown) => void;
	failed: (e: Error) => void;
}

/** Invokes a coordinator action, then re-reads the coordinator. An order resolves
 * once validated, and fails when given up. */
export async function act(name: string, value: Record<string, unknown> = {}): Promise<unknown> {
	let out = await client.coordinatorAction(name, value);
	const order = (out as { order?: Omit<Order, 'done' | 'failed'> } | null)?.order;
	if (order) {
		out = await new Promise((done, failed) => (coordinator.order = { ...order, done, failed }));
	}
	await refresh();
	return out;
}

/** Stores the coordinator's address (empty: find it over mDNS), then looks again. */
export async function saveAddress(url: string) {
	await client.setCoordinatorUrl(url);
	await locate();
	await refresh();
}
