/**
 * @fileoverview Tests for the search over indicators and series titles. The indicator a question
 * should lead to was named from the official list, and the titles are the published ones.
 * @module tests/services/sdg/search-index.test
 */

import { beforeAll, describe, expect, it } from 'vitest';
import { INDICATORS } from '@/data/framework.generated.js';
import {
  getSearchIndex,
  type IndicatorMatch,
  type SearchIndex,
  type SearchResult,
} from '@/services/sdg/search-index.js';
import type { Catalog, SeriesInfo } from '@/services/sdg/types.js';
import { countWork } from '../../helpers/count-work.js';
import { loadSearchCatalog, withSeries } from '../../helpers/search-catalog.js';

let catalog: Catalog;
let index: SearchIndex;

beforeAll(async () => {
  catalog = await loadSearchCatalog();
  index = getSearchIndex(catalog);
});

const numbersOf = ({ matches }: SearchResult): readonly string[] =>
  matches.map(({ indicator }) => indicator);

/** The match of one indicator. Fails when the query does not find it. */
function matchOf(query: string, indicator: string): IndicatorMatch {
  const match = index.search(query).matches.find((one) => one.indicator === indicator);
  if (!match) throw new Error(`"${query}" does not find ${indicator}.`);
  return match;
}

const codesOf = (series: readonly { readonly code: string }[]): readonly string[] =>
  series.map(({ code }) => code);

/** A published series, for a case that no real title shows. */
const makeSeries = (code: string, title: string, ...indicators: string[]): SeriesInfo => ({
  code,
  indicators,
  state: 'published',
  title,
});

describe('plain questions', () => {
  // Several numbers where the official list has more than one measure of the subject.
  it.each<[question: string, ...right: string[]]>([
    ['what share of people live in extreme poverty', '1.1.1'],
    ['who has social protection', '1.3.1'],
    ['do families have legal title to their land', '1.4.2', '5.a.1'],
    ['money lost to natural disasters', '1.5.2'],
    ['how many people are undernourished', '2.1.1'],
    ['stunted children', '2.2.1'],
    ['anaemia in pregnant women', '2.2.3'],
    ['income of small farmers', '2.3.2'],
    ['maternal deaths', '3.1.1'],
    ['child mortality', '3.2.1'],
    ['new HIV infections', '3.3.1'],
    ['How many people get malaria?', '3.3.3'],
    ['suicide', '3.4.2'],
    ['how much alcohol do people drink', '3.5.2'],
    ['teenage mothers', '3.7.2'],
    ['tobacco', '3.a.1'],
    ['vaccination coverage', '3.b.1'],
    ['how many doctors and nurses are there', '3.c.1'],
    ['children who finish primary school', '4.1.2'],
    ['adult literacy', '4.6.1'],
    ['trained teachers', '4.c.1'],
    ['violence by a husband or partner', '5.2.1'],
    ['child marriage', '5.3.1'],
    ['unpaid housework', '5.4.1'],
    ['women in parliament', '5.5.1'],
    ['women managers', '5.5.2'],
    ['clean drinking water', '6.1.1'],
    ['open defecation', '6.2.1'],
    ['water scarcity', '6.4.2'],
    ['access to electricity', '7.1.1'],
    ['renewable energy', '7.2.1', '7.b.1'],
    ['unemployment', '8.5.2'],
    ['child labour', '8.7.1'],
    ['fatal accidents at work', '8.8.1'],
    ['bank accounts', '8.10.2'],
    ['research spending', '9.5.1'],
    ['refugees', '10.7.4'],
    ['remittance costs', '10.c.1'],
    ['slums', '11.1.1'],
    ['public transport', '11.2.1'],
    ['food waste', '12.3.1'],
    ['greenhouse gas emissions', '13.2.2'],
    ['ocean acidification', '14.3.1'],
    ['marine protected areas', '14.5.1'],
    ['deforestation', '15.1.1', '15.2.1'],
    ['endangered species', '15.5.1'],
    ['homicide', '16.1.1'],
    ['human trafficking', '16.2.2'],
    ['bribery', '16.5.1', '16.5.2'],
    ['birth registration', '16.9.1'],
    ['tax revenue', '17.1.1', '17.1.2'],
    ['internet users', '17.8.1'],
    ['last census', '17.19.2'],
  ])('finds the right indicator among the first three: %s', (question, ...right) => {
    const first = numbersOf(index.search(question)).slice(0, 3);
    expect(
      right.some((indicator) => first.includes(indicator)),
      first.join(),
    ).toBe(true);
  });
});

