// App-wide reactive state, fed by the backend client.
import { client, OpError, type Found, type Profile, type ScreenData, type Service } from './client/eria';
import { setWidgetOptions, type PackInfo } from '../widgets';
import { ensurePack, loadPacks } from './packs';

export const app = $state({
	/** undefined: not known yet; null: nobody signed in. */
	me: undefined as Profile | null | undefined,
	/** Address of eria-ui-server; null until chosen, undefined while loading. */
	server: undefined as string | null | undefined,
	/** Servers found on the LAN. */
	servers: [] as Found[],
	services: [] as Service[],
	screens: [] as ScreenData[],
	/** Widget packs installed on the server, those loaded, and why some failed. */
	packs: [] as PackInfo[],
	loadedPacks: [] as string[],
	packErrors: {} as Record<string, string>,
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
	if (!profile) app.services = [];
	else if (changed) void loadServices(); // rights depend on who is signed in
};
client.onThingsChanged = loadServices;
client.onRefused = (status) => (app.refused = status);
client.onConnection = (connected) => {
	app.connected = connected;
	if (connected) app.refused = null;
	if (connected && app.me) void loadServices();
};
client.onStatus = (thing, online) => {
	for (const s of app.services) if (s.thing === thing) s.online = online;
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

/** Shows the local copy at once (last services and profile), then follows
 * the server: the first message of each connection says who is signed in. */
export async function start() {
	app.server = await client.server();
	app.servers = await client.servers();
	await autoChoose();
	const { cached, connected } = await client.start();
	if (cached.profile && cached.services) {
		app.services = cached.services;
		app.loading = false;
	}
	// Connected already: the cache holds the latest answer. Offline: assume
	// the last profile until the server says otherwise.
	if (connected || cached.profile) app.me ??= cached.profile;
	// ponytail: packs stay on Standard in the app (lot 18 brings signed themes).
	await loadPacks();
	await ensurePack(app.me?.pack);
}

export async function chooseServer(url: string) {
	await client.setServer(url); // rejects with the reason when unusable
	app.server = url;
	app.me = undefined;
	app.services = [];
}

export async function loadScreens() {
	app.screens = await client.screens();
}

export async function signOut() {
	await client.logout().catch(() => {});
	app.me = null;
	app.services = [];
	app.screens = [];
}
