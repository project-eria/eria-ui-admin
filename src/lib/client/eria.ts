import { invoke } from '@tauri-apps/api/core';
import type { LevelName } from '#lib/levels.svelte.ts';
import { listen } from '@tauri-apps/api/event';
import type { Notice } from '../../sdk';
import { m } from '../paraglide/messages.js';
// Client of eria-ui-server. Everything goes through the single channel held
// by the Rust side of the app (PLAN §2.2), which keeps the session token: the
// interface sends requests and receives pushes, never touches the network.

export interface Property {
	title?: string;
	type?: string;
	unit?: string;
	minimum?: number;
	maximum?: number;
	enum?: unknown[];
	/** Values with their titles (`const` + `title`), preferred to `enum` for the labels. */
	oneOf?: { const?: unknown; title?: string }[];
	/** Array properties: the schema of each item (an `enum` makes a multiple choice). */
	items?: { type?: string; enum?: unknown[]; oneOf?: { const?: unknown; title?: string }[] };
	readOnly: boolean;
	observable: boolean;
	uriVariables?: Record<string, unknown>;
}

export interface Action {
	title?: string;
	input?: unknown;
}

/** What the viewer may do on a service (computed by the server). */
export interface Can {
	read: string[];
	write: string[];
	invoke: string[];
	/** Allowed with a confirmation (Face ID on a phone, AUTH-DESIGN §2.8). */
	confirm?: string[];
}

export interface Service {
	id: string;
	thing: string;
	capability: string;
	label: string;
	online: boolean;
	properties: Record<string, Property>;
	actions: Record<string, Action>;
	events?: Record<string, { title?: string }>;
	can?: Can;
	/** Rooms of its Thing (zones set by the admin). */
	rooms?: string[];
}

export type Listener = (value: unknown) => void;

export interface Profile {
	id: number;
	name: string;
	/** Access level 0-9 (lower = more rights, 9 = read only). */
	level?: number;
}

/** One function of a page (PLAN §5.00); its fields depend on its type. */
export type Element = {
	id: string;
	label?: string;
	hidden?: boolean;
	/** Forced widget tag. */
	widget?: string;
	/** Options per theme: {base: {…}, hex: {…}}. */
	options?: Record<string, Record<string, unknown>>;
} & (
	| { type: 'service'; thing: string; capability: string }
	| { type: 'property' | 'event'; thing: string; name: string }
	| { type: 'action'; thing: string; name: string; input?: unknown }
	| { type: 'app'; name: string }
);

/** A page (PLAN §5.000): a list of functions shown with the theme, aspect
 * and layout chosen at its creation, in one terminal profile. */
export interface Page {
	id: string;
	title: string;
	/** "" = Base. Theme, aspect and layout are fixed at creation. */
	theme: string;
	aspect: string;
	layout: string;
	version: number;
	elements: Element[];
	options: Record<string, Record<string, unknown>>;
	/** Its terminal profile, fixed at creation ("" or absent: the default one). */
	terminalProfile?: string;
}

/** Formats of a terminal profile: desktop fits the window, the others are fixed. */
export type ProfileFormat = 'desktop' | 'phone' | 'tablet' | 'wall-tablet' | 'tv';

/** A terminal profile: a set of pages with its start page, one theme and
 * aspect, for one format of screen; the admin gives each terminal one. */
export interface TerminalProfile {
	id: string;
	name: string;
	/** Format, theme and aspect are fixed at creation. */
	format: ProfileFormat;
	theme: string;
	aspect: string;
	/** One of its pages, "" = its first. */
	homePage: string;
	/** What its terminals are for (CONTEXT-PAGES-DESIGN §4.1); by default from the format. */
	role?: TerminalRole;
}

export type TerminalRole = 'personal' | 'room' | 'shared' | 'task';


/** What the app shows (pushed by the server): every page, and the checked
 * themes they use. */
export interface Resources {
	pages: Page[];
	/** theme.json of each checked theme, by id. */
	themes: Record<string, import('../theme').ThemeManifest>;
	/** Why a theme was refused, by id (its pages show with Base). */
	themeErrors: Record<string, string>;
	/** The house's start page, for terminals without their own ("" = none). */
	homePage?: string;
	/** The terminal profiles, the default one first. */
	terminalProfiles?: TerminalProfile[];
}

/** This terminal, as the relay describes it (from auth's configuration). */
export interface Terminal {
	id: string;
	name: string;
	/** Screen size chosen by the admin; "" = the detected one. */
	type: string;
	detectedType: string;
	/** Page opened at start; "" = the house's. */
	homePage?: string;
	/** The profile the admin gave it ("" = the default one). */
	terminalProfile?: string;
	/** Its owner (a phone's person, 0: none). */
	owner?: number;
	/** An aspect of its pages' theme chosen by the admin ("" = the pages' own): a lighter one for a slow terminal. */
	aspect?: string;
}

/** A terminal record in auth (eria-ui-admin, AUTH-DESIGN §1.2, §2.5). */
/** A requirement (AUTH-DESIGN §2.4): level per locality (local, remote,
 * outside; 0 = nobody) and, for a write or invoke, when a confirmation is
 * needed. */
export interface Rule {
	l: [number, number, number];
	c?: 'never' | 'outside' | 'remote' | 'always';
}

/** A Thing as auth sees it: its functions, defaults, the admin's rules, the
 * overrides of the states, and the table it gets now. */
/** An app key registered by the coordinator (auth GET /v1/apps, AUTH-DESIGN §1.3). */
export interface AppRecord {
	id: string;
	app: string;
	node: string; // an ESP32 is registered under its own name: node === app
	kid: string; // "" once cut
	registered: number;
	lastToken: number; // 0: never asked for one
	things: number; // Things whose description it signed
	grants: string[]; // on the Things of other apps, accepted at its deployment (step 4)
}

