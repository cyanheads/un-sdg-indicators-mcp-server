/**
 * @fileoverview Tests for the figures of `sdg_query_data`: each published row with everything the source
 * says of it, the lines between them, the overall figure or the categories in its place, and places
 * side by side. The network is faked at `fetch`. What a call names is in
 * `query-data-selection.tool.test.ts`, its limits and failures in `query-data-calls.tool.test.ts`.
 * @module tests/mcp-server/tools/definitions/query-data.tool.test
 */

import { describe, expect, it } from 'vitest';
import { M49_RETRIEVED } from '@/data/m49.generated.js';
import { listMoreSeries, listRangesAndScores } from '../../../helpers/listed-series.js';
import {
  ask,
  labelOf,
  only,
  PUBLISHED,
  type QueryAnswer,
  type QueryInput,
  valuesOf,
} from '../../../helpers/query-answers.js';
import { readMarkdown, tablesOf } from '../../../helpers/surfaces.js';
import {
  linesOf,
  renewTools,
  shareTools,
  useFakeTime,
  writeFigure,
} from '../../../helpers/tool-services.js';

useFakeTime();

/** The category of each line of figures, in the order of the rows. */
const labelsOf = ({ data }: QueryAnswer) => [
  ...new Set(data.rows.map(({ breakdown }) => labelOf(breakdown))),
];

