// A pretend house for running the interface in a plain browser (dev only,
// outside Tauri): Tauri's mockIPC answers the Rust commands and the channel
// ops from the data below, so axe and keyboard checks can run on every
// screen (REPORT.md). Never bundled in a release: imported from +layout only
// when import.meta.env.DEV and no Tauri runtime.
import { mockIPC } from '@tauri-apps/api/mocks';
import { emit } from '@tauri-apps/api/event';
import type { AppRecord, JournalLine, Page, PersonGrant, Profile, Rule, Service, Terminal, TerminalRecord, ThingRights } from './eria';
import type { Notice } from '../../sdk';

const ro = (type: string, extra: object = {}) => ({ type, readOnly: true, observable: true, ...extra });
const rw = (type: string, extra: object = {}) => ({ type, readOnly: false, observable: true, ...extra });

const services: Service[] = [
	{ id: 'urn:salon#LightDimmer', thing: 'urn:salon', capability: 'LightDimmer', label: 'Salon', online: true, properties: { on: ro('boolean'), brightness: ro('integer', { unit: '%', minimum: 0, maximum: 100 }) }, actions: { toggle: {}, fade: { input: {} } } },
	{ id: 'urn:cuisine#LightBasic', thing: 'urn:cuisine', capability: 'LightBasic', label: 'Cuisine', online: true, properties: { on: ro('boolean') }, actions: { toggle: {} } },
	{ id: 'urn:volet#ShutterPosition', thing: 'urn:volet', capability: 'ShutterPosition', label: 'Volet sud', online: true, properties: { open: ro('boolean'), position: ro('integer', { unit: '%', minimum: 0, maximum: 100 }) }, actions: { open: {}, close: {}, stop: {} } },
	{ id: 'urn:garage#GarageDoor', thing: 'urn:garage', capability: 'GarageDoor', label: 'Garage', online: false, properties: { open: ro('boolean'), moving: ro('boolean'), closed: ro('boolean') }, actions: { toggle: {} } },
	{ id: 'urn:temp#TemperatureSensor', thing: 'urn:temp', capability: 'TemperatureSensor', label: 'Température salon', online: true, properties: { temperature: ro('number', { title: 'Température', unit: '°C' }), humidity: ro('number', { title: 'Humidité', unit: '%' }) }, actions: {} },
	{ id: 'urn:sonnette#generic', thing: 'urn:sonnette', capability: 'generic', label: 'Sonnette', online: true, properties: { volume: rw('integer', { title: 'Volume', minimum: 0, maximum: 10 }) }, actions: { ring: { title: 'Sonner' } }, events: { pressed: { title: 'Appui' } } }
];

const values: Record<string, unknown> = {
	'urn:salon/on': true, 'urn:salon/brightness': 70, 'urn:cuisine/on': false, 'urn:volet/open': true, 'urn:volet/position': 40,
	'urn:temp/temperature': 21.4, 'urn:temp/humidity': 48, 'urn:sonnette/volume': 6
};

let pages: Page[] = [
	{
		id: 'rdc', title: 'Rez-de-chaussée', theme: '', aspect: 'ardoise', layout: 'grid', version: 1, options: {},
		elements: [
			{ id: 'e1', type: 'service', thing: 'urn:salon', capability: 'LightDimmer', options: { base: { variant: 'tile', size: [2, 2] } } },
			{ id: 'e2', type: 'service', thing: 'urn:cuisine', capability: 'LightBasic' },
			{ id: 'e3', type: 'service', thing: 'urn:temp', capability: 'TemperatureSensor', options: { base: { variant: 'full', size: [2, 2] } } },
			{ id: 'e4', type: 'service', thing: 'urn:volet', capability: 'ShutterPosition', options: { base: { variant: 'tile', size: [2, 2] } } },
			{ id: 'e5', type: 'service', thing: 'urn:garage', capability: 'GarageDoor' },
			{ id: 'e6', type: 'event', thing: 'urn:sonnette', name: 'pressed', options: { base: { size: [2, 1] } } },
			{ id: 'e7', type: 'service', thing: 'urn:disparu', capability: 'LightBasic', label: 'Lampe disparue' }
		]
	},
	{ id: 'etage', title: 'Étage', theme: '', aspect: 'contraste-dark', layout: 'columns', version: 1, options: {}, elements: [{ id: 'e1', type: 'service', thing: 'urn:volet', capability: 'ShutterPosition' }] }
];

let profiles: Required<Profile>[] = [
	{ id: 1, name: 'Administration', level: 0 },
	{ id: 2, name: 'Cédric', level: 1 },
	{ id: 3, name: 'Anne', level: 2 }
];

// What the relay says of this terminal, and auth's records (eria-ui-admin).
const terminals: Terminal[] = [{ id: 't1', name: 'Mac', type: '', detectedType: 'desktop', homePage: '' }];
let records: TerminalRecord[] = [
	{ id: 't1', name: 'Mac', type: 'computer', floor: 1, roomOnly: false, status: 'active', lastSeen: Date.now() / 1000 },
	{ id: 't2', name: 'Entrée', type: 'fixed', zone: 'entree', floor: 1, roomOnly: false, status: 'pending', enrolled: Date.now() / 1000 - 120, device: 'eria-ui-app 0.4 · android' },
	{ id: 't3', name: 'Cuisine', type: 'fixed', zone: 'cuisine', floor: 2, roomOnly: true, status: 'active', lastSeen: Date.now() / 1000 - 4 * 86400 },
	{ id: 't4', name: 'Salle de bain', type: 'fixed', zone: 'sdb', floor: 5, roomOnly: false, status: 'blocked' },
	{ id: 't5', name: 'iPhone Cédric', type: 'phone', floor: 1, roomOnly: false, owner: 2, status: 'active', lastSeen: Date.now() / 1000, validator: true,
		bioPending: { since: Date.now() / 1000 - 300, print: 'B07E55D2', kid: 'fmVW9VkupdxizAW8CMR4Xx-VcIouOxDrISF2J_JQeZU', key: 'BNAYdkZu0l3hZp3t7yKjiJLfXghpbD7itqnfS6fIg0Ar9k_CBnZ8_VXks5MlQmNVDOre6Yiqfx81TeGI4zc3IO0' } },
	{ id: 't6', name: 'Téléphone de Léa', type: 'phone', floor: 3, roomOnly: false, owner: 2, status: 'active', lastSeen: Date.now() / 1000,
		bioPending: { since: Date.now() / 1000 - 120, print: '3F9A21C4', kid: 'k6', key: 'x' } }
];