/** A journal line as auth keeps it (AUTH-DESIGN §4.5). */
export interface JournalLine {
	id: number;
	at: number; // unix seconds, auth's clock
	source: string; // auth, coordinateur, eria-ui-server-…, app:<id>
	type: string;
	subject?: string;
	object?: string;
	result: string; // ok, denied
	reason?: string;
	jti?: string;
	detail?: string;
	keep: number; // days: 30 or 365
}

/** A grant the admin gave a person (AUTH-DESIGN §2.6, step 4c). */
export interface PersonGrant {
	profile: number;
	grant: string; // <thing|room>:<selector>:<read|write|invoke|*>
	expires: number; // unix, 0: never
	added: number;
	confirmable: boolean; // covers a confirmable command today: 90 days at most
}

/** An eria-core model (LightBasic…): the default rules of its functions on its Things (AUTH-DESIGN §2.4, models). */
export interface ModelRights {
	id: string;
	things: string[]; // its adopted Things
	functions: { key: string; rule: Rule | null }[]; // rule: the admin's, null = not set, closed
}

export interface ThingRights {
	id: string;
	title: string;
	app: string; // id of the app that signs its description, "" none yet
	types: string[];
	seenTypes: string[];
	functions: string[];
	zones: string[];
	/** Seconds eria-ui-server keeps a set point the real state has not reached; 0 = its default (30 s). */
	setpointTimeout?: number;
	adopted: boolean;
	seen: number;
	rules: Record<string, Rule>;
	defaults: Record<string, Rule>;
	seenDefaults?: Record<string, Rule> | null; // what accepting the models of the last TD gives; absent: an auth too old to say
	effective: Record<string, Rule> | null;
	states?: Record<string, Record<string, Rule>>;
	groups?: GroupRights[]; // declared by its app (AUTH-DESIGN §2.4, groups)
}

/** A group of functions of one operation, ruled at once or function by function. */
export interface GroupRights {
	id: string;
	title: string;
	functions: string[];
	individual: boolean;
	rule: Rule | null; // the group's, null when individual
	pending: string[]; // new in a group set, without its rule until accepted
}

export interface Simulation {
	allow: boolean;
	step: number;
	reason: string;
	level: number;
	/** The grant that allowed it, and the step it ends at without it. */
	grant?: string;
	withoutStep?: number;
	/** Past the place step: where from (local, remote, outside), and the
	 * level the function asks there (0: nobody). */
	place?: 'local' | 'remote' | 'outside';
	need: number;
}

export interface TerminalRecord {
	id: string;
	name: string;
	/** fixed (screen in a room), phone (personal) or computer. */
	type: 'fixed' | 'phone' | 'computer';
	/** Room of a fixed screen ("" for the others). */
	zone?: string;
	/** Level floor 1-9: the terminal never gives more than this. */
	floor: number;
	roomOnly: boolean;
	/** Owner profile of a phone (0: none). */
	owner?: number;
	status: 'new' | 'pending' | 'active' | 'blocked';
	/** When the code was typed (unix seconds). */
	enrolled?: number;
	/** The app and system that typed it, as they said: shown, never trusted. */
	device?: string;
	/** A phone whose Face ID validates the admin's requests. */
	validator?: boolean;
	lastSeen?: number;
	/** A new bio key after a biometric change, waiting for the admin (AUTH-DESIGN §1.2). */
	bioPending?: { since: number; print: string; kid: string; key: string };
}

/** This phone's bio key as auth knows it: active, pending (the admin
 * confirms it), refused, or none (no biometry). print: 8 hex characters the
 * admin compares. */
export interface BioState {
	state: 'active' | 'pending' | 'refused' | 'none';
	since?: number;
	print?: string;
	/** The admin's phone: the YubiKey confirms its new key. */
	validator?: boolean;
}

/** This terminal's enrollment request (AUTH-DESIGN §1.2): the code it shows
 * until the admin types it, 10 min. */
export interface EnrollmentRequest {
	code: string;
	expires: number;
}

/** An admin request the admin's phone may validate (AUTH-DESIGN §3.5). */
export interface Validation {
	request: string;
	kind: 'admin-session' | 'order';
	/** The computer that asks. */
	origin: string;
	expires: number;
	/** An order to the coordinator: its verb and canonical facts (JSON). */
	verb?: string;
	facts?: string;
}

/** An open enrollment request, as the admin sees it: no code, they type it. */
export interface PendingRequest {
	id: string;
	device?: string;
	created: number;
	expires: number;
}

/** The terminal settings the admin gives when enrolling a new one. */
export type TerminalSettings = Omit<TerminalRecord, 'id' | 'status' | 'enrolled' | 'device' | 'lastSeen'>;

/** Enrollment of this terminal: none (ask), pending (its code waits for the
 * admin), expired (ask again), enrolled. */
export type EnrollmentState = 'none' | 'pending' | 'expired' | 'enrolled';

/** A failed request: its type (offline, refused, timeout, invalid, failed),
 * and seconds to wait when the profile is locked. */
export class OpError extends Error {
	constructor(
		message: string,
		readonly type: string,
		readonly retryAfter = 0
	) {
		super(message);
	}
}

/** What a widget receives: everything it may do with one Thing. */
export interface ThingHandle {
	readonly id: string;
	read(property: string): Promise<unknown>;
	write(property: string, value: unknown): Promise<void>;
	invoke(action: string, input?: unknown): Promise<unknown>;
	/** Calls back with the current value, then every change; returns the unsubscribe. */
	observe(property: string, listener: Listener): () => void;
	/** Calls back with each occurrence of an event; returns the unsubscribe. */
	subscribe(event: string, listener: Listener): () => void;
	/**
	 * Calls back with the set point of a property (the value an app asked for, kept by
	 * eria-ui-server until the real state reaches it), then each change; undefined when
	 * there is none. Only for a property the widget observes. Optional: absent from
	 * older apps and from the themes' mocks.
	 */
	observeSetpoint?(property: string, listener: Listener): () => void;
}

