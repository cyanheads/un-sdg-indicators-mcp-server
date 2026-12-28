/**
 * @fileoverview Tests for `sdg_get_area_profile`: the figures of a place as its published rows have
 * them, on both surfaces, and an account of every measure that has none. The network is faked at `fetch`.
 * @module tests/mcp-server/tools/definitions/get-area-profile.tool.test
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { getAreaProfileTool } from '@/mcp-server/tools/definitions/get-area-profile.tool.js';
import type { Reply } from '../../../helpers/fake-host.js';
import { readLines } from '../../../helpers/fake-sources.js';
import { listMoreSeries, listRangesAndScores } from '../../../helpers/listed-series.js';
import { manyCities } from '../../../helpers/named-categories.js';
import { figureCells, missingFrom, readMarkdown, tablesOf } from '../../../helpers/surfaces.js';
import {
  answerOf,
  type CallOptions,
  linesOf,
  refusalOf,
  renewTools,
  shareTools,
  useFakeTime,
  writeFigure,
} from '../../../helpers/tool-services.js';

const SECOND = 1_000;

/** Long enough for a request to fail and for both of its retries to fail too. */
const RETRIES = { ms: 4 * SECOND };

const DOWN: Reply = { body: 'Service Unavailable', status: 503 };

const PUBLISHED = [
  ...readLines('tools/figures.csv'),
  ...linesOf('kenya.csv', 'SG_DMK_JDC', 'SI_POV_NAHC', 'SP_TRN_PUBL'),
  ...linesOf('mexico.csv', 'SH_IHR_CAPS'),
  ...linesOf('world.csv', 'VC_DTH_TOTPT'),
];

useFakeTime();

type Input = Parameters<typeof answerOf<typeof getAreaProfileTool>>[1];
type Profile = Awaited<ReturnType<typeof answerOf<typeof getAreaProfileTool>>>;

/** Every answer has to hold the same on both surfaces, so each is checked as it comes in. */
async function profile(input: Input, options?: CallOptions): Promise<Profile> {
  const answer = await answerOf(getAreaProfileTool, input, options);
  expect(missingFrom(answer.text, answer.data)).toEqual([]);
  return answer;
}

const refuse = (input: Input, options?: CallOptions) =>
  refusalOf(getAreaProfileTool, input, options);

const seriesOf = ({ data }: Profile) => data.indicators.flatMap(({ series }) => series);

/** The one series of an answer. */
function onlySeries(answer: Profile) {
  const [series, ...others] = seriesOf(answer);
  if (!series || others.length > 0) throw new Error('The answer does not have one series.');
  return series;
}

const codesOf = (answer: Profile) => seriesOf(answer).map(({ code }) => code);
const blanksOf = ({ data }: Profile) => data.without_data.map(({ code }) => code);

describe('a measure with an overall figure', () => {
  shareTools(PUBLISHED);

  it.each([20, 300])('selects a code at the end of %i entries just once', async (length) => {
    const indicators = [...Array<string>(length - 1).fill(' '), 'SP_ACS_BSRVH2O'];
    expect(codesOf(await profile({ area: 'Kenya', indicators }))).toEqual(['SP_ACS_BSRVH2O']);
  });

  it('rejects 301 indicator entries before reading', async () => {
    const indicators = Array<string>(301).fill('1.1.1');
    expect((await refuse({ area: 'Kenya', indicators })).code).toBe(JsonRpcErrorCode.InvalidParams);
  });

  it('has its latest figure, the baseline, the change, the source and the dates', async () => {
    const answer = await profile({ area: 'Kenya', indicators: ['SP_ACS_BSRVH2O'] });
    expect(answer.data.area).toEqual({
      iso2: 'KE',
      iso3: 'KEN',
      kind: 'country',
      m49: '404',
      name: 'Kenya',
    });
    // Rows of 2015 and 2024 without a breakdown: 58.15642548 and 65.59659576.
    expect(onlySeries(answer)).toEqual({
      available_breakdowns: [],
      baseline: { nature: 'estimated', value: 58.15642548, year: 2015 },
      breakdown_used: {},
      change: {
        absolute: 7.44017028,
        first_year: 2015,
        last_year: 2024,
        percent: 12.79,
        unit: 'percentage points',
      },
      code: 'SP_ACS_BSRVH2O',
      comparability: [],
      latest: { nature: 'estimated', value: 65.59659576, year: 2024 },
      no_total_for: [],
      notes: [],
      rows: [],
      source:
        'WHO/UNICEF Joint Monitoring Programme for Water Supply, Sanitation and Hygiene (2025)',
      status: 'ok',
      title: 'Proportion of population using basic drinking water services',
      unit: 'Percent',
      updated: '2025-09-16',
      years_available: { first_year: 2000, last_year: 2024 },
    });
    expect(answer.data.citation).toBe(
      'UNdata (https://data.un.org), Global SDG Indicators Database, United Nations Statistics Division. Series: Proportion of population using basic drinking water services (SP_ACS_BSRVH2O). Sources: WHO/UNICEF Joint Monitoring Programme for Water Supply, Sanitation and Hygiene (2025).',
    );
    expect(tablesOf(answer.text)).toEqual([
      [
        { Figure: 'latest', Nature: 'estimated', Value: '65.59659576', Year: '2024' },
        { Figure: 'baseline', Nature: 'estimated', Value: '58.15642548', Year: '2015' },
      ],
    ]);
    expect(answer.text).toContain('Change: +7.44017028 percentage points (+12.79%)');
  });

  it('names the only category there is, with the bounds of the estimate', async () => {
    const answer = await profile({ area: 'Kenya', indicators: ['SH_DYN_MORT'] });
    const series = onlySeries(answer);
    expect(series).toMatchObject({
      breakdown_used: { age: 'under 5 years old' },
      latest: { lower: 31.6641, upper: 47.6435, value: 38.84781015, year: 2024 },
      status: 'ok',
      unit: 'Per 1,000 live births',
    });
    expect(answer.text).toContain('figure for: age: under 5 years old');
    expect(tablesOf(answer.text)[0]?.[0]).toEqual({
      Figure: 'latest',
      ...(series.latest && figureCells(series.latest)),
    });
  });

  it('spells out a multiplier and gives the base period and the value in the base unit', async () => {
    const answer = await profile({ area: 'Kenya', indicators: ['DC_TOF_WASHL'] });
    expect(onlySeries(answer)).toMatchObject({
      base_period: '2024',
      baseline: { value: 169.116939, value_scaled: 169_116_939, year: 2015 },
      change: { absolute: -17.32651, percent: -10.25, unit: 'million constant USD' },
      latest: { value: 151.790429, value_scaled: 151_790_429, year: 2024 },
      unit: 'million constant USD',
    });
    expect(answer.text).toContain('base period: 2024');
  });

  it('gives a published bound as text, and no change from it', async () => {
    // The rows from 2023 on say "A figure was not provided", those before "Obs_Value = <100;".
    const answer = await profile({ area: 'Nauru', indicators: ['AG_PRD_FIESMSN'] });
    const series = onlySeries(answer);
    expect(series.latest).toEqual({
      nature: 'estimated',
      period_covered: '2021-2023',
      status: 'Estimated value',
      value: null,
      value_text: '<100',
      year: 2022,
    });
    expect(series.baseline).toMatchObject({ value: null, value_text: '<100', year: 2020 });
    expect(series).not.toHaveProperty('change');
    expect(series.years_available).toEqual({ first_year: 2020, last_year: 2022 });
    expect(series.unit).toBe('thousands');
    expect(answer.text).toContain(
      'Change: none, because the two are not plain numbers in one unit and base period.',
    );
    expect(tablesOf(answer.text)[0]?.[0]).toMatchObject({
      'Published bound or range': '<100',
      Year: '2022',
    });
  });

  it('never takes a year without a figure for the latest', async () => {
    const answer = await profile({ area: 'Kenya', indicators: ['SN_ITK_DEFC'] });
    expect(onlySeries(answer)).toMatchObject({
      baseline: { period_covered: '2014-2016', value: 21.2, year: 2015 },
      latest: { period_covered: '2023-2025', value: 34.9, year: 2024 },
      years_available: { first_year: 2001, last_year: 2024 },
    });
  });

  it('shows the date a count was taken on', async () => {
    const answer = await profile({ area: 'Kenya', indicators: ['SM_POP_REFG_OR'] });
    expect(onlySeries(answer)).toMatchObject({
      baseline: { period_covered: '31 December 2015', value: 16.59803, year: 2015 },
      latest: { period_covered: '30 June 2026', value: 22.25937, year: 2026 },
    });
  });

  it('marks the figure of a region as an aggregate', async () => {
    const answer = await profile({ area: 'World', indicators: ['SP_ACS_BSRVH2O'] });
    expect(answer.data.area).toEqual({ kind: 'region', m49: '1', name: 'World' });
    expect(onlySeries(answer).latest).toEqual({
      nature: 'not applicable (aggregate)',
      value: 91.4683609,
      year: 2024,
    });
  });

  it('says so when other categories reach further than the overall figure', async () => {
    // The overall capacity is published for 2024 only, its components from 2010 on.
    const answer = await profile({ area: 'Mexico', indicators: ['SH_IHR_CAPS'] });
    const series = onlySeries(answer);
    expect(series).toMatchObject({
      latest: { value: 79, year: 2024 },
      other_breakdowns_reach: { first_year: 2010, last_year: 2024 },
      status: 'ok',
      years_available: { first_year: 2024, last_year: 2024 },
    });
    expect(series).not.toHaveProperty('baseline');
    expect(answer.text).toContain('years with a value: 2024 · other categories: 2010 to 2024');
  });
});

