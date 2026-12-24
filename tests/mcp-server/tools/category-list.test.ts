/**
 * @fileoverview Tests for the categories named where a value of `where` fits none, in the sentence of
 * either tool: which come first, how many there are, and the number left out.
 * @module tests/mcp-server/tools/category-list.test
 */

import { describe, expect, it } from 'vitest';
import { unknownCategoryText as queryText } from '@/mcp-server/tools/query-data-notices.js';
import {
  unknownCategoryText as rankText,
  withoutTotal,
} from '@/mcp-server/tools/rank-countries-notices.js';
import type { UnmatchedCategory } from '@/services/sdg/where.js';
import { readLabels } from '../../helpers/fixtures.js';

const LABELS = readLabels();

const SENTENCES = [
  [
    'sdg_query_data',
    queryText,
    'fits no category of the figures read for these places. They have: ',
    'fits nothing, because none of the figures read for these places is split by ',
  ],
  [
    'sdg_rank_countries',
    (miss: UnmatchedCategory) => rankText('XX_TEST', miss),
    'fits no category of XX_TEST. It has: ',
    'fits nothing, because XX_TEST is not split by ',
  ],
] as const;

/** `City 1` to `City n`, written as the source writes a city with its region. */
const citiesUpTo = (count: number): readonly string[] =>
  Array.from({ length: count }, (_, index) => `Region_City ${index + 1}`);

const listed = (labels: readonly string[]): string =>
  labels.map((label) => `"${label}"`).join('; ');

describe.each(SENTENCES)('a miss in %s', (_, textOf, leadIn, notSplit) => {
  /** What follows the lead-in, without the full stop. */
  const listFor = (
    name: UnmatchedCategory['name'],
    value: string,
    available: readonly string[],
  ): string => {
    const text = textOf({ available, name, value });
    const start = `${name} "${value}" ${leadIn}`;
    expect(text.slice(0, start.length)).toBe(start);
    expect(text.at(-1)).toBe('.');
    return text.slice(start.length, -1);
  };

  it('says so when there is no category at all', () => {
    expect(textOf({ available: [], name: 'place', value: 'Atlantis' })).toBe(
      `place "Atlantis" ${notSplit}place.`,
    );
  });

  it.each([1, 25])('names all of %i categories', (count) => {
    const cities = citiesUpTo(count);
    expect(listFor('place', 'Atlantis', cities)).toBe(listed(cities));
  });

  it.each([
    [26, '1'],
    [4_000, '3,975'],
  ])('names 25 of %i categories and the number of the others', (count, left) => {
    const list = listFor('place', 'Atlantis', citiesUpTo(count));
    expect(list).toBe(`${listed(citiesUpTo(25))}; and ${left} more`);
  });

  it('names every category with the words typed, however many they are', () => {
    const inMexico = Array.from({ length: 40 }, (_, index) => `México_Ciudad ${index + 1}`);
    const list = listFor('place', 'mexico', [...citiesUpTo(30), ...inMexico]);
    expect(list).toBe(`${listed(inMexico)}; and 30 more`);
  });

  it('puts those with all the words typed before the others', () => {
    const levels = [
      'Primary education (ISCED11_1)',
      'Lower secondary education',
      'Upper secondary education (ISCED11_3)',
    ];
    expect(listFor('education', 'secondary', levels)).toBe(
      listed([
        'Lower secondary education',
        'Upper secondary education (ISCED11_3)',
        'Primary education (ISCED11_1)',
      ]),
    );
    const cities = [...citiesUpTo(30), 'Antioquia_Bello', 'Antioquia_Medellín'];
    expect(listFor('place', 'Medellín, Antioquia', cities)).toBe(
      `${listed(['Antioquia_Medellín', ...citiesUpTo(24)])}; and 7 more`,
    );
  });

  it.each<[UnmatchedCategory['name'], string, readonly string[], string]>([
    ['sex', 'femal', ['Male', 'Female'], 'Female'],
    ['age', '15-25', ['under 5 years old', '15 to 24 years old'], '15 to 24 years old'],
    ['wealth', 'porest', ['Quintile 5 (richest)', 'Quintile 1 (poorest)'], 'Quintile 1 (poorest)'],
    ['place', 'Medelin', [...citiesUpTo(30), 'Antioquia_Medellín'], 'Antioquia_Medellín'],
    ['place', 'Kabull', [...citiesUpTo(30), 'Kābul (Kabul)'], 'Kābul (Kabul)'],
  ])('puts a %s that is a letter away from %s before the others', (name, value, labels, first) => {
    expect(listFor(name, value, labels).startsWith(`"${first}"; "`)).toBe(true);
  });

  it.each(['old', 'years', '-'])(
    'keeps the given order for %s, which has no word to look for',
    (value) => {
      const ages = ['under 5 years old', '15 years old and over', 'under 15 years old'];
      expect(listFor('age', value, ages)).toBe(listed(ages));
    },
  );
});

describe('the total', () => {
  it('is no category to offer in a ranking', () => {
    const available = ['Both sexes or no breakdown by sex', 'Female', 'Male'];
    const miss = { available, name: 'sex', value: 'other' } as const;
    expect(withoutTotal(miss, LABELS)).toEqual({ ...miss, available: ['Female', 'Male'] });
  });
});