type Reply = { result?: unknown; error?: { type: string; message: string; retryAfter?: number } };

type Push =
	| { push: 'welcome'; profile: Profile | null; terminal: Terminal; level: number; signedIn: boolean; outside?: boolean }
	| { push: 'terminal'; terminal: Terminal }
	| { push: 'value'; thing: string; property: string; value: unknown }
	| { push: 'setpoint'; thing: string; property: string; value?: unknown }
	| { push: 'situation'; actives: string[] | null; incident: import('../situation').Incident | null }
	| { push: 'event'; thing: string; event: string; value: unknown }
	| { push: 'online'; thing: string; online: boolean }
	| { push: 'things-changed' | 'contexts-changed' | 'notices-changed' }
	| { push: string };

/** The local copy kept by the Rust side, shown before the server answers. */
export interface Cached {
	services: Service[] | null;
	resources: Resources | null;
	profile: Profile | null;
	terminal: Terminal | null;
}

export interface Found {
	name: string;
	url: string;
	/** The server's ERIA network (absent: the default one). */
	network?: string | null;
}

/** A server added on this terminal (one per ERIA network). */
export interface SavedServer {
	id: string;
	url: string;
	name: string;
	/** A color of the palette (servers.ts). */
	color: string;
	/** The server in use. */
	current: boolean;
	/** eria-ui-admin: the coordinator this entry stands for (`url`: its server, "" until found). */
	coordinatorUrl?: string | null;
}

/** eria-ui-admin: a coordinator found on the LAN, on any ERIA network. */
export interface FoundCoordinator {
	url: string;
	node: string | null;
	network: string | null;
}

/** How the client reaches the Rust side (replaced in tests). */
export interface Transport {
	call<T>(command: string, args?: Record<string, unknown>): Promise<T>;
	on<T>(event: string, handler: (payload: T) => void): void;
}

const tauri: Transport = {
	call: (command, args) => invoke(command, args),
	on: (event, handler) => void listen(event, (e) => handler(e.payload as never))
};

/** A Thing as the explorer lists it. */
export interface ThingInfo {
	id: string;
	title: string;
	url: string;
	/** Machine announcing it over mDNS; absent when added by address. */
	node?: string;
	online: boolean;
	hidden: boolean;
	manual: boolean;
}

const key = (thing: string, property: string) => `${thing}\n${property}`;

/** The relay's and auth's terminal (screen, detectedScreen) as the screens use it. */
function toTerminal(t: {
	id: string;
	name: string;
	screen?: string;
	detectedScreen?: string;
	homePage?: string;
	terminalProfile?: string;
	owner?: number;
	aspect?: string;
}): Terminal {
	return {
		id: t.id,
		name: t.name,
		type: t.screen ?? '',
		detectedType: t.detectedScreen ?? '',
		homePage: t.homePage ?? '',
		terminalProfile: t.terminalProfile ?? '',
		owner: t.owner ?? 0,
		aspect: t.aspect ?? ''
	};
}

export class EriaClient {
	#listeners = new Map<string, Set<Listener>>();
	#eventListeners = new Map<string, Set<Listener>>();
	#values = new Map<string, unknown>();
	#setpoints = new Map<string, unknown>();
	#setpointListeners = new Map<string, Set<Listener>>();
	#handles = new Map<string, ThingHandle>();
	/** Commands allowed with a confirmation, "thing/kind/name" (from the services' can). */
	#confirms = new Set<string>();
	#started = false;

	/** Who is signed in, sent by the server at each (re)connection. */
	onProfile: (profile: Profile | null) => void = () => {};
	/** Thing went on/offline. */
	onStatus: (thing: string, online: boolean) => void = () => {};
	/** Things appeared or vanished, or the contexts changed: re-read them. */
	onThingsChanged: () => void = () => {};
	/** The notifications changed (new, resolved, read elsewhere): re-read them. */
	onNoticesChanged: () => void = () => {};
	/** Active contexts and incident, for the choice of the home page's content (situation.svelte.ts). */
	onSituation: (situation: import('../situation').Situation) => void = () => {};
	/** Channel state, for the "reconnecting" notice. */
	onConnection: (connected: boolean) => void = () => {};
	/** Servers found on the LAN. */
	onServers: (servers: Found[]) => void = () => {};
	/** The server refused the channel (HTTP status): not an eria-ui-server. */
	onRefused: (status: number) => void = () => {};
	/** Theme, aspect and pages of the terminal, after each change. */
	onResources: (resources: Resources) => void = () => {};
	/** This terminal, at each connection and when the admin changes it. */
	onTerminal: (terminal: Terminal) => void = () => {};
	/** A version of the app checked and ready to install (AUTH-DESIGN §3.4). */
	onUpdate: (version: string) => void = () => {};
	/** eria-ui-admin: the admin session ended (auth closed it, or signed out). */
	/** The admin session ended: signed-out, idle (5 min without a gesture) or max (2 h). */
	onAdminClosed: (reason: string) => void = () => {};
	/** The version ready to install, once checked; none on a phone. */
	updateReady(): Promise<string | null> {
		return this.transport.call('update_ready');
	}
	/** Installs the ready version; the app restarts. */
	async installUpdate() {
		await this.transport.call('install_update');
	}
	/** « Rechercher une mise à jour »: the server asks the coordinator now; the version
	 * ready to install (also told through onUpdate), null when up to date. */
	async checkUpdate(): Promise<string | null> {
		const version = await this.transport.call<string | null>('check_update');
		if (version) this.onUpdate(version);
		return version;
	}
	/** Connected through the outer eria-ui-server (from the VPN, AUTH-DESIGN §2.3). */
	onOutside: (outside: boolean) => void = () => {};
	/** Whether this terminal is enrolled with auth. */
	onEnrollment: (state: EnrollmentState) => void = () => {};
	/** The YubiKey took the PIN and blinks: touch it now. */
	onYubikeyTouch: () => void = () => {};

