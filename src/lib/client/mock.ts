// A pretend house for running the interface in a plain browser (dev only,
// outside Tauri): Tauri's mockIPC answers the Rust commands and the channel
// ops from the data below, so axe and keyboard checks can run on every
// screen (REPORT.md). Never bundled in a release: imported from +layout only
// when import.meta.env.DEV and no Tauri runtime.
import { mockIPC } from '@tauri-apps/api/mocks';
import { emit } from '@tauri-apps/api/event';
import type { Page, Profile, Service, Terminal } from './eria';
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
	{ id: 1, name: 'Cédric', level: 0, lastLogin: Date.now() / 1000 - 3600 },
	{ id: 2, name: 'Anne', level: 5, lastLogin: Date.now() / 1000 - 86400 },
	{ id: 3, name: 'Invité', level: 9, lastLogin: 0 }
];

let terminals: Terminal[] = [
	{ id: 't1', code: 'C26SK5', name: 'Mac', type: '', detectedType: 'desktop', lastSeen: Date.now() / 1000, online: true },
	{ id: 't2', code: 'K7P42Q', name: '', type: '', detectedType: 'wall-tablet', lastSeen: Date.now() / 1000 - 300 },
	{ id: 't3', code: 'M3X9TB', name: 'Cuisine', type: 'tablet', detectedType: 'tablet', lastSeen: Date.now() / 1000 - 3 * 86400 }
];

let me: Profile | null = profiles[0];
const resources = () => ({ pages, themes: {}, themeErrors: {} });

/** A pretend TD address of a Thing (eria-ui-admin's Devices). */
const thingUrl = (id: string) => `http://192.168.1.9/td/${encodeURIComponent(id)}`;

const td = (id: string) => {
	const s = services.find((x) => x.thing === id);
	return { id, title: s?.label ?? id, properties: s?.properties ?? {}, actions: s?.actions ?? {}, events: s?.events ?? {} };
};

function op(req: Record<string, unknown>): unknown {
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	const v = req.value as any; // loose on purpose: pretend data
	switch (req.op) {
		case 'services':
			return services;
		case 'contexts':
			return [{ id: 'soir', label: 'Soirée' }];
		case 'notices':
			return notices.filter((n) => n.audience === 'all' || (me?.level ?? 9) < 9);
		case 'markRead':
			for (const n of notices) if (v.includes(n.id)) n.read = true;
			return true;
		case 'profiles':
			return profiles.map(({ id, name }) => ({ id, name }));
		case 'login':
			me = profiles.find((p) => p.id === req.profile) ?? null;
			if (req.pin !== '1234') throw { type: 'refused', message: 'wrong PIN' };
			void emit('eria://push', { push: 'welcome', profile: me, terminal: terminals[0] });
			return { token: 'x', profile: me };
		case 'logout':
			me = null;
			void emit('eria://push', { push: 'welcome', profile: null, terminal: terminals[0] });
			return true;
		case 'adminProfiles':
			return profiles;
		case 'createProfile':
			profiles = [...profiles, { id: profiles.length + 1, name: v.name, level: Number(v.level), lastLogin: 0 }];
			return profiles.at(-1);
		case 'updateProfile':
			profiles = profiles.map((p) => (p.id === v.id ? { ...p, ...v } : p));
			return profiles.find((p) => p.id === v.id);
		case 'deleteProfile':
			profiles = profiles.filter((p) => p.id !== Number(v));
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
		case 'terminals':
			return terminals;
		case 'configureTerminal':
			terminals = terminals.map((t) => (t.id === v.id ? { ...t, ...v } : t));
			return terminals.find((t) => t.id === v.id);
		case 'forgetTerminal':
			terminals = terminals.filter((t) => t.id !== v);
			return true;
		case 'read':
			return values[`${req.thing}/${req.name}`];
		case 'observe':
			queueMicrotask(() => void emit('eria://push', { push: 'value', thing: req.thing, property: req.name, value: values[`${req.thing}/${req.name}`] }));
			return true;
		default:
			return true;
	}
}

// The master: two nodes, one app failed, one device waiting.
function masterAction(name: string): unknown {
	const now = new Date().toISOString();
	switch (name) {
		case 'nodes':
			return {
				'pi-garage': { url: 'http://192.168.1.31:8100', status: 'ready', tags: ['os:linux', 'arch:arm64', 'knx'], lastSeen: now, apps: { 'gateway-knx': { state: 'running', version: '1.8.2', restarts: 0 }, 'manager-lights': { state: 'failed', version: '0.9.0', restarts: 5 } } },
				core3: { url: 'http://192.168.1.13:8100', status: 'setup', tags: ['os:linux', 'arch:amd64'] }
			};
		case 'devices':
			return { 'esp-cave': { address: '192.168.1.52', status: 'configured', pending: 'waiting-for-tags', tags: [] } };
		case 'catalog':
			return {
				refreshedAt: now,
				apps: {
					'gateway-knx': { title: 'Passerelle KNX', kind: 'gateway', description: 'Expose les groupes KNX comme Things.', versions: [{ version: '1.9.0', source: 'github', date: now, platforms: ['linux/arm64'], notes: '- Nouveau : scènes KNX\n- Correctif : reconnexion du bus' }, { version: '1.8.2', source: 'github', platforms: ['linux/arm64'], notes: '- Correctif : télégrammes perdus' }] },
					'service-weather': { title: 'Météo OWM', kind: 'service', description: 'Prévisions OpenWeatherMap.', versions: [{ version: '1.0.0', source: 'github', platforms: ['linux/arm64'], configTemplate: 'apiKey: <à remplir>' }] }
				}
			};
		case 'events':
			return [{ time: now, event: 'deployApp', subject: 'gateway-knx' }];
		case 'readAppLog':
			return '09:41:02 starting\n09:41:03 error: td not found\n09:41:08 giving up';
		default:
			return {};
	}
}

// Servers added on this pretend terminal (the Rust store)
// In eria-ui-admin, each entry stands for a master (masterUrl), url being its server.
let saved: { id: string; url: string; name: string; color: string; current: boolean; masterUrl?: string | null }[] = [
	{ id: 's1', url: 'http://localhost:8090', name: 'Maison', color: 'blue', current: true, masterUrl: 'http://192.168.1.11:2021' },
	{ id: 's2', url: 'http://localhost:8091', name: 'Dummy', color: 'orange', current: false, masterUrl: 'http://localhost:8121' },
	{ id: 's3', url: '', name: 'Banc', color: 'green', current: false, masterUrl: 'http://192.168.1.215:2021' }
];
let savedId = 4;

export function mockRust() {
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
				case 'find_masters':
					return [
						{ url: 'http://192.168.1.11:2021/', node: 'Core1', network: null },
						{ url: 'http://192.168.1.215:2021/', node: 'testbench-a7e2', network: 'banc' },
						{ url: 'http://192.168.1.60:2021/', node: 'chalet', network: 'chalet' }
					];
				case 'add_master': {
					const masterUrl = String(a.url).replace(/\/+$/, '');
					if (saved.some((s) => s.masterUrl === masterUrl)) throw `${masterUrl} is already added`;
					const s = { id: `s${savedId++}`, url: '', masterUrl, name: String(a.name).trim(), color: String(a.color), current: false };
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
				case 'has_master_token':
					return true;
				case 'master_info':
					return { url: 'http://192.168.1.11:2021/', typed: false };
				case 'master_read':
				case 'master_action':
					return masterAction(String(a.name));
				case 'set_master_url':
					return null;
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