describe('a measure over time', () => {
  shareTools(PUBLISHED);

  const POVERTY = { areas: ['Kenya'], series: ['SI_POV_NAHC'] };

  it('has every published figure, the change, the gaps between and where it all comes from', async () => {
    const answer = await ask(POVERTY);
    const row = {
      area: 'Kenya',
      breakdown: {},
      m49: '404',
      nature: 'country adjusted',
      series: 'SI_POV_NAHC',
      source_id: 1,
    };
    // Eight rows of kenya.csv, 1992 to 2022. The first three share a comment, and so do the next two.
    expect(answer.data).toEqual({
      citation:
        'UNdata (https://data.un.org), Global SDG Indicators Database, United Nations Statistics Division. Series: Proportion of population living below the national poverty line (SI_POV_NAHC). Sources: Poverty and Inequality Platform, World Bank.',
      deferred_series: [],
      lines: [
        {
          breakdown: {},
          change: {
            absolute: -17.4,
            first_year: 1992,
            last_year: 2022,
            percent: -30.42,
            unit: 'percentage points',
          },
          comparability: [
            {
              detail:
                '1992: Source:  Second report on Poverty in Kenya Vol. 1. Poverty line is absolute. Government estimate.\n2022: Source: The Kenya Poverty Report (2022)',
              kind: 'note',
            },
          ],
          m49: '404',
          series: 'SI_POV_NAHC',
          years_covered: { first_year: 1992, last_year: 2022 },
          years_without_value: [
            1993, 1995, 1996, 1998, 1999, 2000, 2001, 2002, 2003, 2004, 2006, 2007, 2008, 2009,
            2010, 2011, 2012, 2013, 2014, 2016, 2017, 2018, 2019,
          ],
        },
      ],
      missing: [],
      missing_total: 0,
      notes: [
        {
          id: 1,
          text: 'Source:  Second report on Poverty in Kenya Vol. 1. Poverty line is absolute. Government estimate.',
        },
        {
          id: 2,
          text: 'Source: Basic Report on well-being in Kenya, https://www.knbs.or.ke/publications/',
        },
        { id: 3, text: 'Source: The Kenya Poverty Report (2020)' },
        { id: 4, text: 'Source: The Kenya Poverty Report (2021)' },
        { id: 5, text: 'Source: The Kenya Poverty Report (2022)' },
      ],
      options: [],
      outcome: 'ok',
      resolved_areas: [],
      rows: [
        { ...row, note_ids: [1], value: 57.2, year: 1992 },
        { ...row, note_ids: [1], value: 40.3, year: 1994 },
        { ...row, note_ids: [1], value: 52.3, year: 1997 },
        { ...row, note_ids: [2], value: 46.8, year: 2005 },
        { ...row, note_ids: [2], value: 36.1, year: 2015 },
        { ...row, note_ids: [3], value: 42.9, year: 2020 },
        { ...row, note_ids: [4], value: 38.6, year: 2021 },
        { ...row, note_ids: [5], value: 39.8, year: 2022 },
      ],
      series: [
        {
          code: 'SI_POV_NAHC',
          indicator: '1.2.1',
          metadata_urls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-01-02-01.pdf'],
          no_total_for: [],
          title: 'Proportion of population living below the national poverty line',
          unit: 'Percent',
          updated: '2026-04-09',
        },
      ],
      series_without_data: [],
      sources: [{ id: 1, text: 'Poverty and Inequality Platform, World Bank' }],
      total: 8,
      unknown_series: [],
      unresolved_areas: [],
    });
    expect(answer.notice).toBe('');
    expect(tablesOf(answer.text)[0]?.[0]).toEqual({
      Nature: 'country adjusted',
      'Note ids': '1',
      Value: '57.2',
      Year: '1992',
    });
    expect(answer.text).toContain('1993, 1995, 1996, 1998 to 2004, 2006 to 2014, 2016 to 2019');
    expect(answer.text).toContain('-17.4 percentage points (-30.42%) from 1992 to 2022');
  });

  it('says over which years its gaps were counted, and names what changed between them', async () => {
    const stopped = await ask({ areas: ['Kenya'], end_year: 2006, series: ['SI_POV_NAHC'] });
    expect(only(stopped.data.lines).years_covered).toEqual({ first_year: 1992, last_year: 2005 });
    // The two notes differ, and are listed under a heading.
    expect(readMarkdown(stopped.text)).toMatch(
      /change: .* \u{b7} values from 1992 to 2005 \u{b7} years without a value: .*2006\. What changed behind the figures:\n +- \*\*note\*\* 1992: /u,
    );
    const one = await ask({
      areas: ['Kenya'],
      latest_only: false,
      series: ['SI_POV_NAHC'],
      start_year: 2022,
    });
    expect(only(one.data.lines).years_covered).toEqual({ first_year: 2022, last_year: 2022 });
    expect(one.text).toContain('values from 2022 only');
    expect(one.text).not.toContain('What changed behind the figures');
  });

  it('is cut to the years asked for, and its change with it', async () => {
    const answer = await ask({ ...POVERTY, end_year: 2021, start_year: 2015 });
    expect(valuesOf(answer)).toEqual([
      [2015, 36.1],
      [2020, 42.9],
      [2021, 38.6],
    ]);
    expect(only(answer.data.lines)).toMatchObject({
      change: { absolute: 2.5, first_year: 2015, last_year: 2021, percent: 6.93 },
      years_without_value: [2016, 2017, 2018, 2019],
    });
  });

  it.each([
    ['both ends', { end_year: 2024, start_year: 2019 }, [2019, 2023, 2024]],
    ['the start alone', { start_year: 2019 }, [2019]],
    // From the first value there is, which is that of 1992.
    ['the end alone', { end_year: 1996 }, [1993, 1995, 1996]],
  ])('counts the gaps with %s given', async (_, years, expected) => {
    const answer = await ask({ ...POVERTY, ...years });
    expect(only(answer.data.lines).years_without_value).toEqual(expected);
  });

  it('counts no gap outside the years of the source, whatever is asked for', async () => {
    const answer = await ask({
      ...POVERTY,
      end_year: Number.MAX_SAFE_INTEGER,
      start_year: Number.MIN_SAFE_INTEGER,
    });
    expect(answer.data.total).toBe(8);
    // The catalogue reaches from 1963 to 2026, and eight of those 64 years have a figure.
    const gaps = only(answer.data.lines).years_without_value;
    expect([gaps.length, gaps[0], gaps.at(-1)]).toEqual([56, 1963, 2026]);
    expect(answer.notice).toContain('1963 to 2026');
    expect(answer.notice).toContain('2027 to 9007199254740991');
  });

  it.each([
    [{ start_year: 1960, end_year: 2030 }, '1960 to 1962 and 2027 to 2030'],
    [{ start_year: 1962 }, '1962'],
    [{ end_year: 2030 }, '2027 to 2030'],
  ] as const)('names only the excluded intervals once per page for %o', async (span, excluded) => {
    for (const offset of [0, 1]) {
      const answer = await ask({ ...POVERTY, ...span, limit: 1, offset });
      expect(readMarkdown(answer.notice)).toBe(
        `The catalogue covers 1963 to 2026. years_without_value excludes ${excluded}.`,
      );
    }
  });

  it.each([
    { start_year: 1963, end_year: 2026 },
    { start_year: 1960, latest_only: true },
    { end_year: 1950 },
    { years: [1960, 2022, 2030] },
  ])('gives no clipping notice without a clipped gap check for %o', async (input) => {
    expect((await ask({ ...POVERTY, ...input })).notice).not.toContain('catalogue covers');
  });

  it('has neither a change nor a gap for a single year', async () => {
    const answer = await ask({ ...POVERTY, end_year: 2020, start_year: 2020 });
    expect(answer.data.lines).toEqual([
      {
        breakdown: {},
        comparability: [],
        m49: '404',
        series: 'SI_POV_NAHC',
        years_covered: { first_year: 2020, last_year: 2020 },
        years_without_value: [],
      },
    ]);
  });

  it('gives only the newest figure on request, and nothing about a line', async () => {
    const newest = await ask({ ...POVERTY, latest_only: true });
    expect(valuesOf(newest)).toEqual([[2022, 39.8]]);
    expect(newest.data.lines).toEqual([]);
    const until = await ask({ ...POVERTY, end_year: 2019, latest_only: true });
    expect(valuesOf(until)).toEqual([[2015, 36.1]]);
  });

  it('is cut to exact years, in order and each once, with the change between them', async () => {
    const answer = await ask({ ...POVERTY, years: [2015, 1994, 2015] });
    expect(valuesOf(answer)).toEqual([
      [1994, 40.3],
      [2015, 36.1],
    ]);
    // 36.1 - 40.3 is -4.2, and that is 10.42% of 40.3. Between the two are figures for 1997 and 2005.
    expect(only(answer.data.lines)).toMatchObject({
      change: { absolute: -4.2, first_year: 1994, last_year: 2015, percent: -10.42 },
      years_covered: { first_year: 1994, last_year: 2015 },
      years_without_value: [],
    });
    expect(answer.notice).toBe('');
  });

  it('lists each exact year without a figure, and has the change between those with one', async () => {
    const answer = await ask({ ...POVERTY, years: [2000, 2005, 2022, 2023, 2035] });
    expect(valuesOf(answer)).toEqual([
      [2005, 46.8],
      [2022, 39.8],
    ]);
    // 39.8 - 46.8 is -7, and that is 14.96% of 46.8.
    expect(only(answer.data.lines)).toMatchObject({
      change: { absolute: -7, first_year: 2005, last_year: 2022, percent: -14.96 },
      years_without_value: [2000, 2023, 2035],
    });
    expect(answer.text).toContain('-7 percentage points (-14.96%) from 2005 to 2022');
    expect(answer.text).toContain('years without a value: 2000, 2023, 2035');
  });

  it('has no change for one exact year, and an empty list of years asks for all', async () => {
    const one = await ask({ ...POVERTY, years: [2015] });
    expect(valuesOf(one)).toEqual([[2015, 36.1]]);
    expect(only(one.data.lines)).not.toHaveProperty('change');
    const all = await ask({ ...POVERTY, years: [] });
    expect(all.data.total).toBe(8);
    const newest = await ask({ ...POVERTY, latest_only: true, years: [] });
    expect(valuesOf(newest)).toEqual([[2022, 39.8]]);
  });

  it('matches an exact year with the year of a figure, not with the period it covers', async () => {
    // The average over 2023 to 2025 is filed under 2024, and the row of 2025 holds no figure.
    const answer = await ask({
      areas: ['Kenya'],
      series: ['SN_ITK_DEFC'],
      years: [2023, 2024, 2025],
    });
    expect(answer.data.rows.map((row) => [row.year, row.period_covered, row.value])).toEqual([
      [2023, '2022-2024', 36.4],
      [2024, '2023-2025', 34.9],
    ]);
    expect(only(answer.data.lines)).toMatchObject({
      change: { absolute: -1.5, percent: -4.12 },
      years_without_value: [2025],
    });
    const last = await ask({ areas: ['Kenya'], series: ['SN_ITK_DEFC'], years: [2025] });
    expect(last.data).toMatchObject({ outcome: 'no_data', rows: [] });
  });

  it('names a break between two exact years that lies in a year not asked for', async () => {
    const answer = await ask({ areas: ['Kenya'], series: ['GB_POP_SCIERD'], years: [2007, 2024] });
    expect(answer.data.rows.map(({ year }) => year)).toEqual([2007, 2024]);
    const breaks = only(answer.data.lines).comparability.filter(
      ({ kind }) => kind === 'series_break',
    );
    expect(breaks.map(({ detail }) => detail.slice(0, 5))).toEqual(['2010:', '2022:', '2024:']);
  });

  it('names the source and the comment of each year, also where one changes in between', async () => {
    const answer = await ask({ areas: ['Kenya'], series: ['SL_TLF_UEM'], where: { age: '15+' } });
    expect(answer.data.sources).toEqual([
      { id: 1, text: 'HIES - Household Budget Survey' },
      { id: 2, text: 'PC - Population Census' },
      { id: 3, text: 'HS - Continuous household survey' },
    ]);
    expect(
      answer.data.rows.map(({ note_ids, source_id, value, year }) => [
        year,
        value,
        source_id,
        note_ids,
      ]),
    ).toEqual([
      [2005, 9.96, 1, [1]],
      [2009, 9.6, 2, []],
      [2016, 2.76, 1, [2]],
      [2019, 5.01, 3, [2]],
      [2021, 5.58, 3, [2]],
      [2022, 5.44, 3, [2]],
    ]);
    // The break is stated on the first year, so it lies before both ends, and the notes say nothing else.
    const kinds = only(answer.data.lines).comparability.map(({ kind }) => kind);
    expect(kinds).toEqual(['source']);
  });

  it('lists each break that only a comment states', async () => {
    const answer = await ask({ areas: ['Kenya'], series: ['GB_POP_SCIERD'] });
    const breaks = only(answer.data.lines).comparability.filter(
      ({ kind }) => kind === 'series_break',
    );
    expect(breaks.map(({ detail }) => detail.slice(0, 5))).toEqual(['2010:', '2022:', '2024:']);
  });
});

