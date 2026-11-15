import { describe, expect, it } from 'vitest';
import {
	catalogStatus,
	deployableVersions,
	deviceCompat,
	isFirmware,
	latestStable,
	nodeCompat,
	placeholders,
	placements,
	validations,
	versionLess,
} from './catalog';
import type { CatalogApp, NodeInfo } from './types';

const app: CatalogApp = {
	versions: [
		{
			version: '2.0.0-rc1',
			source: 'github',
			platforms: ['linux/arm64'],
			prerelease: true,
		},
		{ version: '1.10.0', source: 'github', platforms: ['linux/arm64'] },
		{ version: '1.9.0', source: 'github', platforms: ['linux/arm64'] },
	],
};

describe('catalog helpers', () => {
	it('orders versions as semver', () => {
		expect(versionLess('1.9.0', '1.10.0')).toBe(true);
		expect(versionLess('1.10.0', '1.9.0')).toBe(false);
		expect(versionLess('2.0.0-rc1', '2.0.0')).toBe(true);
		expect(versionLess('2.0.0', '2.0.0')).toBe(false);
	});

	it('skips pre-releases and invalid versions for the latest', () => {
		expect(latestStable(app)?.version).toBe('1.10.0');
	});

	it('derives the deployment status from the nodes', () => {
		const nodes: Record<string, NodeInfo> = {
			b: {
				url: '',
				status: 'ready',
				apps: { svc: { state: 'healthy', version: '1.9.0' } },
			},
			a: { url: '', status: 'ready', apps: { other: { state: 'healthy' } } },
		};
		const where = placements('svc', nodes);
		expect(where).toEqual([{ node: 'b', version: '1.9.0', state: 'healthy' }]);
		expect(catalogStatus(app, where)).toEqual({
			kind: 'update',
			version: '1.9.0',
			latest: '1.10.0',
		});
		expect(catalogStatus(app, [])).toEqual({ kind: 'not-deployed' });
		expect(
			catalogStatus(app, [{ node: 'b', version: '1.10.0', state: 'healthy' }]),
		).toEqual({
			kind: 'deployed',
			version: '1.10.0',
		});
	});

	it('offers a newer validation build to a validation build running', () => {
		const local: CatalogApp = {
			versions: [
				{ version: '0.2.9-dev.202611151742', source: 'local', platforms: ['linux/arm64'], prerelease: true },
				{ version: '0.2.8-dev.202611151658', source: 'local', platforms: ['linux/arm64'], prerelease: true },
				{ version: '0.2.0', source: 'github', platforms: ['linux/arm64'] },
			],
		};
		expect(catalogStatus(local, [], { version: '0.2.8-dev.202611151658' })).toEqual({
			kind: 'update',
			version: '0.2.8-dev.202611151658',
			latest: '0.2.9-dev.202611151742',
			local: true,
		});
		expect(catalogStatus(local, [], { version: '0.2.0' }), 'an official one is not offered a validation build').toEqual({ kind: 'deployed', version: '0.2.0' });
		expect(catalogStatus(local, [], { version: '0.2.9-dev.202611151742' })).toEqual({ kind: 'deployed', version: '0.2.9-dev.202611151742' });
		const plain: CatalogApp = { versions: [{ version: '0.3.0', source: 'local', platforms: ['linux/arm64'] }, { version: '0.2.0', source: 'github', platforms: ['linux/arm64'] }] };
		expect(latestStable(plain)?.version, 'a local package named without « - » is no official version').toBe('0.2.0');
	});

	it('uses the deployment version as the reference', () => {
		expect(catalogStatus(app, [], { version: '1.9.0' })).toEqual({
			kind: 'update',
			version: '1.9.0',
			latest: '1.10.0',
		});
	});

	it('finds the placeholders left in a config', () => {
		expect(
			placeholders(
				"lat: <latitude>\nlong: <longitude>\nx: <latitude>\ny: a < b",
			),
		).toEqual(['<latitude>', '<longitude>']);
	});

	it('explains why a node cannot run a version', () => {
		const nodes: Record<string, NodeInfo> = {
			ok: { url: '', status: 'ready', tags: ['arch:arm64', 'knx'] },
			setup: { url: '', status: 'setup', tags: ['arch:arm64', 'knx'] },
			notag: { url: '', status: 'ready', tags: ['arch:arm64'] },
			amd: { url: '', status: 'ready', tags: ['arch:amd64', 'knx'] },
		};
		const v = {
			version: '1.0.0',
			source: 'github',
			platforms: ['linux/arm64'],
			requires: ['knx'],
		};
		expect(nodeCompat(nodes, v, {})).toEqual([
			{ node: 'amd', reason: { kind: 'no-binary', detail: 'amd64' } },
			{ node: 'notag', reason: { kind: 'missing-tags', detail: 'knx' } },
			{ node: 'ok' },
			{ node: 'setup', reason: { kind: 'not-ready' } },
		]);
	});
});

describe('validation builds', () => {
	it('lists deployed apps running a local version, with the way back', () => {
		const catalog: Record<string, CatalogApp> = {
			knx: {
				title: 'KNX',
				versions: [
					{ version: '1.6.0-dev.202610271015', source: 'local', platforms: ['linux/arm64'], prerelease: true },
					{ version: '1.5.2', source: 'github', platforms: ['linux/arm64'] },
				],
			},
			tic: { versions: [{ version: '1.2.0', source: 'github', platforms: ['linux/arm64'] }] },
		};
		expect(
			validations(catalog, {
				knx: { version: '1.6.0-dev.202610271015', official: '1.5.2' },
				tic: { version: '1.2.0' },
				// Not (yet) in the catalog: recognised by its -dev number
				gone: { version: '2.0.0-dev.202610271200' },
			}),
		).toEqual([
			{ app: 'gone', title: 'gone', version: '2.0.0-dev.202610271200', official: undefined },
			{ app: 'knx', title: 'KNX', version: '1.6.0-dev.202610271015', official: '1.5.2' },
		]);
	});
});

describe('ESP32 firmwares', () => {
	const fw = { version: '0.4.0', source: 'local', platforms: ['esp32'], requires: ['cap:1wire-bus'] };
	it('are deployable and told apart from Linux packages', () => {
		expect(deployableVersions({ versions: [fw] })).toHaveLength(1);
		expect(isFirmware(fw)).toBe(true);
		expect(isFirmware({ version: '1.0.0', source: 'github', platforms: ['linux/arm64'] })).toBe(false);
	});
	it('go to the devices whose tags hold every required tag', () => {
		const devices = {
			'eria-a37e7c': { address: 'http://x', status: 'ready', tags: ['cap:1wire-bus', 'room:bench'] },
			'eria-000001': { address: 'http://y', status: 'configured', tags: ['cap:knx'] },
		};
		expect(deviceCompat(devices, fw, { requires: ['room:bench'] })).toEqual([
			{ device: 'eria-000001', missing: 'cap:1wire-bus, room:bench' },
			{ device: 'eria-a37e7c' },
		]);
	});
});
