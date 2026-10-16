import { expect, test } from 'vitest';
import { resolve } from './catalog';

test('each capability has its widget; the garage door asks before acting', () => {
	expect(resolve('LightBasic')?.tag).toBe('eria-light');
	expect(resolve('ShutterPosition')?.tag).toBe('eria-shutter');
	expect(resolve('GarageDoor')?.confirm).toBe(true);
	expect(resolve('generic')).toBeUndefined();
});