describe('a figure', () => {
  shareTools(PUBLISHED);

  it('keeps its interval, and names the only category there is', async () => {
    const answer = await ask({ areas: ['KEN'], series: ['3.1.1'], start_year: 2023 });
    expect(answer.data.rows).toEqual([
      {
        area: 'Kenya',
        breakdown: { sex: 'Female' },
        lower: 267.03683,
        m49: '404',
        nature: 'modelled',
        note_ids: [],
        series: 'SH_STA_MORT',
        source_id: 1,
        upper: 546.78882,
        value: 378.79578,
        year: 2023,
      },
    ]);
    expect(only(answer.data.series)).toMatchObject({
      no_total_for: [],
      unit: 'Per 100,000 live births',
      updated: '2026-03-10',
    });
  });

  it('published as a bound is that bound, and no change is made from it', async () => {
    // Each of the three says "Obs_Value = <100;". The rows of 2019 and from 2023 on hold no figure.
    const answer = await ask({
      areas: ['Nauru'],
      end_year: 2025,
      series: ['AG_PRD_FIESMSN'],
      start_year: 2019,
    });
    const row = {
      area: 'Naoero',
      breakdown: {},
      m49: '520',
      nature: 'estimated',
      series: 'AG_PRD_FIESMSN',
      source_id: 1,
      status: 'Estimated value',
      value: null,
      value_text: '<100',
    };
    expect(answer.data.rows).toEqual([
      { ...row, note_ids: [1], period_covered: '2019-2021', year: 2020 },
      { ...row, note_ids: [2], period_covered: '2020-2022', year: 2021 },
      { ...row, note_ids: [3], period_covered: '2021-2023', year: 2022 },
    ]);
    const line = only(answer.data.lines);
    expect(line).not.toHaveProperty('change');
    expect(line.years_without_value).toEqual([2019, 2023, 2024, 2025]);
    expect(only(answer.data.series).unit).toBe('thousands');
  });

  it('in millions has the unit spelled out and the value in the base unit', async () => {
    const answer = await ask({ areas: ['Kenya'], series: ['GR_G14_XDC', 'DC_TOF_WASHL'] });
    expect(answer.data.rows).toMatchObject([
      { value: 2420600, value_scaled: 2_420_600_000_000, year: 2022 },
      { value: 2862960, value_scaled: 2_862_960_000_000, year: 2023 },
      { value: 169.116939, value_scaled: 169_116_939, year: 2015 },
      { value: 151.790429, value_scaled: 151_790_429, year: 2024 },
    ]);
    const [revenue, aid] = answer.data.series;
    expect(revenue).toMatchObject({ unit: 'million local currency' });
    expect(revenue).not.toHaveProperty('base_period');
    expect(aid).toMatchObject({ base_period: '2024', unit: 'million constant USD' });
    expect(answer.data.lines[1]?.change).toMatchObject({
      absolute: -17.32651,
      unit: 'million constant USD',
    });
  });

  it('says which period or day it is for when that is not the year', async () => {
    const answer = await ask({
      areas: ['Kenya'],
      series: ['SN_ITK_DEFC', 'SM_POP_REFG_OR'],
      start_year: 2024,
    });
    expect(answer.data.rows.map((row) => [row.year, row.period_covered, row.value])).toEqual([
      [2024, '2023-2025', 34.9],
      [2025, '31 December 2025', 22.93581],
      [2026, '30 June 2026', 22.25937],
    ]);
  });

  it('is never made of a year the source has only a placeholder for', async () => {
    // The row of 2025 is NaN: "A figure was not provided".
    const undernourished = { areas: ['Kenya'], series: ['SN_ITK_DEFC'] };
    const answer = await ask({ ...undernourished, end_year: 2025, start_year: 2023 });
    expect(valuesOf(answer)).toEqual([
      [2023, 36.4],
      [2024, 34.9],
    ]);
    expect(only(answer.data.lines).years_without_value).toEqual([2025]);
    const newest = await ask({ ...undernourished, latest_only: true });
    expect(valuesOf(newest)).toEqual([[2024, 34.9]]);
  });

  it('of a region is marked as an aggregate', async () => {
    const answer = await ask({ areas: ['World'], latest_only: true, series: ['SP_ACS_BSRVH2O'] });
    expect(only(answer.data.rows)).toMatchObject({
      area: 'World',
      m49: '1',
      nature: 'not applicable (aggregate)',
      value: 91.4683609,
    });
  });
});

