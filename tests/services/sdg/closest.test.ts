/**
 * @fileoverview Tests for the closest texts: what counts as one edit, how far a text may be, and the
 * order they come in.
 * @module tests/services/sdg/closest.test
 */

import { describe, expect, it } from 'vitest';
import { closest, editsAllowed } from '@/services/sdg/closest.js';

/** The texts within `maxEdits` of `wanted`. */
const near = (wanted: string, texts: readonly string[], maxEdits: number) =>
  closest(wanted, texts, (text) => text, maxEdits);

describe('one text and another', () => {
  it.each([
    ['the same', 'kenya', 'kenya', 0],
    ['a letter added', 'keenya', 'kenya', 1],
    ['a letter dropped', 'kena', 'kenya', 1],
    ['a letter replaced', 'kenia', 'kenya', 1],
    ['two neighbours swapped', 'keyna', 'kenya', 1],
    ['the first two swapped', 'ekn', 'ken', 1],
    ['the last two swapped', 'kne', 'ken', 1],
    ['two pairs swapped', 'ekyna', 'kenya', 2],
    ['a letter dropped in front and one added behind', 'enyaa', 'kenya', 2],
    ['two added in front', 'xxkenya', 'kenya', 2],
    ['two dropped behind', 'ken', 'kenya', 2],
    ['two added in front and two dropped behind', 'xxken', 'kenya', 4],
    ['two dropped in front and one added behind', 'nyax', 'kenya', 3],
    ['nothing in common', 'abc', 'xyz', 3],
    ['nothing at all', '', 'ken', 3],
    ['another script', '肯尼', '肯尼亚', 1],
  ])('with %s are as many edits apart: %s, %s', (_, wanted, text, edits) => {
    expect(near(wanted, [text], edits)).toEqual([text]);
    expect(near(wanted, [text], edits - 1)).toEqual([]);
    expect(near(text, [wanted], edits)).toEqual([wanted]);
    expect(near(text, [wanted], edits - 1)).toEqual([]);
  });

  it('a part of an edit allows none', () => {
    expect(near('kenia', ['kenya'], 0.9)).toEqual([]);
    expect(near('kenia', ['kenya'], 1.9)).toEqual(['kenya']);
    expect(near('keyni', ['kenya'], 1.9)).toEqual([]);
  });
});

describe('several texts', () => {
  it('come closest first, and as they were where they are as close', () => {
    const texts = ['australian', 'austria', 'malta', 'australia'];
    expect(near('austrlia', texts, 2)).toEqual(['austria', 'australia', 'australian']);
  });

  it('are the items themselves', () => {
    const items = [{ name: 'iran' }, { name: 'iraq' }, { name: 'israel' }];
    expect(closest('irat', items, ({ name }) => name, 1)).toEqual([items[0], items[1]]);
  });
});

it.each([
  ['ken', 0],
  ['iraq', 1],
  ['kenya', 1],
  ['honduras', 2],
])('one letter in four may be wrong: in %s, %i', (text, letters) => {
  expect(Math.floor(editsAllowed(text))).toBe(letters);
});