	constructor(private transport: Transport = tauri) {}

	/** Starts listening to the Rust side; observations are sent again at each
	 * reconnection. Returns the local copy, to show before the server answers. */
	async start(): Promise<{ cached: Cached; connected: boolean }> {
		if (!this.#started) {
			this.#started = true;
			const on = this.transport.on.bind(this.transport);
			on<Push>('eria://push', (msg) => this.#receive(msg));
			on<boolean>('eria://connection', (connected) => {
				this.onConnection(connected);
				// The server sends the set points again with the observations.
				if (!connected) for (const k of [...this.#setpoints.keys()]) this.#setpoint(k, undefined);
				if (connected) this.#observeAll();
			});
			on<Found[]>('eria://servers', (servers) => this.onServers(servers));
			on<number>('eria://refused', (status) => this.onRefused(status));
			on<Resources>('eria://resources', (resources) => this.onResources(resources));
			on<EnrollmentState>('eria://enrollment', (state) => this.onEnrollment(state));
			on<string>('eria://yubikey', () => this.onYubikeyTouch());
			on<Profile | null>('eria://profile', (profile) => this.onProfile(profile));
			on<string>('eria://update', (version) => this.onUpdate(version));
			on<string>('eria://admin', (reason) => this.onAdminClosed(reason));
		}
		const [cached, connected, enrollment] = await Promise.all([
			this.transport.call<Cached>('cached'),
			this.transport.call<boolean>('connected'),
			// Told before this interface listened (a phone starts it late).
			this.transport.call<EnrollmentState | null>('enrollment')
		]);
		if (enrollment) this.onEnrollment(enrollment);
		this.onConnection(connected);
		if (connected) this.#observeAll();
		return { cached, connected };
	}

	/** Chosen server address; null before the first choice. */
	server(): Promise<string | null> {
		return this.transport.call('server');
	}
	/** Uses the saved server with this address, else adds it (default name:
	 * its host; color: a free one). Rejects with the reason when unusable. */
	async setServer(url: string, name?: string, color?: string) {
		await this.transport.call('set_server', { url, name, color });
	}
	/** The servers added on this terminal. */
	savedServers(): Promise<SavedServer[]> {
		return this.transport.call('saved_servers');
	}
	/** Adds a server without leaving the one in use. */
	addServer(url: string, name: string, color: string): Promise<SavedServer> {
		return this.transport.call('add_server', { url, name, color });
	}
	async editServer(id: string, name: string, color: string) {
		await this.transport.call('edit_server', { id, name, color });
	}
	/** Never the server in use. */
	async removeServer(id: string) {
		await this.transport.call('remove_server', { id });
	}
	/** Switches to a saved server: its session and local copy come back. */
	async useServer(id: string) {
		await this.transport.call('use_server', { id });
	}
	servers(): Promise<Found[]> {
		return this.transport.call('servers');
	}

	async #request<T>(op: string, fields: Record<string, unknown> = {}): Promise<T> {
		const reply = await this.transport.call<Reply>('request', { req: { op, ...fields } });
		if (reply.error) throw new OpError(reply.error.message, reply.error.type, reply.error.retryAfter ?? 0);
		return reply.result as T;
	}

	async services(): Promise<Service[]> {
		const list: Service[] = await this.#request('services');
		this.#confirms = new Set(
			list.flatMap((s) => (s.can?.confirm ?? []).flatMap((n) => [`${s.thing}/property/${n}`, `${s.thing}/action/${n}`]))
		);
		return list;
	}

	/** A command the Thing takes only confirmed (AUTH-DESIGN §2.8): Face ID on
	 * this phone first, its confirm token sent with the command. */
	async #command(op: 'write' | 'invoke', thing: string, name: string, value: unknown) {
		const kind = op === 'write' ? 'property' : 'action';
		const confirm = this.#confirms.has(`${thing}/${kind}/${name}`)
			? await this.transport.call<string>('confirm', { thing, kind, name, input: value ?? null }).catch((e: unknown) => {
					// Only a phone has a bio key: say so on a computer rather than « Face ID changed ».
					if (!/iPhone|iPad/.test(navigator.userAgent) && String(e instanceof Error ? e.message : e).startsWith('no bio key')) {
						throw new Error(m.confirm_phone_only());
					}
					throw e;
				})
			: undefined;
		return this.#request(op, { thing, name, value, ...(confirm ? { confirm } : {}) });
	}
	/** Notifications the person on this terminal may see, newest first. */
	notices(): Promise<Notice[]> {
		return this.#request('notices');
	}
	markRead(ids: string[]): Promise<boolean> {
		return this.#request('markRead', { value: ids });
	}
	/** The names of the levels 1 to 9 (display only). */
	levels(): Promise<LevelName[]> {
		return this.#request('levels');
	}
	contexts(): Promise<{ id: string; label: string }[]> {
		return this.#request('contexts');
	}

	// --- auth, through the relay's tunnel (the Rust side keeps keys and tokens) ---

