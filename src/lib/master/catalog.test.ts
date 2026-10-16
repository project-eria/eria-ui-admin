import { describe, expect, it } from 'vitest';
import {
	catalogStatus,
	latestStable,
	nodeCompat,
	placeholders,
	placements,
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
