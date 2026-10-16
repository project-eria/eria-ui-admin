import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { PackInfo } from '../../widgets/catalog';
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
}

export interface Service {
	id: string;
	thing: string;
	capability: string;
	label: string;
	online: boolean;
	properties: Record<string, Property>;
	actions: Record<string, Action>;
	can?: Can;
}

export type Listener = (value: unknown) => void;

export type Role = 'admin' | 'member' | 'guest';

export interface Profile {
	id: number;
	name: string;
	role?: Role;
	/** Access level 0-9 (lower = more rights, 9 = not signed in). */
	level?: number;
	/** Widget pack chosen by the profile; empty = Standard. */
	pack?: string;
	/** Theme and color scheme (auto | light | dark); empty = defaults. */
	theme?: string;
	scheme?: string;
}

export interface ScreenData {
	id: number;
	title: string;
	shared: boolean;
	/** Shared screens: minimum role to edit them. */
	editRole?: 'admin' | 'member';
	position: number;
	version: number;
	canEdit: boolean;
	/** Widget pack, theme and color scheme of the screen; empty = the profile's. */
	pack: string;
	theme: string;
	scheme: string;
	/** Cards, see #lib/cards.ts. */
	layout: unknown[];
}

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
}

type Reply = { result?: unknown; error?: { type: string; message: string; retryAfter?: number } };

type Push =
	| { push: 'welcome'; profile: Profile | null }
	| { push: 'value'; thing: string; property: string; value: unknown }
	| { push: 'online'; thing: string; online: boolean }
	| { push: 'things-changed' | 'contexts-changed' }
	| { push: string };

/** The local copy kept by the Rust side, shown before the server answers. */
export interface Cached {
	services: Service[] | null;
	resources: unknown;
	profile: Profile | null;
}

export interface Found {
	name: string;
	url: string;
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

const screensGone = new OpError('custom screens are replaced by pages (lot 17)', 'invalid');

const key = (thing: string, property: string) => `${thing}\n${property}`;

export class EriaClient {
	#listeners = new Map<string, Set<Listener>>();
	#values = new Map<string, unknown>();
	#handles = new Map<string, ThingHandle>();
	#started = false;

	/** Who is signed in, sent by the server at each (re)connection. */
	onProfile: (profile: Profile | null) => void = () => {};
	/** Thing went on/offline. */
	onStatus: (thing: string, online: boolean) => void = () => {};
	/** Things appeared or vanished, or the contexts changed: re-read them. */
	onThingsChanged: () => void = () => {};
	/** Channel state, for the "reconnecting" notice. */
	onConnection: (connected: boolean) => void = () => {};
	/** Servers found on the LAN. */
	onServers: (servers: Found[]) => void = () => {};
	/** The server refused the channel (HTTP status): not an eria-ui-server. */
	onRefused: (status: number) => void = () => {};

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
				if (connected) this.#observeAll();
			});
			on<Found[]>('eria://servers', (servers) => this.onServers(servers));
			on<number>('eria://refused', (status) => this.onRefused(status));
		}
		const [cached, connected] = await Promise.all([
			this.transport.call<Cached>('cached'),
			this.transport.call<boolean>('connected')
		]);
		this.onConnection(connected);
		if (connected) this.#observeAll();
		return { cached, connected };
	}

	/** Chosen server address; null before the first choice. */
	server(): Promise<string | null> {
		return this.transport.call('server');
	}
	/** Rejects with the reason when the address is not usable. */
	async setServer(url: string) {
		await this.transport.call('set_server', { url });
	}
	servers(): Promise<Found[]> {
		return this.transport.call('servers');
	}

	async #request<T>(op: string, fields: Record<string, unknown> = {}): Promise<T> {
		const reply = await this.transport.call<Reply>('request', { req: { op, ...fields } });
		if (reply.error) throw new OpError(reply.error.message, reply.error.type, reply.error.retryAfter ?? 0);
		return reply.result as T;
	}

	services(): Promise<Service[]> {
		return this.#request('services');
	}
	contexts(): Promise<{ id: string; label: string }[]> {
		return this.#request('contexts');
	}

	/** Names for the sign-in screen. */
	signInProfiles(): Promise<Profile[]> {
		return this.#request('profiles');
	}
	async login(profile: number, pin: string): Promise<Profile> {
		const { profile: p } = await this.#request<{ profile: Profile }>('login', { profile, pin });
		this.onProfile(p);
		return p;
	}
	async logout() {
		await this.#request('logout');
		this.onProfile(null);
	}

	/** Profile management (level 0). */
	profiles(): Promise<Profile[]> {
		return this.#request('adminProfiles');
	}
	createProfile(p: { name: string; role: Role; pin: string }): Promise<Profile> {
		return this.#request('createProfile', { value: p });
	}
	async updateProfile(id: number, changes: { name?: string; role?: Role; pin?: string }) {
		await this.#request('updateProfile', { value: { id, ...changes } });
	}
	async deleteProfile(id: number) {
		await this.#request('deleteProfile', { value: id });
	}

	// ponytail: packs, per-profile preferences and custom screens are not
	// relayed by the channel; they are replaced by themes and pages (lots 17-18).
	async packs(): Promise<PackInfo[]> {
		return [];
	}
	async savePreferences(_prefs: { pack?: string; theme?: string; scheme?: string }) {
		throw new OpError('preferences are replaced by the terminal theme (lot 17)', 'invalid');
	}
	async screens(): Promise<ScreenData[]> {
		return [];
	}
	async createScreen(_title: string, _shared: boolean): Promise<{ id: number }> {
		throw screensGone;
	}
	async saveScreen(_s: ScreenData) {
		throw screensGone;
	}
	async deleteScreen(_id: number) {
		throw screensGone;
	}

	/** Same handle for the same Thing, so widgets don't resubscribe on re-render. */
	thing(id: string): ThingHandle {
		let handle = this.#handles.get(id);
		if (!handle) {
			handle = {
				id,
				read: (name) => this.#request('read', { thing: id, name }),
				write: async (name, value) => {
					await this.#request('write', { thing: id, name, value });
				},
				invoke: (name, value) => this.#request('invoke', { thing: id, name, value }),
				observe: (p, l) => this.observe(id, p, l)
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

	#follow(op: 'observe' | 'unobserve', thing: string, name: string) {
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
	}

	#receive(msg: Push) {
		switch (msg.push) {
			case 'welcome':
				this.onProfile((msg as { profile: Profile | null }).profile);
				break;
			case 'value': {
				const { thing, property, value } = msg as { thing: string; property: string; value: unknown };
				const k = key(thing, property);
				this.#values.set(k, value);
				this.#listeners.get(k)?.forEach((l) => l(value));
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
		}
	}
}

export const client = new EriaClient();
