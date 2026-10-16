/**
 * App catalog helpers (eria-manager DESIGN.md §12.4, SPEC-UI.md §4.5):
 * version ordering and the deployment status of one catalog app.
 */
import type {
	CatalogApp,
	CatalogVersion,
	DeploymentInfo,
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
	return app.versions.find((v) => !v.error && !v.prerelease);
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
	| { kind: 'update'; version: string; latest: string };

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
	return { kind: 'deployed', version: oldest ?? '?' };
}

/** Versions a node can run: valid, with at least one Linux binary. */
export function deployableVersions(app: CatalogApp): CatalogVersion[] {
	return app.versions.filter(
		(v) => !v.error && v.platforms.some((p) => p.startsWith('linux/')),
	);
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
 * master: ready, all required tags, a binary for the node's architecture).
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