describe('the categories', () => {
  shareTools(PUBLISHED);

  it('are all listed where the source has no total', async () => {
    const answer = await ask({ areas: ['Kenya'], series: ['SL_TLF_UEM'], start_year: 2022 });
    expect(answer.data.rows.map(({ breakdown, value }) => [breakdown.age, value])).toEqual([
      ['15 to 24 years old', 16.7],
      ['15 years old and over', 5.44],
      ['25 years old and over', 3.55],
    ]);
    expect(only(answer.data.series).no_total_for).toEqual(['age']);
    expect(answer.data.lines).toHaveLength(3);
  });

  it('come with the total first when the caller splits by them', async () => {
    const answer = await ask({
      areas: ['Kenya'],
      breakdown: ['sex'],
      series: ['SH_DYN_MORT'],
      start_year: 2024,
    });
    expect(answer.data.rows.map(({ breakdown, value }) => [breakdown, value])).toEqual([
      [{ age: 'under 5 years old' }, 38.84781015],
      [{ age: 'under 5 years old', sex: 'Female' }, 34.6771692],
      [{ age: 'under 5 years old', sex: 'Male' }, 42.7484691],
    ]);
    expect(only(answer.data.series).no_total_for).toEqual([]);
  });

  it('stand in the same order for every place', async () => {
    const answer = await ask({
      areas: ['Mexico', 'Malaysia', 'Albania'],
      breakdown: ['place'],
      latest_only: true,
      series: ['SP_TRN_PUBL'],
    });
    const facts = answer.data.rows.map((row) => [
      row.area,
      row.breakdown.place,
      row.year,
      row.value,
    ]);
    expect(facts).toEqual([
      ['Mexico', undefined, 2020, 30.7],
      ['Mexico', 'Ciudad de M\u{e9}xico (Mexico City)', 2020, 43.3],
      ['Malaysia', undefined, 2020, 74.1],
      ['Malaysia', 'Ipoh', 2020, 42.6],
      ['Malaysia', 'Kuala Lumpur', 2020, 76.5],
      ['Malaysia', 'Labuan (Victoria)', 2020, 17.5],
      ['Malaysia', 'Rawang', 2025, 57.2],
      ['Albania', 'Elbasan (Elbasani)', 2020, 58.3],
      ['Albania', 'Tiran\u{eb} (Tirana)', 2020, 63.6],
    ]);
  });

  it('of every dimension come with all', async () => {
    const answer = await ask({
      areas: ['Malaysia'],
      breakdown: ['all'],
      latest_only: true,
      series: ['SP_TRN_PUBL'],
    });
    // 12 rows for Malaysia, two of them for Rawang.
    expect(answer.data.total).toBe(11);
    expect(labelsOf(answer).slice(0, 5)).toEqual([
      'overall',
      'place: Ipoh',
      'place: Kuala Lumpur',
      'place: Labuan (Victoria)',
      'place: Rawang',
    ]);
    expect(labelsOf(answer)).toContain('sex: Male; place: Kuala Lumpur');
    expect(only(answer.data.series).no_total_for).toEqual([]);
  });

  it('of two dimensions without a total are both named', async () => {
    // The source has two categories called Primary education, so the code stands behind the name.
    const answer = await ask({ areas: ['Mexico'], latest_only: true, series: ['4.1.1'] });
    expect(answer.data.rows.map(({ breakdown, value, year }) => [breakdown, year, value])).toEqual([
      [{ category: 'Skill: Mathematics', education: 'Lower secondary education' }, 2022, 34.18],
      [{ category: 'Skill: Reading', education: 'Lower secondary education' }, 2022, 53.02],
      [{ category: 'Skill: Mathematics', education: 'Primary education (ISCED11_1)' }, 2019, 38],
      [{ category: 'Skill: Reading', education: 'Primary education (ISCED11_1)' }, 2019, 41.7],
    ]);
    expect(only(answer.data.series).no_total_for).toEqual(['education', 'category']);
  });

  it('never let a single city stand for its country', async () => {
    const answer = await ask({ areas: ['Nauru'], latest_only: true, series: ['SP_TRN_PUBL'] });
    expect(only(answer.data.rows)).toMatchObject({ breakdown: { place: 'Yaren' }, value: 78.1 });
    expect(only(answer.data.series).no_total_for).toEqual(['place']);
    expect(answer.text).toContain('no total for: place');
  });

  it('that never meet in an overall figure are named with their last years', async () => {
    // Judges in Kenya are counted by sex and by age, and no row is at the total of both.
    const answer = await ask({ areas: ['Kenya'], series: ['SG_DMK_JDC'] });
    const age = 'under 45 years old';
    const occupation = 'Registrars included in 2619 - Legal Professionals Not Elsewhere Classified';
    expect(answer.data).toMatchObject({
      missing_total: 1,
      outcome: 'no_data',
      rows: [],
      total: 0,
    });
    expect(only(answer.data.missing)).toEqual({
      area: 'Kenya',
      available_breakdowns: [
        { breakdown: { age, occupation: 'Judges' }, last_year: 2019 },
        { breakdown: { age, occupation }, last_year: 2019 },
        { breakdown: { occupation: 'Judges', sex: 'Female' }, last_year: 2024 },
        { breakdown: { occupation, sex: 'Female' }, last_year: 2019 },
        { breakdown: { occupation: 'Judges', sex: 'Male' }, last_year: 2024 },
        { breakdown: { occupation, sex: 'Male' }, last_year: 2019 },
      ],
      available_breakdowns_total: 6,
      m49: '404',
      reason: 'no_headline_row',
      series: 'SG_DMK_JDC',
    });
    expect(answer.notice).toContain('send breakdown with all, or where with one of its');
  });

  it('previews a missing headline and recovers every combination outside the requested years', async () => {
    const judges = { areas: ['Kenya'], series: ['SG_DMK_JDC'] };
    const preview = await ask({ ...judges, years: [2024], limit: 1 });
    expect(only(preview.data.missing)).toMatchObject({
      available_breakdowns: [
        { breakdown: { age: 'under 45 years old', occupation: 'Judges' }, last_year: 2019 },
      ],
      available_breakdowns_total: 6,
      reason: 'no_headline_row',
    });
    expect(preview.notice).toContain('sdg_query_data');
    expect(preview.notice).toContain('year filters');
    expect(preview.data).not.toHaveProperty('next_offset');
    const all = await ask({ ...judges, breakdown: ['all'], latest_only: true });
    expect(all.data.total).toBe(6);
  });

  it('are found by what that answer says to send', async () => {
    const judges = { areas: ['Kenya'], series: ['SG_DMK_JDC'] };
    const all = await ask({ ...judges, breakdown: ['all'] });
    expect(all.data).toMatchObject({ missing: [], total: 10 });
    expect(all.data.lines).toHaveLength(6);
    const one = await ask({ ...judges, where: { occupation: 'Judges', sex: 'Female' } });
    expect(valuesOf(one)).toEqual([
      [2019, 0.941],
      [2023, 1.08067],
      [2024, 1.03109],
    ]);
  });

  it('settled on do not depend on the years asked for', async () => {
    // The overall capacity is published for 2024 alone, its components from 2010 to 2024.
    const capacity = { areas: ['Mexico'], series: ['SH_IHR_CAPS'] };
    const answer = await ask({ ...capacity, end_year: 2023 });
    expect(answer.data).toMatchObject({ outcome: 'no_data', rows: [] });
    expect(only(answer.data.missing)).toMatchObject({
      m49: '484',
      reason: 'no_value_in_years',
      years_available: { first_year: 2024, last_year: 2024 },
    });
    expect(answer.notice).toContain('No value is published up to 2023.');
    expect(valuesOf(await ask(capacity))).toEqual([[2024, 79]]);
  });

  it.each(['both', 'Total', 'Female'])(
    'does not infer a missing sex split from where.sex %s',
    async (sex) => {
      const child = { areas: ['Kenya'], series: ['SH_DYN_MORT'], latest_only: true };
      const split = await ask({ ...child, breakdown: ['sex'], where: { sex: ' ' } });
      expect(split.data.total).toBe(3);
      expect(split.notice).toBe('');
      const pinned = await ask({ ...child, breakdown: ['sex', 'location'], where: { sex } });
      expect(only(pinned.data.rows).value).toBe(sex === 'Female' ? 34.6771692 : 38.84781015);
      expect(pinned.notice).not.toContain('split by sex');
      expect(pinned.notice).toContain('split by location');
      const remaining = await ask({ ...child, breakdown: ['all'], where: { sex, age: '0-4' } });
      expect(remaining.notice).toContain('any dimension left out of where');
    },
  );

  it('asked for in vain are said to have no figures', async () => {
    const answer = await ask({
      areas: ['Kenya'],
      breakdown: ['sex', 'location'],
      latest_only: true,
      series: ['SP_ACS_BSRVH2O', 'SI_POV_NAHC'],
    });
    // Water is split by location, poverty by neither.
    expect(answer.data.rows.map(({ breakdown, value }) => [breakdown.location, value])).toEqual([
      [undefined, 65.59659576],
      ['Rural', 55.59156799],
      ['Urban', 88.8872757],
      [undefined, 39.8],
    ]);
    expect(answer.notice).toMatch(/SP_ACS_BSRVH2O and SI_POV_NAHC [^.]*no figure split by sex/);
    expect(answer.notice).toMatch(/years SI_POV_NAHC [^.]*no figure split by location/);
  });
});