describe('exact forms', () => {
  it.each([
    '6.1.1',
    ' 6.1.1 ',
    'Indicator 6.1.1',
    'indicator 6.1.1.',
    'SDG 6.1.1?',
    '(6.1.1)',
    '“6.1.1”',
    'what is SDG indicator 6.1.1?',
  ])('reads %s as an indicator', (query) => {
    expect(index.search(query)).toEqual({
      form: { found: true, kind: 'indicator', value: '6.1.1' },
      matches: [
        {
          indicator: '6.1.1',
          matchedOn: ['indicator'],
          matchedSeries: new Set(),
          matchedWords: ['6.1.1'],
          seriesOnly: false,
        },
      ],
      unmatchedWords: [],
      unpublished: [],
      words: ['6.1.1'],
    });
  });

  it.each(['goal 6', 'Goal 6:', 'SDG 6', 'sdg6', '6'])(
    'reads %s as a goal and lists its indicators in order',
    (query) => {
      const { form, matches } = index.search(query);
      expect(form).toEqual({ found: true, kind: 'goal', value: '6' });
      expect(matches.map(({ indicator }) => indicator).join(' ')).toBe(
        '6.1.1 6.2.1 6.3.1 6.3.2 6.4.1 6.4.2 6.5.1 6.5.2 6.6.1 6.a.1 6.b.1',
      );
      expect(new Set(matches.flatMap(({ matchedOn }) => matchedOn))).toEqual(new Set(['goal']));
    },
  );

  it('reads a hyphen in the name of a goal as the space it stands for', () => {
    for (const query of ['SDG-6', 'SDG\u{2013}6', 'goal-6']) {
      expect(index.search(query).form, query).toEqual({ found: true, kind: 'goal', value: '6' });
    }
  });

  it('reads several numbers as a list, in the order given', () => {
    for (const query of [
      '6.2.1 and 6.1.1',
      '6.2.1, 6.1.1',
      '6.2.1,6.1.1',
      'SDG 6.2.1 or SDG 6.1.1?',
    ]) {
      const { form, matches, unmatchedWords, words } = index.search(query);
      expect([query, form]).toEqual([query, { kind: 'words' }]);
      expect(matches.map(({ indicator }) => indicator)).toEqual(['6.2.1', '6.1.1']);
      expect(words).toEqual(['6.2.1', '6.1.1']);
      expect(unmatchedWords).toEqual([]);
    }
    expect(index.search('6.1, 6.1.1, 6.1.9')).toMatchObject({
      matches: [{ indicator: '6.1.1', matchedOn: ['target', 'indicator'] }],
      unmatchedWords: ['6.1.9'],
    });
  });

  it('reads a target, whatever the case of its letter', () => {
    expect(index.search('6.3')).toMatchObject({
      form: { found: true, kind: 'target', value: '6.3' },
      matches: [{ indicator: '6.3.1' }, { indicator: '6.3.2' }],
    });
    for (const query of ['6.a', 'Target 6.A', 'SDG target 6.a?']) {
      expect(index.search(query)).toMatchObject({
        form: { found: true, kind: 'target', value: '6.a' },
        matches: [{ indicator: '6.a.1', matchedOn: ['target'] }],
      });
    }
    expect(numbersOf(index.search('Indicator 3.B.1'))).toEqual(['3.b.1']);
  });

  it.each([
    ['goal 18', 'goal', '18'],
    ['SDG 0', 'goal', '0'],
    ['6.9', 'target', '6.9'],
    ['target 6.z', 'target', '6.z'],
    ['6.1.9', 'indicator', '6.1.9'],
    ['99.1.1', 'indicator', '99.1.1'],
  ])('says that %s does not exist', (query, kind, value) => {
    expect(index.search(query)).toMatchObject({
      form: { found: false, kind, value },
      matches: [],
      unmatchedWords: [value],
      words: [value],
    });
  });

  it('does not take an age or a year for a goal', () => {
    // 5 is a goal on its own and an age after "under". There is no goal 18, so 18 alone is no number of one.
    expect(index.search('under 5').form).toEqual({ kind: 'words' });
    expect(numbersOf(index.search('under 5'))[0]).toBe('3.2.1');
    expect(index.search('18').form).toEqual({ kind: 'words' });
    expect(index.search('2020').form).toEqual({ kind: 'words' });
  });

  it('reads a number beside other words as part of a question', () => {
    const result = index.search('goal 5 women in parliament');
    expect(result.form).toEqual({ kind: 'words' });
    expect(result.words).toEqual(['women', 'parliament']);
    expect(numbersOf(result)[0]).toBe('5.5.1');
  });

  it.each(['SI_POV_DAY1', 'si_pov_day1', '“SI_POV_DAY1”', 'SDG indicator SI_POV_DAY1?'])(
    'reads %s as a series',
    (query) => {
      expect(index.search(query)).toMatchObject({
        form: { found: true, kind: 'series', value: 'SI_POV_DAY1' },
        matches: [
          { indicator: '1.1.1', matchedOn: ['series'], matchedSeries: new Set(['SI_POV_DAY1']) },
        ],
        unmatchedWords: [],
        unpublished: [],
      });
    },
  );

  it('gives every indicator of a series', () => {
    expect(numbersOf(index.search('VC_DSR_MORT'))).toEqual(['1.5.1', '11.5.1', '13.1.1']);
  });

  it('sets a series without data apart, and still names its indicator', () => {
    const result = index.search('ER_MRN_MARIN');
    expect(result.form).toEqual({ found: true, kind: 'series', value: 'ER_MRN_MARIN' });
    expect(codesOf(result.unpublished)).toEqual(['ER_MRN_MARIN']);
    expect(result.matches).toMatchObject([{ indicator: '14.5.1', matchedSeries: new Set() }]);
  });

  it('finds a retired series that belongs to no indicator', () => {
    const result = index.search('GF_COM_PPP');
    expect(result.matches).toEqual([]);
    expect(result.unpublished).toMatchObject([{ code: 'GF_COM_PPP', state: 'retired' }]);
    expect(result.unmatchedWords).toEqual([]);
  });

  it.each(['XX_NOT_REAL', 'SI_POV_DAY2', 'women_in_parliament'])(
    'gives the unknown code %s back whole, without a match for its pieces',
    (code) => {
      expect(index.search(code)).toEqual({
        form: { kind: 'words' },
        matches: [],
        unmatchedWords: [code],
        unpublished: [],
        words: [code],
      });
    },
  );
});