// App keys registered by the coordinator (AUTH-DESIGN §1.3): one stale, one cut, one ESP32.
const nowS = Date.now() / 1000;
let apps: AppRecord[] = [
	{ id: 'a1', app: 'manager-lights', node: 'rdc', kid: 'vPPubZ-cfQ_IXAhiqd9iOEnQ3pgpJU4MQYRpZGEQFhc', registered: nowS - 9 * 86400, lastToken: nowS - 180, things: 1, grants: ['room:garage:read', 'thing:urn:eria:dummy:technique:piscine:read'] },
	{ id: 'a2', app: 'service-astral', node: 'technique', kid: 'h7TqLm2WbX0rN4sYvD1kPq8eFz3uJc6aG5tHiOwMyRl', registered: nowS - 9 * 86400, lastToken: 0, things: 0, grants: [] },
	{ id: 'a3', app: 'gateway-knx', node: 'etage', kid: 'Lw3Rt8QaZx1cV5bN7mK2jH4gF6dS9aP0oI8uY3tR5eW', registered: nowS - 20 * 86400, lastToken: nowS - 2 * 86400 - 600, things: 0, grants: [] },
	{ id: 'a4', app: 'eria-a37e7c', node: 'eria-a37e7c', kid: 'jPBhnDkoft-Cqim-bvTAHIZdNpimrsOv8pAXppwIWhA', registered: nowS - 3600, lastToken: 0, things: 1, grants: [] },
	{ id: 'a5', app: 'manager-pool', node: 'technique', kid: '', registered: nowS - 5 * 86400, lastToken: nowS - 5 * 86400, things: 1, grants: ['thing:urn:eria:dummy:rdc:garage:invoke'] }
];

// Anne's extra rights (step 4c): a room, the garage door (confirmable, soon
// over), one expired.
let personGrants: PersonGrant[] = [
	{ profile: 3, grant: 'room:garage:*', expires: 0, added: nowS - 20 * 86400, confirmable: false },
	{ profile: 3, grant: 'thing:urn:eria:dummy:rdc:garage:invoke', expires: nowS + 12 * 86400, added: nowS - 78 * 86400, confirmable: true },
	{ profile: 3, grant: 'thing:urn:eria:dummy:etage:bureau:write', expires: nowS - 2 * 86400, added: nowS - 92 * 86400, confirmable: false }
];

// Enrollment requests of terminals waiting for the admin (AUTH-DESIGN §1.2).
// Rights per Thing (auth): one waiting, two adopted.
const read: Rule = { l: [9, 9, 8] };
const command: Rule = { l: [9, 8, 0], c: 'never' };
let rightsThings: ThingRights[] = [
	{ id: 'urn:eria:dummy:rdc:garage', title: 'Porte du garage', app: 'a4', types: ['GarageDoor'], seenTypes: ['GarageDoor'], functions: ['action/close/invoke', 'action/open/invoke', 'property/open/read'],
		zones: ['garage'], adopted: true, seen: Date.now() / 1000, rules: {}, defaults: { 'action/close/invoke': { l: [1, 1, 1], c: 'remote' }, 'action/open/invoke': { l: [1, 1, 1], c: 'remote' }, 'property/open/read': { l: [9, 1, 1] } }, effective: {} },
	{ id: 'urn:eria:dummy:etage:bureau', title: 'Lumière bureau', app: 'a1', types: ['LightBasic'], seenTypes: ['LightBasic'], functions: ['action/toggle/invoke', 'property/on/read', 'property/on/write', 'property/power/read'],
		zones: [], adopted: true, seen: Date.now() / 1000, rules: { 'property/on/write': { l: [9, 5, 0], c: 'never' } }, defaults: { 'action/toggle/invoke': command, 'property/on/read': read, 'property/on/write': command }, effective: {}, states: { away: { 'property/on/write': { l: [0, 0, 0] } } } },
	{ id: 'urn:eria:dummy:rdc:salon', title: 'Lumière salon', app: 'a1', types: [], seenTypes: ['LightBasic'], functions: ['action/toggle/invoke', 'property/on/read', 'property/on/write'],
		zones: ['salon'], adopted: true, seen: Date.now() / 1000, rules: { 'property/on/read': read }, defaults: {}, seenDefaults: { 'action/toggle/invoke': command, 'property/on/read': read, 'property/on/write': command }, effective: {} },
	{ id: 'urn:eria:dummy:technique:piscine', title: 'Piscine', app: 'a5', types: [], seenTypes: [], functions: ['property/pump/read'], zones: ['jardin'], adopted: true, seen: Date.now() / 1000, rules: {}, defaults: {}, effective: {} },
	{ id: 'urn:eria:dummy:rdc:camera', title: 'Caméra entrée', app: '', types: [], seenTypes: [], functions: ['property/motion/read'], zones: ['entree'], adopted: true, seen: Date.now() / 1000, rules: {}, defaults: {}, effective: {} },
	{ id: 'urn:eria:dummy:technique:tic', title: 'Teleinfo', app: '', types: [], seenTypes: [], functions: ['property/iinst/read', 'property/papp/read'], zones: [], adopted: false, seen: Date.now() / 1000, rules: {}, defaults: {}, effective: null },
	// Groups declared by the app (AUTH-DESIGN §2.4): one set with a function
	// new in it, one not chosen yet (without a right), one function by function.
	{ id: 'urn:eria:service:astral:1', title: 'Astral', app: 'a1', types: [], seenTypes: [],
		functions: ['event/noon/read', 'event/sunrise/read', 'property/next/noon/read', 'property/next/sunrise/read', 'property/today/noon/read', 'property/today/sunrise/read', 'property/today/sunset/read', 'property/mode/read'],
		zones: [], adopted: true, seen: Date.now() / 1000, defaults: {}, effective: {},
		rules: { 'property/today/sunrise/read': { l: [9, 9, 9] }, 'property/today/noon/read': { l: [9, 9, 1] }, 'event/noon/read': { l: [9, 9, 9] }, 'event/sunrise/read': { l: [9, 9, 1] }, 'property/mode/read': { l: [1, 1, 0] } },
		groups: [
			{ id: 'today', title: 'Heures du jour', functions: ['property/today/noon/read', 'property/today/sunrise/read', 'property/today/sunset/read'], individual: false, rule: { l: [9, 9, 9] }, pending: ['property/today/noon/read', 'property/today/sunset/read'] },
			{ id: 'next', title: 'Prochaines heures', functions: ['property/next/noon/read', 'property/next/sunrise/read'], individual: false, rule: { l: [0, 0, 0] }, pending: [] },
			{ id: 'events', title: 'Événements solaires', functions: ['event/noon/read', 'event/sunrise/read'], individual: true, rule: null, pending: [] }
		] },
	// An ESP32 that says where it is installed (piste 8): its rooms proposed at adoption.
	{ id: 'urn:eria:garage:1', title: 'Porte de garage', app: '', types: [], seenTypes: ['Door'], functions: ['action/open/invoke'], zones: [], adopted: false, seen: Date.now() / 1000, rules: {}, defaults: {}, effective: null }
];