describe('the baseline', () => {
  shareTools(PUBLISHED);

  const RESEARCHERS = { area: 'Kenya', indicators: ['GB_POP_SCIERD'] };

  it('is the first figure in or after its year, with the breaks since then', async () => {
    // Years with a figure: 2007, 2010, 2022, 2023, 2024. A break is stated in 2010, 2022 and 2024.
    const answer = await profile(RESEARCHERS);
    const series = onlySeries(answer);
    expect(series).toMatchObject({
      baseline: { value: 168.60477, year: 2022 },
      change: { absolute: 215.41946, first_year: 2022, last_year: 2024, percent: 127.77 },
      latest: { value: 384.02423, year: 2024 },
    });
    const breaks = series.comparability.filter(({ kind }) => kind === 'series_break');
    expect(breaks).toHaveLength(1);
    expect(breaks[0]?.detail).toMatch(/^2024: .*Break in series with previous year/);
  });

  it('lets in the earlier breaks when it is moved back', async () => {
    const answer = await profile({ ...RESEARCHERS, baseline_year: 2000 });
    const series = onlySeries(answer);
    expect(series.baseline?.year).toBe(2007);
    const breaks = series.comparability.filter(({ kind }) => kind === 'series_break');
    expect(breaks.map(({ detail }) => detail.slice(0, 4))).toEqual(['2010', '2022', '2024']);
    expect(answer.data.baseline_year).toBe(2000);
  });

  it.each([2024, 2025, 9999])(
    'is absent for %i, when none comes before the latest',
    async (year) => {
      const answer = await profile({ ...RESEARCHERS, baseline_year: year });
      const series = onlySeries(answer);
      expect(series.latest).toMatchObject({ value: 384.02423, year: 2024 });
      expect(series).not.toHaveProperty('baseline');
      expect(series).not.toHaveProperty('change');
      expect(series.comparability).toEqual([]);
      expect(answer.text).toContain(
        `Change: none, there is no figure from ${year} on before the latest.`,
      );
    },
  );
});

