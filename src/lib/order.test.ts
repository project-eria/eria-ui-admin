import { describe, expect, it } from 'vitest';
import { orderDetails, orderGrants, platformLabel } from './order.ts';

describe('order', () => {
	it('names the updater targets', () => {
		expect(platformLabel('darwin-aarch64')).toBe('Mac (Apple)');
		expect(platformLabel('darwin-x86_64')).toBe('Mac (Intel)');
		expect(platformLabel('windows-x86_64')).toBe('Windows');
		expect(platformLabel('linux-aarch64')).toBe('Linux (aarch64)');
	});
	it('shows each package of a published version, shortened', () => {
		expect(orderDetails({ version: '1.0.0', targets: { 'windows-x86_64': 'b27f3d08ee', 'darwin-aarch64': '5e1a90c4aa' } })).toEqual([
			['Mac (Apple)', '5e1a 90c4'],
			['Windows', 'b27f 3d08']
		]);
	});
	it('shows the keys an activation sends, or the time sent', () => {
		expect(orderDetails({ node: 'rdc', generation: Date.UTC(2026, 10, 3, 12) }).map(([k]) => k)).toEqual(['Clés d\'auth']);
		expect(orderDetails({ device: 'eria-a37e7c', time: 1_793_881_860 })).toHaveLength(1);
		expect(orderDetails({ node: 'rdc' })).toEqual([]);
	});
	it('finds a grant giving back a revoked one, in an update of one app or several', () => {
		expect(orderGrants({ app: 'svc', grants: ['thing:a:*'], grantsAdded: ['thing:a:*'], grantsReopen: ['thing:a:*'] }).reopen).toEqual([
			{ app: '', grant: 'thing:a:*' }
		]);
		const grouped = { apps: [{ app: 'svc', grantsReopen: ['thing:a:read'] }, { app: 'knx' }, { app: 'pool', grantsReopen: ['thing:b:*'] }] };
		expect(orderGrants(grouped).reopen).toEqual([
			{ app: 'svc', grant: 'thing:a:read' },
			{ app: 'pool', grant: 'thing:b:*' }
		]);
		expect(orderGrants({ app: 'svc' }).reopen).toEqual([]);
	});
});
