import { expect, test } from 'vitest';
import { aspects, parseAspect } from './themes';

test('aspect ids give a palette and a scheme; unknown ones fall back to Ardoise, automatic', () => {
	expect(parseAspect('contraste-dark')).toEqual({ palette: 'contraste', scheme: 'dark' });
	expect(parseAspect('ardoise')).toEqual({ palette: 'ardoise', scheme: 'auto' });
	expect(parseAspect('')).toEqual({ palette: 'ardoise', scheme: 'auto' });
	expect(parseAspect('neon-dark')).toEqual({ palette: 'ardoise', scheme: 'auto' });
	expect(parseAspect('ardoise-sepia')).toEqual({ palette: 'ardoise', scheme: 'auto' });
	expect(aspects.map((a) => a.id)).toEqual(['ardoise', 'ardoise-light', 'ardoise-dark', 'contraste', 'contraste-light', 'contraste-dark']);
});