describe('a measure that has categories only', () => {
  shareTools(PUBLISHED);

  it('gives a row to each, newest first, and never a figure for the whole place', async () => {
    const answer = await profile({ area: 'Kenya', indicators: ['SL_TLF_UEM'] });
    const series = onlySeries(answer);
    expect(series).toMatchObject({
      no_total_for: ['age'],
      rows_total: 3,
      source: 'HS - Continuous household survey',
      status: 'no_total',
    });
    expect(series).not.toHaveProperty('latest');
    expect(series).not.toHaveProperty('change');
    const facts = series.rows.map(({ baseline, breakdown, change, latest }) => [
      breakdown.age,
      baseline?.year,
      baseline?.value,
      latest.year,
      latest.value,
      change?.absolute,
    ]);
    expect(facts).toEqual([
      ['15 to 24 years old', 2016, 7.36, 2022, 16.7, 9.34],
      ['15 years old and over', 2016, 2.76, 2022, 5.44, 2.68],
      ['25 years old and over', 2016, 1.56, 2022, 3.55, 1.99],
    ]);
    // The survey behind the figures changed, and that is said beside each change.
    for (const row of series.rows) {
      expect(row.comparability).toEqual([
        'source: 2016: HIES - Household Budget Survey\n2022: HS - Continuous household survey',
      ]);
      expect(row).not.toHaveProperty('source');
    }
    expect(answer.text).toContain('No overall figure, only figures by age: 3 of 3 listed.');
  });

  it('puts the figures of each row in the table', async () => {
    const answer = await profile({ area: 'Kenya', indicators: ['SL_TLF_UEM'] });
    expect(tablesOf(answer.text)).toEqual([
      onlySeries(answer).rows.flatMap(({ baseline, breakdown, latest }) => [
        { Category: `age: ${breakdown.age}`, Figure: 'latest', ...figureCells(latest) },
        ...(baseline
          ? [{ Category: `age: ${breakdown.age}`, Figure: 'baseline', ...figureCells(baseline) }]
          : []),
      ]),
    ]);
  });

  it('shows as many rows as were asked for and counts the rest', async () => {
    const answer = await profile({
      area: 'Kenya',
      indicators: ['SL_TLF_UEM'],
      rows_per_series: 1,
    });
    const series = onlySeries(answer);
    expect(series.rows.map(({ breakdown }) => breakdown.age)).toEqual(['15 to 24 years old']);
    expect(series.rows_total).toBe(3);
    expect(answer.text).toContain('1 of 3 listed, newest first. Raise rows_per_series for more.');
  });

  it('gives each row its own source where they differ', async () => {
    // Primary school was tested by LLECE last in 2019, lower secondary by PISA last in 2022.
    const answer = await profile({ area: 'Mexico', indicators: ['4.1.1'] });
    const series = onlySeries(answer);
    expect(series).not.toHaveProperty('source');
    expect(series.no_total_for).toEqual(['education', 'category']);
    const facts = series.rows.map(({ baseline, breakdown, latest, source }) => [
      breakdown.category,
      latest.year,
      latest.value,
      baseline?.year,
      baseline?.value,
      /\((\w+)\)/.exec(source ?? '')?.[1],
    ]);
    expect(facts).toEqual([
      ['Skill: Mathematics', 2022, 34.18, 2015, 43.35862, 'PISA'],
      ['Skill: Reading', 2022, 53.02, 2015, 58.25517, 'PISA'],
      ['Skill: Mathematics', 2019, 38, undefined, undefined, 'LLECE'],
      ['Skill: Reading', 2019, 41.7, undefined, undefined, 'LLECE'],
    ]);
    expect(answer.data.citation).toContain('(LLECE)');
    expect(answer.data.citation).toContain('(PISA)');
  });

  it('never takes a single city for the country', async () => {
    const answer = await profile({ area: 'Nauru', topic: 'public transport' });
    const series = onlySeries(answer);
    expect(series).toMatchObject({
      breakdown_used: {},
      no_total_for: ['place'],
      rows: [
        {
          baseline: { value: 75.8, year: 2020 },
          breakdown: { place: 'Yaren' },
          latest: { value: 78.1, year: 2025 },
        },
      ],
      rows_total: 1,
      status: 'no_total',
    });
    expect(series).not.toHaveProperty('latest');
    expect(answer.text).toContain('No overall figure, only figures by place: 1 of 1 listed.');
  });
});

describe('a profile with more categories than one call can show', () => {
  const indicators = ['SP_TRN_PUBL', 'SH_DYN_MORT'];
  const area = 'Colombia';
  shareTools([
    ...manyCities(201),
    ...Array.from({ length: 201 }, (_, i) =>
      writeFigure({
        area: '170',
        dims: { CUST_BREAKDOWN: `C${i + 1}`, ...(i ? { SEX: 'F' } : { AGE: 'Y0T4' }) },
        place: `City ${i}`,
        series: 'SH_DYN_MORT',
      }),
    ),
    ...manyCities(200).map((line) => line.replace(',170,', ',404,')),
  ]);

  it('still offers a larger preview when the whole list fits at the cap', async () => {
    const short = await profile({ area: 'Kenya', indicators: ['SP_TRN_PUBL'] });
    expect(onlySeries(short).rows_total).toBe(200);
    expect(short.text).toContain('Raise rows_per_series for more');
    const full = await profile({
      area: 'Kenya',
      indicators: ['SP_TRN_PUBL'],
      rows_per_series: 200,
    });
    expect(full.text).toContain('200 of 200 listed.');
    expect(full.text).not.toContain('Raise rows_per_series');
    expect(full.notice).toBe('');
  });

  it.each([1, 200, 201])(
    'gives one new query for both lists at rows_per_series %i',
    async (size) => {
      const answer = await profile({ area, indicators, rows_per_series: size });
      expect(seriesOf(answer).map(({ status, rows_total }) => [status, rows_total])).toEqual([
        ['no_headline_row', 201],
        ['no_total', 201],
      ]);
      expect(answer.text).not.toContain('Raise rows_per_series');
      expect(answer.notice.match(/sdg_query_data/g)).toHaveLength(1);
      for (const part of [
        ...indicators,
        '170',
        'breakdown',
        'latest_only',
        'offset 0',
        'next_offset',
      ]) {
        expect(answer.notice).toContain(part);
      }
      if (size === 201) expect(answer.notice).toContain('200 was applied');
    },
  );

  it('names only the lists on the page', async () => {
    const second = await profile({ area, indicators, limit: 1, offset: 1 });
    expect(second.notice).toContain('SP_TRN_PUBL');
    expect(second.notice).not.toContain('SH_DYN_MORT');
    const end = await profile({ area, indicators, offset: 2 });
    expect(end.notice).not.toContain('sdg_query_data');
  });
});

describe('a measure whose categories never meet in one figure', () => {
  shareTools(PUBLISHED);

  it('lists the combinations that have figures, newest first', async () => {
    // Judges in Kenya are counted by sex and by age, and no row is at the total of both.
    const answer = await profile({ area: 'Kenya', indicators: ['SG_DMK_JDC'] });
    const series = onlySeries(answer);
    expect(series).toMatchObject({ rows: [], rows_total: 6, status: 'no_headline_row' });
    expect(series).not.toHaveProperty('latest');
    const [first, second, ...others] = series.available_breakdowns;
    expect([first, second].map((one) => [one?.breakdown.sex, one?.last_year])).toEqual([
      ['Female', 2024],
      ['Male', 2024],
    ]);
    expect(others.map(({ last_year }) => last_year)).toEqual([2019, 2019, 2019, 2019]);
    expect(answer.text).toContain('6 of 6 listed');
  });

  it('cuts that list to rows_per_series and says how long it is', async () => {
    const answer = await profile({ area: 'World', indicators: ['VC_DTH_TOTPT'] });
    const series = onlySeries(answer);
    expect(series).toMatchObject({ no_total_for: [], rows_total: 19, status: 'no_headline_row' });
    expect(series.available_breakdowns).toHaveLength(6);
    expect(answer.text).toContain('6 of 19 listed, newest first. Raise rows_per_series for more');
  });
});