describe('places side by side', () => {
  shareTools(PUBLISHED);

  it('are said to be on different categories when they are', async () => {
    // Argentina publishes an urban rate alone, the others a national one.
    const answer = await ask({
      areas: ['Kenya', 'Argentina', 'Afghanistan'],
      latest_only: true,
      series: ['SI_POV_NAHC'],
    });
    expect(answer.data.rows.map(({ area, breakdown, value }) => [area, breakdown, value])).toEqual([
      ['Kenya', {}, 39.8],
      ['Argentina', { location: 'Urban' }, 38.1],
      ['Afghanistan', {}, 47.1],
    ]);
    expect(answer.notice).toContain('SI_POV_NAHC is on different categories in different places');
    expect(answer.notice).toContain('the total for Kenya and Afghanistan; "Urban" for Argentina.');
  });

  it('are not when only one of them has a figure, or the call splits by the dimension', async () => {
    const one = await ask({ areas: ['Argentina', 'Nauru'], series: ['SI_POV_NAHC'] });
    expect(one.notice).not.toContain('different categories');
    const split = await ask({
      areas: ['Kenya', 'Argentina'],
      breakdown: ['location'],
      series: ['SI_POV_NAHC'],
    });
    expect(split.notice).not.toContain('different categories');
  });

  it('are told apart when one has cities and the other a national figure', async () => {
    const answer = await ask({
      areas: ['Malaysia', 'Kenya', 'Nauru'],
      latest_only: true,
      series: ['SP_TRN_PUBL'],
    });
    expect(answer.notice).toMatch(
      /by place, the total for Malaysia; [^.]*without a total for Kenya and Naoero\./,
    );
  });

  it('cannot be compared in their own currencies, and the answer says so', async () => {
    const answer = await ask({
      areas: ['Kenya', 'Mexico'],
      latest_only: true,
      series: ['GR_G14_XDC'],
    });
    expect(answer.data.rows.map(({ area, value }) => [area, value])).toEqual([
      ['Kenya', 2862960],
      ['Mexico', 7157540],
    ]);
    expect(answer.notice).toContain("GR_G14_XDC is in each country's own currency");
    const alone = await ask({ areas: ['Kenya'], series: ['GR_G14_XDC'] });
    expect(alone.notice).toBe('');
  });

  it('of a group end with what decides its members', async () => {
    const membership = `Membership of Latin America and the Caribbean follows the UNSD M49 table as read on ${M49_RETRIEVED}. A recent change may not be in it.`;
    const AMERICAS = { latest_only: true, members_of: 'LAC', series: ['SI_POV_NAHC'] };
    // Kenya has a national rate, Argentina an urban one alone, and the rest of its region none.
    const series = ['SI_POV_NAHC', 'ER_MRN_MARIN'];
    const answer = await ask({ ...AMERICAS, areas: ['Kenya'], series });
    expect(readMarkdown(answer.notice)).toMatch(
      new RegExp(
        `^SI_POV_NAHC is on different categories .+ For a place missing with no_data, .+ publishes no observation for any place\\..* ${RegExp.escape(membership)}$`,
      ),
    );
    const past = await ask({ ...AMERICAS, limit: 5_001, offset: 90 });
    expect(readMarkdown(past.notice)).toMatch(
      new RegExp(`${RegExp.escape(membership)} offset 90 is past the end: .+ limit 5001 is above`),
    );
    // Read, and with a figure for none of them.
    const none = await ask({ ...AMERICAS, members_of: 'Polynesia' });
    expect(none.data.outcome).toBe('no_data');
    expect(none.notice).toMatch(/ Membership of Polynesia follows [^.]+\. A recent [^.]+ in it\.$/);
  });

  it.each<[string, QueryAnswer['data']['outcome'], QueryInput]>([
    ['the world', 'ok', { members_of: 'World', series: ['SI_POV_NAHC'] }],
    ['a list', 'ok', { areas: ['Kenya', 'Mexico'], series: ['SI_POV_NAHC'] }],
    // Nothing is read for these two.
    ['a group with too many series', 'choose_series', { members_of: 'LDCs', series: ['1.5.1'] }],
    ['a group nobody counts', 'no_data', { members_of: 'LDCs', series: ['ER_MRN_MARIN'] }],
  ])('of %s have no member list to speak of', async (_, outcome, input) => {
    const { data, notice } = await ask(input);
    expect(data.outcome).toBe(outcome);
    expect(notice).not.toMatch(/membership/i);
  });
});