describe('the words of a question', () => {
  it('leaves out words that say nothing about the subject', () => {
    expect(index.search('How many people in the world have malaria?').words).toEqual(['malaria']);
    expect(index.search('data on tuberculosis in all countries').words).toEqual(['tuberculosis']);
    expect(index.search('births in 2020').words).toEqual(['births']);
  });

  it('keeps words for people and data when nothing else is left', () => {
    expect(index.search('data').words).toEqual(['data']);
    expect(index.search('data').matches).not.toEqual([]);
    expect(index.search('which countries?').words).toEqual(['countries']);
  });

  it.each([
    ['the number of teachers and their share', ['teachers']],
    ['percentage of people in poverty', ['poverty']],
    ['total CO2 emissions', ['CO2', 'emissions']],
    ['current level of corruption', ['corruption']],
  ])('leaves out the form of a figure in "%s"', (query, words) => {
    expect(index.search(query).words).toEqual(words);
  });

  it('searches for "rate" only where a title has it beside the whole subject', () => {
    expect(index.search('suicide rate').words).toEqual(['suicide', 'rate']);
    expect(numbersOf(index.search('suicide rate'))[0]).toBe('3.4.2');

    expect(index.search('obesity rate').words).toEqual(['obesity']);
    expect(numbersOf(index.search('obesity rate'))).toEqual(['2.2.2']);
    expect(index.search('rate').words).toEqual(['rate']);
  });

  it('does not find an unrelated indicator that shares only the word for the measure', () => {
    const doctors = index.search('doctors per capita');
    expect(numbersOf(doctors)).toEqual(['3.c.1']);
    // Said, because the figures found are not per person for every subject.
    expect(doctors.words).toEqual(['doctors', 'capita']);
    expect(doctors.unmatchedWords).toEqual(['capita']);
    expect(doctors.matches[0]?.matchedWords).toEqual(['doctors']);
    expect(index.respell('doctors per capita')).toBeUndefined();

    expect(numbersOf(index.search('poverty rate'))).not.toContain('3.2.2');
    // 16.10.1 is on "verified cases of killing".
    expect(numbersOf(index.search('malaria cases'))[0]).toBe('3.3.3');
  });

  it('takes "population" for a subject only where a title has it beside the others', () => {
    const online = index.search('percentage of population using the internet');
    expect(numbersOf(online)[0]).toBe('17.8.1');
    expect(online.unmatchedWords).toEqual(['population']);

    const growth = index.search('population growth');
    expect(numbersOf(growth)[0]).toBe('11.3.1');
    expect(growth.unmatchedWords).toEqual([]);
  });

  it('counts a word once, in whatever form it is repeated', () => {
    expect(index.search('Teacher teachers TEACHER’S teacher').words).toEqual(['Teacher']);
  });

  it.each(['', '   ', 'how many of the', '?!', '🙂', '%'])('finds nothing in "%s"', (query) => {
    expect(index.search(query)).toEqual({
      form: { kind: 'words' },
      matches: [],
      unmatchedWords: [],
      unpublished: [],
      words: [],
    });
  });

  it('names the words no title has, as typed, and searches for the others', () => {
    const result = index.search('Xyzzy malaria in Kenya’s Smörgåsbord');
    expect(result.unmatchedWords).toEqual(['Xyzzy', 'Kenya’s', 'Smörgåsbord']);
    expect(numbersOf(result)[0]).toBe('3.3.3');
    expect(matchOf('Xyzzy malaria', '3.3.3').matchedWords).toEqual(['malaria']);
  });

  it.each(['__proto__', 'constructor', 'toString', 'hasOwnProperty'])(
    'takes %s for a word that no title has',
    (query) => {
      const { matches, unmatchedWords } = index.search(query);
      expect(matches).toEqual([]);
      expect(unmatchedWords).toHaveLength(1);
    },
  );
});