describe('a measure without a figure for the place', () => {
  shareTools(PUBLISHED);

  it('is named with similar ones that have figures, and never passed over', async () => {
    const answer = await profile({ area: 'Kenya', topic: 'clean water' });
    expect(codesOf(answer)).toEqual(['SP_ACS_BSRVH2O']);
    expect(answer.data.without_data).toEqual([
      {
        code: 'SH_H2O_SAFE',
        indicator: '6.1.1',
        similar_with_data: [
          {
            code: 'SP_ACS_BSRVH2O',
            indicator: '1.4.1',
            title: 'Proportion of population using basic drinking water services',
          },
          {
            code: 'SP_ACS_BSRVSAN',
            indicator: '1.4.1',
            title: 'Proportion of population using basic sanitation services',
          },
        ],
        state: 'published',
        title: 'Proportion of population using safely managed drinking water services',
      },
    ]);
    expect(answer.notice).toBe(
      'The closest match has no figure for Kenya: 6.1.1 Proportion of population using safely managed drinking water services. See without_data. Its similar_with_data names series with similar wording that do have figures here; they measure something else. Of 1.4.1, only the series with the topic in their own titles are here. Send the number in indicators for all of its series.',
    );
    expect(answer.text).toContain('Not zero, only unpublished.');
    expect(readMarkdown(answer.text)).toContain(
      `- **SH_H2O_SAFE** Proportion of population using safely managed drinking water services · indicator 6.1.1 · state published
    - Similar wording, with figures here:
        - **SP_ACS_BSRVH2O** Proportion of population using basic drinking water services · indicator 1.4.1
        - **SP_ACS_BSRVSAN** Proportion of population using basic sanitation services · indicator 1.4.1`,
    );
  });

  it('has the words of the source on why', async () => {
    const answer = await profile({ area: 'Kenya', indicators: ['EN_WWT_TREAT_SF'] });
    expect(answer.data).toMatchObject({
      indicators: [],
      total: 0,
      without_data: [
        {
          code: 'EN_WWT_TREAT_SF',
          source_note: 'Value not available or reported.',
          state: 'published',
        },
      ],
      without_data_total: 1,
    });
    expect(answer.notice).toContain('None of the matching series has a figure for Kenya.');
    expect(answer.text).toContain('The source says: Value not available or reported.');
  });

  it('is listed without similar ones when a whole goal was asked for', async () => {
    const answer = await profile({ area: 'Kenya', goal: 6 });
    expect(codesOf(answer)).toEqual(['DC_TOF_WASHL']);
    expect(blanksOf(answer)).toEqual(['SH_H2O_SAFE', 'EN_WWT_TREAT_SF']);
    expect(answer.data.without_data.flatMap((one) => one.similar_with_data)).toEqual([]);
  });

  it.each([
    ['a topic', { topic: 'er_mrn_marin' }],
    ['an indicator', { indicators: ['ER_MRN_MARIN'] }],
  ])('is answered as %s when the source publishes it for no place', async (_, selector) => {
    const answer = await profile({ area: 'Kenya', ...selector });
    expect(answer.data).toMatchObject({
      indicators: [],
      without_data: [{ code: 'ER_MRN_MARIN', indicator: '14.5.1', state: 'no_data' }],
    });
    expect(readMarkdown(answer.notice)).toContain(
      'The source lists ER_MRN_MARIN and publishes no observation for any place. Published for 14.5.1: ER_MRN_MPA.',
    );
  });

  it('gives the reason a series was retired, also when no indicator has it', async () => {
    const answer = await profile({ area: 'Kenya', indicators: ['SG_POV_DOM'] });
    expect(answer.data.without_data).toMatchObject([
      {
        code: 'SG_POV_DOM',
        indicator: null,
        source_note:
          'This series has been retired following the 2020 Revision of the SDG Global Indicator Framework.',
        state: 'retired',
      },
    ]);
    expect(answer.text).toContain('indicator none · state retired');
  });
});

describe('a topic', () => {
  shareTools(PUBLISHED);

  it('refuses punctuation and empty folds before lookup', async () => {
    for (const topic of [
      '!!!',
      '—',
      '?!',
      '\u0301',
      'ʼ',
      ...[500, 1001].map((size) => `${'!'.repeat(size)}water`),
    ]) {
      const error = await refuse({ area: 'Kenya', topic });
      expect(error.reason).toBe('empty_topic');
      expect(error.text).toContain('word or code');
      expect(error.recovery).toContain('omit topic');
    }
  });

  it('discloses both limits and never quotes an unread suffix on an empty page', async () => {
    const words = Array.from({ length: 42 }, (_, i) => `zzq${i}`).join(' ');
    const topic = `${words.padEnd(500)}SECRET_SUFFIX`;
    const answer = await profile({ area: 'Kenya', topic });
    for (const surface of [answer.notice, answer.text]) {
      expect(surface).toContain('500 characters');
      expect(surface).toContain('40 distinct terms');
      expect(surface).toContain('zzq41');
      expect(surface).not.toContain('SECRET');
    }
    expect(answer.data.unmatched_words).toHaveLength(40);
  });

  it('that no indicator meets whole says what was left out', async () => {
    const answer = await profile({ area: 'Kenya', topic: 'malaria deaths in children' });
    expect(new Set(answer.data.indicators.map(({ indicator }) => indicator))).toEqual(
      new Set(['3.2.1', '3.2.2']),
    );
    expect(readMarkdown(answer.notice)).toBe(
      'No indicator matches every word of the topic. The indicators listed match the most words, 2 of 3: "deaths" and "children". Other indicators match "malaria"; send a shorter topic to see them.',
    );
  });

  it.each([
    ['curly quotes', '\u{201c}clean water\u{201d}'],
    ['straight quotes', '"clean water"'],
    ['capitals and spaces', '  Clean   WATER '],
    ['an en dash', 'clean\u{2013}water'],
    ['a non-breaking space', 'clean\u{a0}water'],
    ['a question mark', 'clean water?'],
  ])('is read the same with %s', async (_, topic) => {
    const answer = await profile({ area: 'Kenya', topic });
    expect(codesOf(answer)).toEqual(['SP_ACS_BSRVH2O']);
    expect(blanksOf(answer)).toEqual(['SH_H2O_SAFE']);
  });

  it('leaves out series about something else under an indicator that has one about it', async () => {
    // Indicator 1.4.1 is on basic services: one series is on water, the others are not.
    const water = await profile({ area: 'Kenya', topic: 'clean water' });
    expect(readMarkdown(water.notice)).toContain(
      'Of 1.4.1, only the series with the topic in their own titles are here. Send the number in indicators for all of its series.',
    );
    const services = await profile({ area: 'Kenya', topic: 'basic services' });
    expect(codesOf(services)).toEqual(expect.arrayContaining(['SP_ACS_BSRVSAN', 'SP_ACS_BSRVH2O']));
    expect(services.notice).not.toContain('only the series');
  });

  it.each([
    ['curly', 'women\u{2019}s deaths'],
    ['straight', "women's deaths"],
    ['composed accent', 'women\u{b4}s deaths'],
  ])('is read the same with a %s apostrophe', async (_, topic) => {
    const answer = await profile({ area: 'Kenya', topic });
    const plain = await profile({ area: 'Kenya', topic: 'womens deaths' });
    expect(codesOf(plain)).not.toEqual([]);
    expect(codesOf(answer)).toEqual(codesOf(plain));
  });

  it('names at the top the words that nothing in the answer has', async () => {
    const answer = await profile({ area: 'Kenya', topic: 'malaria zxqv deaths in children' });
    expect(answer.data.unmatched_words).toEqual(['malaria', 'zxqv']);
    const [, top = ''] = /\n\n(.*?)\n\n### /s.exec(answer.text) ?? [];
    expect(top).toContain('Words of the topic that nothing below is about: malaria, zxqv');
    const whole = await profile({ area: 'Kenya', topic: 'maternal mortality' });
    expect(whole.data.unmatched_words).toEqual([]);
    expect(whole.text).not.toContain('Words of the topic');
    const none = await profile({ area: 'Kenya', topic: 'clown shoes' });
    expect(none.data.unmatched_words).toEqual(['clown', 'shoes']);
  });

  it('that is misspelt in part asks what was meant', async () => {
    const answer = await profile({ area: 'Kenya', topic: 'malaira deaths' });
    expect(readMarkdown(answer.notice)).toContain(
      'None of them is about "malaira". Did you mean "malaria deaths"?',
    );
  });

  it('that is misspelt names the nearest titles', async () => {
    const answer = await profile({ area: 'Kenya', topic: 'malarria' });
    expect(answer.data.indicators).toEqual([]);
    expect(answer.notice).toMatch(/The nearest are? 3\.3\.3 Malaria incidence/);
  });

  it('that names a place no figure is published for says so', async () => {
    const answer = await profile({ area: 'Nauru', topic: 'malaria' });
    // The title of target 3.3 names malaria too, and HIV infections are under that target.
    expect(blanksOf(answer)).toEqual(['SH_STA_MALR', 'SH_HIV_INCD']);
    expect(answer.notice).toContain('None of the matching series has a figure for Naoero.');
  });
});

