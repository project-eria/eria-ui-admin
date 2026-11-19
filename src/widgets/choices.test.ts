import { expect, test } from 'vitest';
import { choicesOf, editChoices, toggle } from './choices';

test('choices come from enum, oneOf, or the items of an array', () => {
	expect(choicesOf({ type: 'string', enum: ['confort', 'eco'] })).toEqual({
		choices: [
			{ value: 'confort', label: 'confort' },
			{ value: 'eco', label: 'eco' }
		],
		multiple: false
	});
	expect(choicesOf({ type: 'string', oneOf: [{ const: 'eco', title: 'Éco' }] })?.choices).toEqual([{ value: 'eco', label: 'Éco' }]);
	expect(choicesOf({ type: 'array', items: { enum: ['rdc', 'etage'] } })?.multiple).toBe(true);
	expect(choicesOf({ type: 'array', items: { type: 'string', oneOf: [{ const: 'away', title: 'Absents' }] } })).toEqual({ choices: [{ value: 'away', label: 'Absents' }], multiple: true });
	expect(choicesOf({ type: 'string' })).toBeUndefined();
	expect(choicesOf({ type: 'array', items: { type: 'string' } })).toBeUndefined();
});

test('edits reorder, rename and hide; values the device dropped are ignored', () => {
	const all = [
		{ value: 'a', label: 'A' },
		{ value: 'b', label: 'B' },
		{ value: 'c', label: 'C' }
	];
	expect(editChoices(all, undefined)).toBe(all);
	expect(
		editChoices(all, [
			{ value: 'c', label: 'Trois' },
			{ value: 'gone' },
			{ value: 'a', hidden: true }
		])
	).toEqual([
		{ value: 'c', label: 'Trois' },
		{ value: 'b', label: 'B' }
	]);
});

test('a click changes only its value: hidden chosen values are kept', () => {
	expect(toggle(['away', 'guests'], 'guests', true)).toEqual(['away']);
	expect(toggle(['away'], 'guests', false)).toEqual(['away', 'guests']);
});

test('an edit keeps its icon', () => {
	const out = editChoices([{ value: 'away', label: 'Absents' }], [{ value: 'away', icon: 'plane' }]);
	expect(out).toEqual([{ value: 'away', label: 'Absents', icon: 'plane' }]);
});