describe('one word, however it is typed', () => {
  it.each([
    ['curly apostrophe', 'women’s land rights', "women's land rights"],
    ['no apostrophe', 'womens land rights', "women's land rights"],
    ['capitals', 'WOMEN’S LAND RIGHTS', "women's land rights"],
    ['quotation marks', '“domestic violence”', 'domestic violence'],
    ['single quotation marks', '‘domestic violence’', 'domestic violence'],
    ['en dash', 'under\u{2013}5 mortality', 'under-5 mortality'],
    ['em dash', 'poverty\u{2014}children', 'poverty children'],
    ['hyphens in an idiom', 'out-of-work', 'out of work'],
    ['space for a hyphen', 'under 5 mortality', 'under-5 mortality'],
    ['non-breaking space', 'child\u{A0}labour', 'child labour'],
    ['subscript', 'CO₂ emissions', 'CO2 emissions'],
    ['accent as one character', '\u{E9}nergie', 'energie'],
    ['accent as a mark of its own', 'e\u{301}nergie', 'energie'],
    ['ampersand', 'water & sanitation', 'water and sanitation'],
    ['plural', 'slum', 'slums'],
    ['irregular plural', 'woman in parliaments', 'women in parliament'],
    ['American spelling', 'child labor', 'child labour'],
    ['spelling with z', 'urbanization', 'urbanisation'],
  ])('makes no difference to the result: %s', (_, typed, plain) => {
    const found = numbersOf(index.search(typed));
    expect(found).toEqual(numbersOf(index.search(plain)));
    expect(found).not.toEqual([]);
  });

  it('reads a French word for energy as the English one', () => {
    expect(numbersOf(index.search('énergie'))).toEqual(numbersOf(index.search('energy')));
  });

  it('finds other forms of a word', () => {
    // The title says "vaccines".
    expect(numbersOf(index.search('vaccination'))[0]).toBe('3.b.1');
    expect(numbersOf(index.search('registering births')).slice(0, 2)).toContain('16.9.1');
  });

  it.each([
    ['AIDS', '3.3.1', '17.2.1'],
    ['aid', '17.2.1', '3.3.1'],
    ['wasted', '2.2.2', '12.3.1'],
    ['waste', '12.3.1', '2.2.2'],
  ])('keeps apart words that only look alike: %s', (query, right, wrong) => {
    const found = numbersOf(index.search(query));
    expect(found.slice(0, 2)).toContain(right);
    expect(found).not.toContain(wrong);
  });
});

describe('everyday words for what the source calls something else', () => {
  it('says that a match rests on another wording', () => {
    // 5.2.2 is on persons other than a partner.
    expect(numbersOf(index.search('domestic violence')).slice(0, 2)).toEqual(['5.2.1', '5.2.2']);
    expect(numbersOf(index.search('child mortality'))[0]).toBe('3.2.1');
    expect(numbersOf(index.search('poverty headcount ratio'))[0]).toBe('1.1.1');
    expect(numbersOf(index.search('GDP per capita'))[0]).toBe('8.1.1');
    expect(matchOf('domestic violence', '5.2.1').matchedOn).toContain('synonym');
    expect(matchOf('malaria', '3.3.3').matchedOn).not.toContain('synonym');
  });

  it.each([
    // 5.1.1 has a series on laws, "Area 2: violence against women".
    ['violence against women', '5.2.1'],
    // 8.2.1 is per employed person.
    ['GDP per person', '8.1.1'],
    // One series of 2.4.1 is on farm land with a desirable level of food security.
    ['food security', '2.1.2'],
    // 17.19.2 counts countries with birth registration data.
    ['birth registration', '16.9.1'],
    ['partner violence', '5.2.1'],
    ['early childhood education', '4.2.2'],
    ['out of pocket health spending', '3.8.2'],
  ])('puts what the source calls "%s" before a title with those words: %s', (query, right) => {
    expect(numbersOf(index.search(query))[0]).toBe(right);
  });

  it('does not count a word of an idiom as the word itself', () => {
    // One series is about "work injury". Someone out of work asks about unemployment.
    const result = index.search('out of work');
    expect(numbersOf(result)[0]).toBe('8.5.2');
    expect(numbersOf(result)).toContain('1.3.1');
  });

  it('meets a phrase with filler words between its words, and not in another order', () => {
    expect(matchOf('the child who is a bride', '5.3.1').matchedOn).toContain('synonym');
    expect(numbersOf(index.search('the child who is a bride'))).toEqual(
      numbersOf(index.search('child bride')),
    );
    expect(numbersOf(index.search('work out of'))[0]).not.toBe('8.5.2');
  });

  it.each([
    ['mortality', /\bmortality\b/i],
    ['deaths', /\bdeaths?\b/i],
    ['trade', /\btrad(?:e|ed|ing)\b/i],
  ])(
    'puts every indicator with "%s" in its titles before those with another word for it',
    (word, own) => {
      const published = [...catalog.series.values()].filter(({ state }) => state === 'published');
      const hasWord = ({ indicator, title }: { indicator: string; title: string }): boolean =>
        own.test(title) ||
        published.some((one) => one.indicators.includes(indicator) && own.test(one.title ?? ''));
      const withWord = INDICATORS.filter(hasWord).map(({ indicator }) => indicator);
      const found = numbersOf(index.search(word));
      expect(withWord).not.toEqual([]);
      expect(found.length).toBeGreaterThan(withWord.length);
      expect(new Set(found.slice(0, withWord.length))).toEqual(new Set(withWord));
    },
  );
});