let requests = [
	{ id: 'r1', device: 'eria-ui-app 0.4 · ios', created: Date.now() / 1000 - 60, expires: Date.now() / 1000 + 540 },
	{ id: 'r2', device: 'eria-ui-app 0.4 · android', created: Date.now() / 1000 - 180, expires: Date.now() / 1000 + 420 }
];

let me: Profile | null = profiles[1];
const resources = () => ({ pages, themes: {}, themeErrors: {} });

/** A pretend TD address of a Thing (eria-ui-admin's Devices). */
const thingUrl = (id: string) => `http://192.168.1.9/td/${encodeURIComponent(id)}`;

const td = (id: string) => {
	const s = services.find((x) => x.thing === id);
	return { id, title: s?.label ?? id, properties: s?.properties ?? {}, actions: s?.actions ?? {}, events: s?.events ?? {} };
};

// The last « tout mettre à jour » of the coordinator (property updates).
let mockUpdates: { running: boolean; items: { app: string; from: string; version: string; state: string }[] } = { running: false, items: [] };
// The level names auth keeps (AUTH-DESIGN §2.1's).
let levels = [
	{ level: 1, name: 'Parents' },
	{ level: 2, name: 'Enfants' },
	{ level: 3, name: 'Amis' },
	{ level: 4, name: 'Prestataires' },
	{ level: 9, name: 'Invité' }
];

function op(req: Record<string, unknown>): unknown {
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	const v = req.value as any; // loose on purpose: pretend data
	switch (req.op) {
		case 'services':
			return services;
		case 'contexts':
			return [{ id: 'soir', label: 'Soirée' }];
		case 'levels':
			return levels;
		case 'notices':
			return notices.filter((n) => n.audience === 'all' || (me?.level ?? 9) < 9);
		case 'markRead':
			for (const n of notices) if (v.includes(n.id)) n.read = true;
			return true;
		case 'page':
			return pages.find((p) => p.id === v);
		case 'pages':
			return pages;
		case 'savePage': {
			const page = v as unknown as Page;
			const saved = { ...page, id: page.id || crypto.randomUUID(), version: (page.version ?? 0) + 1 };
			pages = page.id ? pages.map((p) => (p.id === page.id ? saved : p)) : [...pages, saved];
			void emit('eria://resources', resources());
			return saved;
		}
		case 'deletePage':
			pages = pages.filter((p) => p.id !== v);
			void emit('eria://resources', resources());
			return true;
		case 'things':
			return [...new Set(services.map((s) => s.thing))].map((id) => {
				const s = services.find((x) => x.thing === id)!;
				return { id, title: s.label, url: `http://192.168.1.9/${id}`, node: id === 'urn:garage' ? undefined : id === 'urn:temp' ? 'pi-technique' : 'pi-salon', online: s.online, hidden: id === 'urn:sonnette', manual: id === 'urn:garage' };
			});
		case 'td':
			return td(req.thing as string);
		case 'themes': // listed by the server; not loadable here (no Rust side)
			return [{ id: 'hex', name: 'Hex', version: '0.2.0', hash: 'x', report: true, aspects: [{ id: 'nuit', name: 'Nuit' }], layouts: ['nid', 'piece'] }];
		case 'read':
			return values[`${req.thing}/${req.name}`];
		case 'observe':
			queueMicrotask(() => void emit('eria://push', { push: 'value', thing: req.thing, property: req.name, value: values[`${req.thing}/${req.name}`] }));
			return true;
		default:
			return true;
	}
}

// A version asking one grant more than the deployment held (step 4b).
const versionGrants = (verb: string) =>
	['deployApp', 'setAppVersion'].includes(verb) ? { grants: ['room:garage:invoke', 'thing:urn:eria:dummy:technique:piscine:read'], grantsAdded: ['room:garage:invoke'] } : {};

// The YubiKey: 123456 signs after a touch; 000000 is wrong (2 tries left),
// 111111 is not touched in time, 222222 finds no key.
async function yubikey(pin: string): Promise<string> {
	if (pin === '222222') throw 'yubikey:absent';
	if (pin !== '123456' && pin !== '111111') throw 'yubikey:pin:2';
	void emit('eria://yubikey', 'touch');
	await new Promise((r) => setTimeout(r, 2500));
	if (pin === '111111') throw 'yubikey:timeout';
	return 'ok';
}

// The coordinator: two nodes, one app failed, one device waiting.
// The pretend house with auth down: ?authdown in the address.
const mockAuthDown = typeof location !== 'undefined' && location.search.includes('authdown');
// The restore's new key, as the target node answered it.
const RESTORED_KID = 'mli3MQ0eqLeaIwmhD4moUfDEI6IgtmocVZEHMUmwrYw';
let lastOrder: { verb: string; facts: Record<string, unknown> } | null = null;