describe('an answer over other sources', () => {
  const hosts = renewTools(PUBLISHED);
  const kenyan = { area: '404', series: 'SG_XPD_ESSRV' };
  const SPENDING = { areas: ['Kenya'], series: ['SG_XPD_ESSRV'] };

  it.each([{ years: [2009] }, { start_year: 2009, end_year: 2009 }])(
    'pages placeholder-only splits beside figures for %o',
    async (years) => {
      const rural = { ...kenyan, dims: { URBANISATION: 'R' } };
      hosts.sources.rows = [
        writeFigure({ ...kenyan, year: 2009 }),
        writeFigure({ ...rural, year: 2008 }),
        writeFigure({ ...rural, year: 2009, value: 'NaN', comment: 'Not published' }),
        writeFigure({ ...rural, year: 2010 }),
        writeFigure({ ...kenyan, dims: { URBANISATION: 'U' }, year: 2009, value: '' }),
      ];
      const input: QueryInput = { ...SPENDING, ...years, breakdown: ['location'], limit: 1 };
      const first = await ask(input);
      expect(first.data).toMatchObject({
        outcome: 'ok',
        total: 1,
        missing_total: 2,
        next_offset: 1,
      });
      expect(only(first.data.missing)).toEqual({
        area: 'Kenya',
        m49: '404',
        series: 'SG_XPD_ESSRV',
        breakdown: { location: 'Rural' },
        reason: 'no_value_in_years',
        source_note: 'Not published',
        years_available: { first_year: 2008, last_year: 2010 },
      });
      const next = await ask({ ...input, offset: 1 });
      expect(next.data.rows).toEqual([]);
      expect(next.data).not.toHaveProperty('next_offset');
      expect(only(next.data.missing)).toEqual({
        area: 'Kenya',
        m49: '404',
        series: 'SG_XPD_ESSRV',
        breakdown: { location: 'Urban' },
        reason: 'no_data',
      });
      expect(next.notice).not.toContain('For a place missing');
      expect((await ask({ ...input, offset: 2 })).notice).toContain('past the end');
      expect((await ask({ ...input, breakdown: [] })).data.missing).toEqual([]);
      const pinned = await ask({ ...input, where: { location: 'Rural' } });
      expect(only(pinned.data.missing)).not.toHaveProperty('breakdown');
      const longer = await ask({ ...SPENDING, breakdown: ['all'], years: [2008, 2009, 2010] });
      expect(longer.data.lines[1]?.years_without_value).toEqual([2009]);
      expect(longer.data.missing_total).toBe(1);
    },
  );

  it('does not invent a gap for an absent cell or a range beside a placeholder', async () => {
    const rural = { ...kenyan, dims: { URBANISATION: 'R' } };
    hosts.sources.rows = [
      writeFigure({ ...kenyan, year: 2009 }),
      writeFigure({ ...rural, year: 2009, value: 'NaN' }),
      writeFigure({ ...rural, year: 2009, value: 'NaN', lower: 1, upper: 2 }),
      writeFigure({ ...kenyan, dims: { URBANISATION: 'U' }, year: 2010 }),
    ];
    const answer = await ask({ ...SPENDING, breakdown: ['all'], years: [2009] });
    expect(answer.data.missing).toEqual([]);
    expect(answer.data.rows[1]?.value_text).toBe('1 to 2');
  });

  it('counts an overall row that holds no figure as none', async () => {
    hosts.sources.rows = [
      writeFigure({ ...kenyan, comment: 'Not published estimates', value: 'NaN', year: 2022 }),
      writeFigure({ ...kenyan, dims: { SEX: 'F' }, value: 12.5, year: 2021 }),
    ];
    const answer = await ask(SPENDING);
    expect(answer.data.outcome).toBe('no_data');
    expect(only(answer.data.missing)).toMatchObject({
      available_breakdowns: [{ breakdown: { sex: 'Female' }, last_year: 2021 }],
      available_breakdowns_total: 1,
      reason: 'no_headline_row',
    });
  });

  it('keeps very small and very large figures as published', async () => {
    hosts.sources.rows = [
      writeFigure({ ...kenyan, value: '9e-9', year: 2019 }),
      writeFigure({ ...kenyan, value: 0, year: 2020 }),
      writeFigure({ ...kenyan, value: '9.9E+9', year: 2021 }),
      writeFigure({ ...kenyan, value: -0.5, year: 2022 }),
    ];
    expect(valuesOf(await ask(SPENDING))).toEqual([
      [2019, 9e-9],
      [2020, 0],
      [2021, 9_900_000_000],
      [2022, -0.5],
    ]);
  });

  it('has no change between codes that the title explains', async () => {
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
    const answer = await ask({ areas: ['Kenya', 'World'], series: [series] });
    const [kenya, world] = answer.data.lines;
    expect(kenya).toMatchObject({
      m49: '404',
      years_covered: { first_year: 2017, last_year: 2024 },
    });
    expect(kenya).not.toHaveProperty('change');
    expect(world).toMatchObject({ change: { absolute: 48, percent: 145.45 }, m49: '1' });
  });

  it('has no change between the stages that a comment explains', async () => {
    listRangesAndScores(hosts.sources);
    hosts.sources.rows = linesOf('figures/figures.csv', 'SL_CPA_YEMP');
    const answer = await ask({ areas: ['Kenya', 'Mexico'], series: ['8.b.1'] });
    expect(valuesOf(answer)).toEqual([
      [2024, 1],
      [2025, 3],
      [2019, 3],
      [2025, 3],
    ]);
    expect(answer.data.lines).toHaveLength(2);
    for (const line of answer.data.lines) expect(line).not.toHaveProperty('change');
  });

  it('has a row for each range, whose year has a value, and no change', async () => {
    listRangesAndScores(hosts.sources);
    hosts.sources.rows = linesOf('figures/figures.csv', 'DI_ILL_IN');
    const answer = await ask({
      areas: ['Afghanistan'],
      breakdown: ['all'],
      series: ['DI_ILL_IN'],
    });
    const facts = answer.data.rows.map(({ lower, upper, value, value_text, year }) => [
      year,
      value,
      value_text,
      lower,
      upper,
    ]);
    expect(facts).toEqual([
      [2018, null, '1100 to 2100', 1100, 2100],
      [2019, null, '1100 to 2000', 1100, 2000],
      [2021, null, '1700 to 2500', 1700, 2500],
      [2023, null, '190 to 260', 190, 260],
    ]);
    expect(answer.data).toMatchObject({ missing: [], outcome: 'ok' });
    expect(only(answer.data.lines)).toMatchObject({
      years_covered: { first_year: 2018, last_year: 2023 },
      years_without_value: [2020, 2022],
    });
    expect(only(answer.data.lines)).not.toHaveProperty('change');
    expect(tablesOf(answer.text)[0]?.[3]).toMatchObject({
      'Published bound or range': '190 to 260',
      Year: '2023',
    });
    const mexico = await ask({
      areas: ['Mexico'],
      series: ['DI_ILL_IN'],
      where: { category: 'Illicit Financial Flows: Drug trafficking' },
    });
    // From 12,261 to 10,952: a number between two ends is a number.
    expect(only(mexico.data.lines).change).toMatchObject({ absolute: -1309 });
  });

  it('has a change without a percentage from zero', async () => {
    hosts.sources.rows = [
      writeFigure({ ...kenyan, value: 0, year: 2019 }),
      writeFigure({ ...kenyan, value: 4.2, year: 2020 }),
    ];
    const answer = await ask(SPENDING);
    expect(only(answer.data.lines).change).toEqual({
      absolute: 4.2,
      first_year: 2019,
      last_year: 2020,
      percent: null,
      unit: 'percentage points',
    });
  });

  it('names no source where that of a row is blank', async () => {
    hosts.sources.rows = [
      writeFigure({ ...kenyan, year: 2019 }),
      writeFigure({ ...kenyan, source: 'Ministry of Finance', year: 2020 }),
    ];
    const answer = await ask(SPENDING);
    expect(answer.data.rows.map(({ source_id }) => source_id)).toEqual([undefined, 1]);
    expect(answer.data.sources).toEqual([{ id: 1, text: 'Ministry of Finance' }]);
    expect(answer.data.citation).toMatch(/Sources: Ministry of Finance\.$/);
  });

  it('shows texts of the source as text, whatever they contain', async () => {
    const source =
      'Survey | 2nd round\n# Not a heading *or this* <b>bold</b> [link](https://e.org)';
    const comment = '| a | table |\n1. "quoted" & `code`\n\n### More';
    hosts.sources.rows = [writeFigure({ ...kenyan, comment, source })];
    const answer = await ask(SPENDING);
    expect(answer.data.sources).toEqual([{ id: 1, text: source }]);
    expect(answer.data.notes).toEqual([{ id: 1, text: comment }]);
    // Nothing of it is left to act as markdown.
    expect(answer.text).not.toMatch(/^# Not|^### More|^1\. "|(?<!\\)<b>|(?<!\\)\]\(https:\/\/e/m);
  });

  it('keeps both rows of a figure that is filed twice', async () => {
    hosts.sources.rows = [
      writeFigure({ ...kenyan, source: 'First office', value: 1 }),
      writeFigure({ ...kenyan, source: 'Second office', value: 2 }),
    ];
    const answer = await ask(SPENDING);
    expect(answer.data.rows.map(({ source_id, value }) => [value, source_id])).toEqual([
      [1, 1],
      [2, 2],
    ]);
  });

  it('is dated by the latest update of any row, on whichever page that is', async () => {
    const updatedInMay = writeFigure({ ...kenyan, year: 2019 }).replace('2026-03-24', '2026-05-01');
    hosts.sources.rows = [updatedInMay, writeFigure({ ...kenyan, year: 2020 })];
    for (const offset of [0, 1]) {
      const answer = await ask({ ...SPENDING, limit: 1, offset });
      expect(only(answer.data.series).updated).toBe('2026-05-01');
    }
  });

  it('tells two lines of a place apart when the source has one name for both categories', async () => {
    // Published figures of men in Mexico. Professionals are group 2 of ISCO-88 from 2002 to 2004 and
    // group 2 of ISCO-08 from 2010 on, and the source calls both "Professionals".
    const men = { area: '484', series: 'SL_EMP_EARN', unit: 'CUR_LCU' };
    const before = { AGE: 'Y_GE15', OCCUPATION: 'ISCO88_2', SEX: 'M' };
    const after = { ...before, OCCUPATION: 'ISCO08_2' };
    hosts.sources.rows = [
      writeFigure({ ...men, dims: before, value: 56.15, year: 2003 }),
      writeFigure({ ...men, dims: before, value: 56.64, year: 2004 }),
      writeFigure({ ...men, dims: after, value: 73.47, year: 2010 }),
      writeFigure({ ...men, dims: after, value: 70.1, year: 2013 }),
    ];
    const answer = await ask({
      areas: ['Mexico'],
      series: ['SL_EMP_EARN'],
      where: { occupation: 'Professionals' },
    });
    expect(answer.data.total).toBe(4);
    const names = answer.data.lines.map(({ breakdown }) => labelOf(breakdown));
    expect(new Set(names).size).toBe(names.length);
  });

  it('says so when every split was asked for and there is none', async () => {
    hosts.sources.rows = [writeFigure({ area: '484', series: 'SG_XPD_ESSRV', value: 40 })];
    const answer = await ask({ areas: ['Mexico'], breakdown: ['all'], series: ['SG_XPD_ESSRV'] });
    expect(answer.data.total).toBe(1);
    expect(readMarkdown(answer.notice)).toContain(
      'For these places and years SG_XPD_ESSRV has no figure split by any category.',
    );
  });

  it('names both units when a series has two, and makes no change from them', async () => {
    hosts.sources.rows = [
      writeFigure({ ...kenyan, value: 12, year: 2019 }),
      writeFigure({ ...kenyan, unit: 'NUMBER', value: 3400, year: 2020 }),
    ];
    const answer = await ask(SPENDING);
    expect(only(answer.data.series).unit).toMatch(/Percent.*Number/);
    expect(only(answer.data.lines)).not.toHaveProperty('change');
  });

  it('counts the places on one category when there are many', async () => {
    const totals = ['4', '404', '484', '520', '800', '458'];
    hosts.sources.rows = [
      ...totals.map((area) => writeFigure({ area, series: 'SG_XPD_ESSRV' })),
      writeFigure({ area: '32', dims: { URBANISATION: 'U' }, series: 'SG_XPD_ESSRV' }),
    ];
    const answer = await ask({ areas: [...totals, 'Argentina'], series: ['SG_XPD_ESSRV'] });
    expect(answer.notice).toContain('the total for 6 places; "Urban" for Argentina.');
  });
});