describe('an amount of dollars per day', () => {
  /** With a published title that has "per day", which the catalogue of these tests leaves out. */
  let full: SearchIndex;
  beforeAll(() => {
    const marine = makeSeries(
      'EN_MAR_COEUPO',
      'Indicator for Coastal Eutrophication Potential (ICEP) (kilograms of carbon from algae biomass per sq. km. of river basin area per day)',
      '14.1.1',
    );
    full = getSearchIndex(withSeries(catalog, [...catalog.series.values(), marine]));
  });

  // Its ways of writing are tested in daily-amount.test.ts. One for each way it reaches the index.
  it.each([
    '$2.15 a day',
    '$3.00 per day',
    '$2,15/day',
    'US $1.90 daily',
    'PPP$2.15 per person per day',
    '$2.15 a day (2017 PPP)',
    '2.15 dollars a day',
    '2.15 dollars per day',
    'dollar per day',
    'dollars each day',
    '$2.15\u{A0}a  day',
  ])('is the international poverty line: %s', (amount) => {
    for (const query of [
      amount,
      `less than ${amount}`,
      `people living on less than ${amount}`,
      `below ${amount} in rural areas`,
    ]) {
      const result = full.search(query);
      expect([query, numbersOf(result)[0]]).toEqual([query, '1.1.1']);
      expect(result.unmatchedWords).toEqual([]);
    }
  });

  it('is one word, as typed', () => {
    const { matches, words } = full.search('malaria $2.15 per person per day in Kenya');
    expect(words).toEqual(['malaria', '$2.15 per person per day', 'Kenya']);
    const line = matches.find(({ indicator }) => indicator === '1.1.1');
    expect(line).toMatchObject({ matchedWords: ['$2.15 per person per day'] });
    expect(line?.matchedOn).toContain('synonym');
    expect(line?.matchedSeries).toEqual(new Set(['SI_POV_DAY1', 'SI_POV_EMP1']));
    expect(numbersOf(full.search('$2.15 per day'))).toEqual(['1.1.1']);
    expect(numbersOf(full.search('$2.15 per hour of the day'))[0]).toBe('14.1.1');
  });

  it.each([
    'children living on less than $2.15 a day',
    'elderly on $2.15 a day',
    'disabled people under $2 a day',
    'employed people under $2.15 a day',
    'income below $2.15 a day',
    'people who earn less than $2.15 a day',
    'farm workers earning under $3 a day',
    'earn less than a dollar a day',
    'earning less than 2 dollars a day',
    'families spending less than $2.15 a day',
  ])('as a limit comes before whoever the query is about: %s', (query) => {
    expect(numbersOf(full.search(query))[0]).toBe('1.1.1');
  });

  it.each([
    ['pension of $2 a day', '1.3.1'],
    ['healthy diet $3.54 a day', '2.2.4'],
    ['hunger $2 a day', '2.1.1'],
    ['$10 a day child care', '4.2.2'],
  ])('without a limit leaves the first place to what it is the price of: %s', (query, right) => {
    const found = numbersOf(full.search(query));
    expect(found[0]).toBe(right);
    expect(found).toContain('1.1.1');
  });

  it.each([
    ['cost of a healthy diet less than $4 a day', '2.2.4'],
    ['healthy diet costing under $4 a day', '2.2.4'],
    ['remittance fees under $5 a day', '10.c.1'],
    ['electricity costs below $1 a day', '7.1.1'],
  ])('as a limit is still a price beside a word for one: %s', (query, right) => {
    const found = numbersOf(full.search(query));
    expect(found[0]).toBe(right);
    expect(found).toContain('1.1.1');
  });

  it.each([
    'wage of $15 a day',
    'wage of 15 dollars a day',
    'earnings $10 a day',
    'salary under $10 a day',
    'paid less than $5 a day',
    'minimum wage below $15 a day',
    'income from work $10 a day',
  ])('is pay beside a word for pay: %s', (query) => {
    expect(numbersOf(full.search(query))[0]).toBe('8.5.1');
  });

  it.each([
    'extreme poverty $2.15 a day',
    'poverty wages under $2.15 a day',
    'poor people earning less than $2.15 a day',
    'low paid workers on $2.15 a day',
    'working poor paid less than $2.15 a day',
  ])('is the line beside a word for poverty, whatever else is there: %s', (query) => {
    expect(numbersOf(full.search(query))[0]).toBe('1.1.1');
  });

  it('is kept as typed when another word is spelt anew', () => {
    expect(full.respell('povrty $2.15 a day')).toBe('poverty $2.15 a day');
    expect(full.respell('poverty $2.15 a day')).toBeUndefined();
  });
});