function coordinatorAction(name: string): unknown {
	const now = new Date().toISOString();
	switch (name) {
		case 'updates':
			return mockUpdates;
		case 'readAppReleases': {
			const t = (sha: string) => ({ file: 'ERIA.app.tar.gz', sha256: sha, signature: 'x' });
			return {
				versions: [
					{ version: '0.11.0', published: false, targets: { 'darwin-aarch64': t('5e1a90c4aa'), 'windows-x86_64': t('b27f3d08bb'), 'linux-x86_64': t('0c9ea611cc') } },
					{ version: '0.10.0', published: true, targets: { 'darwin-aarch64': t('7d3b11fedd'), 'windows-x86_64': t('e480c25aee') } },
					{ version: '0.9.2', published: true, targets: { 'darwin-aarch64': t('11111111ff') } }
				],
				rejected: [{ folder: '0.11.1', reason: 'windows-x86_64: no ERIA_0.11.1_x64-setup.exe.sig (minisign, update key)' }]
			};
		}
		case 'nodes':
			if (mockAuthDown)
				return {
					core1: { url: 'http://192.168.1.11:8100', status: 'ready', activation: Date.UTC(2026, 10, 3), activatedAt: Math.round(nowS - 600), lastSeen: now, apps: { 'eria-coordinator': { state: 'running', version: '1.4.0' } } },
					core2: { url: 'http://192.168.1.12:8100', status: 'down', activation: Date.UTC(2026, 10, 3), apps: { 'eria-auth': { state: 'healthy', version: '0.9.0' } } },
					core3: { url: 'http://192.168.1.13:8100', status: 'ready', activation: Date.UTC(2026, 10, 3), lastSeen: now, apps: { 'eria-auth': { state: 'failed', version: '0.9.0' } } }
				};
			return {
				'pi-garage': { url: 'http://192.168.1.31:8100', status: 'ready', activation: 0, tags: ['os:linux', 'arch:arm64', 'knx'], lastSeen: now, apps: { 'gateway-knx': { state: 'running', version: '1.8.2', restarts: 0 }, 'manager-lights': { state: 'failed', version: '0.9.0', restarts: 5 } } },
				core3: { url: 'http://192.168.1.13:8100', status: 'setup', activation: 0, tags: ['os:linux', 'arch:amd64'] },
				technique: { url: 'http://192.168.1.14:8100', status: 'ready', activation: Date.UTC(2026, 10, 3), activatedAt: Math.round(nowS - 600), tags: ['os:linux', 'arch:arm64'], lastSeen: now, apps: { 'service-weather': { state: 'running', version: '1.0.0' } } }
			};
		case 'devices':
			return {
				'esp-cave': { address: '192.168.1.52', status: 'configured', pending: 'waiting-for-tags', tags: [], key: 'jPBhnDkoft-Cqim-bvTAHIZdNpimrsOv8pAXppwIWhA' },
				'esp-old': { address: '192.168.1.53', status: 'configured', tags: ['cap:onewire'], key: '' },
				'eria-a37e7c': { address: '192.168.1.54', status: 'deployed', tags: ['cap:onewire'], lastSeen: now, deployedVersion: '1.2.0',
					guard: { generation: Date.UTC(2026, 10, 3), mode: 'minimal', time: Date.now() / 1000 + 2 * 86400, lastBeat: Date.now() / 1000 - 2 * 86400 } },
				'eria-1b22f0': { address: '192.168.1.55', status: 'deployed', tags: ['cap:pool'], lastSeen: now, deployedVersion: '1.0.0', guard: null },
				'eria-9c41aa': { address: '192.168.1.56', status: 'deployed', tags: ['cap:door', 'room:garage', 'room:Atelier'], lastSeen: now, deployedVersion: '1.0.0', guard: null }
			};
		case 'activation':
			// auth unreachable: the screen offers the guided restore (§4.2).
			if (mockAuthDown)
				return { keyset: { generation: Date.UTC(2026, 10, 3), issued: Date.UTC(2026, 10, 3) / 1000 }, certExpires: Date.UTC(2027, 10, 4) / 1000,
					authError: 'auth unreachable: dial tcp: i/o timeout', authDown: true, lastBackup: Date.now() - 2 * 3600e3, coordinatorNode: 'core1' };
			return { keyset: { generation: Date.UTC(2026, 10, 3), issued: Date.UTC(2026, 10, 3) / 1000 }, certExpires: Date.UTC(2027, 10, 4) / 1000, authTime: Math.floor(Date.now() / 1000) };
		case 'inventory':
			return [
				{ id: 'eria:dummy:rdc:garage', host: 'pi-garage', url: 'http://192.168.1.31/garage', node: 'pi-garage' },
				{ id: 'eria:dummy:rdc:camera', host: 'pi-garage', url: 'http://192.168.1.31/camera', node: 'pi-garage' },
				{ id: 'eria:dummy:technique:piscine', host: 'eria-1b22f0', url: 'http://192.168.1.55/piscine', node: 'eria-1b22f0' },
				{ id: 'eria:garage:1', host: 'eria-9c41aa', url: 'http://192.168.1.56/garage', node: 'eria-9c41aa' }
			];
		case 'catalog':
			return {
				refreshedAt: now,
				apps: {
					'gateway-knx': { title: 'Passerelle KNX', kind: 'gateway', description: 'Expose les groupes KNX comme Things.', versions: [{ version: '1.9.0', source: 'github', date: now, platforms: ['linux/arm64'], notes: '- Nouveau : scènes KNX\n- Correctif : reconnexion du bus' }, { version: '1.8.2', source: 'github', platforms: ['linux/arm64'], notes: '- Correctif : télégrammes perdus' }] },
					'service-weather': { title: 'Météo OWM', kind: 'service', description: 'Prévisions OpenWeatherMap.', versions: [{ version: '1.1.0', source: 'github', platforms: ['linux/arm64'], notes: '- Nouveau : alertes de vent' }, { version: '1.0.0', source: 'github', platforms: ['linux/arm64'], configTemplate: 'apiKey: <à remplir>' }] }
				}
			};
		case 'events':
			return [{ time: now, event: 'deployApp', subject: 'gateway-knx' }];
		case 'deployments':
			return { 'gateway-knx': { version: '1.8.2', placement: { node: 'pi-garage' } }, 'service-weather': { version: '1.0.0', placement: { node: 'technique' } } };
		case 'readAppLog':
			return '09:41:02 starting\n09:41:03 error: td not found\n09:41:08 giving up';
		default:
			return {};
	}
}

