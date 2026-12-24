/**
 * @fileoverview Tests for amounts of dollars per day in a query: every way of writing one, and what is
 * no such amount.
 * @module tests/services/sdg/daily-amount.test
 */

import { describe, expect, it } from 'vitest';
import { findDailyAmounts } from '@/services/sdg/daily-amount.js';
import { countWork } from '../../helpers/count-work.js';

const read = (text: string) =>
  findDailyAmounts(text).map(({ end, isLimit, start }) => [text.slice(start, end), isLimit]);

const AMOUNTS = [
  '$2.15',
  '$2,15',
  '2.15$',
  'US$2.15',
  'US $2.15',
  'U.S. $2.15',
  'USD 2.15',
  'USD2.15',
  '2.15 USD',
  '$2.15 USD',
  '2.15 dollars',
  '2.15 US dollars',
  '2.15 United States dollars',
  'Int$2.15',
  '2.15 international dollars',
  'two dollars',
  'dollar',
  'dollars',
];
const PRICES = ['X', 'PPP X', 'PPPX', 'X PPP', 'X (2017 PPP)', 'X in 2021 PPP'];
const PERSONS = ['', ' per person', ' a person', ' per capita', '/person'];
const DAYS = [
  ' a day',
  ' per day',
  '/day',
  ' / day',
  ' each day',
  ' every day',
  ' daily',
  '-a-day',
];

describe('an amount per day', () => {
  it.each(AMOUNTS)('is read with %s, any price basis, person and way to say the day', (amount) => {
    const written = PRICES.flatMap((prices) =>
      PERSONS.flatMap((person) =>
        DAYS.map((day) => `${prices.replaceAll('X', () => amount)}${person}${day}`),
      ),
    );
    expect(written).toHaveLength(240);
    expect(written.filter((text) => read(text)[0]?.[0] !== text)).toEqual([]);
  });

  // The first four stand in the source's own reports.
  it.each([
    ['$3.00 a day in 2021 PPP terms', '$3.00 a day in 2021 PPP terms'],
    ['$3.00 a day at 2021 international prices', '$3.00 a day at 2021 international prices'],
    ['the $1-a-day line', '$1-a-day'],
    ['lines ($2.15, $3.65 or $6.85 per day per capita)', '$6.85 per day per capita'],
    ['poverty at $2.15 a day (2017 PPP) in Kenya', '$2.15 a day (2017 PPP)'],
    ['$2.15 per person, per day', '$2.15 per person, per day'],
    ['$2.15 a day 2020', '$2.15 a day'],
    ['“US$2.15 A DAY”', 'US$2.15 A DAY'],
  ])('is found in "%s"', (text, amount) => {
    expect(read(text)).toEqual([[amount, false]]);
  });

  it.each([
    ['less than $2.15 a day', '$2.15 a day'],
    ['people living on US$2.15 a day', 'US$2.15 a day'],
    ['on less than about $2 a day', '$2 a day'],
    ['under a dollar per day', 'dollar per day'],
    ['below 2.15 dollars per day', '2.15 dollars per day'],
    ['<$2.15/day', '$2.15/day'],
    ['≤ $2.15 a day', '$2.15 a day'],
    ['$2 or less a day', '$2 or less a day'],
    ['$2.15 a day or less', '$2.15 a day'],
  ])('is a limit in "%s"', (text, amount) => {
    expect(read(text)).toEqual([[amount, true]]);
  });

  it('is found each time, in the order of the text', () => {
    expect(read('$2.15 a day and less than $3.65 a day')).toEqual([
      ['$2.15 a day', false],
      ['$3.65 a day', true],
    ]);
  });

  it.each([
    'a day',
    '2.15 a day',
    '5 a day',
    '$2.15',
    '$2.15 an hour',
    '$2.15 a month',
    '$15 day care',
    '$2.15 a daycare',
    '$200 on the same day',
    'aid in dollars. Day care',
    'calories per day',
    '€2 a day',
    '2 euros a day',
    'A$2.15 a day',
    'HK$20 a day',
    '5 Canadian dollars per day',
    'AUD $10 a day',
    '$100 million a day',
    '$5bn per day',
    '100 million US dollars per day',
  ])('is not in "%s"', (text) => {
    expect(read(text)).toEqual([]);
  });

  it.each([
    '$1 ',
    'usd ',
    'ppp 1 ',
    '1.',
    '$1 (2017 PPP) ',
    'less than $1 per person ',
    '$1 a day ',
  ])('takes work in line with the length of the text: %s', (piece) => {
    const work = (length: number) =>
      countWork(() => findDailyAmounts(piece.repeat(length / piece.length)));
    expect(work(80_000)).toBeLessThan(17 * work(5_000));
  });
});
