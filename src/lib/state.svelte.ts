// App-wide reactive state, fed by the backend client.
import { setLevelNames } from '#lib/levels.svelte.ts';
import { client, OpError, type EnrollmentState, type Found, type Page, type Profile, type ProfileFormat, type Resources, type SavedServer, type Service, type Terminal, type TerminalProfile } from './client/eria';
import { proposedName } from './servers';
import { setWidgetOptions } from '../widgets';
import { applyAspect, aspects as baseAspects } from './themes';
import { applyThemeAspect, importTheme, type ThemeManifest } from './theme';
import { loadNotices } from './notices.svelte.ts';
import { ADMIN } from './mode.ts';

export const app = $state({
	/** undefined: not known yet; null: nobody signed in. */
	me: undefined as Profile | null | undefined,
	/** Address of eria-ui-server; null until chosen, undefined while loading. */
	server: undefined as string | null | undefined,
	/** Servers found on the LAN. */
	servers: [] as Found[],
	/** Servers added on this terminal, one of them in use (NETWORK-PLAN §3.6);
	 * in eria-ui-admin, coordinators, with the server found from each. */
	saved: [] as SavedServer[],
	/** eria-ui-admin: coordinators found on the LAN, on every ERIA network. */
	coordinators: [] as Found[],
	/** eria-ui-admin: choosing another coordinator (the wizard is open). */
	choosing: false,
	services: [] as Service[],
	/** Every page (PLAN §5.000: the same on every terminal). */
	pages: [] as Page[],
	/** The house's start page ("" = none chosen). */
	homePage: '',
	/** This terminal, as the server knows it (short code, name, type). */
	terminal: null as Terminal | null,
	/** Themes checked by the Rust side and imported, by id. */
	themes: {} as Record<string, ThemeManifest>,
	/** Why a theme is not shown, by id (its pages show with Base). */
	themeErrors: {} as Record<string, string>,
	/** A theme page draws the whole window: no Base frame around it. */
	fullscreen: false,
	/** The Pages dialog is open (sidebar, App menu). */
	pagesPlan: false,
	/** The « Nouvelle page » wizard is open. */
	newPage: false,
	/** Terminal profiles (sets of pages), the default one first. */
	terminalProfiles: [] as TerminalProfile[],
	/** The profile shown, chosen by a parent on a desktop ("" = this terminal's own). */
	shownProfile: '',
	loading: true,
	error: '',
	connected: false,
	/** Through the outer eria-ui-server: the restricted functions stay closed. */
	outside: false,
	/** HTTP status of the last refused connection, until one succeeds. */
	refused: null as number | null,
	/** This terminal with auth: none (enter a code), pending (the admin
	 * confirms), enrolled; undefined until the Rust side knows. */
	enrollment: undefined as EnrollmentState | undefined,
	/** eria-ui-admin: the admin session is open (passphrase + YubiKey). */
	admin: false,
	/** eria-ui-admin: why the admin session just ended (idle, max), until read. */
	adminEnded: '' as string,
	/** Last gesture of the person here (ms), for the admin session's warning. */
	lastGesture: Date.now()
});

/** Who may manage the pages: the parents (level ≤ 1, AUTH-DESIGN §3.6). */
export const canManagePages = () => (app.me?.level ?? 9) <= 1;

// --- Terminal profiles: sets of pages, one theme, one format (eria-auth termprofiles.go) ---

export const DEFAULT_PROFILE = 'default';
export const PROFILE_FORMATS: ProfileFormat[] = ['desktop', 'phone', 'tablet', 'wall-tablet', 'tv'];
/** The profile a page belongs to (a page cached before profiles: the default one). */
export const profileOf = (page: Page) => page.terminalProfile || DEFAULT_PROFILE;
export const pagesOf = (profile: string) => app.pages.filter((p) => profileOf(p) === profile);
export const profileById = (id: string) => app.terminalProfiles.find((p) => p.id === id);

/** This terminal's profile: the one the admin gave it, when it fits its screen; else the default one. */
export function terminalProfile(): TerminalProfile | undefined {
	const given = profileById(app.terminal?.terminalProfile ?? '');
	if (given && given.format === terminalType()) return given;
	return profileById(DEFAULT_PROFILE) ?? app.terminalProfiles[0];
}
/** Parents on a desktop may show the other profiles, to make or change them. */
export const canShowProfiles = () => canManagePages() && terminalType() === 'desktop';
/** The profile whose pages are shown: the one a parent chose here, else this terminal's. */
export const shownProfile = () => (canShowProfiles() ? profileById(app.shownProfile) : undefined) ?? terminalProfile();
/** Who may change the pages of a profile: parents, and this terminal's owner for the profile given to it. */
export const canEditProfile = (profile: string) =>
	canManagePages() || (!!app.me && app.me.id === app.terminal?.owner && !!profile && app.terminal?.terminalProfile === profile);