// auth's administration, as the admin session reaches it.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function rightsCall(method: string, path: string, v: any): unknown {
	const id = decodeURIComponent(path.split('/')[3] ?? '');
	const op = path.split('/')[4];
	const edit = (f: (t: ThingRights) => ThingRights) => (rightsThings = rightsThings.map((t) => (t.id === id ? f(t) : t)));
	if (method === 'GET') return rightsThings;
	if (path === '/v1/simulate') {
		// Anne's room grant opens the garage's state; an app reads with its grant.
		if (v.profile === 3 && v.thing === 'urn:eria:dummy:rdc:garage' && v.key === 'property/open/read') return { allow: true, step: 0, reason: '', level: 2, grant: 'room:garage:*', withoutStep: 7, place: 'remote', need: 1 };
		if (v.app === 'a1' && v.key.endsWith('/read')) return { allow: true, step: 0, reason: '', level: 9, grant: 'room:garage:read', withoutStep: 7, place: 'remote', need: 1 };
		return v.key.endsWith('/read') ? { allow: true, step: 0, reason: '', level: 9, place: 'remote', need: 9 } : { allow: false, step: 7, reason: 'level 9, remote requires 1', level: 9, place: 'remote', need: 1 };
	}
	if (method === 'DELETE') rightsThings = rightsThings.filter((t) => t.id !== id);
	if (op === 'adopt') edit((t) => ({ ...t, adopted: true, types: t.seenTypes, defaults: t.seenDefaults ?? t.defaults, seenDefaults: null }));
	if (op === 'zones') edit((t) => ({ ...t, zones: v }));
	if (op === 'groups') {
		const gid = decodeURIComponent(path.split('/')[5] ?? '');
		edit((t) => {
			const rules = { ...t.rules };
			const groups = (t.groups ?? []).map((g) => {
				if (g.id !== gid) return g;
				if (path.endsWith('/pending')) {
					if (v.accept && g.rule) rules[v.key] = g.rule;
					return { ...g, pending: g.pending.filter((k) => k !== v.key) };
				}
				if (!v.rule) return { ...g, individual: true, rule: null, pending: [] };
				for (const k of g.functions) rules[k] = v.rule;
				return { ...g, individual: false, rule: v.rule, pending: [] };
			});
			return { ...t, rules, groups };
		});
	}
	if (op === 'rules')
		edit((t) => {
			const target = v.state ? { ...(t.states?.[v.state] ?? {}) } : { ...t.rules };
			if (v.rule) target[v.key] = v.rule;
			else delete target[v.key];
			return v.state ? { ...t, states: { ...t.states, [v.state]: target } } : { ...t, rules: target };
		});
	return { ok: true };
}

// Models (AUTH-DESIGN §2.4, models): the functions of the pretend models, and the admin's rules (none written in the code).
const modelKeys: Record<string, string[]> = {
	GarageDoor: ['action/close/invoke', 'action/open/invoke', 'property/open/read'],
	LightBasic: ['action/toggle/invoke', 'property/on/read', 'property/on/write'],
	LightDimmer: [],
	ShutterBasic: [],
	TemperatureSensor: []
};
const adminModels: Record<string, Record<string, Rule>> = {
	GarageDoor: { 'action/close/invoke': { l: [1, 1, 1], c: 'remote' }, 'action/open/invoke': { l: [1, 1, 1], c: 'remote' }, 'property/open/read': { l: [9, 1, 1] } },
	LightBasic: { 'action/toggle/invoke': command, 'property/on/read': read, 'property/on/write': command }
};
function modelsCall(method: string, path: string, v: any): unknown {
	const id = decodeURIComponent(path.split('/')[3] ?? '');
	const ofModel = (t: ThingRights) => t.adopted && t.types.includes(id);
	if (method === 'GET')
		return Object.keys(modelKeys).map((mid) => {
			const things = rightsThings.filter((t) => t.adopted && t.types.includes(mid));
			const keys = modelKeys[mid].filter((k) => things.some((t) => t.functions.includes(k)));
			return { id: mid, things: things.map((t) => t.id), functions: keys.map((key) => ({ key, rule: adminModels[mid]?.[key] ?? null })) };
		});
	if (path.endsWith('/rules')) {
		adminModels[id] = { ...adminModels[id] };
		if (v.rule) adminModels[id][v.key] = v.rule;
		else delete adminModels[id][v.key];
		const rule = v.rule ?? { l: [0, 0, 0] };
		rightsThings = rightsThings.map((t) => (ofModel(t) ? { ...t, defaults: { ...t.defaults, [v.key]: rule } } : t));
		return { ok: true };
	}
	let removed = 0;
	rightsThings = rightsThings.map((t) => {
		if (!ofModel(t)) return t;
		const rules = { ...t.rules };
		for (const k of Object.keys(rules))
			if (modelKeys[id].includes(k) && !(t.groups ?? []).some((g) => g.rule && !g.individual && g.functions.includes(k))) {
				delete rules[k];
				removed++;
			}
		return { ...t, rules };
	});
	return { removed };
}

// A day of the journal, around noon today (AUTH-DESIGN §4.5).
function journalLines(): JournalLine[] {
	const noon = new Date();
	noon.setHours(12, 0, 0, 0);
	const at = (h: number, min: number) => noon.getTime() / 1000 + (h - 12) * 3600 + min * 60;
	const g = 'urn:eria:dummy:rdc:garage';
	return [
		{ id: 1, at: at(7, 0), source: 'auth', type: 'summary.sent', result: 'ok', keep: 30 },
		{ id: 2, at: at(8, 2), source: 'auth', type: 'session.pin', subject: 'profil:3', object: 'term:t3', result: 'denied', reason: 'pin', keep: 365 },
		{ id: 3, at: at(8, 3), source: 'auth', type: 'session.open', subject: 'profil:3', object: 'term:t3', jti: 's7.1', detail: 'session s7 zone cuisine out false lvl 2 admin false grants ', result: 'ok', keep: 30 },
		{ id: 4, at: at(8, 5), source: 'app:a1', type: 'guard.command', subject: 'profil:3', object: 'urn:eria:dummy:etage:bureau', jti: 's7.2', detail: 'action toggle', result: 'ok', keep: 30 },
		{ id: 5, at: at(8, 6), source: 'app:a4', type: 'guard.denied', subject: 'profil:3', object: g, jti: 's7.2', detail: 'action open', result: 'denied', reason: 'step 7', keep: 30 },
		{ id: 6, at: at(10, 6), source: 'auth', type: 'session.close', subject: 'profil:3', object: 'term:t3', reason: 'idle', detail: 'session s7', result: 'ok', keep: 30 },
		{ id: 7, at: at(12, 15), source: 'app:a4', type: 'guard.mode', object: 'minimal', detail: 'isolated 0s', result: 'ok', keep: 365 },
		{ id: 8, at: at(12, 19), source: 'app:a4', type: 'guard.mode', object: 'normal', detail: 'isolated 240s', result: 'ok', keep: 365 },
		{ id: 9, at: at(18, 7), source: 'coordinateur', type: 'order.validated', subject: 'profil:1', object: 'deployApp', result: 'ok', keep: 365 },
		{ id: 10, at: at(19, 32), source: 'app:a4', type: 'guard.confirmable', subject: 'profil:2', object: g, jti: 's9.1', detail: 'action open outside', result: 'ok', keep: 365 },
		{ id: 11, at: at(21, 10), source: 'eria-ui-server-exterieur', type: 'relay.refused', result: 'denied', reason: 'token', keep: 30 }
	];
}