	/** Asks to enroll this terminal: the code to show the admin. */
	askEnrollment(): Promise<EnrollmentRequest> {
		return this.transport.call('ask_enrollment');
	}
	/** The open request's code, for a screen opened after it was asked. */
	enrollmentRequest(): Promise<EnrollmentRequest | null> {
		return this.transport.call('enrollment_request');
	}
	/** This phone's bio key; a key iOS voided (Face ID changed) is replaced
	 * at once by one waiting for the admin (AUTH-DESIGN §1.2). */
	bioState(): Promise<BioState> {
		return this.transport.call('bio_state');
	}
	/** Asks again for a bio key the admin refused. */
	bioRenew(): Promise<BioState> {
		return this.transport.call('bio_renew');
	}
	/** Whether this terminal signs in with Face ID or Touch ID (a phone, AUTH-DESIGN §2.5). */
	async hasBio(): Promise<boolean> {
		return (await this.bioState()).state === 'active';
	}
	/** Signs the phone's owner in: iOS shows its Face ID or Touch ID prompt. */
	async loginBio(): Promise<Profile> {
		try {
			return await this.transport.call<Profile>('login_bio');
		} catch (e) {
			const err = e as { type?: string; message?: string };
			throw new OpError(err.message ?? String(e), err.type ?? 'failed', 0);
		}
	}
	/** The admin's phone: the requests it may validate (rejects when it is no validator). */
	validations(): Promise<Validation[]> {
		return this.transport.call('validations');
	}
	/** The admin's phone validates a request: iOS shows Face ID with what it validates. */
	async validateAdmin(request: string) {
		await this.transport.call('validate_admin', { request });
	}
	/** eria-ui-admin: whether the phone validated the request; the session is then open. */
	adminSessionReady(request: string): Promise<boolean> {
		return this.transport.call('admin_session_ready', { request });
	}
	/** Makes a phone a validator of the admin's requests; the YubiKey signs it. */
	async setValidator(terminal: string, pin: string) {
		await this.transport.call('admin_set_validator', { terminal, pin });
	}
	/** Confirms a phone's new bio key; the admin's own phone needs the YubiKey (pin). */
	async confirmBio(terminal: string, pin?: string) {
		if (pin === undefined) await this.adminCall('POST', `/v1/terminals/${terminal}/bio`, {});
		else await this.transport.call('admin_confirm_bio', { terminal, pin });
	}
	async refuseBio(terminal: string) {
		await this.adminCall('DELETE', `/v1/terminals/${terminal}/bio`);
	}
	async removeValidator(terminal: string) {
		await this.adminCall('DELETE', `/v1/terminals/${terminal}/validator`);
	}