/** Deletes a page and the links other pages had to it (their navigation
 * elements, their groups of links), so no link leads nowhere. */
export async function deletePageAndLinks(id: string) {
	await client.deletePage(id);
	for (const p of app.pages) {
		if (p.id === id || !p.theme) continue;
		const theme = p.theme;
		let changed = false;
		const elements = p.elements.flatMap((e) => {
			const o = e.options?.[theme] as { page?: unknown; pages?: unknown } | undefined;
			if (e.type !== 'app' || !o) return [e];
			if (e.name === 'navigation' && o.page === id) return (changed = true), [];
			if (e.name === 'navigation-group' && Array.isArray(o.pages) && o.pages.includes(id)) {
				changed = true;
				return [{ ...e, options: { ...e.options, [theme]: { ...o, pages: o.pages.filter((x) => x !== id) } } }];
			}
			return [e];
		});
		if (changed) await client.savePage({ ...$state.snapshot(p), elements } as Page);
	}
}

export async function loadServices() {
	try {
		const [services, contexts, levels] = await Promise.all([client.services(), client.contexts(), client.levels().catch(() => [])]);
		setLevelNames(levels);
		setWidgetOptions({ contexts, readonly: (app.me?.level ?? 9) >= 9 }); // before the services render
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
client.onProfile = (profile) => {
	const changed = profile?.id !== app.me?.id || profile?.level !== app.me?.level;
	app.me = profile;
	if (changed && app.connected) void loadServices(); // rights depend on who is signed in
	if (changed) void loadNotices(); // so do the notices
};
client.onThingsChanged = loadServices;
client.onEnrollment = (state) => (app.enrollment = state);

// A gesture keeps the session open, the admin session too (AUTH-DESIGN
// §3.2); the client sends at most one every 20 s. Polling never counts.
if (typeof document !== 'undefined')
	for (const type of ['pointerdown', 'keydown'])
		document.addEventListener(
			type,
			() => {
				app.lastGesture = Date.now();
				if (app.me || app.admin) client.gesture();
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
	}
	if (connected) void loadServices(); // pages show before sign-in too (read only)
	if (connected) void loadNotices();
};
client.onStatus = (thing, online) => {
	for (const s of app.services) if (s.thing === thing) s.online = online;
};
client.onResources = useResources;
client.onOutside = (outside) => (app.outside = outside);
client.onTerminal = (terminal) => {
	app.terminal = terminal;
};
client.onServers = (servers) => {
	app.servers = servers;
	void autoChoose();
};

// With no server chosen yet and a single one found on the LAN, use it: the
// choice screen is only for several servers, none, or a wish to change.
let autoChoice = true;

async function autoChoose() {
	if (ADMIN) return; // eria-ui-admin connects to coordinators, not to the servers found
	if (!autoChoice || app.server !== null || app.servers.length !== 1) return;
	autoChoice = false;
	await chooseServer(app.servers[0].url, proposedName(app.servers[0])).catch(() => {}); // refused: the screen stays
}

/** The server in use when the choice screen was opened, to go back to it. */
export const previous = $state({ server: null as string | null });

/** Back to the choice screen, without choosing for the person anymore. */
export function changeServer() {
	autoChoice = false;
	if (ADMIN) return void (app.choosing = true); // the coordinator in use stays until another is chosen
	previous.server = app.server ?? null;
	app.server = null;
	app.refused = null;
}

/** Leaves the choice screen for the server in use before. */
export function cancelServerChange() {
	if (ADMIN) return void (app.choosing = false);
	app.server = previous.server;
	previous.server = null;
}

function useResources(r: Resources) {
	app.pages = r.pages;
	app.homePage = r.homePage ?? '';
	app.terminalProfiles = r.terminalProfiles ?? [];
	app.themeErrors = { ...r.themeErrors };
	for (const [id, manifest] of Object.entries(r.themes ?? {})) {
		if (app.themes[id] === manifest) continue;
		importTheme(manifest)
			.then(() => {
				const missing = [...(manifest.pages ?? []), ...(manifest.widgets ?? [])].filter((x) => !customElements.get(x.tag));
				if (missing.length) throw new Error(`undefined tags: ${missing.map((x) => x.tag).join(', ')}`);
				app.themes = { ...app.themes, [id]: manifest };
			})
			.catch((e: unknown) => {
				app.themeErrors = { ...app.themeErrors, [id]: e instanceof Error ? e.message : String(e) };
			});
	}
}

/** The aspect a page is shown with here: the one the admin chose for this
 * terminal when the page's theme (or Base) has it, else the page's own. */
export function aspectOf(page: Page): string {
	const own = app.terminal?.aspect;
	if (!own) return page.aspect;
	const manifest = page.theme ? app.themes[page.theme] : undefined;
	const offered = page.theme ? (manifest?.aspects ?? []) : baseAspects;
	return offered.some((a) => a.id === own) ? own : page.aspect;
}

/** Applies the look of what is shown: the page's aspect on this terminal
 * (Base or its theme's), else Ardoise in automatic (administration, sign-in…). */
export function showAspect(page?: Page) {
	const manifest = page?.theme ? app.themes[page.theme] : undefined;
	const aspect = page ? aspectOf(page) : '';
	applyThemeAspect(manifest ?? null, aspect);
	applyAspect(manifest ? '' : aspect);
}

/** Pages of a theme that is not (or not yet) available show with Base. */
export const themeOf = (page: Page) => (page.theme ? app.themes[page.theme] : undefined);

/** The terminal's type: set by the admin, else deduced from the screen. */
export const terminalType = () => app.terminal?.type || detectedType();

/** Touch terminals get 44 px controls (data-touch on <html>, app.css). */
const touchTypes = new Set(['watch', 'phone', 'tablet', 'wall-tablet']);
export const isTouch = () => touchTypes.has(terminalType());
$effect.root(() => {
	$effect(() => {
		document.documentElement.toggleAttribute('data-touch', isTouch());
	});
});

/** The saved server in use. */
export const currentServer = () => app.saved.find((s) => s.current);

export async function loadSaved() {
	app.saved = await client.savedServers();
}

export async function start() {
	await loadSaved(); // first: eria-ui-admin's choice screen depends on it
	app.server = await client.server();
	app.servers = await client.servers();
	await autoChoose();
	await showCached();
	if (ADMIN) {
		app.admin = await client.adminSession().catch(() => false);
		void locate();
	}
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
	// Connected already: the cache holds the latest answer. Offline: assume
	// the last profile until the server says otherwise.
	if (connected || cached.profile) app.me ??= cached.profile;
	if (connected) void loadServices();
}

/** Uses a server by its address (first start, or a server never reached):
 * the saved one, else a new one named `name` in `color` (defaults: its host,
 * a free color). */
export async function chooseServer(url: string, name?: string, color?: string) {
	await client.setServer(url, name, color); // rejects with the reason when unusable
	app.server = url;
	app.me = undefined;
	app.services = [];
	await loadSaved();
}

/** Switches to another saved server: what was shown belonged to the old one;
 * the new one's local copy shows until it answers. */
export async function switchServer(id: string) {
	await client.useServer(id);
	Object.assign(app, { me: undefined, services: [], pages: [], homePage: '', terminal: null, themeErrors: {}, loading: true, refused: null, choosing: false, enrollment: undefined, admin: false });
	await loadSaved();
	app.server = currentServer()?.url || null;
	await showCached();
	if (ADMIN) void locate();
}

// --- eria-ui-admin: coordinators, and the eria-ui-server found from each ---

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
if (ADMIN)
	setInterval(() => {
		if (!app.connected) void locate();
	}, 10_000);

export async function signOut() {
	if (ADMIN) {
		await client.adminClose().catch(() => {});
		app.admin = false;
		return;
	}
	await client.logout().catch(() => {});
	app.me = null;
}

/** The page opened at start, in the profile shown; a start page deleted since is skipped. */
export function startPage(): Page | undefined {
	// The shown profile's start page; for the default one, the terminal's or the
	// house's former one; else its first page. Without profiles (an older server), every page.
	const profile = shownProfile();
	const pages = profile ? pagesOf(profile.id) : app.pages;
	const find = (id?: string) => (id ? pages.find((p) => p.id === id) : undefined);
	const former = !profile || profile.id === DEFAULT_PROFILE ? (find(app.terminal?.homePage) ?? find(app.homePage)) : undefined;
	return find(profile?.homePage) ?? former ?? pages[0];
}