function adminCall(method: string, path: string, body: unknown): unknown {
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	const v = body as any; // loose on purpose: pretend data
	const id = path.split('/')[3];
	if (path === '/v1/terminals/revoke-all') {
		records = records.map((t) => (t.id === 't1' ? t : { ...t, status: 'blocked' }));
		return { revoked: records.length - 1 };
	}
	if (path.startsWith('/v1/things') || path === '/v1/simulate') return rightsCall(method, path, v);
	if (path.startsWith('/v1/models')) return modelsCall(method, path, v);
	if (path === '/v1/apps') return apps;
	if (path.startsWith('/v1/journal?session=')) return journalLines().filter((l) => (l.jti ?? '').startsWith('s7.') || (l.detail ?? '').startsWith('session s7'));
	if (path.startsWith('/v1/journal')) return journalLines();
	if (path === '/v1/grants') return personGrants;
	const granting = path.match(/^\/v1\/profiles\/(\d+)\/grants(?:\/(.+))?$/);
	if (granting) {
		const profile = Number(granting[1]);
		const grant = method === 'DELETE' ? decodeURIComponent(granting[2]) : String(v.grant);
		personGrants = personGrants.filter((g) => !(g.profile === profile && g.grant === grant));
		if (method === 'DELETE') return { ok: true };
		const confirmable = grant.startsWith('thing:urn:eria:dummy:rdc:garage:invoke');
		const max = Date.now() / 1000 + 90 * 86400;
		const g = { profile, grant, expires: confirmable ? Math.min(v.expires || max, max) : v.expires, added: Date.now() / 1000, confirmable };
		personGrants = [...personGrants, g];
		return g;
	}
	if (path === '/v1/apps/servers') return { interieur: Date.now() / 1000 - 40, exterieur: 0 };
	if (path.endsWith('/retire')) {
		apps = apps.map((a) => (a.id === id ? { ...a, kid: '' } : a));
		return { ok: true };
	}
	if (path.endsWith('/release')) {
		const released = rightsThings.filter((t) => t.app === id).length;
		rightsThings = rightsThings.map((t) => (t.app === id ? { ...t, app: '' } : t));
		apps = apps.map((a) => (a.id === id ? { ...a, things: 0 } : a));
		return { released };
	}
	switch (`${method} ${path.replace(/\/v1\/(\w+)\/[^/]+/, '/v1/$1/:id')}`) {
		case 'GET /v1/profiles':
			return profiles;
		case 'POST /v1/profiles':
			profiles = [...profiles, { id: profiles.length + 1, name: v.name, level: Number(v.level) }];
			return profiles.at(-1);
		case 'PATCH /v1/profiles/:id':
			profiles = profiles.map((p) => (p.id === Number(id) ? { ...p, ...v } : p));
			return { ok: true };
		case 'DELETE /v1/profiles/:id':
			profiles = profiles.filter((p) => p.id !== Number(id));
			return { ok: true };
		case 'GET /v1/terminals':
			return records;
		case 'GET /v1/requests':
			return requests;
		case 'POST /v1/requests/:id/enroll': {
			// The pretend terminal shows K7Q2X.
			if (String(v.code).toUpperCase() !== 'K7Q2X') throw 'wrong code';
			const r = requests.find((x) => x.id === id);
			if (!r) throw 'not found';
			requests = requests.filter((x) => x !== r);
			if (v.existing) {
				records = records.map((t) => (t.id === v.existing ? { ...t, status: 'active', device: r.device } : t));
				return records.find((t) => t.id === v.existing);
			}
			records = [...records, { ...v.terminal, id: `t${records.length + 1}`, status: 'active', enrolled: Date.now() / 1000, device: r.device }];
			return records.at(-1);
		}
		case 'PUT /v1/config/levels':
			levels = v;
			return null;
		case 'GET /v1/config':
			return { contexts: [{ id: 'away', label: 'Absent' }, { id: 'guests', label: 'Invités' }], terminals: records.map((t) => ({ id: t.id, name: t.name, screen: '', detectedScreen: 'desktop', homePage: '' })) };
		case 'POST /v1/terminals':
			records = [...records, { ...v, id: `t${records.length + 1}`, status: 'new' }];
			{
				// The pretend terminal types the code 6 s later.
				const id = records.at(-1)!.id;
				setTimeout(() => (records = records.map((t) => (t.id === id ? { ...t, status: 'pending', enrolled: Date.now() / 1000, device: 'eria-ui-app 0.4 · android' } : t))), 6000);
			}
			return { terminal: records.at(-1)!.id, secret: 'x', code: 'K7P42QMX', expires: Date.now() / 1000 + 600 };
		case 'PATCH /v1/terminals/:id':
			records = records.map((t) => (t.id === id ? { ...t, ...v } : t));
			return { ok: true };
		case 'DELETE /v1/terminals/:id':
			records = records.filter((t) => t.id !== id);
			return { ok: true };
		default: {
			const op = path.split('/')[4];
			if (op === 'bio') records = records.map((t) => (t.id === id ? { ...t, bioPending: undefined } : t));
			const status = { confirm: 'active', block: 'blocked', unblock: 'active' }[op as string];
			if (status) records = records.map((t) => (t.id === id ? { ...t, status: status as TerminalRecord['status'] } : t));
			if (op === 'enrollment') return { terminal: id, secret: 'x', code: 'P42QMXK7', expires: Date.now() / 1000 + 600 };
			return { ok: true };
		}
	}
}

// Servers added on this pretend terminal (the Rust store)
// In eria-ui-admin, each entry stands for a coordinator (coordinatorUrl), url being its server.
let saved: { id: string; url: string; name: string; color: string; current: boolean; coordinatorUrl?: string | null }[] = [
	{ id: 's1', url: 'http://localhost:8090', name: 'Maison', color: 'blue', current: true, coordinatorUrl: 'http://192.168.1.11:2021' },
	{ id: 's2', url: 'http://localhost:8091', name: 'Dummy', color: 'orange', current: false, coordinatorUrl: 'http://localhost:8121' },
	{ id: 's3', url: '', name: 'Banc', color: 'green', current: false, coordinatorUrl: 'http://192.168.1.215:2021' }
];
let savedId = 4;

