// App-wide reactive state, fed by the backend client.
import { client, OpError, type Found, type Page, type Profile, type Resources, type Service, type Terminal } from './client/eria';
import { setWidgetOptions } from '../widgets';
import { applyAspect } from './themes';
import { applyThemeAspect, importTheme, type ThemeManifest } from './theme';
import { loadNotices } from './notices.svelte.ts';

export const app = $state({
	/** undefined: not known yet; null: nobody signed in. */
	me: undefined as Profile | null | undefined,
	/** Address of eria-ui-server; null until chosen, undefined while loading. */
	server: undefined as string | null | undefined,
	/** Servers found on the LAN. */
	servers: [] as Found[],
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
	loading: true,
	error: '',
	connected: false,
	/** HTTP status of the last refused connection, until one succeeds. */
	refused: null as number | null
});

export async function loadServices() {
	try {
		const [services, contexts] = await Promise.all([client.services(), client.contexts()]);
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

client.onProfile = (profile) => {
	const changed = profile?.id !== app.me?.id || profile?.level !== app.me?.level;
	app.me = profile;
	if (changed && app.connected) void loadServices(); // rights depend on who is signed in
	if (changed) void loadNotices(); // so do the notices
};
client.onThingsChanged = loadServices;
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
	if (!autoChoice || app.server !== null || app.servers.length !== 1) return;
	autoChoice = false;
	await chooseServer(app.servers[0].url).catch(() => {}); // refused: the screen stays
}

/** Back to the choice screen, without choosing for the person anymore. */
export function changeServer() {
	autoChoice = false;
	app.server = null;
	app.refused = null;
}

function useResources(r: Resources) {
	app.pages = r.pages;
	app.homePage = r.homePage ?? '';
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

/** Applies the look of what is shown: a page's own aspect (Base or its
 * theme's), else Ardoise in automatic (administration, sign-in…). */
export function showAspect(page?: Page) {
	const manifest = page?.theme ? app.themes[page.theme] : undefined;
	applyThemeAspect(manifest ?? null, page?.aspect ?? '');
	applyAspect(manifest ? '' : (page?.aspect ?? ''));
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

export async function start() {
	app.server = await client.server();
	app.servers = await client.servers();
	await autoChoose();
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

export async function chooseServer(url: string) {
	await client.setServer(url); // rejects with the reason when unusable
	app.server = url;
	app.me = undefined;
	app.services = [];
}

export async function signOut() {
	await client.logout().catch(() => {});
	app.me = null;
}

/** The page opened at start: this terminal's, else the house's, else the first
 * page by title; a start page deleted since is skipped. */
export function startPage(): Page | undefined {
	const find = (id?: string) => (id ? app.pages.find((p) => p.id === id) : undefined);
	return find(app.terminal?.homePage) ?? find(app.homePage) ?? app.pages[0];
}
