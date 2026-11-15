/**
 * App catalog helpers (eria-coordinator DESIGN.md §12.4, SPEC-UI.md §4.5):
 * version ordering and the deployment status of one catalog app.
 */
import type {
	CatalogApp,
	CatalogVersion,
	DeploymentInfo,
	DeviceInfo,
	NodeInfo,
	PlacementInfo,
} from './types';

const SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:-(.+))?$/;

/** Semver order; a pre-release sorts below its release. */
export function versionLess(a: string, b: string): boolean {
	const ma = SEMVER.exec(a);
	const mb = SEMVER.exec(b);
	if (!ma || !mb) return a < b;
	for (let i = 1; i <= 3; i++) {
		const x = Number(ma[i]);
		const y = Number(mb[i]);
		if (x !== y) return x < y;
	}
	if (ma[4] === mb[4]) return false;
	if (ma[4] === undefined) return false;
	if (mb[4] === undefined) return true;
	return ma[4] < mb[4];
}

/** Newest deployable version, pre-releases excluded. */
export function latestStable(app: CatalogApp): CatalogVersion | undefined {
	// A local package is a validation build, whatever its name.
	return app.versions.find((v) => !v.error && !v.prerelease && v.source !== 'local');
}

export interface Validation {
	app: string;
	title: string;
	version: string;
	// Where "back to official" returns; none = first deployed as a validation build
	official?: string;
}

/**
 * Deployed apps running a validation build: a local package of the catalog
 * (eria-coordinator DESIGN §13.2), or a -dev version the catalog no longer lists.
 */
export function validations(
	catalog: Record<string, CatalogApp>,
	deployments: Record<string, DeploymentInfo>,
): Validation[] {
	return Object.keys(deployments)
		.sort()
		.filter((name) => {
			const version = deployments[name].version;
			const known = catalog[name]?.versions.find((v) => v.version === version);
			return known ? known.source === 'local' : /-dev\./.test(version);
		})
		.map((name) => ({
			app: name,
			title: catalog[name]?.title ?? name,
			version: deployments[name].version,
			official: deployments[name].official,
		}));
}

export interface Placement {
	node: string;
	version?: string;
	state: string;
}

/** Nodes running (or holding) this app, as reported by their agents. */
export function placements(
	name: string,
	nodes: Record<string, NodeInfo>,
): Placement[] {
	return Object.keys(nodes)
		.sort()
		.filter((n) => nodes[n].apps?.[name])
		.map((n) => {
			const info = nodes[n].apps![name];
			return { node: n, version: info.version, state: info.state };
		});
}

export type CatalogStatus =
	| { kind: 'not-deployed' }
	| { kind: 'deployed'; version: string }
	| { kind: 'update'; version: string; latest: string; local?: boolean };

/**
 * Not deployed / deployed vX / update available (vY newer). The deployment's
 * version is the reference; without one (app still driven by a hand-written
 * manifest) the oldest version running on the nodes.
 */
export function catalogStatus(
	app: CatalogApp,
	running: Placement[],
	deployment?: DeploymentInfo,
): CatalogStatus {
	const versions = deployment
		? [deployment.version]
		: running.map((p) => p.version).filter((v): v is string => !!v);
	if (!deployment && running.length === 0) return { kind: 'not-deployed' };
	const oldest = versions.reduce<string | undefined>(
		(min, v) => (min === undefined || versionLess(v, min) ? v : min),
		undefined,
	);
	const latest = latestStable(app)?.version;
	if (oldest && latest && versionLess(oldest, latest)) {
		return { kind: 'update', version: oldest, latest };
	}
	// A validation build running: a newer one published is an update too
	// (deployed one by one, never by « Tout mettre à jour »).
	const local = app.versions.find((v) => v.source === 'local' && !v.error)?.version;
	if (oldest && local && app.versions.some((v) => v.version === oldest && v.source === 'local') && versionLess(oldest, local)) {
		return { kind: 'update', version: oldest, latest: local, local: true };
	}
	return { kind: 'deployed', version: oldest ?? '?' };
}

/** Deployable versions: valid, with a Linux binary or an ESP32 image. */
export function deployableVersions(app: CatalogApp): CatalogVersion[] {
	return app.versions.filter(
		(v) =>
			!v.error &&
			v.platforms.some((p) => p.startsWith('linux/') || p === 'esp32'),
	);
}

/** An ESP32 firmware: goes to devices by their tags, never to a node. */
export function isFirmware(version: CatalogVersion): boolean {
	return (
		version.platforms.includes('esp32') &&
		!version.platforms.some((p) => p.startsWith('linux/'))
	);
}

export interface DeviceCompat {
	device: string;
	missing?: string; // undefined = its tags select this firmware
}

/**
 * Which known devices this firmware would go to (same rule as the coordinator:
 * every required tag present). A device still has to be accepted.
 */
export function deviceCompat(
	devices: Record<string, DeviceInfo>,
	version: CatalogVersion,
	placement: PlacementInfo,
): DeviceCompat[] {
	const required = [
		...new Set([...(version.requires ?? []), ...(placement.requires ?? [])]),
	];
	return Object.keys(devices)
		.sort()
		.map((device) => {
			const tags = devices[device].tags ?? [];
			const missing = required.filter((t) => !tags.includes(t));
			return missing.length
				? { device, missing: missing.join(', ') }
				: { device };
		});
}

/** `<to fill>` markers left in a config text: the form refuses to send them. */
export function placeholders(text: string): string[] {
	return [...new Set(text.match(/<[^<>\n]+>/g) ?? [])];
}

export interface NodeCompat {
	node: string;
	// undefined = compatible
	reason?: {
		kind: 'not-ready' | 'missing-tags' | 'no-binary';
		detail?: string;
	};
}

/**
 * Which nodes can run this version with this placement (same rules as the
 * coordinator: ready, all required tags, a binary for the node's architecture).
 */
export function nodeCompat(
	nodes: Record<string, NodeInfo>,
	version: CatalogVersion,
	placement: PlacementInfo,
): NodeCompat[] {
	const required = [
		...new Set([...(version.requires ?? []), ...(placement.requires ?? [])]),
	];
	return Object.keys(nodes)
		.sort()
		.map((node) => {
			const n = nodes[node];
			const tags = n.tags ?? [];
			const arch = tags.find((t) => t.startsWith('arch:'))?.slice(5) ?? '?';
			const missing = required.filter((t) => !tags.includes(t));
			if (n.status !== 'ready') return { node, reason: { kind: 'not-ready' } };
			if (missing.length)
				return {
					node,
					reason: { kind: 'missing-tags', detail: missing.join(', ') },
				};
			if (!version.platforms.includes('linux/' + arch))
				return { node, reason: { kind: 'no-binary', detail: arch } };
			return { node };
		});
}