describe('a topic with an amount of dollars per day', () => {
  const hosts = shareTools(PUBLISHED);
  beforeAll(() => listMoreSeries(hosts.sources));

  it.each([
    '$2.15 per capita per day',
    'less than 2.15 dollars per day',
    'on $3.00 a day (2021 PPP)',
  ])('is about the poverty line: %s', async (topic) => {
    const answer = await profile({ area: 'Kenya', topic });
    // Kenya has no figure for either here.
    expect(answer.data.indicators).toEqual([]);
    expect(blanksOf(answer)).toEqual(['SI_POV_DAY1', 'SI_POV_EMP1']);
    expect(answer.data.unmatched_words).toEqual([]);
    expect(answer.text).not.toContain('Words of the topic');
    expect(answer.notice).not.toContain('every word');
  });

  it('is quoted as typed where it is one of several words', async () => {
    const answer = await profile({ area: 'Kenya', topic: 'malaria $2.15 a day' });
    expect(readMarkdown(answer.notice)).toContain(
      'match the most words, 1 of 2 each, from "malaria" and "$2.15 a day".',
    );
  });
});

describe('the place', () => {
  shareTools(PUBLISHED);

  it.each([
    ['its name', 'Kenya'],
    ['small letters and spaces', '  kenya '],
    ['an alpha-3 code', 'ken'],
    ['an M49 code', '404'],
  ])('is found by %s', async (_, area) => {
    const answer = await profile({ area, indicators: ['3.1.1'] });
    expect(answer.data.area.m49).toBe('404');
  });

  it.each([
    ['composed', 'C\u{f4}te d\u{2019}Ivoire'],
    ['decomposed', 'Co\u{302}te d\u{2019}Ivoire'],
    ['plain', "Cote d'Ivoire"],
  ])('is found with %s accents', async (_, area) => {
    const answer = await profile({ area, indicators: ['3.1.1'] });
    expect(answer.data.area).toMatchObject({ iso3: 'CIV', m49: '384' });
  });

  it('is echoed as sent when the source has it under another name', async () => {
    const answer = await profile({ area: 'Nauru', indicators: ['SH_DYN_MORT'] });
    expect(answer.data).toMatchObject({ area: { name: 'Naoero' }, resolved_from: 'Nauru' });
    expect(answer.text).toContain('Sent as: Nauru');
  });
});

describe('what a call asks for', () => {
  shareTools(PUBLISHED);

  it.each<[string, Record<string, unknown>]>([
    ['country and series', { country: 'Kenya', series: ['SP_ACS_BSRVH2O'] }],
    ['region and indicator', { indicator: 'SP_ACS_BSRVH2O', region: 'Kenya' }],
    ['place and query', { place: 'Kenya', query: 'basic drinking water services' }],
  ])('can be sent under the names of other tools: %s', async (_, input) => {
    const answer = await profile(input as Input);
    expect([answer.data.area.name, codesOf(answer)]).toEqual(['Kenya', ['SP_ACS_BSRVH2O']]);
  });

  it('is every goal without a selector, and with blank ones', async () => {
    const all = await profile({ area: 'Kenya', limit: 200 });
    expect(all.data.total).toBe(19);
    const blank = await profile({
      area: 'Kenya',
      indicators: ['', '  '],
      limit: 200,
      target: ' ',
      topic: '',
    });
    expect(blank.data).toEqual(all.data);
  });

  it('lists a measure of several goals once, under the first, with its other numbers', async () => {
    const answer = await profile({ area: 'Kenya', limit: 200 });
    const homes = answer.data.indicators.flatMap(({ also_listed_as, indicator, series }) =>
      series.some(({ code }) => code === 'VC_DSR_MTMP') ? [[indicator, also_listed_as]] : [],
    );
    expect(homes).toEqual([['1.5.1', ['11.5.1', '13.1.1']]]);
  });

  it.each([
    ['a goal', { goal: 13 }],
    ['a target', { target: '13.1' }],
    ['a target with its word', { target: 'Target 13.1' }],
    ['a target with the word SDG', { target: 'SDG 13.1' }],
    ['a number', { indicators: ['13.1.1'] }],
  ])('puts that measure under the number asked for by %s', async (_, selector) => {
    const answer = await profile({ area: 'Kenya', ...selector });
    const [entry, ...others] = answer.data.indicators;
    expect(others).toEqual([]);
    expect(entry).toMatchObject({
      also_listed_as: ['1.5.1', '11.5.1'],
      goal: 13,
      indicator: '13.1.1',
      target: '13.1',
    });
    expect(entry?.series.map(({ code }) => code)).toEqual(['VC_DSR_MISS', 'VC_DSR_MTMP']);
    expect(answer.data.without_data_total).toBe(8);
  });

  it('takes a target with a letter in either case', async () => {
    const answer = await profile({ area: 'Kenya', target: '6.A' });
    expect(codesOf(answer)).toEqual(['DC_TOF_WASHL']);
  });

  it('shows a series once when its number was sent too', async () => {
    const answer = await profile({
      area: 'Kenya',
      indicators: ['VC_DSR_MTMP', 'sh_sta_mort', '3.1.1', 'SH_STA_MORT', '13.1.1'],
    });
    expect(answer.data.indicators.map(({ indicator }) => indicator)).toEqual(['3.1.1', '13.1.1']);
    expect(codesOf(answer)).toEqual(['SH_STA_MORT', 'VC_DSR_MISS', 'VC_DSR_MTMP']);
  });

  it('names an entry that is unknown and serves the others', async () => {
    const answer = await profile({ area: 'Kenya', indicators: ['3.1.1', 'SH_STA_MORTT'] });
    expect(codesOf(answer)).toEqual(['SH_STA_MORT']);
    expect(readMarkdown(answer.notice)).toContain(
      'Not an indicator number or series code of the source: "SH_STA_MORTT". Call sdg_search_indicators',
    );
  });
});