describe('the order of the matches', () => {
  it('puts a title of the indicator before the texts of its target and goal', () => {
    const { matches } = index.search('malaria');
    // Target 3.3 names malaria for all five of its indicators.
    expect(matches.map(({ indicator }) => indicator)).toEqual([
      '3.3.3',
      '3.3.1',
      '3.3.2',
      '3.3.4',
      '3.3.5',
    ]);
    expect(matches[0]?.matchedOn).toEqual(
      expect.arrayContaining(['indicator', 'series', 'target']),
    );
    expect(matches[1]?.matchedOn).toEqual(['target']);
  });

  it('puts the indicator whose title is the query first, for every published title', () => {
    const lost = [...catalog.series.values()].filter(
      ({ indicators, state, title }) =>
        state === 'published' &&
        title !== null &&
        indicators.length > 0 &&
        !indicators.includes(numbersOf(index.search(title))[0] ?? ''),
    );
    expect(codesOf(lost)).toEqual([]);
    // 15.4.2 is on "degraded mountain land", the shorter title.
    expect(
      numbersOf(index.search('Proportion of land that is degraded over total land area'))[0],
    ).toBe('15.3.1');
  });

  it.each([
    ['education', ['4.1.2', '4.3.1', '4.5.1']],
    ['water', ['6.1.1', '6.2.1', '6.3.2']],
    ['gender equality', ['5.1.1', '5.c.1']],
  ])('puts the indicators of the goal named for "%s" first, in their order', (subject, first) => {
    expect(numbersOf(index.search(subject)).slice(0, first.length)).toEqual(first);
  });

  it('starts a search for health with the health of people, not with the capacity of the system', () => {
    // Goal 3 says "healthy lives".
    expect(numbersOf(index.search('health')).slice(0, 3)).toEqual(['3.1.2', '3.8.1', '3.8.2']);
  });

  it('puts an indicator with more of the words first', () => {
    expect(numbersOf(index.search('women hazardous waste'))[0]).toBe('12.4.2');
    expect(numbersOf(index.search('literacy among women'))[0]).not.toBe('5.5.1');
  });

  it('counts the title of a series for more than the title of an indicator, and further titles too', () => {
    // Among the official titles only that of 12.6.1 and its target have "companies".
    const title = 'Number of companies publishing sustainability reports';
    const one = getSearchIndex(withSeries(catalog, [makeSeries('ZZ_A', title, '15.1.1')]));
    expect(numbersOf(one.search('companies'))).toEqual(['15.1.1', '12.6.1']);
    const both = getSearchIndex(
      withSeries(catalog, [makeSeries('ZZ_A', title, '2.1.1', '12.6.1')]),
    );
    expect(numbersOf(both.search('companies'))).toEqual(['12.6.1', '2.1.1']);
  });

  it('puts two of three words before the rarest of them alone', () => {
    const others = INDICATORS.slice(0, 40).map(({ indicator }, i) =>
      makeSeries(`ZZ_${i}`, 'Yak gnu', indicator),
    );
    const herd = withSeries(catalog, [makeSeries('ZZ_RARE', 'Zebra', '17.8.1'), ...others]);
    const found = numbersOf(getSearchIndex(herd).search('zebra yak gnu'));
    expect(found).toHaveLength(41);
    expect(found.at(-1)).toBe('17.8.1');
  });

  it('does not favour an indicator for the count of its series', () => {
    const many = Array.from({ length: 20 }, (_, i) =>
      makeSeries(`ZZ_MANY_${i}`, 'Zebra crossings', '9.1.2'),
    );
    const crossings = withSeries(catalog, [
      makeSeries('ZZ_ONE', 'Zebra crossings', '9.1.1'),
      ...many,
    ]);
    expect(numbersOf(getSearchIndex(crossings).search('zebra'))).toEqual(['9.1.1', '9.1.2']);
  });

  it('prefers the shorter of two titles that have the word', () => {
    const titles = withSeries(catalog, [
      makeSeries('ZZ_LONG', 'Zebra crossings in towns by width and by colour of paint', '2.1.1'),
      makeSeries('ZZ_SHORT', 'Zebra crossings', '9.1.1'),
    ]);
    expect(numbersOf(getSearchIndex(titles).search('zebra'))).toEqual(['9.1.1', '2.1.1']);
  });

  it('prefers a rare word to a common one', () => {
    // Dozens of titles have "women", some of them short. One has "poisoning".
    const found = numbersOf(index.search('women poisoning'));
    expect(found[0]).toBe('3.9.3');
    expect(found.length).toBeGreaterThan(30);
  });

  it('breaks a tie by the number of the indicator, read as numbers', () => {
    const tied = withSeries(catalog, [
      makeSeries('ZZ_A', 'Zebra', '10.1.1'),
      makeSeries('ZZ_B', 'Zebra', '9.5.1'),
      makeSeries('ZZ_C', 'Zebra', '2.1.1'),
    ]);
    expect(numbersOf(getSearchIndex(tied).search('zebra'))).toEqual(['2.1.1', '9.5.1', '10.1.1']);
  });

  it('names the published series that have the most of the words', () => {
    expect(matchOf('poverty', '1.1.1').matchedSeries).toEqual(
      new Set(['SI_POV_DAY1', 'SI_POV_EMP1']),
    );
    expect(matchOf('employed population in poverty', '1.1.1').matchedSeries).toEqual(
      new Set(['SI_POV_EMP1']),
    );
    expect(matchOf('malaria', '3.3.1').matchedSeries).toEqual(new Set());
  });

  it.each([
    // One of its series has the word, and neither its own title nor that of its target or goal.
    ['handwashing', '4.a.1', true],
    ['schools with handwashing', '4.a.1', true],
    ['school computers', '4.a.1', true],
    ['schools', '4.a.1', false],
    ['maternal mortality', '3.1.1', false],
    ['electricity', '7.1.1', false],
    ['poverty', '1.1.1', false],
    // Only the title of its target has the word.
    ['malaria', '3.3.1', false],
    ['4.a.1', '4.a.1', false],
  ])(
    'knows whether "%s" is about %s or only about some of its series',
    (query, indicator, only) => {
      expect(matchOf(query, indicator).seriesOnly).toBe(only);
    },
  );

  it('finds a series that the code list leaves out by the title in its report', () => {
    expect(matchOf('UNCLOS ratification', '14.c.1').matchedSeries).toEqual(
      new Set(['ER_UNCLOS_RATACC26']),
    );
  });
});

