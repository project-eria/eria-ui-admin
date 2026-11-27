import { expect, test } from 'vitest';
import type { Page } from './client/eria';
import { app, aspectOf } from './state.svelte';

const page = (theme: string, aspect: string): Page => ({ id: 'p', title: 'p', theme, aspect, layout: '', version: 1, elements: [], options: {} });

test("the terminal's aspect wins when the page's theme has it, else the page's own", () => {
	app.themes = { hex: { id: 'hex', name: 'Hex', aspects: [{ id: 'nuit', name: 'Nuit', css: '' }, { id: 'nuit-sobre', name: 'Nuit sobre', css: '' }] } as never };
	app.terminal = { id: 't', name: 't', type: '', detectedType: '', aspect: '' };
	expect(aspectOf(page('hex', 'nuit'))).toBe('nuit');

	app.terminal.aspect = 'nuit-sobre';
	expect(aspectOf(page('hex', 'nuit'))).toBe('nuit-sobre');
	// A Base page (or another theme) does not have it: its own aspect stays.
	expect(aspectOf(page('', 'ardoise-dark'))).toBe('ardoise-dark');

	app.terminal.aspect = 'contraste-dark';
	expect(aspectOf(page('', 'ardoise'))).toBe('contraste-dark');
	expect(aspectOf(page('hex', 'nuit'))).toBe('nuit');
});