describe('a call that cannot be answered', () => {
  shareTools(PUBLISHED);

  it('for a name of several places names them with their codes', async () => {
    const refusal = await refuse({ area: 'Congo' });
    expect(refusal).toMatchObject({
      code: JsonRpcErrorCode.ValidationError,
      message:
        '"Congo" fits several places: Congo (M49 178); Democratic Republic of the Congo (M49 180).',
      reason: 'ambiguous_area',
      recovery: 'Send the M49 code of the place you mean, as listed in the message.',
    });
    expect(refusal.text).toContain('Democratic Republic of the Congo (M49 180)');
    expect(refusal.text).toContain('Send the M49 code of the place you mean');
  });

  it.each([
    ['unknown', 'Atlantis', '"Atlantis" matches no place that has data.'],
    ['blank', '  ', 'area is blank.'],
  ])('for an %s place says how to find one', async (_, area, message) => {
    expect(await refuse({ area })).toMatchObject({
      code: JsonRpcErrorCode.NotFound,
      message,
      reason: 'unknown_area',
      recovery:
        'Call sdg_list_reference with topic areas and a filter to find the name or code. For a city, call sdg_query_data with its country in areas and the city as place in where.',
    });
  });

  it('for two selectors names both', async () => {
    expect(await refuse({ area: 'Kenya', goal: 6, topic: 'water' })).toMatchObject({
      code: JsonRpcErrorCode.ValidationError,
      message: 'The call has topic and goal, and each of them chooses the measures by itself.',
      reason: 'too_many_selectors',
      recovery: 'Send only one of topic, goal, target or indicators.',
    });
  });

  it.each([
    ['99.9', 'There is no target "99.9". Targets have two parts, such as 6.1 or 6.a.'],
    ['6.1.1', '"6.1.1" is an indicator of target 6.1. Send it in indicators, or 6.1 in target.'],
  ])('for the target %s says what is wrong with it', async (target, message) => {
    expect(await refuse({ area: 'Kenya', target })).toMatchObject({
      code: JsonRpcErrorCode.NotFound,
      message,
      reason: 'unknown_target',
      recovery: 'Call sdg_list_reference with topic targets to see the valid target numbers.',
    });
  });

  it.each([
    ['6.1', '"6.1" is a target, and its indicator is 6.1.1.'],
    [
      'SDG 3.3',
      '"SDG 3.3" is a target, and its indicators are 3.3.1, 3.3.2, 3.3.3, 3.3.4, and 3.3.5.',
    ],
  ])('for the target %s in indicators names its indicators', async (entry, sentence) => {
    const { message } = await refuse({ area: 'Kenya', indicators: [entry] });
    expect(message).toBe(`${sentence} Send the target alone in target instead.`);
    const answer = await profile({ area: 'Kenya', indicators: [entry, '3.1.1'] });
    expect(codesOf(answer)).toEqual(['SH_STA_MORT']);
    expect(readMarkdown(answer.notice)).toContain(sentence);
  });

  it('for unknown indicators only names the nearest numbers', async () => {
    const refusal = await refuse({ area: 'Kenya', indicators: ['maternal mortalty', '3.1.9'] });
    expect(refusal).toMatchObject({
      code: JsonRpcErrorCode.NotFound,
      reason: 'unknown_indicator',
      recovery:
        'Call sdg_search_indicators with plain words to find an indicator number or series code.',
    });
    expect(refusal.message).toMatch(
      /^The source lists no indicator or series "maternal mortalty", "3\.1\.9"\. The nearest are .*3\.1\.1/,
    );
  });

  it.each([{ goal: 18 }, { goal: 0 }, { baseline_year: 1959 }, { offset: -1 }, { limit: 0 }])(
    'for %o names the input at fault',
    async (input) => {
      const refusal = await refuse({ area: 'Kenya', ...input });
      expect(refusal.code).toBe(JsonRpcErrorCode.InvalidParams);
      expect(refusal.message).toContain(Object.keys(input)[0]);
    },
  );
});