describe('series without data', () => {
  it('names those whose title holds every word of the question', () => {
    expect(codesOf(index.search('exclusive economic zones').unpublished).toSorted()).toEqual([
      'EN_SCP_EZECO',
      'ER_MRN_MARIN',
      'ER_MRN_MARINT',
    ]);
    expect(codesOf(index.search('exclusive economic zones in Kenya').unpublished)).toEqual([]);
    expect(codesOf(index.search('global food loss').unpublished)).toEqual(['AG_FLS_IDX']);
  });

  it('does not let them take part in the order or among the matched series', () => {
    const published = [...catalog.series.values()].filter(({ state }) => state === 'published');
    const without = getSearchIndex(withSeries(catalog, published));
    for (const query of [
      'protected marine area',
      'suicide',
      'exclusive economic zones',
      'food loss',
    ]) {
      expect(index.search(query).matches).toEqual(without.search(query).matches);
    }
    expect(matchOf('protected marine area', '14.5.1').matchedSeries).toEqual(
      new Set(['ER_MRN_MPA']),
    );
  });

  it('names none for a question without words', () => {
    expect(index.search('how many of the').unpublished).toEqual([]);
  });
});

describe('how much of a question is read', () => {
  it('keeps the separate path for several exact numbers', () => {
    const numbers = INDICATORS.slice(0, 41).map(({ indicator }) => indicator);
    expect(numbersOf(index.search(numbers.join(' ')))).toEqual(numbers);
  });
  it('reads 500 characters', () => {
    // 246 times "a " and the seven letters of "malaria" come to 499 characters.
    const filler = 'a '.repeat(246);
    expect(index.search(`${filler}malaria`).words).toEqual(['malaria']);
    // A cut must not turn a prefix into a different word or number.
    expect(index.search(`${filler}a malaria`).words).toEqual([]);
    expect(index.search(`${filler}a  6.1.10`).matches).toEqual([]);
    expect(index.search('water '.repeat(84)).words).toEqual(['water']);
    expect(index.search(`${'water '.repeat(82)} malaria onward`).words).toEqual([
      'water',
      'malaria',
    ]);
    expect(index.search(`${'water '.repeat(82)} malarial`).words).toEqual(['water']);
    expect(index.search('𝒳'.repeat(501)).words).toEqual(['𝒳'.repeat(500)]);
    expect(index.search(`${filler}a a a a malaria`).words).toEqual([]);
  });

  it('reads 40 different words', () => {
    const words = Array.from(
      { length: 45 },
      (_, i) => `zq${String.fromCodePoint(97 + (i % 26))}${i < 26 ? 'x' : 'y'}`,
    );
    const { unmatchedWords, words: read } = index.search(words.join(' '));
    expect(read).toEqual(words.slice(0, 40));
    expect(unmatchedWords).toEqual(words.slice(0, 40));
    expect(index.search(words.join(' ')).cut?.omitted).toEqual(words.slice(40));
  });

  it('ignores terms after the limit for whole-title matches and corrections', () => {
    const prefix = `water ${Array.from({ length: 39 }, (_, i) => `zzq${i}`).join(' ')}`;
    const overflow = `${prefix} stress level of freshwater withdrawal as a proportion of available freshwater resources`;
    expect(numbersOf(index.search(overflow))).toEqual(numbersOf(index.search(prefix)));
    expect(index.respell(`${prefix} malaira`)).toBeUndefined();
  });

  it.each([
    ['words', 'water sanitation health '],
    ['one endless word', 'y'],
    ['punctuation', '-'],
    ['a code without an end', 'a_'],
    ['numbers', '6.1.'],
  ])('does no more work for a longer one: %s', (_, piece) => {
    const work = (length: number): number => {
      const query = piece.repeat(Math.ceil(length / piece.length)).slice(0, length);
      return countWork(() => {
        index.search(query);
        index.nearest(query, 5);
      });
    };
    // Reads once so that nothing is built during the count.
    work(500);
    // Both inputs have the same one-character lookahead. At exactly 500 the final word is complete.
    expect(work(100_000)).toBe(work(501));
  });
});

