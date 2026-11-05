import { describe, expect, it } from 'vitest';
import { orderDetails, platformLabel } from './order.ts';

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
});