describe('the pages', () => {
  shareTools(PUBLISHED);

  it('walk both lists together, each series once, until the longer one ends', async () => {
    const figures: string[] = [];
    const numbers: string[][] = [];
    const blanks: string[] = [];
    const sizes: [figures: number, blanks: number][] = [];
    let offset: number | undefined = 0;
    while (offset !== undefined) {
      const page: Profile = await profile({ area: 'Kenya', goal: 3, limit: 2, offset });
      expect(page.data).toMatchObject({ total: 5, without_data_total: 3 });
      figures.push(...codesOf(page));
      blanks.push(...blanksOf(page));
      numbers.push(page.data.indicators.map(({ indicator }) => indicator));
      sizes.push([codesOf(page).length, blanksOf(page).length]);
      offset = page.data.next_offset;
    }
    expect(sizes).toEqual([
      [2, 2],
      [2, 1],
      [1, 0],
    ]);
    // Both series of 3.2.1 have figures, one on each side of the first cut.
    expect(numbers).toEqual([['3.1.1', '3.2.1'], ['3.2.1', '3.2.2'], ['3.3.3']]);
    expect(figures.toSorted()).toEqual([
      'SH_DYN_IMRT',
      'SH_DYN_MORT',
      'SH_DYN_NMRT',
      'SH_STA_MALR',
      'SH_STA_MORT',
    ]);
    expect(blanks.toSorted()).toEqual(['SH_ACS_DTP3', 'SH_HIV_INCD', 'SH_IHR_CAPS']);
  });

  it('go on while only the list without figures has more', async () => {
    const page = await profile({ area: 'Kenya', limit: 2, target: '13.1' });
    expect(page.data).toMatchObject({ next_offset: 2, total: 2, without_data_total: 8 });
    const next = await profile({ area: 'Kenya', limit: 2, offset: 2, target: '13.1' });
    expect(next.data).toMatchObject({ indicators: [], next_offset: 4 });
    expect(blanksOf(next)).toHaveLength(2);
    // The figures were on the first page, so this one must not read as if there were none.
    expect(next.notice).toBe('');
  });

  it('past the end say how much there is', async () => {
    const answer = await profile({ area: 'Kenya', goal: 3, offset: 40 });
    expect(answer.data).toMatchObject({
      indicators: [],
      total: 5,
      without_data: [],
      without_data_total: 3,
    });
    expect(answer.data).not.toHaveProperty('next_offset');
    expect(answer.notice).toBe(
      'offset 40 is past the end: there are 5 series with figures and 3 without.',
    );
  });

  it('serve the largest limit as it is, and lower one above it', async () => {
    const largest = await profile({ area: 'Kenya', goal: 3, limit: 200 });
    expect(largest.data).not.toHaveProperty('applied_limit');
    expect(largest.notice).toBe('');
    const above = await profile({ area: 'Kenya', goal: 3, limit: 201, rows_per_series: 500 });
    expect(above.data.applied_limit).toBe(200);
    expect(above.notice).toBe(
      'limit 201 is above the most this tool serves, so 200 was applied. rows\\_per\\_series 500 is above the most this tool serves, so 200 was applied.'.replaceAll(
        '\\',
        '',
      ),
    );
  });

  it('refuse a limit above the cap where the operator wants it so', async () => {
    vi.stubEnv('SDG_CLAMP_LIMITS', 'false');
    vi.resetModules();
    try {
      const strict = await import('@/mcp-server/tools/definitions/get-area-profile.tool.js');
      const refusal = await refusalOf(strict.getAreaProfileTool, { area: 'Kenya', limit: 201 });
      expect(refusal.code).toBe(JsonRpcErrorCode.InvalidParams);
      expect(refusal.message).toContain('limit');
      expect(refusal.message).toContain('200');
    } finally {
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  });
});

describe('the source', () => {
  const hosts = renewTools(PUBLISHED);

  it('is asked once for a place, whatever is wanted of it later', async () => {
    await profile({ area: 'Kenya', topic: 'clean water' });
    expect(hosts.sources.news().filter((label) => label.startsWith('data'))).toEqual([
      'data ...404...........',
    ]);
    await profile({ area: 'Kenya', baseline_year: 2020, goal: 3 });
    expect(hosts.sources.news()).toEqual([]);
  });

  it('that is down is reported as something to try again', async () => {
    hosts.sources.disturb = (label) => (label.startsWith('data') ? DOWN : undefined);
    const refusal = await refuse({ area: 'Kenya', topic: 'clean water' }, RETRIES);
    expect(refusal).toMatchObject({
      code: JsonRpcErrorCode.ServiceUnavailable,
      reason: 'upstream_unavailable',
      recovery:
        'UNdata is not answering right now. Wait a minute and send the same call again; sdg_list_reference with topic goals or areas still works.',
      retryable: true,
    });
  });

  it('that never answers ends the call within its time limit', async () => {
    hosts.sources.disturb = (label) => (label.startsWith('data') ? 'hang' : undefined);
    const refusal = await refuse({ area: 'Kenya', topic: 'clean water' }, { ms: 55 * SECOND });
    expect(refusal).toMatchObject({
      code: JsonRpcErrorCode.Timeout,
      reason: 'upstream_timeout',
      recovery:
        'Send the same call again, or call sdg_query_data with this place and one indicator number.',
      retryable: true,
    });
  });

  it('that asks for a pause passes its length on', async () => {
    hosts.sources.disturb = (label) =>
      label.startsWith('data') ? { headers: { 'Retry-After': '120' }, status: 429 } : undefined;
    expect(await refuse({ area: 'Kenya', topic: 'clean water' }, RETRIES)).toMatchObject({
      code: JsonRpcErrorCode.RateLimited,
      reason: 'upstream_rate_limited',
      retryable: true,
      retryAfter: 120,
    });
  });

  it('that has nothing for a place leaves every measure in the list without figures', async () => {
    const answer = await profile({ area: 'Tokelau', goal: 3 });
    expect(answer.data).toMatchObject({ indicators: [], total: 0, without_data_total: 8 });
    expect(answer.notice).toContain('None of the matching series has a figure for Tokelau.');
  });

  it('is no longer waited for once the caller cancels', async () => {
    const controller = new AbortController();
    hosts.sources.disturb = (label) => (label.startsWith('data') ? 'hang' : undefined);
    setTimeout(() => controller.abort(new Error('The user pressed stop.')), SECOND);
    const refusal = await refuse(
      { area: 'Kenya', topic: 'clean water' },
      { ms: SECOND, signal: controller.signal },
    );
    expect(refusal.code).toBe(JsonRpcErrorCode.RequestCancelled);
    expect(refusal.message).toContain('The user pressed stop.');
    expect(refusal.reason).toBeUndefined();
  });
});

describe('an answer over other sources', () => {
  const hosts = renewTools(PUBLISHED);

  it('counts an overall row that holds no figure as none', async () => {
    const area = '404';
    const series = 'SG_XPD_ESSRV';
    hosts.sources.rows = [
      writeFigure({ area, comment: 'Not published estimates', series, value: 'NaN', year: 2022 }),
      writeFigure({ area, dims: { SEX: 'F' }, series, value: 12.5, year: 2021 }),
    ];
    const answer = await profile({ area: 'Kenya', indicators: [series] });
    expect(onlySeries(answer)).toMatchObject({
      available_breakdowns: [{ breakdown: { sex: 'Female' }, last_year: 2021 }],
      rows_total: 1,
      status: 'no_headline_row',
      years_available: { first_year: 2021, last_year: 2021 },
    });
    expect(answer.data.without_data).toEqual([]);
  });

  it('never counts from no to yes, only from one number of countries to another', async () => {
    listMoreSeries(hosts.sources);
    // Its title ends "(1 = YES; 0 = NO)". A country has a code there, and the world a count.
    const series = 'SG_STT_NSDSFDDNR';
    const figure = (area: string, year: number, value: number) =>
      writeFigure({ area, series, unit: 'NUMBER', value, year });
    hosts.sources.rows = [
      figure('404', 2017, 0),
      figure('404', 2024, 1),
      figure('1', 2017, 33),
      figure('1', 2024, 81),
    ];
    const kenya = await profile({ area: 'Kenya', indicators: [series] });
    expect(onlySeries(kenya)).toMatchObject({ baseline: { value: 0 }, latest: { value: 1 } });
    expect(onlySeries(kenya)).not.toHaveProperty('change');
    expect(kenya.text).toContain(CODES);
    const world = await profile({ area: 'World', indicators: [series] });
    expect(onlySeries(world).change).toMatchObject({ absolute: 48, percent: 145.45 });
  });

  const CODES =
    'Change: none, because the numbers are codes that the title or a note explains. Same source';
  const NOT_PLAIN =
    'Change: none, because the two are not plain numbers in one unit and base period.';

  it('never counts from one stage to another that a comment explains', async () => {
    listRangesAndScores(hosts.sources);
    hosts.sources.rows = linesOf('figures/figures.csv', 'SL_CPA_YEMP');
    const kenya = await profile({ area: 'Kenya', indicators: ['8.b.1'] });
    expect(onlySeries(kenya)).toMatchObject({
      baseline: { value: 1, year: 2024 },
      latest: { value: 3, year: 2025 },
    });
    expect(onlySeries(kenya)).not.toHaveProperty('change');
    expect(kenya.text).toContain(CODES);
  });

  it('has a change where the comment explains one number, or nothing', async () => {
    const series = 'SG_XPD_ESSRV';
    const line = (area: string, comment: string) => [
      writeFigure({ area, comment, series, value: 1, year: 2018 }),
      writeFigure({ area, comment, series, value: 3, year: 2020 }),
    ];
    hosts.sources.rows = [
      ...line('404', ''),
      ...line('800', 'Legend: 1 - The country has a strategy'),
    ];
    for (const area of ['Kenya', 'Uganda']) {
      const answer = await profile({ area, indicators: [series] });
      expect(onlySeries(answer).change).toMatchObject({ absolute: 2, percent: 200 });
    }
  });

  it('names codes as the reason in the categories that have them, and only there', async () => {
    const series = 'SG_XPD_ESSRV';
    const legend = 'Legend: 0 - None; 3 - In operation';
    const pair = (area: string, SEX: string, comment: string, first: number, last: number) => [
      writeFigure({ area, comment, dims: { SEX }, series, value: first, year: 2018 }),
      writeFigure({ area, comment, dims: { SEX }, series, value: last, year: 2020 }),
    ];
    hosts.sources.rows = [
      ...pair('404', 'F', legend, 0, 3),
      ...pair('404', 'M', legend, 1.5, 2.5),
      ...pair('800', 'F', legend, 0, 3),
      ...pair('800', 'M', 'Survey', 0, 3),
      writeFigure({ area: '250', comment: 'Obs_Value = <3;', series, value: '', year: 2018 }),
      writeFigure({ area: '250', comment: legend, series, value: 1, year: 2020 }),
    ];
    const lineOf = (text: string, sex: string) =>
      readMarkdown(text)
        .split('\n')
        .find((line) => line.startsWith(`- **sex: ${sex}**`));
    // With one note for all, the series has it and the rows do not.
    const shared = await profile({ area: 'Kenya', indicators: [series] });
    expect(onlySeries(shared).rows[0]).not.toHaveProperty('notes');
    expect(lineOf(shared.text, 'Female')).toContain(CODES);
    expect(lineOf(shared.text, 'Male')).toContain('+1 percentage points');
    const apart = await profile({ area: 'Uganda', indicators: [series] });
    expect(lineOf(apart.text, 'Female')).toContain(CODES);
    expect(lineOf(apart.text, 'Male')).toContain('+3 percentage points');
    // A bound beside a code is withheld for being a bound.
    const half = await profile({ area: 'France', indicators: [series] });
    expect(half.text).toContain(NOT_PLAIN);
  });

  it('gives a published range as text, and no change from it or to it', async () => {
    listRangesAndScores(hosts.sources);
    hosts.sources.rows = linesOf('figures/figures.csv', 'DI_ILL_IN');
    const answer = await profile({ area: 'Afghanistan', indicators: ['16.4.1'] });
    const series = onlySeries(answer);
    expect(answer.data).toMatchObject({ total: 1, without_data: [] });
    expect(series).toMatchObject({
      baseline: { lower: 1100, upper: 2100, value: null, value_text: '1100 to 2100', year: 2018 },
      latest: { lower: 190, upper: 260, value: null, value_text: '190 to 260', year: 2023 },
      unit: 'million USD',
      years_available: { first_year: 2018, last_year: 2023 },
    });
    expect(series).not.toHaveProperty('change');
    expect(answer.text).toContain(NOT_PLAIN);
    expect(tablesOf(answer.text)[0]?.[0]).toEqual({
      Figure: 'latest',
      'Lower bound': '190',
      Nature: 'estimated',
      'Published bound or range': '190 to 260',
      'Upper bound': '260',
      Year: '2023',
    });
    hosts.sources.rows = [
      writeFigure({ area: '404', series: 'SG_XPD_ESSRV', value: 5, year: 2018 }),
      writeFigure({
        area: '404',
        lower: 6,
        series: 'SG_XPD_ESSRV',
        upper: 9,
        value: 'NaN',
        year: 2020,
      }),
    ];
    const mixed = await profile({ area: 'Kenya', indicators: ['SG_XPD_ESSRV'] });
    expect(onlySeries(mixed)).toMatchObject({
      baseline: { value: 5 },
      latest: { value_text: '6 to 9' },
    });
    expect(mixed.text).toContain(NOT_PLAIN);
  });

  it('is every series of an indicator that nobody has figures for', async () => {
    hosts.sources.coverage = hosts.sources.coverage.replace(
      / *<common:Value>ER_MRN_MPA<.*\r?\n/,
      '',
    );
    const answer = await profile({ area: 'Kenya', indicators: ['14.5.1'] });
    expect(blanksOf(answer).toSorted()).toEqual(['ER_MRN_MARIN', 'ER_MRN_MPA', 'ER_MRN_TOTL']);
    expect(answer.notice).not.toContain('Published for');
  });

  it('names a published series whose indicator could not be read', async () => {
    hosts.sources.disturb = (label) => (label.startsWith('report') ? DOWN : undefined);
    const answer = await profile(
      { area: 'Kenya', indicators: ['ER_UNCLOS_IMPLE26'] },
      { ms: 11 * SECOND },
    );
    expect(answer.data).toMatchObject({ indicators: [], total: 0 });
    expect(readMarkdown(answer.notice)).toContain(
      'Left out of this answer: ER_UNCLOS_IMPLE26, because it could not be read which indicator each belongs to. Call sdg_query_data with this place and these codes.',
    );
  });

  it('to a topic that nothing matches does not read the place', async () => {
    const answer = await profile({ area: 'Kenya', topic: 'clown shoes' });
    expect(answer.data).toMatchObject({
      indicators: [],
      total: 0,
      without_data: [],
      without_data_total: 0,
    });
    expect(answer.data).not.toHaveProperty('next_offset');
    expect(readMarkdown(answer.notice)).toMatch(
      /^No indicator matches "clown shoes"\. .*Call sdg_search_indicators/,
    );
    expect(hosts.sources.news().filter((label) => label.startsWith('data'))).toEqual([]);
  });
});
