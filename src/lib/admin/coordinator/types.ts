/**
 * Typings of the eria-coordinator coordinator Thing properties
 * (see eria-coordinator DESIGN.md §7 and SPEC-UI.md §3).
 */

export interface OrchestratorConfig {
	url: string;
	token: string;
}

export interface AppInfo {
	state: string; // waiting | running | healthy | unhealthy | stopped | failed
	version?: string;
	restarts?: number;
	pid?: number;
	since?: string;
	deployStatus?: string;
	failedVersion?: string;
	configHash?: string;
}

export interface NodeInfo {
	url: string;
	status: string; // setup | ready | down
	tags?: string[];
	lastSeen?: string;
	apps?: Record<string, AppInfo>;
	/** Generation of its auth keyset, 0: not activated; absent: an older agent (step 5i). */
	activation?: number | null;
	activatedAt?: number | null; // last activation, unix seconds (agent ≥ d890852)
}

/** A device's guard (step 5i), unix seconds; time 0: no time at all. */
export interface DeviceGuard {
	generation: number;
	mode: 'normal' | 'minimal' | 'offline';
	time: number;
	lastBeat: number;
}

export interface DeviceInfo {
	address: string;
	status: string; // ready | deploying | deployed | failed | unreachable
	tags?: string[];
	lastSeen?: string;
	pending?: string; // waiting-for-tags | no-firmware | ambiguous
	deployedVersion?: string;
	failedVersion?: string;
	key?: string; // kid of its app key while it waits for acceptance, "" none (step 3e)
	/** null: not activated; absent: a firmware that can't be (step 5i). */
	guard?: DeviceGuard | null;
}

export interface ManifestInfo {
	node?: string;
	requires?: string[];
	version?: string;
}

/** ESP32 firmware from the manifests (property `firmwares`). */
export interface CatalogInfo {
	version?: string;
	requires?: string[];
	base?: boolean;
}

/** One published version of an app (DESIGN.md §12.4). */
export interface CatalogVersion {
	version: string;
	date?: string;
	source: string; // github | local
	platforms: string[]; // linux/arm64, linux/amd64, esp32
	prerelease?: boolean;
	notes?: string;
	cached?: boolean;
	error?: string; // invalid package: listed, not deployable
	configTemplate?: string; // pre-fills the deploy form (no secrets)
	requires?: string[]; // node tags this version needs
}

export interface PlacementInfo {
	node?: string;
	requires?: string[];
}

/** Property `deployments`: apps deployed from the catalog (DESIGN.md §12.5). */
export interface DeploymentInfo {
	version: string;
	placement?: PlacementInfo; // absent = the package's required tags
	configHash?: string;
	updatedAt?: string;
	// Version that ran before a validation build replaced it (DESIGN §13.2)
	official?: string;
}

export interface CatalogApp {
	title?: string;
	description?: string;
	kind?: string; // gateway | manager | service
	requires?: string[];
	base?: boolean; // ESP32 base firmware
	versions: CatalogVersion[]; // newest first
}

/** Property `catalog`: every published ERIA app. */
export interface AppCatalog {
	refreshedAt?: string;
	error?: string; // last GitHub refresh failed: catalog as of refreshedAt
	apps: Record<string, CatalogApp>;
}

export interface JournalEvent {
	time: string;
	event: string;
	subject: string;
}

export interface OrchestratorState {
	connected: boolean;
	error?: string;
	lastUpdated?: string;
	nodes: Record<string, NodeInfo>;
	devices: Record<string, DeviceInfo>;
	manifests: Record<string, ManifestInfo>;
	firmwares: Record<string, CatalogInfo>;
	catalog: AppCatalog;
	deployments: Record<string, DeploymentInfo>;
	events: JournalEvent[];
}
