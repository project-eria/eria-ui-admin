// App-wide reactive state, fed by the backend client. eria-ui-admin works on a
// coordinator (one per house), and on the eria-ui-server found from it.
import { setLevelNames } from '#lib/levels.svelte.ts';
import { client, OpError, type EnrollmentState, type Found, type Page, type ProfileFormat, type Resources, type SavedServer, type Service, type Terminal, type TerminalProfile } from './client/eria';
import { loadNotices } from './notices.svelte.ts';

export const app = $state({
	/** Address of the coordinator's eria-ui-server; null until found, undefined while loading. */
	server: undefined as string | null | undefined,
	/** Coordinators added on this computer, one of them in use, with the server found from each. */
	saved: [] as SavedServer[],
	/** Coordinators found on the LAN, on every ERIA network. */
	coordinators: [] as Found[],
	/** Choosing another coordinator (the wizard is open). */
	choosing: false,
	services: [] as Service[],
	/** Every page (PLAN §5.000: the same on every terminal). */
	pages: [] as Page[],
	/** The house's start page ("" = none chosen). */
	homePage: '',
	/** This computer, as the server knows it (short code, name, type). */
	terminal: null as Terminal | null,
	/** Terminal profiles (sets of pages), the default one first. */
	terminalProfiles: [] as TerminalProfile[],
	loading: true,
	error: '',
	connected: false,
	/** Through the outer eria-ui-server: the restricted functions stay closed. */
	outside: false,
	/** HTTP status of the last refused connection, until one succeeds. */
	refused: null as number | null,
	/** This computer with auth: none (enter a code), pending (the admin
	 * confirms), enrolled; undefined until the Rust side knows. */
	enrollment: undefined as EnrollmentState | undefined,
	/** The admin session is open (passphrase + YubiKey). */
	admin: false,
	/** Why the admin session just ended (idle, max), until read. */
	adminEnded: '' as string,
	/** Last gesture of the person here (ms), for the admin session's warning. */
	lastGesture: Date.now()
});

// --- Terminal profiles: sets of pages, one theme, one format (eria-auth termprofiles.go) ---

export const DEFAULT_PROFILE = 'default';
export const PROFILE_FORMATS: ProfileFormat[] = ['desktop', 'phone', 'tablet', 'wall-tablet', 'tv'];
/** The profile a page belongs to (a page cached before profiles: the default one). */
export const profileOf = (page: Page) => page.terminalProfile || DEFAULT_PROFILE;
export const pagesOf = (profile: string) => app.pages.filter((p) => profileOf(p) === profile);

export async function loadServices() {
	try {
		const [services, levels] = await Promise.all([client.services(), client.levels().catch(() => [])]);
		setLevelNames(levels);
		app.services = services;
		app.error = '';
	} catch (e) {
		// Offline: keep showing the last known services.
		if (!(e instanceof OpError && e.type === 'offline')) app.error = e instanceof Error ? e.message : String(e);
	} finally {
		app.loading = false;
	}
}

// The admin session ended: the screens give way to the sign-in.
client.onAdminClosed = (reason) => {
	app.admin = false;
	if (reason === 'idle' || reason === 'max') app.adminEnded = reason;
};
client.onThingsChanged = loadServices;
client.onEnrollment = (state) => (app.enrollment = state);

// A gesture keeps the admin session open (AUTH-DESIGN §3.2); the client sends
// at most one every 20 s. Polling never counts.
if (typeof document !== 'undefined')
	for (const type of ['pointerdown', 'keydown'])
		document.addEventListener(
			type,
			() => {
				app.lastGesture = Date.now();
				if (app.admin) client.gesture();
			},
			{ passive: true, capture: true }
		);
client.onRefused = (status) => (app.refused = status);
/** Terminal type deduced from the screen, shown to the admin as "automatic". */
export function detectedType(width = screen.width, coarse = matchMedia('(pointer: coarse)').matches): string {
	if (width < 300) return 'watch';
	if (width < 600) return 'phone';
	if (coarse && width <= 1366) return 'tablet';
	return 'desktop';
}

client.onConnection = (connected) => {
	app.connected = connected;
	if (connected) {
		app.refused = null;
		client.reportType(detectedType()).catch(() => {});
		void loadServices();
		void loadNotices();
	}
};
client.onStatus = (thing, online) => {
	for (const s of app.services) if (s.thing === thing) s.online = online;
};
client.onResources = useResources;
client.onOutside = (outside) => (app.outside = outside);
client.onTerminal = (terminal) => {
	app.terminal = terminal;
};

/** Back to the choice screen: the coordinator in use stays until another is chosen. */
export const changeServer = () => (app.choosing = true);
/** Leaves the choice screen for the coordinator in use. */
export const cancelServerChange = () => (app.choosing = false);

function useResources(r: Resources) {
	app.terminalProfiles = r.terminalProfiles ?? [];
}

/** Every page and the house's start page, read from auth (screenConfig): the
 * resources pushed to this terminal hold its own configuration only. */
export async function loadScreenConfig() {
	const config = await client.screenConfig();
	app.pages = config.pages;
	app.homePage = config.homePage;
	return config;
}

/** The saved coordinator in use. */
export const currentServer = () => app.saved.find((s) => s.current);

export async function loadSaved() {
	app.saved = await client.savedServers();
}

export async function start() {
	await loadSaved(); // first: the choice screen depends on it
	app.server = await client.server();
	await showCached();
	app.admin = await client.adminSession().catch(() => false);
	void locate();
}

/** Shows the local copy of the server in use until it answers. */
async function showCached() {
	const { cached, connected } = await client.start();
	if (cached.resources) useResources(cached.resources);
	if (cached.terminal) app.terminal ??= cached.terminal;
	if (cached.services) {
		app.services = cached.services;
		app.loading = false;
	}
	if (connected) void loadServices();
}

/** Switches to another saved coordinator: what was shown belonged to the old one;
 * the new one's local copy shows until its server answers. */
export async function switchServer(id: string) {
	await client.useServer(id);
	Object.assign(app, { services: [], pages: [], homePage: '', terminal: null, loading: true, refused: null, choosing: false, enrollment: undefined, admin: false });
	await loadSaved();
	app.server = currentServer()?.url || null;
	await showCached();
	void locate();
}

/** Looks for the coordinators on the LAN (a few seconds). */
export async function findCoordinators() {
	const found = await client.findCoordinators();
	app.coordinators = found.map((f) => ({ name: f.node ?? new URL(f.url).hostname, url: f.url, network: f.network }));
}

/** Uses a coordinator: the saved one with this address, else a new one. */
export async function chooseCoordinator(url: string, name: string, color: string) {
	const known = app.saved.find((s) => s.coordinatorUrl === url.replace(/\/+$/, ''));
	const id = known?.id ?? (await client.addCoordinator(url, name, color)).id; // rejects with the reason when unusable
	await switchServer(id);
}

/** Finds the server of the coordinator in use and connects to it. */
export async function locate() {
	if (!currentServer()) return;
	const url = await client.locateServer().catch(() => null);
	if (url && url !== app.server) app.server = url;
}

// A server not found yet, or gone: look again now and then.
setInterval(() => {
	if (!app.connected) void locate();
}, 10_000);

export async function signOut() {
	await client.adminClose().catch(() => {});
	app.admin = false;
}