	signInProfiles(): Promise<Profile[]> {
		return this.transport.call('sign_in_names');
	}
	/** Rejects with OpError (refused + retryAfter while the terminal waits). */
	async login(profile: number, pin: string): Promise<Profile> {
		try {
			return await this.transport.call<Profile>('login', { profile, pin });
		} catch (e) {
			const err = e as { type?: string; message?: string; retryAfter?: number };
			throw new OpError(err.message ?? String(e), err.type ?? 'failed', err.retryAfter ?? 0);
		}
	}
	async logout() {
		await this.transport.call('logout');
	}
	/** « Rester connecté »: the admin session is renewed at once. */
	adminKeepAlive(): Promise<void> {
		return this.transport.call('admin_keep_alive');
	}
	/** Seconds since the admin session opened (2 h at most), null without one. */
	adminOpened(): Promise<number | null> {
		return this.transport.call('admin_opened');
	}
	#lastGesture = 0;
	/** A gesture keeps the session open (sent at most every 20 s). */
	gesture() {
		const now = Date.now();
		if (now - this.#lastGesture < 20_000) return;
		this.#lastGesture = now;
		void this.transport.call('gesture').catch(() => {});
	}

	// eria-ui-admin: the admin session (passphrase, then the YubiKey) and
	// auth's administration, reached with the admin token kept on the Rust side.
	/** The level 0 passphrase; answers the request the YubiKey must sign. */
	adminOpen(passphrase: string): Promise<{ request: string; terminal: string }> {
		return this.transport.call('admin_open', { passphrase });
	}
	/** The YubiKey signs (PIV PIN, then touch); the admin session opens. */
	async adminValidate(request: string, pin: string) {
		await this.transport.call('admin_validate', { request, pin });
	}
	adminSession(): Promise<boolean> {
		return this.transport.call('admin_session');
	}
	async adminClose() {
		await this.transport.call('admin_close');
	}
	adminCall<T>(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<T> {
		return this.transport.call('admin_call', { method, path, body: body ?? null });
	}
	/** The first admin of a house: the code of `eria-auth bootstrap`. */
	async bootstrap(code: string, passphrase: string, yubikey: string, computer: string) {
		await this.transport.call('bootstrap', { code, passphrase, yubikey, computer });
	}
	/** The YubiKey's public key (PEM, ykman piv keys export 9c) on this computer. */
	async setYubikey(pem: string) {
		await this.transport.call('set_yubikey', { pem });
	}

	/** Profile management (admin session). */
	profiles(): Promise<Profile[]> {
		return this.adminCall('GET', '/v1/profiles');
	}
	/** Level 0 takes a passphrase, the other levels a 4-digit PIN. */
	createProfile(p: { name: string; level: number; secret: string }): Promise<Profile> {
		return this.adminCall('POST', '/v1/profiles', p);
	}
	async updateProfile(id: number, changes: { name?: string; level?: number; secret?: string }) {
		await this.adminCall('PATCH', `/v1/profiles/${id}`, changes);
	}
	async deleteProfile(id: number) {
		await this.adminCall('DELETE', `/v1/profiles/${id}`);
	}

	/** Rights per Thing (admin session, AUTH-DESIGN §2.4, §2.5). */
	thingRights(): Promise<ThingRights[]> {
		return this.adminCall('GET', '/v1/things');
	}
	async adoptThing(id: string) {
		await this.adminCall('POST', `/v1/things/${encodeURIComponent(id)}/adopt`);
	}
	async forgetThingRights(id: string) {
		await this.adminCall('DELETE', `/v1/things/${encodeURIComponent(id)}`);
	}
	async setZones(id: string, zones: string[]) {
		await this.adminCall('PUT', `/v1/things/${encodeURIComponent(id)}/zones`, zones);
	}
	/** How long a set point of the Thing waits for the real state, in seconds (0 = default). */
	async setSetpointTimeout(id: string, seconds: number) {
		await this.adminCall('PUT', `/v1/things/${encodeURIComponent(id)}/setpoint-timeout`, seconds);
	}
	/** The admin's rule of a function, or the override of a state; null: back to the default. */
	async setRule(id: string, key: string, rule: Rule | null, state = '') {
		await this.adminCall('PUT', `/v1/things/${encodeURIComponent(id)}/rules`, { state, key, rule });
	}
	/** A group's rule, written on every member; null: function by function. */
	async setGroupRule(id: string, group: string, rule: Rule | null) {
		await this.adminCall('PUT', `/v1/things/${encodeURIComponent(id)}/groups/${encodeURIComponent(group)}`, rule ? { rule } : { individual: true });
	}
	/** A function new in a group set: accepted (it gets the group's rule) or left without a right. */
	async settlePending(id: string, group: string, key: string, accept: boolean) {
		await this.adminCall('POST', `/v1/things/${encodeURIComponent(id)}/groups/${encodeURIComponent(group)}/pending`, { key, accept });
	}
	/** The models and the rules of their functions. */
	models(): Promise<ModelRights[]> {
		return this.adminCall('GET', '/v1/models');
	}
	/** A model's rule for one of its functions; null: back to ERIA's. */
	async setModelRule(model: string, key: string, rule: Rule | null) {
		await this.adminCall('PUT', `/v1/models/${encodeURIComponent(model)}/rules`, { key, rule });
	}
	/** The Things of a model drop their own rules on its functions; gives how many went. */
	async followModel(model: string): Promise<number> {
		return (await this.adminCall<{ removed: number }>('POST', `/v1/models/${encodeURIComponent(model)}/follow`)).removed;
	}
	/** The grants of every profile. */
	grants(): Promise<PersonGrant[]> {
		return this.adminCall('GET', '/v1/grants');
	}
	/** Gives a profile a grant, or renews it; expires 0: never (90 days at most on a confirmable command). */
	addGrant(profile: number, grant: string, expires = 0): Promise<PersonGrant> {
		return this.adminCall('POST', `/v1/profiles/${profile}/grants`, { grant, expires });
	}
	/** Takes a grant back: the person's tokens fall, the next ones come without it. */
	async removeGrant(profile: number, grant: string) {
		await this.adminCall('DELETE', `/v1/profiles/${profile}/grants/${encodeURIComponent(grant)}`);
	}
	/** What a Thing would decide for this terminal and profile (0: signed out), or for an app. */
	simulate(q: { app?: string; terminal: string; profile: number; out: boolean; thing: string; key: string }): Promise<Simulation> {
		return this.adminCall('POST', '/v1/simulate', q);
	}

	/** The journal's lines from `from` to `to` (unix seconds, two days at most): the reading is journaled. */
	journal(from: number, to: number): Promise<JournalLine[]> {
		return this.adminCall('GET', `/v1/journal?from=${Math.floor(from)}&to=${Math.floor(to)}`);
	}
	/** The lines of one session: its opening, its tokens' uses and refusals, its closing. */
	journalSession(session: string): Promise<JournalLine[]> {
		return this.adminCall('GET', `/v1/journal?session=${encodeURIComponent(session)}`);
	}

	/** The apps and devices with a key, and when each eria-ui-server last got its token. */
	apps(): Promise<AppRecord[]> {
		return this.adminCall('GET', '/v1/apps');
	}
	relayTokens(): Promise<{ interieur: number; exterieur: number }> {
		return this.adminCall('GET', '/v1/apps/servers');
	}
	/** Cuts an app off: its key goes, its tokens fall. */
	async retireApp(id: string) {
		await this.adminCall('POST', `/v1/apps/${encodeURIComponent(id)}/retire`);
	}
	/** Frees the Things of a cut app: the next app to sign their description takes them. */
	async releaseApp(id: string): Promise<number> {
		return (await this.adminCall<{ released: number }>('POST', `/v1/apps/${encodeURIComponent(id)}/release`)).released;
	}

	/** Terminal records (admin session). */
	terminalRecords(): Promise<TerminalRecord[]> {
		return this.adminCall('GET', '/v1/terminals');
	}
	/** The open enrollment requests of terminals. */
	enrollmentRequests(): Promise<PendingRequest[]> {
		return this.adminCall('GET', '/v1/requests');
	}
	/** Binds a request once its code is typed: a new terminal, or an existing one enrolled again. */
	enroll(request: string, code: string, target: { terminal: TerminalSettings } | { existing: string }): Promise<TerminalRecord> {
		return this.adminCall('POST', `/v1/requests/${request}/enroll`, { code, ...target });
	}
	async updateTerminal(id: string, t: Omit<TerminalRecord, 'id' | 'type' | 'status' | 'enrolled' | 'device' | 'lastSeen'>) {
		await this.adminCall('PATCH', `/v1/terminals/${id}`, t);
	}
	async terminalOp(id: string, op: 'block' | 'unblock' | 'reset-counter') {
		await this.adminCall('POST', `/v1/terminals/${id}/${op}`);
	}
	async deleteTerminal(id: string) {
		await this.adminCall('DELETE', `/v1/terminals/${id}`);
	}
	/** Revokes every terminal but this computer; the YubiKey signs it. */
	revokeAll(pin: string): Promise<{ revoked: number }> {
		return this.transport.call('admin_revoke_all', { pin });
	}
	/** Screen size ("" = detected) and start page of a terminal. */
	async setScreen(id: string, screen: string, homePage: string, terminalProfile = '', aspect = '') {
		await this.adminCall('PATCH', `/v1/terminals/${id}/screen`, { screen, homePage, terminalProfile, aspect });
	}
	/** Screen, start page and profile of every terminal (auth's configuration). */
	async screens(): Promise<Terminal[]> {
		return (await this.screenConfig()).terminals;
	}
	/** The terminals as above, and the terminal profiles to give them. */
	async screenConfig(): Promise<{ terminals: Terminal[]; terminalProfiles: TerminalProfile[] }> {
		const c = await this.adminCall<{ terminals: Parameters<typeof toTerminal>[0][]; terminalProfiles?: TerminalProfile[] }>('GET', '/v1/config');
		return { terminals: c.terminals.map(toTerminal), terminalProfiles: c.terminalProfiles ?? [] };
	}

	/** One page: shared, or the profile's own. */
	page(id: string): Promise<Page> {
		return this.#request('page', { value: id });
	}
	/** Every page. */
	pages(): Promise<Page[]> {
		return this.#request('pages');
	}
	/** Creates (no id) or updates a page; rejects when it changed meanwhile. */
	/** Creates (no id) or updates a page (level 0); theme, aspect and layout stay as created. */
	savePage(page: Omit<Page, 'id' | 'version'> & { id?: string; version?: number }): Promise<Page> {
		return this.#request('savePage', { value: page });
	}
	/** Sets the start page of a terminal profile (who may write its pages). */
	saveTerminalProfile(profile: TerminalProfile): Promise<TerminalProfile> {
		return this.#request('saveTerminalProfile', { value: profile });
	}
	/** ERIA Admin: creates (no id) or renames a terminal profile. */
	adminSaveTerminalProfile(profile: Omit<TerminalProfile, 'id' | 'homePage'> & { id?: string; homePage?: string }): Promise<TerminalProfile> {
		return this.adminCall('POST', '/v1/terminal-profiles', profile);
	}
	/** ERIA Admin: deletes a terminal profile and its pages. */
	async deleteTerminalProfile(id: string) {
		await this.adminCall('DELETE', `/v1/terminal-profiles/${id}`);
	}
	async deletePage(id: string) {
		await this.#request('deletePage', { value: id });
	}

	/** Every Thing the server knows, hidden ones included (level 0). */
	things(): Promise<ThingInfo[]> {
		return this.#request('things');
	}
	/** A Thing's Thing Description as received (level 0). */
	td(thing: string): Promise<Record<string, unknown>> {
		return this.#request('td', { thing });
	}
	/** Adds a Thing by its TD address or host (level 0). */
	addThing(address: string): Promise<{ id: string; url: string }> {
		return this.#request('addThing', { value: address });
	}
	async forgetThing(thing: string) {
		await this.#request('forgetThing', { thing });
	}

	// The eria-coordinator coordinator, reached directly by the Rust side on the LAN,
	// never through eria-ui-server (eria-ui-admin).
	/** Where the coordinator is: found over mDNS, or the address typed (url null: not found). */
	coordinatorInfo(): Promise<{ url: string | null; typed: boolean }> {
		return this.transport.call('coordinator_info');
	}
	coordinatorRead(name: string): Promise<unknown> {
		return this.transport.call('coordinator_read', { name });
	}
	/** Invokes a coordinator action with the admin token (Rust side). An order
	 * answers {order}: it runs once validated, `coordinatorValidate` or `coordinatorPhone`. */
	coordinatorAction(name: string, value: Record<string, unknown> = {}): Promise<unknown> {
		return this.transport.call('coordinator_action', { name, value });
	}
	/** Signs an order with the YubiKey (PIN, then touch): the coordinator runs it. */
	coordinatorValidate(id: string, pin: string): Promise<unknown> {
		return this.transport.call('coordinator_validate', { id, pin });
	}
	/** Whether the admin's phone signed the order: the coordinator's result once
	 * it ran, null while it waits. */
	coordinatorPhone(id: string, phone: string): Promise<unknown> {
		return this.transport.call('coordinator_phone', { id, phone });
	}
	/** Gives up an order. */
	async coordinatorForget(id: string) {
		await this.transport.call('coordinator_forget', { id });
	}
	/** The coordinator's address when mDNS can't find it (empty = search again). */
	async setCoordinatorUrl(url: string) {
		await this.transport.call('set_coordinator_url', { url });
	}
	// eria-ui-admin's Devices, straight from the LAN (Rust side), not the server.
	/** The Things of the coordinator's network, announced or added by hand (a few seconds). */
	async adminThings(): Promise<ThingInfo[]> {
		const list = await this.transport.call<(Omit<ThingInfo, 'hidden' | 'node'> & { node: string | null })[]>('admin_things');
		return list.map((t) => ({ ...t, node: t.node ?? undefined, hidden: false }));
	}
	adminTd(url: string): Promise<Record<string, unknown>> {
		return this.transport.call('admin_td', { url });
	}
	/** Adds a Thing by its TD's address or host; answers the TD's address. */
	adminAddThing(address: string): Promise<string> {
		return this.transport.call('admin_add_thing', { address });
	}
	async adminForgetThing(url: string) {
		await this.transport.call('admin_forget_thing', { url });
	}
	/** A read (GET), write (PUT) or action (POST) at an address of a TD's forms. */
	thingCall(method: 'GET' | 'PUT' | 'POST', url: string, body?: unknown): Promise<unknown> {
		return this.transport.call('thing_call', { method, url, body: body ?? null });
	}
	/** The coordinators on the LAN, on every ERIA network (takes a few seconds). */
	findCoordinators(): Promise<FoundCoordinator[]> {
		return this.transport.call('find_coordinators');
	}
	/** Adds a coordinator without using it; its server is found afterwards. */
	addCoordinator(url: string, name: string, color: string): Promise<SavedServer> {
		return this.transport.call('add_coordinator', { url, name, color });
	}
	/** Finds the eria-ui-server of the coordinator in use and connects to it (null: not found). */
	locateServer(): Promise<string | null> {
		return this.transport.call('locate_server');
	}
	/** The eria-ui-server of the coordinator in use, typed when it can't be found. */
	async setServerUrl(url: string) {
		await this.transport.call('set_server_url', { url });
	}

	/** Themes installed on the server (level 0). */
	themes(): Promise<{ id: string; name: string; version: string; report: boolean; aspects: { id: string; name: string }[]; layouts: string[]; error?: string }[]> {
		return this.#request('themes');
	}

	/** The house's start page ("" = the first page by title), level ≤ 1. */
	async setHomePage(id: string) {
		await this.#request('setHomePage', { value: id });
	}
	/** Type deduced from the screen, shown to the admin as "auto". */
	async reportType(type: string) {
		await this.#request('reportType', { value: type });
	}

	/** Same handle for the same Thing, so widgets don't resubscribe on re-render. */
	thing(id: string): ThingHandle {
		let handle = this.#handles.get(id);
		if (!handle) {
			handle = {
				id,
				read: (name) => this.#request('read', { thing: id, name }),
				write: async (name, value) => {
					await this.#command('write', id, name, value);
				},
				invoke: (name, value) => this.#command('invoke', id, name, value),
				observe: (p, l) => this.observe(id, p, l),
				subscribe: (e, l) => this.subscribe(id, e, l),
				observeSetpoint: (p, l) => this.observeSetpoint(id, p, l)
			};
			this.#handles.set(id, handle);
		}
		return handle;
	}

	observe(thing: string, property: string, listener: Listener): () => void {
		const k = key(thing, property);
		let set = this.#listeners.get(k);
		if (!set) {
			set = new Set();
			this.#listeners.set(k, set);
			this.#follow('observe', thing, property);
		}
		set.add(listener);
		if (this.#values.has(k)) listener(this.#values.get(k));
		return () => {
			set.delete(listener);
			if (set.size === 0 && this.#listeners.get(k) === set) {
				this.#listeners.delete(k);
				this.#values.delete(k);
				this.#follow('unobserve', thing, property);
			}
		};
	}

	/** Calls back with the set point of a property, then each change (undefined: none). */
	observeSetpoint(thing: string, property: string, listener: Listener): () => void {
		const k = key(thing, property);
		let set = this.#setpointListeners.get(k);
		if (!set) {
			set = new Set();
			this.#setpointListeners.set(k, set);
		}
		set.add(listener);
		listener(this.#setpoints.get(k));
		return () => {
			set.delete(listener);
			if (set.size === 0 && this.#setpointListeners.get(k) === set) this.#setpointListeners.delete(k);
		};
	}

	#setpoint(k: string, value: unknown) {
		if (value === undefined) this.#setpoints.delete(k);
		else this.#setpoints.set(k, value);
		this.#setpointListeners.get(k)?.forEach((l) => l(value));
	}

	/** Calls back with each occurrence of a Thing's event; returns the unsubscribe. */
	subscribe(thing: string, event: string, listener: Listener): () => void {
		const k = key(thing, event);
		let set = this.#eventListeners.get(k);
		if (!set) {
			set = new Set();
			this.#eventListeners.set(k, set);
			this.#follow('subscribe', thing, event);
		}
		set.add(listener);
		return () => {
			set.delete(listener);
			if (set.size === 0 && this.#eventListeners.get(k) === set) {
				this.#eventListeners.delete(k);
				this.#follow('unsubscribe', thing, event);
			}
		};
	}

	#follow(op: 'observe' | 'unobserve' | 'subscribe' | 'unsubscribe', thing: string, name: string) {
		// Offline: sent again by #observeAll at the next connection.
		this.#request(op, { thing, name }).catch((e: OpError) => {
			if (e.type !== 'offline') console.warn('[eria]', op, thing, name, e.message);
		});
	}

	#observeAll() {
		for (const k of this.#listeners.keys()) {
			const [thing, property] = k.split('\n');
			this.#follow('observe', thing, property);
		}
		for (const k of this.#eventListeners.keys()) {
			const [thing, event] = k.split('\n');
			this.#follow('subscribe', thing, event);
		}
	}

