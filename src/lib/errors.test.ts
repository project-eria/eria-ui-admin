import { expect, it } from 'vitest';
import { detail } from './errors.ts';
import { OpError } from './client/eria.ts';

it('words a failure by its type, keeps the raw message otherwise', () => {
	expect(detail(new OpError('dial tcp: refused', 'offline'))).not.toContain('dial tcp');
	expect(detail(new OpError('value out of range', 'invalid'))).toBe('value out of range');
	expect(detail('boom')).toBe('boom');
});