describe('nearest', () => {
  const nearest = (input: string, limit = 5): readonly string[] =>
    codesOf(index.nearest(input, limit));

  it.each([
    ['malaira', '3.3.3'],
    ['tubercolosis', '3.3.2'],
    ['homocide', '16.1.1'],
    ['unemploymnet', '8.5.2'],
    ['litteracy', '4.6.1'],
  ])('takes %s for the word it is closest to', (typed, right) => {
    expect(index.search(typed).matches).toEqual([]);
    expect(nearest(typed)).toContain(right);
  });

  it.each([
    ['SI_POV_DAY2', 'SI_POV_DAY1'],
    ['si_pov_day', 'SI_POV_DAY1'],
    ['SH_DYN_MROT', 'SH_DYN_MORT'],
    ['EG_ACS_ELECT', 'EG_ACS_ELEC'],
  ])('gives the code closest to %s first', (typed, right) => {
    expect(nearest(typed)[0]).toBe(right);
  });

  it('gives a series with its title, one without data included', () => {
    expect(index.nearest('ER_MRN_MARINE', 1)).toEqual([
      {
        code: 'ER_MRN_MARIN',
        title: 'Coverage of protected areas in relation to marine areas (Exclusive Economic Zones)',
      },
    ]);
  });

  it('gives the indicators of the target first, then others of the goal, for a number that does not exist', () => {
    expect(nearest('6.3.9')).toEqual(['6.3.1', '6.3.2', '6.1.1', '6.2.1', '6.4.1']);
    expect(nearest('Indicator 3.b.7', 3)).toEqual(['3.b.1', '3.b.2', '3.b.3']);
    expect(nearest('6.9', 2)).toEqual(['6.1.1', '6.2.1']);
    expect(nearest('99.1.1')).toEqual([]);
  });

  it('gives indicators for words, each measure once', () => {
    // One measure under three numbers.
    const same = ['1.5.1', '11.5.1', '13.1.1'];
    const found = nearest('deaths attributed to disasters', 20);
    expect(found.filter((indicator) => same.includes(indicator))).toHaveLength(1);
  });

  it('gives no more than asked for, and nothing when nothing is close', () => {
    expect(nearest('poverty', 2)).toHaveLength(2);
    for (const input of ['xyzzyplugh', 'XX_YY_ZZZZZZZZZ', '', '   '])
      expect(nearest(input)).toEqual([]);
  });
});

describe('similarTo', () => {
  const similar = (series: string, candidates: readonly string[], limit = 5): readonly string[] =>
    codesOf(index.similarTo(series, new Set(candidates), limit));

  it('orders the candidates by what their titles have in common', () => {
    expect(similar('SI_POV_DAY1', ['SH_STA_MALR', 'SI_POV_NAHC', 'SI_POV_EMP1'])[0]).toBe(
      'SI_POV_EMP1',
    );
    expect(similar('SI_POV_DAY1', ['SH_STA_MALR', 'SI_POV_NAHC', 'SI_POV_EMP1'])).toEqual([
      'SI_POV_EMP1',
      'SI_POV_NAHC',
    ]);
  });

  it('puts the closest one first, not the one the source lists first', () => {
    const listed = [
      makeSeries('ZZ_FAR', 'Zebra farms by width', '9.1.1'),
      makeSeries('ZZ_NEAR', 'Zebra crossings by width', '9.1.1'),
      makeSeries('ZZ_OWN', 'Zebra crossings by width and colour', '9.1.1'),
    ];
    const other = getSearchIndex(withSeries(catalog, listed));
    expect(codesOf(other.similarTo('ZZ_OWN', new Set(['ZZ_FAR', 'ZZ_NEAR']), 5))).toEqual([
      'ZZ_NEAR',
      'ZZ_FAR',
    ]);
  });

  it('never gives the series itself', () => {
    expect(similar('SI_POV_NAHC', ['SI_POV_NAHC', 'SI_POV_DAY1'])).toEqual(['SI_POV_DAY1']);
    expect(similar('si_pov_nahc', ['SI_POV_NAHC'])).toEqual([]);
  });

  it('gives only candidates, and no more than asked for', () => {
    expect(similar('SI_POV_DAY1', [])).toEqual([]);
    expect(similar('SI_POV_DAY1', ['SI_POV_NAHC', 'SI_POV_EMP1'], 1)).toEqual(['SI_POV_EMP1']);
  });

  it('finds relatives for a series without data', () => {
    expect(similar('ER_MRN_MARIN', ['ER_MRN_MPA', 'SH_STA_MORT'])).toEqual(['ER_MRN_MPA']);
  });

  it('gives nothing for an unknown series, or one without a title', () => {
    expect(similar('XX_NOT_REAL', ['SI_POV_NAHC'])).toEqual([]);
    const untitled: SeriesInfo = { code: 'ZZ_X', indicators: [], state: 'published', title: null };
    const other = getSearchIndex(withSeries(catalog, [...catalog.series.values(), untitled]));
    expect(other.similarTo('ZZ_X', new Set(['SI_POV_NAHC']), 5)).toEqual([]);
    expect(codesOf(other.similarTo('SI_POV_DAY1', new Set(['ZZ_X', 'SI_POV_NAHC']), 5))).toEqual([
      'SI_POV_NAHC',
    ]);
  });
});

describe('getSearchIndex', () => {
  it('builds one index per catalogue', () => {
    expect(getSearchIndex(catalog)).toBe(index);
    const next: Catalog = { ...catalog };
    expect(getSearchIndex(next)).not.toBe(index);
    expect(getSearchIndex(next)).toBe(getSearchIndex(next));
  });
});