export function mockRust() {
	// ?enroll: this pretend terminal is not enrolled yet.
	if (location.search.includes('enroll')) setTimeout(() => void emit('eria://enrollment', 'none'), 500);
	mockIPC(
		(cmd, args) => {
			const a = args as Record<string, unknown>;
			switch (cmd) {
				case 'cached':
					return { services, resources: resources(), profile: me, terminal: terminals[0] };
				case 'connected':
					setTimeout(() => void emit('eria://push', { push: 'welcome', profile: me, terminal: terminals[0] }));
					return true;
				case 'server':
					return saved.find((s) => s.current)?.url || null;
				case 'find_coordinators':
					return [
						{ url: 'http://192.168.1.11:2021/', node: 'Core1', network: null },
						{ url: 'http://192.168.1.215:2021/', node: 'testbench-a7e2', network: 'banc' },
						{ url: 'http://192.168.1.60:2021/', node: 'chalet', network: 'chalet' }
					];
				case 'add_coordinator': {
					const coordinatorUrl = String(a.url).replace(/\/+$/, '');
					if (saved.some((s) => s.coordinatorUrl === coordinatorUrl)) throw `${coordinatorUrl} is already added`;
					const s = { id: `s${savedId++}`, url: '', coordinatorUrl, name: String(a.name).trim(), color: String(a.color), current: false };
					saved.push(s);
					return { ...s };
				}
				// eria-ui-admin's Devices: the same Things, with HTTP forms
				case 'admin_things':
					return (op({ op: 'things' }) as { id: string; title: string; node?: string; online: boolean; manual: boolean }[]).map((t) => ({
						...t,
						url: thingUrl(t.id),
						node: t.node ?? null
					}));
				case 'admin_td': {
					const id = decodeURIComponent(String(a.url).split('/td/')[1]);
					const d = td(id);
					const withForms = (kind: string, list: Record<string, object>) =>
						Object.fromEntries(Object.entries(list).map(([n, x]) => [n, { ...x, forms: [{ href: `${thingUrl(id)}/${kind}/${n}` }] }]));
					return { ...d, properties: withForms('properties', d.properties), actions: withForms('actions', d.actions) };
				}
				case 'admin_add_thing':
					return thingUrl('urn:garage');
				case 'admin_forget_thing':
					return null;
				case 'thing_call': {
					const [, id, kind, name] = String(a.url).match(/\/td\/([^/]+)\/(\w+)\/([^/]+)$/) ?? [];
					const k = `${decodeURIComponent(id)}/${name}`;
					if (a.method === 'GET') return values[k];
					if (kind === 'properties') values[k] = a.body;
					return true;
				}
				case 'locate_server':
					return saved.find((s) => s.current)?.url || null;
				case 'set_server_url':
					saved = saved.map((s) => (s.current ? { ...s, url: String(a.url) } : s));
					return null;
				case 'servers':
					return [
						{ name: 'ERIA maison', url: 'http://localhost:8090', network: null },
						{ name: 'ERIA atelier', url: 'http://192.168.1.42:8090', network: 'atelier' },
						{ name: 'ERIA chalet', url: 'http://192.168.1.77:8090', network: null }
					];
				case 'saved_servers':
					return saved.map((s) => ({ ...s }));
				case 'add_server': {
					const url = String(a.url).replace(/\/+$/, '');
					if (saved.some((s) => s.url === url)) throw `${url} is already added`;
					const s = { id: `s${savedId++}`, url, name: String(a.name).trim(), color: String(a.color), current: false };
					saved.push(s);
					return { ...s };
				}
				case 'edit_server':
					saved = saved.map((s) => (s.id === a.id ? { ...s, name: String(a.name).trim(), color: String(a.color) } : s));
					return null;
				case 'remove_server':
					if (saved.find((s) => s.id === a.id)?.current) throw 'the server in use can\'t be removed';
					saved = saved.filter((s) => s.id !== a.id);
					return null;
				case 'use_server':
					saved = saved.map((s) => ({ ...s, current: s.id === a.id }));
					return null;
				case 'update_ready':
					return '0.6.0'; // a checked version waits
				case 'install_update':
					return null;
				case 'coordinator_info':
					return { url: 'http://192.168.1.11:2021/', typed: false };
				case 'coordinator_read':
					return coordinatorAction(String(a.name));
				case 'coordinator_action':
					// Orders wait for the YubiKey (AUTH-DESIGN §3.5).
					if (a.name === 'eraseAuthJournal') return { order: { id: 'ch2', phone: 'o2', verb: a.name, facts: a.value } };
					if (a.name === 'restoreAuth' || a.name === 'authKeyset') {
						const v = a.value as Record<string, unknown>;
						const facts = a.name === 'restoreAuth'
							? { node: v.node, old: v.old, oldState: 'declared stopped', backup: Date.now() - 2 * 3600e3 }
							: { node: v.node, fingerprint: v.fingerprint };
						lastOrder = { verb: String(a.name), facts };
						return { order: { id: 'ch5', phone: 'o5', verb: a.name, facts } };
					}
					if (['activateNode', 'activateDevice', 'setNodeTime', 'setDeviceTime'].includes(String(a.name))) {
						const v = a.value as Record<string, unknown>;
						const target = v.node ? { node: v.node } : { device: v.id };
						return { order: { id: 'ch4', phone: 'o4', verb: a.name, facts: v.time ? { ...target, time: v.time } : { ...target, generation: Date.UTC(2026, 10, 3) } } };
					}
					if (a.name === 'setAppVersions') {
						const list = ((a.value as { apps: { app: string; version: string }[] }).apps ?? []).map((x) => ({
							app: x.app, version: x.version, from: '1.0.0', configHash: '9f86d081884c7d65', assets: { 'linux/arm64': { sha256: '51d1d871a4bc0149' } }, grants: [], grantsAdded: []
						}));
						lastOrder = { verb: 'setAppVersions', facts: { apps: list } };
						return { order: { id: 'ch6', phone: 'o6', verb: a.name, facts: { apps: list } } };
					}
					if (a.name === 'publishAppRelease')
						return { order: { id: 'ch3', phone: 'o3', verb: a.name, facts: { version: (a.value as Record<string, unknown>).version, targets: { 'darwin-aarch64': '5e1a90c4aa', 'windows-x86_64': 'b27f3d08bb', 'linux-x86_64': '0c9ea611cc' } } } };
					if (['deployApp', 'setAppVersion', 'setAppConfig', 'setAppPlacement', 'acceptNode', 'acceptDevice', 'deployDevice', 'undeployDevice'].includes(String(a.name)))
						return { order: { id: 'ch1', phone: 'o1', verb: a.name, facts: { app: (a.value as Record<string, unknown>)?.app, version: (a.value as Record<string, unknown>)?.version, node: (a.value as Record<string, unknown>)?.node, configHash: '9f86d081884c7d65', assets: { 'linux/arm64': { url: 'https://…', sha256: '51d1d871a4bc0149' } }, ...versionGrants(String(a.name)) } } };
					return coordinatorAction(String(a.name));
				case 'coordinator_validate':
					return yubikey(String(a.pin)).then(() => {
						const o = lastOrder;
						lastOrder = null;
						if (o?.verb === 'restoreAuth') return { node: o.facts.node, step: 'fingerprint' };
						if (o?.verb === 'setAppVersions') {
							// One app every 2 s; the second one fails its health gate.
							const items = (o.facts.apps as { app: string; from: string; version: string }[]).map((x) => ({ app: x.app, from: x.from, version: x.version, state: 'waiting' }));
							mockUpdates = { running: true, items };
							items.forEach((it, i) => {
								setTimeout(() => (it.state = 'running'), 2000 * i);
								setTimeout(() => {
									it.state = i === 1 ? 'rolledBack' : 'done';
									if (i === items.length - 1) mockUpdates.running = false;
								}, 2000 * i + 1800);
							});
							return { started: items.length };
						}
						if (o?.verb === 'authKeyset') {
							if (!RESTORED_KID.startsWith(String(o.facts.fingerprint))) throw new Error(`fingerprint differs: the node answered ${RESTORED_KID}, nothing signed`);
							return { node: o.facts.node, nodes: ['core1', 'core3'], missedNodes: [], devices: ['eria-a37e7c'], missedDevices: ['eria-1b22f0'] };
						}
						return 'ok';
					});
				case 'admin_validate':
					return yubikey(String(a.pin));
				case 'admin_revoke_all':
					return yubikey(String(a.pin)).then(() => adminCall('POST', '/v1/terminals/revoke-all', null));
				case 'coordinator_phone':
					return null;
				case 'coordinator_forget':
					return null;
				case 'set_coordinator_url':
					return null;
				// auth, through the relay's tunnel (Rust side)
				case 'sign_in_names':
					return profiles.filter((p) => p.level > 0).map(({ id, name }) => ({ id, name }));
				case 'login':
					if (a.pin !== '4827') throw { type: 'refused', message: 'wrong PIN' };
					me = profiles.find((p) => p.id === a.profile) ?? null;
					void emit('eria://profile', me);
					return me;
				case 'logout':
					me = null;
					void emit('eria://profile', null);
					return null;
				case 'profile':
					return me;
				case 'enrollment':
					return location.search.includes('enroll') ? 'none' : 'enrolled';
				case 'bio_state':
				case 'bio_renew': {
					// ?bio: active; ?bio=pending|refused: Face ID changed.
					const q = new URLSearchParams(location.search).get('bio');
					if (q === null) return { state: 'none' };
					return { state: q || 'active', since: Date.now() / 1000 - 300, print: '3F9A21C4' };
				}
				case 'admin_confirm_bio':
					return yubikey(String(a.pin)).then(() => adminCall('POST', `/v1/terminals/${a.terminal}/bio`, {}));
				case 'login_bio':
					me = profiles[1] ?? null;
					void emit('eria://profile', me);
					return me;
				case 'validations':
					if (!location.search.includes('bio')) throw 'denied';
					return [
						{ request: 'q1', kind: 'admin-session', origin: 'MacOS25', expires: Date.now() / 1000 + 280 },
						{ request: 'o1', kind: 'order', origin: 'MacOS25', expires: Date.now() / 1000 + 280, verb: 'setAppVersion', facts: JSON.stringify({ app: 'service-weather', version: '1.4.0', configHash: '9f86d081884c7d65', assets: { 'linux/arm64': { sha256: '51d1d871a4bc0149' } }, ...versionGrants('setAppVersion') }) }
					];
				case 'validate_admin':
					return null;
				case 'admin_session_ready':
					return false;
				case 'admin_set_validator':
					return yubikey(String(a.pin)).then(() => {
						records = records.map((t) => (t.id === a.terminal ? { ...t, validator: true } : t));
					});
				case 'ask_enrollment':
					return { code: 'K7Q2X', expires: Date.now() / 1000 + 600 };
				case 'enrollment_request':
					return null;
				case 'gesture':
				case 'admin_close':
				case 'set_yubikey':
				case 'bootstrap':
					return null;
				case 'admin_open':
					return { request: 'r1', terminal: 'Mac' };
				case 'admin_session':
					return true;
				case 'admin_keep_alive':
					return null;
				case 'admin_opened':
					return 60;
				case 'admin_call':
					return adminCall(String(a.method), String(a.path), a.body);
				case 'request':
					try {
						return { result: op(a.req as Record<string, unknown>) };
					} catch (e) {
						return { error: e };
					}
				default:
					return null;
			}
		},
		{ shouldMockEvents: true }
	);
}

/** Demo notifications for the DEV mock, as eria-ui-server gives them. */
const min = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
const notices: Notice[] = [
	{ id: 'n1', source: 'house', severity: 'alert', title: 'Porte du garage ouverte', body: 'Ouverte depuis 20 minutes.', at: min(3), read: false, audience: 'profile', thing: 'urn:garage' },
	{ id: 'n2', source: 'admin', severity: 'info', title: 'Coupure d’eau jeudi', body: 'De 9 h à 12 h, travaux dans la rue.', at: min(90), read: false, audience: 'all' },
	{ id: 'n3', source: 'system', severity: 'warning', title: 'Capteur de la cave hors ligne', body: 'Plus de nouvelles depuis 2 heures.', at: min(130), read: true, audience: 'profile', resolved: min(20) },
	{ id: 'n4', source: 'house', severity: 'info', title: 'Filtre de la VMC', body: 'À remplacer dans 12 jours.', at: min(60 * 26), read: true, audience: 'profile' }
];