	#receive(msg: Push) {
		switch (msg.push) {
			case 'welcome': {
				const { profile, terminal } = msg as { profile: Profile | null; terminal: Parameters<typeof toTerminal>[0] };
				this.onTerminal(toTerminal(terminal));
				this.onProfile(profile);
				this.onOutside((msg as { outside?: boolean }).outside === true);
				break;
			}
			case 'terminal':
				this.onTerminal(toTerminal((msg as { terminal: Parameters<typeof toTerminal>[0] }).terminal));
				break;
			case 'value': {
				const { thing, property, value } = msg as { thing: string; property: string; value: unknown };
				const k = key(thing, property);
				this.#values.set(k, value);
				this.#listeners.get(k)?.forEach((l) => l(value));
				break;
			}
			case 'setpoint': {
				const { thing, property, value } = msg as { thing: string; property: string; value?: unknown };
				this.#setpoint(key(thing, property), value);
				break;
			}
			case 'event': {
				const { thing, event, value } = msg as { thing: string; event: string; value: unknown };
				this.#eventListeners.get(key(thing, event))?.forEach((l) => l(value));
				break;
			}
			case 'online': {
				const { thing, online } = msg as { thing: string; online: boolean };
				this.onStatus(thing, online);
				break;
			}
			case 'things-changed':
			case 'contexts-changed':
				this.onThingsChanged();
				break;
			case 'notices-changed':
				this.onNoticesChanged();
				break;
			case 'situation': {
				const { actives, incident } = msg as { actives: string[] | null; incident: import('../situation').Incident | null };
				this.onSituation({ actives, incident });
				break;
			}
		}
	}
}

export const client = new EriaClient();
