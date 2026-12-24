/**
 * @fileoverview Tests for `sdg_rank_countries`: the order of the published figures on both surfaces,
 * an account of every country without a rank, and what to send next where nothing can be put in order.
 * The network is faked at `fetch`.
 * @module tests/mcp-server/tools/definitions/rank-countries.tool.test
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { rankCountriesTool } from '@/mcp-server/tools/definitions/rank-countries.tool.js';
import type { Reply } from '../../../helpers/fake-host.js';
import { readFixture } from '../../../helpers/fixtures.js';
import { figureCells, missingFrom, readMarkdown, tablesOf } from '../../../helpers/surfaces.js';
import {
  answerOf,
  type CallOptions,
  linesOf,
  refusalOf,
  renewTools,
  shareTools,
  type ToolHosts,
  useFakeTime,
  writeFigure,
} from '../../../helpers/tool-services.js';

const SECOND = 1_000;

/** Long enough for a request to fail and for both of its retries to fail too. */
const RETRIES = { ms: 4 * SECOND };

const DOWN: Reply = { body: 'Service Unavailable', status: 503 };

/** Public transport in every place that a fixture has it for. Some rows are in two of the files. */
const TRANSPORT = [
  ...new Set(
    [
      'tools/ranking.csv',
      'kenya.csv',
      'tools/figures.csv',
      'eleven-series.csv',
      'catalogue/cells.csv',
    ].flatMap((file) => linesOf(file, 'SP_TRN_PUBL')),
  ),
];

const PUBLISHED = [
  ...linesOf('tools/ranking.csv', 'SN_ITK_DEFC', 'SL_TLF_UEM'),
  ...linesOf('kenya.csv', 'SG_DMK_JDC', 'SI_POV_NAHC', 'GR_G14_XDC'),
  ...linesOf('tools/figures.csv', 'GR_G14_XDC', 'SH_DYN_MORT'),
  ...linesOf('fifty-places.csv', 'SI_POV_NAHC', 'SL_EMP_EARN'),
  ...linesOf('eleven-series.csv', 'AG_FPA_COMM', 'PD_AGR_LSFP', 'SI_RMT_COST_BC'),
  ...linesOf('catalogue/cells.csv', 'PD_AGR_LSFP', 'SG_DMK_JDC', 'SI_RMT_COST_BC'),
  ...linesOf('world.csv', 'VC_DTH_TOTPT'),
  ...TRANSPORT,
];

useFakeTime();

type Input = Parameters<typeof answerOf<typeof rankCountriesTool>>[1];
type Answer = Awaited<ReturnType<typeof answerOf<typeof rankCountriesTool>>>;
type Data = Answer['data'];
type Entry = Data['reference'][number] & Partial<Data['rows'][number]>;

/** The cells of a place, by column heading. */
const cellsOf = (entry: Entry): Record<string, string> => ({
  ...(entry.rank !== undefined && { Rank: String(entry.rank) }),
  Place: entry.area,
  M49: entry.m49,
  ...(entry.iso3 !== undefined && { ISO3: entry.iso3 }),
  ...(entry.source_id !== undefined && { 'Source id': String(entry.source_id) }),
  ...(entry.note_ids.length > 0 && { 'Note ids': entry.note_ids.join(', ') }),
  ...figureCells(entry),
});

/**
 * Every answer has to hold the same on both surfaces, each figure beside its own place, so each is
 * checked as it comes in. An empty list has no section of its own in the markdown, which is how a
 * total of 0 reads there. The notice is returned as a reader of the markdown sees it.
 */
async function rank(input: Input, options?: CallOptions): Promise<Answer> {
  const { data, notice, text } = await answerOf(rankCountriesTool, input, options);
  const shown = { ...data, notice: readMarkdown(notice) };
  expect(missingFrom(text, shown).filter((entry) => !/^\w*total\w* = 0$/.test(entry))).toEqual([]);
  expect({
    options: text.includes('### Options'),
    ranked: !text.includes('No country is ranked.'),
    unranked: text.includes('### No rank'),
  }).toEqual({
    options: data.options_total > 0,
    ranked: data.total_ranked > 0,
    unranked: data.not_ranked_total > 0,
  });
  expect(tablesOf(text)).toEqual(
    [data.rows, data.reference].filter((list) => list.length > 0).map((list) => list.map(cellsOf)),
  );
  return { data, notice: shown.notice, text };
}

const refuse = (input: Input, options?: CallOptions) =>
  refusalOf(rankCountriesTool, input, options);

/** Gives the catalogue the code list of places, which holds every code that the source uses. */
function listPlaces(hosts: ToolHosts): void {
  beforeAll(() => {
    const list = / *<structure:Codelist id="CL_CUST_BREAKDOWN"[\s\S]*?<\/structure:Codelist>\r?\n/;
    const { structure } = hosts.sources;
    expect(structure).toMatch(list);
    hosts.sources.structure = structure.replace(list, () => readFixture('ranking/place-codes.xml'));
  });
}

/** Every page of a call, from the first to the one without a `next_offset`. */
async function walk(input: Input): Promise<readonly Data[]> {
  const pages: Data[] = [];
  let offset: number | undefined = 0;
  while (offset !== undefined) {
    const { data }: Answer = await rank({ ...input, offset });
    pages.push(data);
    offset = data.next_offset;
  }
  return pages;
}

/** Rank, place and figure of each row. */
const orderOf = ({ data }: Answer) =>
  data.rows.map(({ area, rank, value, value_text }) => [rank, area, value ?? value_text]);

const referenceOf = ({ data }: Answer) =>
  data.reference.map(({ area, value, year }) => [area, value, year]);

const reasonsOf = ({ data }: Answer) =>
  data.not_ranked.map(({ area, last_year, reason }) => [
    area,
    reason,
    ...(last_year === undefined ? [] : [last_year]),
  ]);

/** The `where` that a notice proposes. */
function exampleIn({ notice }: Answer): Record<string, string> {
  const [example] = /\{.*\}/.exec(notice) ?? [];
  if (example === undefined) throw new Error(`There is no example in: ${notice}`);
  return JSON.parse(example) as Record<string, string>;
}

const HUNGER = 'SN_ITK_DEFC';
const JOBLESS = 'SL_TLF_UEM';
const ADULTS = '15 years old and over';

const FAO = 'Food and Agriculture Organization of the United Nations (FAO)';

describe('the order', () => {
  shareTools(PUBLISHED);

  it('comes with the year, the source, the World figure and the countries left out', async () => {
    const answer = await rank({ areas: ['Kenya', 'Chile', 'North Korea'], series: HUNGER });
    // Rows of 2024: Kenya 34.9, Chile "Obs_Value = <2.5;", World 8.1. North Korea has none after 2018.
    const estimate = { nature: 'estimated', status: 'Estimated value', year: 2024 };
    const average =
      '3-year average of the period 2023-2025. Estimates are based on projected values.';
    expect(answer.data).toEqual({
      breakdown_used: {},
      citation: `UNdata (https://data.un.org), Global SDG Indicators Database, United Nations Statistics Division. Series: Prevalence of undernourishment (SN_ITK_DEFC). Sources: ${FAO}.`,
      not_ranked: [
        {
          area: "Democratic People's Republic of Korea",
          last_year: 2018,
          m49: '408',
          reason: 'outside_window',
          source_note: 'NaN = A figure was not provided',
        },
      ],
      not_ranked_total: 1,
      notes: [
        { id: 1, text: average },
        { id: 2, text: `Obs_Value = <2.5;  ${average}` },
        { id: 3, text: 'Estimates are based on projected values.' },
      ],
      options: [],
      options_total: 0,
      order: 'highest',
      outcome: 'ok',
      reference: [
        {
          ...estimate,
          area: 'World',
          m49: '1',
          nature: 'not applicable (aggregate)',
          note_ids: [3],
          source_id: 1,
          value: 8.1,
        },
      ],
      resolved_areas: [
        { input: 'North Korea', m49: '408', name: "Democratic People's Republic of Korea" },
      ],
      rows: [
        {
          ...estimate,
          area: 'Kenya',
          iso3: 'KEN',
          m49: '404',
          note_ids: [1],
          period_covered: '2023-2025',
          rank: 1,
          source_id: 1,
          value: 34.9,
        },
        {
          ...estimate,
          area: 'Chile',
          iso3: 'CHL',
          m49: '152',
          note_ids: [2],
          period_covered: '2023-2025',
          rank: 2,
          source_id: 1,
          value: null,
          value_text: '<2.5',
        },
      ],
      series: {
        code: 'SN_ITK_DEFC',
        indicator: '2.1.1',
        metadata_urls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-02-01-01.pdf'],
        state: 'published',
        title: 'Prevalence of undernourishment',
        unit: 'Percent',
      },
      sources: [{ id: 1, text: FAO }],
      total_ranked: 2,
      unresolved_areas: [],
      window: { since_year: 2019 },
      years_in_ranking: { newest: 2024, oldest: 2024 },
    });
    expect(answer.text).toContain('Outcome: ok. 2 of 2 ranked countries on this page.');
    expect(answer.text).toContain('Order: highest first');
    expect(answer.text).toContain('latest figure since: 2019');
    expect(answer.text).toContain(
      '[Metadata-02-01-01.pdf](<https://unstats.un.org/sdgs/metadata/files/Metadata-02-01-01.pdf>)',
    );
  });

  // From the rows of 2024. A country at "<2.5" has a comment "Obs_Value = <2.5;" in place of a number.
  const HIGHEST_2024 = [
    [1, 'Madagascar', 41.8],
    [2, 'Zambia', 41],
    [3, 'Kenya', 34.9],
    [4, 'Nigeria', 22.2],
    [5, 'Uganda', 20.9],
    [6, 'United Republic of Tanzania', 19.1],
    [7, 'Albania', 5.6],
    [8, 'Mexico', 3.1],
    [9, 'French Polynesia', 2.6],
    [10, 'Algeria', '<2.5'],
    [10, 'Brazil', '<2.5'],
    [10, 'Chile', '<2.5'],
    [10, 'China', '<2.5'],
    [10, 'Mongolia', '<2.5'],
  ];

  it('of the whole world has each of its 250 countries, ranked or with a reason', async () => {
    const answer = await rank({ limit: 250, series: HUNGER });
    expect(orderOf(answer)).toEqual(HIGHEST_2024);
    expect(answer.data).toMatchObject({
      members_of: { kind: 'region', m49: '1', name: 'World' },
      not_ranked_total: 236,
      total_ranked: 14,
    });
    expect(answer.data).not.toHaveProperty('next_offset');
    const [first, ...others] = reasonsOf(answer);
    expect(first).toEqual(["Democratic People's Republic of Korea", 'outside_window', 2018]);
    expect(new Set(others.map(([, reason]) => reason))).toEqual(new Set(['no_data']));
    const places = [...answer.data.rows, ...answer.data.not_ranked].map(({ m49 }) => m49);
    expect(new Set(places).size).toBe(250);
  });

  it('is a page of twenty unless more are asked for', async () => {
    const answer = await rank({ series: HUNGER });
    expect(answer.data.rows).toHaveLength(14);
    expect(answer.data.not_ranked).toHaveLength(20);
    expect(answer.data.next_offset).toBe(20);
  });

  it('counts a bound as the number it names, tied with that number', async () => {
    // Rows of 2022: Mongolia and French Polynesia 2.5, Algeria, Chile and China <2.5, Brazil 3.4.
    const answer = await rank({ series: HUNGER, year: 2022 });
    expect(orderOf(answer)).toEqual([
      [1, 'Madagascar', 39.2],
      [2, 'Kenya', 36.2],
      [3, 'Zambia', 35.4],
      [4, 'Uganda', 24.3],
      [5, 'United Republic of Tanzania', 21.7],
      [6, 'Nigeria', 19.3],
      [7, 'Albania', 6.2],
      [8, 'Brazil', 3.4],
      [9, 'Mexico', 3.3],
      [10, 'Algeria', '<2.5'],
      [10, 'Chile', '<2.5'],
      [10, 'China', '<2.5'],
      [10, 'French Polynesia', 2.5],
      [10, 'Mongolia', 2.5],
    ]);
    expect(answer.data.window).toEqual({ year: 2022 });
    expect(answer.text).toContain('year: 2022');
  });

  it('from the lowest up skips the ranks after a tie, whose names stay in order', async () => {
    const answer = await rank({ order: 'lowest', series: HUNGER, year: 2022 });
    expect(orderOf(answer)).toEqual([
      [1, 'Algeria', '<2.5'],
      [1, 'Chile', '<2.5'],
      [1, 'China', '<2.5'],
      [1, 'French Polynesia', 2.5],
      [1, 'Mongolia', 2.5],
      [6, 'Mexico', 3.3],
      [7, 'Brazil', 3.4],
      [8, 'Albania', 6.2],
      [9, 'Nigeria', 19.3],
      [10, 'United Republic of Tanzania', 21.7],
      [11, 'Uganda', 24.3],
      [12, 'Zambia', 35.4],
      [13, 'Kenya', 36.2],
      [14, 'Madagascar', 39.2],
    ]);
    expect(answer.data.order).toBe('lowest');
    expect(answer.text).toContain('Order: lowest first');
  });

  it('is by the only category there is, named, with the bounds of each estimate', async () => {
    // Every row of under-five mortality is for "under 5 years old". Both countries have 2024.
    const answer = await rank({ series: 'SH_DYN_MORT' });
    expect(answer.data.breakdown_used).toEqual({ age: 'under 5 years old' });
    expect(answer.data.rows).toMatchObject([
      { area: 'Kenya', lower: 31.6641, upper: 47.6435, value: 38.84781015, year: 2024 },
      { area: 'Naoero', lower: 4.68489, upper: 15.374, value: 8.261405741, year: 2024 },
    ]);
    expect(answer.data.series?.unit).toBe('Per 1,000 live births');
    const girls = await rank({ series: 'SH_DYN_MORT', where: { sex: 'Female' } });
    expect(orderOf(girls)).toEqual([[1, 'Kenya', 34.6771692]]);
    expect(girls.data.breakdown_used).toEqual({ age: 'under 5 years old', sex: 'Female' });
    expect(reasonsOf(girls)[0]).toEqual(['Naoero', 'only_other_categories']);
  });

  it('goes by the sign of a figure too', async () => {
    // Wheat: Bolivia 0.69 in 2016, Afghanistan -0.57 and Namibia -1.64 in 2017.
    const answer = await rank({ series: 'AG_FPA_COMM', where: { product: 'wheat' } });
    expect(orderOf(answer)).toEqual([
      [1, 'Bolivia (Plurinational State of)', 0.69],
      [2, 'Afghanistan', -0.57],
      [3, 'Namibia', -1.64],
    ]);
    expect(answer.data.breakdown_used).toEqual({ product: 'Wheat' });
    expect(answer.text).toContain('category used: product: Wheat');
    // The source has no World figure for it.
    expect(answer.data.reference).toEqual([]);
  });

  it('has the unit and the year that constant prices are relative to', async () => {
    const answer = await rank({ areas: ['Nepal', 'Austria'], series: 'PD_AGR_LSFP' });
    expect(orderOf(answer)).toEqual([[1, 'Nepal', 26.71]]);
    expect(answer.data.series).toMatchObject({ base_period: '2017', unit: 'Constant PPP USD' });
    expect(answer.text).toContain('unit: Constant PPP USD · base period: 2017');
    // Its rows hold "NaN" in every year.
    expect(answer.data.not_ranked).toEqual([
      {
        area: 'Austria',
        m49: '40',
        reason: 'no_data',
        source_note: 'NaN = A figure was not provided',
      },
    ]);
  });
});

describe('the figures to compare with', () => {
  shareTools(PUBLISHED);

  it('are from the year of the countries, although the World has a later one', async () => {
    // World has 8.1 for 2024 and 7.8 for 2025, Sub-Saharan Africa 22.6 and 22.2.
    const answer = await rank({ members_of: 'Sub-Saharan Africa', series: HUNGER });
    expect(referenceOf(answer)).toEqual([
      ['World', 8.1, 2024],
      ['Sub-Saharan Africa', 22.6, 2024],
    ]);
    expect(answer.data.members_of).toEqual({
      kind: 'region',
      m49: '202',
      name: 'Sub-Saharan Africa',
    });
    expect(orderOf(answer)).toEqual([
      [1, 'Madagascar', 41.8],
      [2, 'Zambia', 41],
      [3, 'Kenya', 34.9],
      [4, 'Nigeria', 22.2],
      [5, 'Uganda', 20.9],
      [6, 'United Republic of Tanzania', 19.1],
    ]);
    // M49 has 53 countries and areas in the region.
    expect(answer.data.not_ranked_total).toBe(47);
    expect(answer.text).toContain('countries of: Sub-Saharan Africa (region, M49 202)');
    expect(answer.text).toContain('To compare with, not ranked');
  });

  it('are on every page', async () => {
    const pages = await walk({ limit: 2, members_of: '202', series: HUNGER, year: 2023 });
    expect(pages.length).toBeGreaterThan(3);
    for (const { reference } of pages) {
      expect(reference.map(({ area, value }) => [area, value])).toEqual([
        ['World', 8.5],
        ['Sub-Saharan Africa', 22.2],
      ]);
    }
  });

  it('have a region of areas among them, never in the order', async () => {
    const answer = await rank({
      areas: ['Sub-Saharan Africa', 'Kenya', 'World', 'Europe'],
      series: HUNGER,
    });
    expect(orderOf(answer)).toEqual([[1, 'Kenya', 34.9]]);
    expect(referenceOf(answer)).toEqual([
      ['World', 8.1, 2024],
      ['Sub-Saharan Africa', 22.6, 2024],
    ]);
    // The rows have nothing for Europe, and it was asked for by name.
    expect(reasonsOf(answer)).toEqual([['Europe', 'no_data']]);
    expect(answer.data).not.toHaveProperty('members_of');
    expect(answer.notice).toBe('');
  });

  it('are all there is when areas names regions only', async () => {
    const answer = await rank({ areas: ['Sub-Saharan Africa', 'World'], series: HUNGER });
    expect(answer.data).toMatchObject({
      not_ranked: [],
      outcome: 'no_data',
      rows: [],
      total_ranked: 0,
    });
    expect(answer.data).not.toHaveProperty('years_in_ranking');
    expect(referenceOf(answer)).toEqual([
      ['World', 7.8, 2025],
      ['Sub-Saharan Africa', 22.2, 2025],
    ]);
    expect(answer.notice).toBe(
      'areas names no country, and only countries are ranked. To rank the countries of one of these, send it in members_of: Sub-Saharan Africa and World.',
    );
    expect(answer.text).toContain('No country is ranked.');
  });

  it('do not send a place without a member list to members_of', async () => {
    const answer = await rank({ areas: ['Zanzibar'], series: HUNGER });
    expect(answer.notice).toBe('areas names no country, and only countries are ranked.');
    expect(reasonsOf(answer)).toEqual([[expect.stringContaining('Zanzibar'), 'no_data']]);
  });
});

describe('the years', () => {
  shareTools(PUBLISHED);

  const UNEMPLOYMENT = { series: JOBLESS, where: { age: ADULTS } };

  it('reach five back from the newest figure, and the notice tells them apart', async () => {
    const answer = await rank(UNEMPLOYMENT);
    // Kenya was last surveyed in 2022, the other four in 2024.
    expect(answer.data.rows.map(({ area, value, year }) => [area, value, year])).toEqual([
      ['Zambia', 5.67, 2024],
      ['Kenya', 5.44, 2022],
      ['Nigeria', 3.45, 2024],
      ['Mexico', 2.62, 2024],
      ['United Republic of Tanzania', 2.43, 2024],
    ]);
    expect(answer.data).toMatchObject({
      breakdown_used: { age: ADULTS },
      window: { since_year: 2019 },
      years_in_ranking: { newest: 2024, oldest: 2022 },
    });
    expect(answer.notice).toBe(
      "The figures are from 2022 to 2024, each the country's latest. Send year to rank one exact year. 2024 has a figure for the most of them, 4 of 5.",
    );
    expect(answer.text).toContain('oldest figure: 2022 · newest figure: 2024');
    expect(reasonsOf(answer).slice(0, 3)).toEqual([
      ['American Samoa', 'outside_window', 2010],
      ['Turkmenistan', 'outside_window', 2010],
      ['Afghanistan', 'no_data'],
    ]);
    expect(answer.text).toContain(
      'outside_window: American Samoa (M49 16), last figure 2010; Turkmenistan (M49 795), last figure 2010',
    );
  });

  it('are counted from the figures of the countries asked for', async () => {
    const answer = await rank({ ...UNEMPLOYMENT, areas: ['Turkmenistan', 'American Samoa'] });
    expect(orderOf(answer)).toEqual([
      [1, 'American Samoa', 9.2],
      [2, 'Turkmenistan', 4],
    ]);
    expect(answer.data.window).toEqual({ since_year: 2005 });
    expect(referenceOf(answer)).toEqual([['World', 6.28, 2010]]);
  });

  it('start where since_year says, with the fullest one named', async () => {
    const answer = await rank({ ...UNEMPLOYMENT, since_year: 2010 });
    expect(answer.data).toMatchObject({
      total_ranked: 7,
      window: { since_year: 2010 },
      years_in_ranking: { newest: 2024, oldest: 2010 },
    });
    // 2010 has Tanzania, Zambia, Mexico, Turkmenistan and American Samoa. 2022 and 2024 have four each.
    expect(answer.notice).toContain('2010 has a figure for the most of them, 5 of 7.');
    const thatYear = await rank({ ...UNEMPLOYMENT, year: 2010 });
    expect(orderOf(thatYear)).toEqual([
      [1, 'Zambia', 13.19],
      [2, 'American Samoa', 9.2],
      [3, 'Mexico', 5.3],
      [4, 'Turkmenistan', 4],
      [5, 'United Republic of Tanzania', 1.31],
    ]);
    expect(thatYear.notice).toBe('');
    expect(referenceOf(thatYear)).toEqual([['World', 6.28, 2010]]);
  });

  it('are the one that year names, for the World too', async () => {
    const answer = await rank({ ...UNEMPLOYMENT, year: 2022 });
    expect(answer.data.rows.map(({ year }) => year)).toEqual([2022, 2022, 2022, 2022]);
    expect(referenceOf(answer)).toEqual([['World', 5.25, 2022]]);
    // Tanzania has 2010 and 2024.
    expect(reasonsOf(answer)).toContainEqual([
      'United Republic of Tanzania',
      'outside_window',
      2024,
    ]);
  });

  it('without a figure for anyone leave the newest one of each, and say so', async () => {
    // The rows of 2025 hold "NaN" for every country and 7.8 for the World.
    const answer = await rank({ areas: ['Kenya', 'North Korea'], series: HUNGER, year: 2025 });
    expect(answer.data).toMatchObject({ outcome: 'no_data', rows: [], total_ranked: 0 });
    expect(answer.data).not.toHaveProperty('years_in_ranking');
    expect(answer.data.not_ranked).toEqual([
      {
        area: "Democratic People's Republic of Korea",
        last_year: 2018,
        m49: '408',
        reason: 'outside_window',
        source_note: 'NaN = A figure was not provided',
      },
      {
        area: 'Kenya',
        last_year: 2024,
        m49: '404',
        reason: 'outside_window',
        source_note: 'NaN = A figure was not provided',
      },
    ]);
    expect(referenceOf(answer)).toEqual([['World', 7.8, 2025]]);
    expect(answer.notice).toBe(
      "No country asked for has a figure for 2025. The newest is from 2024, and last_year in not_ranked gives each country's. Leave out year and since_year for the latest figures.",
    );
    const later = await rank({ areas: ['Kenya'], series: HUNGER, since_year: 2026 });
    expect(later.data.reference).toEqual([]);
    expect(later.notice).toContain('No country asked for has a figure since 2026.');
  });
});

describe('a measure that has categories only', () => {
  shareTools(PUBLISHED);

  const optionsOf = ({ data }: Answer) =>
    data.options.map(({ category, countries, dimension }) => [dimension, category, countries]);

  it('is not ranked until one is chosen from options', async () => {
    const answer = await rank({ series: JOBLESS });
    // Kenya, Mexico, Nigeria, Tanzania and Zambia have all three since 2019.
    expect(optionsOf(answer)).toEqual([
      ['age', '15 to 24 years old', 5],
      ['age', ADULTS, 5],
      ['age', '25 years old and over', 5],
    ]);
    expect(answer.data).toMatchObject({
      not_ranked: [],
      not_ranked_total: 0,
      options_total: 3,
      outcome: 'category_needed',
      reference: [],
      rows: [],
      total_ranked: 0,
      window: {},
    });
    expect(answer.notice).toMatch(
      /^SL_TLF_UEM has no overall figure by age\. Send where with one category for each dimension in options\. The most countries, 5, have a figure for \{"age":"[^"]+"\}\.$/,
    );
    expect(answer.text).toContain('- age: **15 to 24 years old**, countries: 5');
  });

  it('counts the countries of the year sent', async () => {
    // Turkmenistan and American Samoa have a figure for adults only.
    const answer = await rank({ series: JOBLESS, year: 2010 });
    expect(optionsOf(answer)).toEqual([
      ['age', ADULTS, 5],
      ['age', '15 to 24 years old', 3],
      ['age', '25 years old and over', 3],
    ]);
    expect(answer.data.window).toEqual({ year: 2010 });
    expect(exampleIn(answer)).toEqual({ age: ADULTS });
  });

  it.each([
    ['every country', {}],
    ['one year', { year: 2010 }],
    ['the years from one on', { since_year: 2010 }],
    ['a region', { members_of: 'Sub-Saharan Africa' }],
    ['named countries', { areas: ['Kenya', 'Mexico', 'Turkmenistan'] }],
    ['a country with old figures only', { areas: ['Turkmenistan'] }],
    ['a region in areas', { areas: ['Sub-Saharan Africa'] }],
  ])('ranks as many countries of %s as an option says', async (_, input) => {
    const first = await rank({ ...input, series: JOBLESS });
    expect(first.data.outcome).toBe('category_needed');
    expect(first.data.options).not.toEqual([]);
    // A region is not ranked itself, and the notice sends it to members_of.
    const next = 'areas' in input && first.notice.includes('send it in members_of');
    const places = next ? { members_of: input.areas[0] } : input;
    for (const { category, countries } of first.data.options) {
      const { data } = await rank({ ...places, series: JOBLESS, where: { age: category } });
      expect([category, data.total_ranked]).toEqual([category, countries]);
    }
    const { data } = await rank({ ...places, series: JOBLESS, where: exampleIn(first) });
    expect(first.notice).toMatch(new RegExp(`countries, ${data.total_ranked}, have`));
  });

  it('says so when no category has a figure in the years sent', async () => {
    const answer = await rank({ series: JOBLESS, year: 2011 });
    expect(answer.data.options.map(({ countries }) => countries)).toEqual([0, 0, 0]);
    expect(answer.notice).toBe(
      'SL_TLF_UEM has no overall figure by age. No country asked for has a figure in any category in the years sent: leave out year and since_year for the latest ones.',
    );
  });

  it('names the products with the most countries first', async () => {
    // Bolivia, Afghanistan and Namibia, whose rows are for wheat, maize, rice, millet and sorghum.
    const answer = await rank({ series: 'AG_FPA_COMM' });
    expect(optionsOf(answer)).toEqual([
      ['product', 'Wheat', 3],
      ['product', 'Maize', 2],
      ['product', 'Rice', 2],
      ['product', 'Millet', 1],
      ['product', 'Sorghum', 1],
    ]);
    expect(exampleIn(answer)).toEqual({ product: 'Wheat' });
  });

  it('says when no category is shared by two countries', async () => {
    // Remittances: each sending country has receiving countries of its own.
    const answer = await rank({ series: 'SI_RMT_COST_BC' });
    expect(answer.data.outcome).toBe('category_needed');
    expect(new Set(answer.data.options.map(({ countries }) => countries))).toEqual(new Set([1]));
    expect(answer.data.options.map(({ category }) => category)).toEqual([
      'Egypt',
      'India',
      'Namibia',
      'Nigeria',
      'Pakistan',
      'Ukraine',
    ]);
    expect(answer.notice).toBe(
      'SI_RMT_COST_BC has no overall figure by place. No category is shared by two of the countries asked for, so none puts them in order. Call sdg_query_data with breakdown all to see what each of them has.',
    );
    const india = await rank({ series: 'SI_RMT_COST_BC', where: { place: 'india' } });
    expect(orderOf(india)).toEqual([[1, 'Bahrain', 2.71]]);
    expect(india.data.breakdown_used).toEqual({ place: 'India' });
  });
});

describe('a measure whose overall figure the places asked for lack', () => {
  listPlaces(shareTools(PUBLISHED));

  const TRANSIT = 'SP_TRN_PUBL';

  it('is never ranked by a city', async () => {
    // Malaysia and Mexico have national figures. The others have cities, Andorra and Nauru one each.
    const answer = await rank({ limit: 250, series: TRANSIT });
    expect(orderOf(answer)).toEqual([
      [1, 'Malaysia', 74.1],
      [2, 'Mexico', 30.7],
    ]);
    expect(reasonsOf(answer).filter(([, reason]) => reason !== 'no_data')).toEqual(
      ['Afghanistan', 'Albania', 'Andorra', 'Angola', 'Kenya', 'Naoero', 'Uganda'].map((area) => [
        area,
        'only_other_categories',
      ]),
    );
    expect(answer.data.not_ranked_total).toBe(248);
  });

  it.each([
    ['several cities', ['Kenya', 'Uganda']],
    ['one city', ['Andorra']],
  ])('asks for a category where each place has %s', async (_, areas) => {
    const answer = await rank({ areas, series: TRANSIT });
    expect(answer.data).toMatchObject({
      not_ranked: [],
      options: [
        { category: 'Female', dimension: 'sex' },
        { category: 'Male', dimension: 'sex' },
      ],
      outcome: 'category_needed',
      reference: [],
      rows: [],
    });
    for (const option of answer.data.options) expect(option).not.toHaveProperty('countries');
    expect(answer.notice).toBe(
      'The figure of SP_TRN_PUBL without a breakdown is published for other places, and for none of those asked for: the source lists them with other categories only, which can be single cities, sites or partner countries. Call sdg_query_data with breakdown all to see which. options has the categories of the whole series, not all of which these places have.',
    );
  });

  it('offers the total only where the call had something else', async () => {
    const answer = await rank({
      areas: ['Kenya', 'Uganda'],
      series: TRANSIT,
      where: { sex: 'female' },
    });
    expect(answer.data.outcome).toBe('category_needed');
    expect(answer.data.options).toContainEqual({ category: 'Total', dimension: 'sex' });
    expect(answer.notice).toContain(
      'The figure of SP_TRN_PUBL for the categories in where is published for other places',
    );
    const total = await rank({ areas: ['Mexico'], series: TRANSIT, where: { sex: 'Total' } });
    expect(orderOf(total)).toEqual([[1, 'Mexico', 30.7]]);
  });

  it('leaves cities out of the notice when the series has none', async () => {
    // Argentina publishes an urban poverty rate only, Afghanistan and Kenya a national one.
    const answer = await rank({ areas: ['Argentina'], series: 'SI_POV_NAHC' });
    expect(answer.data.options).toEqual([{ category: 'Urban', dimension: 'location' }]);
    expect(answer.notice).toContain(
      'the source lists them with other categories only. Call sdg_query_data with breakdown all',
    );
    const urban = await rank({ series: 'SI_POV_NAHC', where: { location: 'urban' } });
    expect(orderOf(urban)).toEqual([[1, 'Argentina', 38.1]]);
    const national = await rank({ series: 'SI_POV_NAHC' });
    expect(orderOf(national)).toEqual([
      [1, 'Afghanistan', 47.1],
      [2, 'Kenya', 39.8],
    ]);
    expect(reasonsOf(national)[0]).toEqual(['Argentina', 'only_other_categories']);
  });

  it('ranks the places of a city that is named', async () => {
    const answer = await rank({ series: TRANSIT, where: { place: 'Nairobi' } });
    expect(orderOf(answer)).toEqual([[1, 'Kenya', 59.3]]);
    expect(answer.data.breakdown_used).toEqual({ place: 'Nairobi' });
    expect(reasonsOf(answer)).toContainEqual(['Malaysia', 'only_other_categories']);
  });
});

describe('a measure whose categories never meet in one figure', () => {
  listPlaces(shareTools(PUBLISHED));

  const JUDGES = 'SG_DMK_JDC';

  it('lists every dimension with a choice, without counts', async () => {
    // Kenya, Belarus and Lesotho count judges by sex, by age or by disability, each beside an occupation.
    const answer = await rank({ series: JUDGES });
    expect(answer.data.outcome).toBe('category_needed');
    expect(answer.data.options).toEqual([
      { category: 'Female', dimension: 'sex' },
      { category: 'Male', dimension: 'sex' },
      expect.objectContaining({ dimension: 'age' }),
      expect.objectContaining({ dimension: 'age' }),
      expect.objectContaining({ dimension: 'age' }),
      { category: 'Judges', dimension: 'occupation' },
      {
        category: 'Registrars included in 2619 - Legal Professionals Not Elsewhere Classified',
        dimension: 'occupation',
      },
      { category: 'Persons with disability', dimension: 'disability' },
      { category: 'Persons without disability', dimension: 'disability' },
    ]);
    expect(answer.notice).toMatch(
      /^No place has a figure of SG_DMK_JDC that is the overall one in every dimension at once\./,
    );
  });

  it('keeps what was sent in the example for the next call', async () => {
    const answer = await rank({ series: JUDGES, where: { age: ' ', sex: 'Female' } });
    // Judges: Kenya to 2024, Belarus and Lesotho to 2025. Registrars: Kenya in 2019, Lesotho to 2025.
    expect(answer.data.options).toEqual([
      { category: 'Judges', countries: 3, dimension: 'occupation' },
      {
        category: 'Registrars included in 2619 - Legal Professionals Not Elsewhere Classified',
        countries: 1,
        dimension: 'occupation',
      },
    ]);
    expect(exampleIn(answer)).toEqual({ occupation: 'Judges', sex: 'Female' });
    const women = await rank({ series: JUDGES, where: exampleIn(answer) });
    expect(orderOf(women)).toEqual([
      [1, 'Belarus', 1.256],
      [2, 'Lesotho', 1.07042],
      [3, 'Kenya', 1.03109],
    ]);
    expect(women.data.breakdown_used).toEqual({ occupation: 'Judges', sex: 'Female' });
  });

  it('promises no more for one category than it does', async () => {
    const first = await rank({ series: JUDGES });
    const next = await rank({ series: JUDGES, where: { sex: 'Female' } });
    // Occupation has no total either, so the sex alone does not settle it.
    expect(next.data.outcome).toBe('category_needed');
    expect(first.notice).not.toContain('the others settle by themselves');
  });

  it('says so when the categories sent are never published together', async () => {
    const where = { disability: 'Persons with disability', sex: 'Female' };
    const answer = await rank({ series: JUDGES, where });
    expect(answer.data).toMatchObject({ outcome: 'category_needed', rows: [] });
    expect(answer.notice).toBe(
      'No place has a figure of SG_DMK_JDC for the categories in where with the overall figure in every other dimension. Change where, or add a category from options for one more dimension.',
    );
    expect(answer.data.options).toContainEqual({ category: 'Total', dimension: 'sex' });
    expect(answer.data.options).toContainEqual({ category: 'Total', dimension: 'disability' });
    expect(answer.data.options).not.toContainEqual({ category: 'Total', dimension: 'age' });
  });

  it('is said to be for the world only where no country has any', async () => {
    const answer = await rank({ series: 'VC_DTH_TOTPT' });
    expect(answer.data).toMatchObject({
      not_ranked_total: 250,
      outcome: 'no_data',
      reference: [],
      total_ranked: 0,
      window: {},
    });
    expect(answer.data.series).not.toHaveProperty('unit');
    expect(answer.notice).toBe(
      'The source publishes VC_DTH_TOTPT for no country, only for the world or for regions and groups. sdg_query_data with breakdown all shows those figures.',
    );
  });
});

describe('figures that cannot be put in order', () => {
  shareTools(PUBLISHED);

  it.each([
    ['revenue', 'GR_G14_XDC', 'million local currency'],
    ['earnings', 'SL_EMP_EARN', 'Local currency'],
  ])('are the %s of countries, each in its own currency', async (_, series, unit) => {
    const answer = await rank({ series });
    expect(answer.data).toMatchObject({
      not_ranked: [],
      options: [],
      outcome: 'not_comparable',
      reference: [],
      rows: [],
      series: { unit },
      total_ranked: 0,
    });
    expect(answer.data).not.toHaveProperty('next_offset');
    expect(answer.notice).toBe(
      `${series} is in each country's own currency, so the order would follow the size of the currency unit. Nothing is ranked: call sdg_query_data for each country's own figures.`,
    );
  });
});

describe('the series', () => {
  shareTools(PUBLISHED);

  it('is chosen from a list when an indicator has several', async () => {
    const answer = await rank({ members_of: 'SSA', series: '2.1.1', year: 2022 });
    expect(answer.data).toMatchObject({
      members_of: { m49: '202' },
      options: [
        { code: 'SN_ITK_DEFC', title: 'Prevalence of undernourishment' },
        { code: 'SN_ITK_DEFCN', title: 'Number of undernourish people' },
      ],
      options_total: 2,
      outcome: 'choose_series',
      rows: [],
      window: { year: 2022 },
    });
    expect(answer.data).not.toHaveProperty('series');
    expect(answer.notice).toBe(
      'Indicator 2.1.1 has 2 published series, and a ranking takes one. Pick it from options and send its code in series.',
    );
    expect(answer.text).toContain('- **SN_ITK_DEFC** Prevalence of undernourishment');
  });

  it('is found by the number of an indicator that has one', async () => {
    const answer = await rank({ areas: ['Kenya'], series: '1.2.1' });
    expect(answer.data.series).toMatchObject({ code: 'SI_POV_NAHC', indicator: '1.2.1' });
    expect(orderOf(answer)).toEqual([[1, 'Kenya', 39.8]]);
  });

  it.each([
    ['small letters', 'sn_itk_defc'],
    ['spaces around it', '  SN_ITK_DEFC\n'],
  ])('is found by its code with %s', async (_, series) => {
    const answer = await rank({ areas: ['Kenya'], series });
    expect(answer.data.series?.code).toBe('SN_ITK_DEFC');
  });

  it('that nobody has figures for is answered with the published ones beside it', async () => {
    const answer = await rank({ members_of: 'SSA', series: 'ER_MRN_MARIN' });
    expect(answer.data).toMatchObject({
      members_of: { m49: '202' },
      not_ranked: [],
      not_ranked_total: 0,
      options: [
        {
          code: 'ER_MRN_MPA',
          title:
            'Average proportion of Marine Key Biodiversity Areas (KBAs) covered by protected areas',
        },
      ],
      options_total: 1,
      outcome: 'no_data',
      rows: [],
      series: { code: 'ER_MRN_MARIN', indicator: '14.5.1', state: 'no_data' },
    });
    expect(answer.data.series).not.toHaveProperty('unit');
    expect(answer.notice).toBe(
      'The source lists ER_MRN_MARIN and publishes no observation for any place. options names the published series of the same indicator.',
    );
    expect(answer.text).toContain('state: no_data');
  });

  it('that was retired comes with the reason of the source', async () => {
    const answer = await rank({ series: 'SG_POV_DOM' });
    expect(answer.data).toMatchObject({
      options: [],
      options_total: 0,
      outcome: 'no_data',
      series: { indicator: null, metadata_urls: [], state: 'retired' },
    });
    expect(answer.notice).toBe(
      'The source lists SG_POV_DOM and publishes no observation for any place. The reason it gives: This series has been retired following the 2020 Revision of the SDG Global Indicator Framework.',
    );
    expect(answer.text).toContain('Indicator: none · state: retired');
  });
});

describe('the places', () => {
  shareTools(PUBLISHED);

  it('are every country when none is named, and when the names are blank', async () => {
    const world = await rank({ members_of: 'World', series: HUNGER });
    const none = await rank({ series: HUNGER });
    const blank = await rank({
      areas: ['', '  '],
      members_of: ' ',
      series: HUNGER,
      where: { age: '', sex: '  ' },
    });
    expect(none.data).toEqual(world.data);
    expect(blank.data).toEqual(world.data);
    expect((await rank({ areas: [], series: HUNGER })).data).toEqual(world.data);
  });

  it('of areas are added to those of members_of, each country once', async () => {
    const answer = await rank({
      areas: ['Mexico', 'KEN', '404', ' kenya ', 'Sub-Saharan Africa'],
      members_of: 'Sub-Saharan Africa',
      series: HUNGER,
    });
    expect(orderOf(answer)).toEqual([
      [1, 'Madagascar', 41.8],
      [2, 'Zambia', 41],
      [3, 'Kenya', 34.9],
      [4, 'Nigeria', 22.2],
      [5, 'Uganda', 20.9],
      [6, 'United Republic of Tanzania', 19.1],
      [7, 'Mexico', 3.1],
    ]);
    expect(answer.data.not_ranked_total).toBe(47);
    expect(referenceOf(answer).map(([area]) => area)).toEqual(['World', 'Sub-Saharan Africa']);
  });

  it.each([
    ['capitals', 'SUB SAHARAN AFRICA'],
    ['a non-breaking hyphen', 'Sub\u{2011}Saharan Africa'],
    ['an en dash', 'Sub\u{2013}Saharan Africa'],
    ['curly quotes', '\u{201c}Sub-Saharan Africa\u{201d}'],
    ['a non-breaking space', 'Sub-Saharan\u{a0}Africa'],
    ['its abbreviation', 'SSA'],
    ['its M49 code', '202'],
  ])('of a region are found by its name with %s', async (_, members_of) => {
    const answer = await rank({ members_of, series: HUNGER });
    expect(answer.data.members_of?.m49).toBe('202');
    expect(answer.data.total_ranked).toBe(6);
  });

  it.each([
    ['a composed accent', 'C\u{f4}te d\u{2019}Ivoire'],
    ['a decomposed accent', 'Co\u{302}te d\u{2019}Ivoire'],
    ['no accent', "Cote d'Ivoire"],
    ['an everyday name', 'Ivory Coast'],
  ])('are found by a name with %s', async (_, area) => {
    const answer = await rank({ areas: [area, 'Kenya'], series: HUNGER });
    expect(reasonsOf(answer)).toEqual([["C\u{f4}te d'Ivoire", 'no_data']]);
    expect(answer.data.unresolved_areas).toEqual([]);
  });

  it('that cannot be settled are listed beside the ranking of the others', async () => {
    const answer = await rank({ areas: ['Congo', 'Kenya', 'Atlantis'], series: HUNGER });
    expect(orderOf(answer)).toEqual([[1, 'Kenya', 34.9]]);
    expect(answer.data.not_ranked).toEqual([]);
    expect(answer.data.unresolved_areas).toMatchObject([
      { candidates: [{ m49: '178' }, { m49: '180' }], input: 'Congo', reason: 'ambiguous' },
      { candidates: [], input: 'Atlantis', reason: 'unknown' },
    ]);
    expect(answer.text).toContain('### Places not settled');
  });

  it('that have no figure at all are said to have none', async () => {
    const listed = await rank({ areas: ['Austria'], series: 'PD_AGR_LSFP' });
    const absent = await rank({ areas: ['Kenya'], series: 'PD_AGR_LSFP' });
    for (const { data, notice } of [listed, absent]) {
      expect(data).toMatchObject({ not_ranked_total: 1, outcome: 'no_data', rows: [] });
      expect(notice).toBe(
        'The source has no figure of PD_AGR_LSFP for any country asked for. sdg_get_area_profile with a country and the topic shows related measures that do have data.',
      );
    }
    expect(listed.data.not_ranked[0]?.source_note).toBe('NaN = A figure was not provided');
    expect(absent.data.not_ranked).toEqual([{ area: 'Kenya', m49: '404', reason: 'no_data' }]);
  });
});

describe('a category', () => {
  shareTools(PUBLISHED);

  it.each([
    ['its label', '15 to 24 years old'],
    ['an en dash', '15\u{2013}24'],
    ['a hyphen', '15-24'],
    ['capitals', '15 TO 24 YEARS'],
    ['its code', 'Y15T24'],
  ])('of ages is found by %s', async (_, age) => {
    const answer = await rank({ series: JOBLESS, where: { age } });
    expect(answer.data.breakdown_used).toEqual({ age: '15 to 24 years old' });
    // Kenya in 2022, the others in 2024.
    expect(orderOf(answer)).toEqual([
      [1, 'Kenya', 16.7],
      [2, 'Zambia', 10.81],
      [3, 'Mexico', 5.7],
      [4, 'Nigeria', 5.45],
      [5, 'United Republic of Tanzania', 4.72],
    ]);
  });

  it.each(['15+', '15 and over', '15 years old and over'])(
    'of ages is found by %s',
    async (age) => {
      const answer = await rank({ series: JOBLESS, where: { age } });
      expect(answer.data.breakdown_used).toEqual({ age: ADULTS });
    },
  );

  it.each([
    ['without accents', 'ciudad de mexico', 'Mexico', 43.3],
    ['with a composed accent', 'Ciudad de M\u{e9}xico', 'Mexico', 43.3],
    ['with a decomposed accent', 'Ciudad de Me\u{301}xico', 'Mexico', 43.3],
    ['by the name in brackets', 'Mexico City', 'Mexico', 43.3],
    ['with a straight apostrophe', "N'dalatando", 'Angola', 15],
    ['with a curly apostrophe', 'N\u{2019}dalatando', 'Angola', 15],
  ])('that is a city is found %s', async (_, place, country, value) => {
    const answer = await rank({ series: 'SP_TRN_PUBL', where: { place } });
    expect(orderOf(answer)).toEqual([[1, country, value]]);
  });
});

describe('a call that cannot be answered', () => {
  const hosts = shareTools(PUBLISHED);

  /** For an input that is wrong whatever the source holds, so no request may be spent on it. */
  const refuseUnasked = async (input: Input) => {
    hosts.sources.news();
    const refusal = await refuse(input);
    expect(hosts.sources.news()).toEqual([]);
    return refusal;
  };

  it('for one year and a first year names both, and asks the source nothing', async () => {
    const refusal = await refuseUnasked({ series: HUNGER, since_year: 2015, year: 2020 });
    expect(refusal).toMatchObject({
      code: JsonRpcErrorCode.ValidationError,
      message: 'year 2020 and since_year 2015 ask for two different rankings.',
      reason: 'year_conflict',
      recovery: "Send year for one exact year, or since_year for each country's latest figure.",
    });
    expect(refusal.text).toContain('year 2020 and since_year 2015');
    expect(refusal.text).toContain('Send year for one exact year');
  });

  it.each(['sn_itk_defc', '\u{201c}SN_ITK_DEFC\u{201d}', '(SN_ITK_DEFC)', 'SN_ITK_DEFC,'])(
    'is not made by a series code written %j',
    async (series) => {
      expect((await rank({ series })).data.series?.code).toBe('SN_ITK_DEFC');
    },
  );

  it.each([
    ['a blank', '  ', 'series is blank.'],
    ['a misspelt code', 'SN_ITK_DEF', 'The source lists no series or indicator "SN_ITK_DEF".'],
    ['a number without an indicator', '3.1.9', 'The source lists no series or indicator "3.1.9".'],
    [
      'plain words',
      'under-5 mortality',
      'The source lists no series or indicator "under-5 mortality".',
    ],
    [
      'the number of a target',
      'Target 6.1',
      '"Target 6.1" is a target, and its indicator is 6.1.1.',
    ],
  ])('for %s in series leads to the search', async (_, series, message) => {
    expect(await refuse({ series })).toMatchObject({
      code: JsonRpcErrorCode.NotFound,
      message,
      reason: 'unknown_series',
      recovery: 'Call sdg_search_indicators with plain words to find the code.',
    });
  });

  it.each([
    [
      'a name in areas that fits two',
      { areas: ['Atlantis', 'Congo'] },
      [
        '"Atlantis" matches no place that has data.',
        '"Congo" fits several places: ',
        'Congo (M49 178)',
        'Democratic Republic of the Congo (M49 180)',
      ],
    ],
    [
      'a name in members_of that fits two',
      { areas: ['Kenya'], members_of: 'Micronesia' },
      [
        'members_of "Micronesia" fits several places: ',
        'Micronesia (M49 57)',
        'Micronesia (Federated States of) (M49 583)',
      ],
    ],
  ])('for %s names them with their codes', async (_, places, parts) => {
    const refusal = await refuseUnasked({ ...places, series: HUNGER });
    expect(refusal).toMatchObject({
      code: JsonRpcErrorCode.ValidationError,
      reason: 'ambiguous_area',
      recovery: 'Send the M49 code of the place you mean, as listed in the message.',
    });
    for (const part of parts) expect(refusal.message).toContain(part);
  });

  it.each([
    ['areas', { areas: ['Atlantis'] }, '"Atlantis" matches no place that has data.'],
    [
      'members_of',
      { members_of: 'Atlantis' },
      'members_of "Atlantis" matches no place that has data.',
    ],
  ])('for an unknown place in %s says how to find one', async (_, places, message) => {
    expect(await refuseUnasked({ ...places, series: HUNGER })).toMatchObject({
      code: JsonRpcErrorCode.NotFound,
      message,
      reason: 'unknown_area',
      recovery: 'Call sdg_list_reference with topic areas and a filter to find the name or code.',
    });
  });

  it.each([
    ['a country', 'Kenya', 'Kenya (M49 404)'],
    [
      'a group whose members are not published',
      '514',
      'Developed regions (Europe, Cyprus, Israel, Northern America, Japan, Australia & New Zealand) (M49 514)',
    ],
  ])('for %s in members_of says that it has no list', async (_, members_of, name) => {
    expect(await refuseUnasked({ members_of, series: HUNGER })).toMatchObject({
      code: JsonRpcErrorCode.ValidationError,
      message: `members_of "${members_of}" is ${name}, which has no list of member countries. Name it in areas to get its own figures.`,
      reason: 'no_member_list',
      recovery:
        'Call sdg_list_reference with topic area_groups to see the groups that can be expanded.',
    });
  });

  const UNKNOWN_BREAKDOWN = {
    code: JsonRpcErrorCode.ValidationError,
    reason: 'unknown_breakdown',
    recovery:
      'Use one of the categories listed in the message, or call sdg_describe_indicator with include all_categories for all of them.',
  };

  it('for a category that the series does not have lists those it has', async () => {
    const refusal = await refuse({ series: JOBLESS, where: { age: '90+', sex: 'female' } });
    expect(refusal).toMatchObject(UNKNOWN_BREAKDOWN);
    expect(refusal.message).toContain(
      'sex "female" fits nothing, because SL_TLF_UEM is not split by sex.',
    );
    const [, listed = ''] =
      /age "90\+" fits no category of SL_TLF_UEM\. It has: ([^.]+)\./.exec(refusal.message) ?? [];
    expect(listed.split('; ').toSorted()).toEqual([
      '"15 to 24 years old"',
      '"15 years old and over"',
      '"25 years old and over"',
    ]);
  });

  it('for an unknown city lists the cities, and none where there are none', async () => {
    const city = await refuse({ series: 'SP_TRN_PUBL', where: { place: 'Atlantis' } });
    expect(city).toMatchObject(UNKNOWN_BREAKDOWN);
    expect(city.message).toMatch(/^place "Atlantis" fits no category of SP_TRN_PUBL\. It has: /);
    expect(city.message).toContain('; "Nairobi"; ');
    expect(city.message).not.toMatch(/No breakdown|\bC\d\d\b/);
    const none = await refuse({ series: HUNGER, where: { place: 'Nairobi' } });
    expect(none).toMatchObject({
      ...UNKNOWN_BREAKDOWN,
      message: 'place "Nairobi" fits nothing, because SN_ITK_DEFC is not split by place.',
    });
  });

  it.each([
    ['limit', { limit: 0 }],
    ['offset', { offset: -1 }],
    ['order', { order: 'best' }],
    ['year', { year: 2020.5 }],
    ['areas', { areas: Array.from({ length: 51 }, () => 'Kenya') }],
    ['gender', { where: { gender: 'female' } }],
  ])('for a wrong %s names it', async (name, input) => {
    const refusal = await refuseUnasked({ series: HUNGER, ...input } as Input);
    expect(refusal.code).toBe(JsonRpcErrorCode.InvalidParams);
    expect(refusal.message).toContain(name);
  });
});

describe('the pages', () => {
  shareTools(PUBLISHED);

  it('walk both lists of places together until the longer one ends', async () => {
    const pages = await walk({ limit: 100, series: HUNGER });
    expect(pages.map(({ not_ranked, rows }) => [rows.length, not_ranked.length])).toEqual([
      [14, 100],
      [0, 100],
      [0, 36],
    ]);
    for (const page of pages) {
      expect(page).toMatchObject({
        not_ranked_total: 236,
        outcome: 'ok',
        total_ranked: 14,
        years_in_ranking: { newest: 2024, oldest: 2024 },
      });
    }
    const places = pages.flatMap(({ not_ranked, rows }) => [...rows, ...not_ranked]);
    expect(places).toHaveLength(250);
    expect(new Set(places.map(({ m49 }) => m49)).size).toBe(250);
  });

  it('go on while only the ranked countries have more, and cut through a tie', async () => {
    const areas = ['Chile', 'Algeria', 'China', 'Mongolia', 'Mexico', 'Kenya', 'North Korea'];
    const input = { areas, order: 'lowest', series: HUNGER, year: 2022 } as const;
    const pages = await walk({ ...input, limit: 3 });
    expect(pages.map(({ not_ranked, rows }) => [rows.length, not_ranked.length])).toEqual([
      [3, 1],
      [3, 0],
    ]);
    const rows = pages.flatMap((page) => page.rows);
    expect(rows.map(({ area, rank: place }) => [place, area])).toEqual([
      [1, 'Algeria'],
      [1, 'Chile'],
      [1, 'China'],
      [1, 'Mongolia'],
      [5, 'Mexico'],
      [6, 'Kenya'],
    ]);
  });

  it('number their own sources and notes, and cite no other', async () => {
    const where = { age: ADULTS };
    const second = await rank({ limit: 1, offset: 1, series: JOBLESS, where });
    expect(orderOf(second)).toEqual([[2, 'Kenya', 5.44]]);
    expect(second.data.sources).toEqual([
      { id: 1, text: 'HS - Continuous household survey' },
      { id: 2, text: 'ILO modelled estimates, Nov. 2025' },
    ]);
    expect(second.data.notes).toEqual([
      { id: 1, text: 'Repository: ILO-STATISTICS - Micro data processing' },
    ]);
    expect(second.data.rows[0]).toMatchObject({ note_ids: [1], source_id: 1 });
    expect(second.data.reference[0]).toMatchObject({ area: 'World', note_ids: [], source_id: 2 });
    expect(second.data.citation).toMatch(
      /Sources: HS - Continuous household survey; ILO modelled estimates, Nov\. 2025\.$/,
    );
    // The years are those of all pages, and so is the sentence on them.
    expect(second.data.years_in_ranking).toEqual({ newest: 2024, oldest: 2022 });
    expect(second.notice).toContain('from 2022 to 2024');
  });

  it('walk the categories and the series to choose from, each once', async () => {
    const ages = await walk({ limit: 2, series: JOBLESS });
    expect(ages.map(({ options }) => options.length)).toEqual([2, 1]);
    expect(
      new Set(ages.flatMap(({ options }) => options.map(({ category }) => category))).size,
    ).toBe(3);
    // Ten series on disasters stand under 1.5.1.
    const series = await walk({ limit: 4, series: '1.5.1' });
    expect(series.map(({ options }) => options.length)).toEqual([4, 4, 2]);
    expect(series.map(({ options_total }) => options_total)).toEqual([10, 10, 10]);
    expect(new Set(series.flatMap(({ options }) => options.map(({ code }) => code))).size).toBe(10);
  });

  it('past the end say how much there is', async () => {
    const places = await rank({ offset: 236, series: HUNGER });
    expect(places.data).toMatchObject({
      not_ranked: [],
      not_ranked_total: 236,
      outcome: 'ok',
      rows: [],
      total_ranked: 14,
    });
    expect(places.data).not.toHaveProperty('next_offset');
    expect(places.notice).toBe(
      'offset 236 is past the end: the longest list here has 236 entries.',
    );
    const last = await rank({ offset: 235, series: HUNGER });
    expect(last.data.not_ranked).toHaveLength(1);
    expect(last.notice).toBe('');
    const options = await rank({ offset: 3, series: JOBLESS });
    expect(options.data).toMatchObject({ options: [], options_total: 3 });
    expect(options.notice).toContain(
      'offset 3 is past the end: the longest list here has 3 entries.',
    );
  });

  it('serve the largest limit as it is, and lower one above it', async () => {
    const largest = await rank({ limit: 250, series: HUNGER });
    expect(largest.data).not.toHaveProperty('applied_limit');
    expect(largest.notice).toBe('');
    const above = await rank({ limit: 1_000, series: HUNGER });
    expect(above.data).toEqual({ ...largest.data, applied_limit: 250, notice: above.notice });
    expect(above.notice).toBe('limit 1000 is above the most this tool serves, so 250 was applied.');
  });

  it('refuse a limit above the cap where the operator wants it so', async () => {
    vi.stubEnv('SDG_CLAMP_LIMITS', 'false');
    vi.resetModules();
    try {
      const strict = await import('@/mcp-server/tools/definitions/rank-countries.tool.js');
      const refusal = await refusalOf(strict.rankCountriesTool, { limit: 251, series: HUNGER });
      expect(refusal.code).toBe(JsonRpcErrorCode.InvalidParams);
      expect(refusal.message).toContain('limit');
      expect(refusal.message).toContain('250');
    } finally {
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  });
});

describe('the source', () => {
  const hosts = renewTools(PUBLISHED);

  /** The requests since the last look, without those of the catalogue. */
  const newsOf = (series: string) => hosts.sources.news().filter((label) => label.includes(series));

  it('is asked for the categories, then for the figures of one, and once for both', async () => {
    await rank({ series: HUNGER });
    expect(newsOf(HUNGER)).toEqual([
      'coverage ..SN_ITK_DEFC............',
      'data ..SN_ITK_DEFC.._T._T._T._T._T._T._T._T._T._T._T',
    ]);
    await rank({ members_of: 'SSA', order: 'lowest', series: HUNGER, year: 2022 });
    expect(hosts.sources.news()).toEqual([]);
  });

  it('is asked for every category of a dimension without a total', async () => {
    await rank({ series: JOBLESS });
    expect(newsOf(JOBLESS)).toEqual([
      'coverage ..SL_TLF_UEM............',
      'data ..SL_TLF_UEM.._T.._T._T._T._T._T._T._T._T._T',
    ]);
  });

  it('is asked nothing more about a series that it publishes for nobody', async () => {
    await rank({ series: 'ER_MRN_MARIN' });
    expect(newsOf('ER_MRN_MARIN')).toEqual([]);
  });

  it.each(['version', 'coverage ..SN_ITK_DEFC', 'data'])(
    'that is down when asked for %s is reported as something to try again',
    async (start) => {
      hosts.sources.disturb = (label) => (label.startsWith(start) ? DOWN : undefined);
      expect(await refuse({ series: HUNGER }, RETRIES)).toMatchObject({
        code: JsonRpcErrorCode.ServiceUnavailable,
        reason: 'upstream_unavailable',
        recovery:
          'UNdata is not answering right now. Wait a minute and send the same call again; sdg_list_reference with topic goals or areas still works.',
        retryable: true,
      });
    },
  );

  it('that never answers ends the call within its time limit', async () => {
    hosts.sources.disturb = (label) => (label.startsWith('data') ? 'hang' : undefined);
    expect(await refuse({ series: HUNGER }, { ms: 55 * SECOND })).toMatchObject({
      code: JsonRpcErrorCode.Timeout,
      reason: 'upstream_timeout',
      recovery: 'Wait a few seconds and send the same call again.',
      retryable: true,
    });
  });

  it('that asks for a pause passes its length on', async () => {
    hosts.sources.disturb = (label) =>
      label.startsWith('data') ? { headers: { 'Retry-After': '120' }, status: 429 } : undefined;
    expect(await refuse({ series: HUNGER }, RETRIES)).toMatchObject({
      code: JsonRpcErrorCode.RateLimited,
      reason: 'upstream_rate_limited',
      recovery:
        'UNdata is limiting requests. Wait the number of seconds given in retryAfter, or one minute, then send the same call again.',
      retryable: true,
      retryAfter: 120,
    });
  });

  it('is no longer waited for once the caller cancels', async () => {
    const controller = new AbortController();
    hosts.sources.disturb = (label) => (label.startsWith('data') ? 'hang' : undefined);
    setTimeout(() => controller.abort(new Error('The user pressed stop.')), SECOND);
    const refusal = await refuse({ series: HUNGER }, { ms: SECOND, signal: controller.signal });
    expect(refusal.code).toBe(JsonRpcErrorCode.RequestCancelled);
    expect(refusal.message).toContain('The user pressed stop.');
    expect(refusal.reason).toBeUndefined();
  });
});

describe('a ranking of other sources', () => {
  const hosts = renewTools([]);

  const [KENYA, UGANDA, FRANCE, ITALY] = ['404', '800', '250', '380'] as const;
  const FOUR = ['Kenya', 'Uganda', 'France', 'Italy'];
  const series = 'IT_USE_II99';

  /** Position of the columns that `writeFigure` leaves alone. No field before them is ever quoted. */
  const COLUMNS = { BASE_PER: 21, NATURE: 22, UNIT_MULT: 19 } as const;

  const withColumn = (line: string, column: keyof typeof COLUMNS, value: string) =>
    line.split(',').with(COLUMNS[column], value).join();

  it('goes by the size of a figure, not by the number before its multiplier', async () => {
    const unit = 'NUMBER';
    hosts.sources.rows = [
      withColumn(writeFigure({ area: KENYA, series, unit, value: 3 }), 'UNIT_MULT', '3'),
      withColumn(writeFigure({ area: UGANDA, series, unit, value: 2 }), 'UNIT_MULT', '6'),
      writeFigure({ area: FRANCE, series, unit, value: 2_900 }),
    ];
    const answer = await rank({ areas: FOUR, series });
    const sizes = answer.data.rows.map(({ area, value, value_scaled }) => [
      area,
      value,
      value_scaled,
    ]);
    expect(sizes).toEqual([
      ['Uganda', 2, 2_000_000],
      ['Kenya', 3, 3_000],
      ['France', 2_900, undefined],
    ]);
  });

  it('gives figures of one size one rank, whatever their multipliers', async () => {
    const unit = 'NUMBER';
    hosts.sources.rows = [
      withColumn(writeFigure({ area: KENYA, series, unit, value: '1.005' }), 'UNIT_MULT', '3'),
      writeFigure({ area: UGANDA, series, unit, value: 1_005 }),
      writeFigure({ area: FRANCE, series, unit, value: 4 }),
    ];
    const answer = await rank({ areas: FOUR, series });
    expect(orderOf(answer)).toEqual([
      [1, 'Kenya', 1.005],
      [1, 'Uganda', 1_005],
      [3, 'France', 4],
    ]);
  });

  it('is refused where the units differ', async () => {
    hosts.sources.rows = [
      writeFigure({ area: KENYA, series, value: 3 }),
      writeFigure({ area: UGANDA, series, unit: 'NUMBER', value: 2 }),
    ];
    const answer = await rank({ areas: FOUR, series });
    expect(answer.data).toMatchObject({ outcome: 'not_comparable', rows: [], total_ranked: 0 });
    expect(answer.data.series?.unit?.split('; ').toSorted()).toEqual(['Number', 'Percent']);
    expect(answer.notice).toBe(
      "The figures of IT_USE_II99 are in units that differ between places. Nothing is ranked: call sdg_query_data for each country's own figures.",
    );
  });

  it('says so when it mixes surveys with estimates', async () => {
    const line = (area: string, nature: string) =>
      withColumn(writeFigure({ area, series }), 'NATURE', nature);
    hosts.sources.rows = [
      line(KENYA, 'E'),
      line(UGANDA, 'C'),
      line(FRANCE, 'C'),
      line(ITALY, '_X'),
      line('148', 'E'),
      line('724', 'C'),
      line('1', 'N'),
    ];
    const answer = await rank({ series });
    expect(answer.notice).toBe(
      'The ranking mixes figures of different nature: country data (3), estimated (2), and not stated (1).',
    );
    const two = await rank({ areas: ['Kenya', 'Uganda', 'France'], series });
    expect(two.notice).toBe(
      'The ranking mixes figures of different nature: country data (2) and estimated (1).',
    );
    const alike = await rank({ areas: ['Uganda', 'France'], series });
    expect(alike.notice).toBe('');
  });

  it('has the base periods of the figures it shows, every one of them', async () => {
    const line = (area: string, year: string) =>
      withColumn(writeFigure({ area, series, unit: 'CON_USD' }), 'BASE_PER', year);
    hosts.sources.rows = [line(KENYA, '2015'), line(UGANDA, '2015'), line(FRANCE, '2021')];
    const alike = await rank({ areas: ['Kenya', 'Uganda'], series });
    expect(alike.data.series?.base_period).toBe('2015');
    const mixed = await rank({ areas: FOUR, series });
    expect(mixed.data.series?.base_period?.split('; ').toSorted()).toEqual(['2015', '2021']);
  });

  it('counts a bound from above like one from below', async () => {
    hosts.sources.rows = [
      writeFigure({ area: KENYA, comment: 'Obs_Value = >95;', series, value: '' }),
      writeFigure({ area: UGANDA, series, value: 95 }),
      writeFigure({ area: FRANCE, series, value: 96 }),
    ];
    const answer = await rank({ areas: FOUR, series });
    expect(orderOf(answer)).toEqual([
      [1, 'France', 96],
      [2, 'Kenya', '>95'],
      [2, 'Uganda', 95],
    ]);
    // The comment is only how the source writes the bound, and no row names a source.
    expect(answer.data).toMatchObject({ notes: [], sources: [] });
    expect(answer.data.citation).not.toContain('Sources');
  });

  it('gives each reason for a country without a rank, in one order', async () => {
    hosts.sources.rows = [
      writeFigure({ area: ITALY, series, value: 7 }),
      writeFigure({ area: FRANCE, series, year: 2009 }),
      writeFigure({ area: FRANCE, comment: 'Withdrawn', series, value: 'NaN', year: 2019 }),
      writeFigure({ area: KENYA, dims: { SEX: 'F' }, series }),
      writeFigure({ area: KENYA, dims: { SEX: 'M' }, series }),
      writeFigure({ area: UGANDA, comment: 'Not published', series, value: 'NaN', year: 2018 }),
      writeFigure({ area: UGANDA, comment: 'Suppressed', series, value: 'NaN', year: 2020 }),
      // Regions: one named with an old figure, and the World with none in the years of the ranking.
      writeFigure({ area: '150', series, year: 2011 }),
      writeFigure({ area: '1', series, year: 2012 }),
    ];
    const answer = await rank({ areas: [...FOUR, 'Chad', 'Europe'], series });
    expect(orderOf(answer)).toEqual([[1, 'Italy', 7]]);
    expect(answer.data.window).toEqual({ since_year: 2015 });
    expect(answer.data.not_ranked).toEqual([
      { area: 'Europe', last_year: 2011, m49: '150', reason: 'outside_window' },
      {
        area: 'France',
        last_year: 2009,
        m49: '250',
        reason: 'outside_window',
        source_note: 'Withdrawn',
      },
      { area: 'Kenya', m49: '404', reason: 'only_other_categories' },
      { area: 'Chad', m49: '148', reason: 'no_data' },
      { area: 'Uganda', m49: '800', reason: 'no_data', source_note: 'Suppressed' },
    ]);
    expect(answer.data.reference).toEqual([]);
  });

  it('compares with a later World figure where there is no other', async () => {
    hosts.sources.rows = [
      writeFigure({ area: KENYA, series, year: 2020 }),
      writeFigure({ area: '1', series, value: 60, year: 2022 }),
      writeFigure({ area: '1', series, value: 61, year: 2023 }),
    ];
    const answer = await rank({ areas: ['Kenya'], series });
    expect(referenceOf(answer)).toEqual([['World', 61, 2023]]);
  });

  it('holds places that are no countries out, and Kosovo and Taiwan in', async () => {
    hosts.sources.rows = [
      writeFigure({ area: '412', series, value: 3 }),
      writeFigure({ area: '158', series, value: 2 }),
      // Zanzibar and Sub-Saharan Africa.
      writeFigure({ area: '836', series, value: 9 }),
      writeFigure({ area: '202', series, value: 8 }),
    ];
    const answer = await rank({ series });
    expect(answer.data.rows.map(({ iso3, m49, rank: place }) => [place, m49, iso3])).toEqual([
      [1, '412', 'XKX'],
      [2, '158', 'TWN'],
    ]);
    expect(answer.data.not_ranked_total).toBe(248);
    expect(answer.data.reference).toEqual([]);
    const named = await rank({ areas: ['Taiwan'], series });
    expect(orderOf(named)).toEqual([[1, 'Other non-specified areas in Eastern Asia', 2]]);
    expect(named.data.resolved_areas).toEqual([
      { input: 'Taiwan', m49: '158', name: 'Other non-specified areas in Eastern Asia' },
    ]);
  });

  it('tells two categories of one name apart by the code behind it', async () => {
    const line = (area: string, OCCUPATION: string, value: number) =>
      writeFigure({ area, dims: { OCCUPATION }, series, value });
    hosts.sources.rows = [
      line(KENYA, 'ISCO08_2', 1),
      line(UGANDA, 'ISCO08_2', 2),
      line(FRANCE, 'ISCO88_2', 3),
      line(ITALY, 'ISCO08_2612', 4),
    ];
    const answer = await rank({ areas: FOUR, series });
    expect(answer.data.options).toEqual([
      { category: 'Professionals (ISCO08_2)', countries: 2, dimension: 'occupation' },
      { category: 'Judges', countries: 1, dimension: 'occupation' },
      { category: 'Professionals (ISCO88_2)', countries: 1, dimension: 'occupation' },
    ]);
    expect(readMarkdown(answer.text)).toContain('Professionals (ISCO08_2)**, countries: 2');
    expect(exampleIn(answer)).toEqual({ occupation: 'Professionals (ISCO08_2)' });
    const chosen = await rank({ areas: FOUR, series, where: exampleIn(answer) });
    expect(orderOf(chosen)).toEqual([
      [1, 'Uganda', 2],
      [2, 'Kenya', 1],
    ]);
    // The name they share leaves both, so the answer offers the two again. A code picks one too.
    const label = await rank({ areas: FOUR, series, where: { occupation: 'Professionals' } });
    expect(label.data.outcome).toBe('category_needed');
    expect(label.data.options.map(({ category }) => category)).toEqual([
      'Professionals (ISCO08_2)',
      'Professionals (ISCO88_2)',
    ]);
    const byCode = await rank({ areas: FOUR, series, where: { occupation: 'ISCO88_2' } });
    expect(orderOf(byCode)).toEqual([[1, 'France', 3]]);
  });

  it('asks for one category in each dimension without a total', async () => {
    const line = (area: string, SEX: string, AGE: string) =>
      writeFigure({ area, dims: { AGE, SEX }, series });
    hosts.sources.rows = [
      line(KENYA, 'F', 'Y15T24'),
      line(KENYA, 'M', 'Y15T24'),
      line(KENYA, 'F', 'Y_GE25'),
      line(UGANDA, 'M', 'Y15T24'),
      line(FRANCE, 'F', 'Y_GE25'),
      line(ITALY, 'M', 'Y15T24'),
    ];
    const answer = await rank({ areas: FOUR, series });
    expect(answer.data.options).toEqual([
      { category: 'Male', countries: 3, dimension: 'sex' },
      { category: 'Female', countries: 2, dimension: 'sex' },
      { category: '15 to 24 years old', countries: 3, dimension: 'age' },
      { category: '25 years old and over', countries: 2, dimension: 'age' },
    ]);
    expect(answer.notice).toContain('IT_USE_II99 has no overall figure by sex and age.');
    expect(answer.notice).toContain('The most countries, 3, have a figure');
    expect(exampleIn(answer)).toEqual({ age: '15 to 24 years old', sex: 'Male' });
    const chosen = await rank({ areas: FOUR, series, where: exampleIn(answer) });
    expect(chosen.data.total_ranked).toBe(3);
    const half = await rank({ areas: FOUR, series, where: { sex: 'female' } });
    expect(half.data.outcome).toBe('category_needed');
    expect(exampleIn(half)).toEqual({ age: '25 years old and over', sex: 'female' });
  });

  it('settles the other dimensions beside the category sent, not before it', async () => {
    // Women have no figure for all ages, so the total of the series would leave them without a row.
    const age = { AGE: 'Y15T24' };
    hosts.sources.rows = [
      writeFigure({ area: KENYA, series, value: 9 }),
      writeFigure({ area: UGANDA, series, value: 8 }),
      writeFigure({ area: KENYA, dims: { ...age, SEX: 'F' }, series, value: 1 }),
      writeFigure({ area: UGANDA, dims: { ...age, SEX: 'F' }, series, value: 2 }),
    ];
    const answer = await rank({ areas: FOUR, series, where: { sex: 'Female' } });
    expect(orderOf(answer)).toEqual([
      [1, 'Uganda', 2],
      [2, 'Kenya', 1],
    ]);
    expect(answer.data.breakdown_used).toEqual({ age: '15 to 24 years old', sex: 'Female' });
  });

  it('decides on the categories of years without a figure too', async () => {
    // The total is in use, if only by a placeholder, so the women are not taken for everyone.
    hosts.sources.rows = [
      writeFigure({ area: KENYA, comment: 'Not published', series, value: 'NaN', year: 2010 }),
      writeFigure({ area: KENYA, dims: { SEX: 'F' }, series, value: 1 }),
      writeFigure({ area: UGANDA, dims: { SEX: 'F' }, series, value: 2 }),
    ];
    const answer = await rank({ areas: ['Kenya', 'Uganda'], series });
    expect(answer.data).toMatchObject({ breakdown_used: {}, rows: [], total_ranked: 0 });
    expect(answer.data.not_ranked).toContainEqual({
      area: 'Uganda',
      m49: '800',
      reason: 'only_other_categories',
    });
  });

  it('never takes the only city there is for its country', async () => {
    const dims = { CUST_BREAKDOWN: 'C01' };
    hosts.sources.rows = [writeFigure({ area: '20', dims, place: 'Andorra la Vella', series })];
    const answer = await rank({ areas: ['Andorra'], series });
    expect(answer.data).toMatchObject({
      options: [{ category: 'Andorra la Vella', countries: 1, dimension: 'place' }],
      outcome: 'category_needed',
      rows: [],
    });
    expect(exampleIn(answer)).toEqual({ place: 'Andorra la Vella' });
    const city = await rank({ areas: ['Andorra'], series, where: exampleIn(answer) });
    expect(orderOf(city)).toEqual([[1, 'Andorra', 1]]);
  });

  it('shows what the source writes, not what it would do as markdown', async () => {
    const source = 'Office | *Yearbook* [2020](https://example.org) <b>vol. 2</b>';
    const comment = 'First_line | a\nSecond line: `code`, 5 < 6 & more';
    hosts.sources.rows = [writeFigure({ area: KENYA, comment, series, source })];
    const answer = await rank({ areas: ['Kenya'], series });
    expect(answer.data.sources).toEqual([{ id: 1, text: source }]);
    expect(answer.data.notes).toEqual([{ id: 1, text: comment }]);
    // Neither the tag nor the link may stand there without a backslash before it.
    expect(answer.text).not.toMatch(/(?<!\\)<b>/);
    expect(answer.text).not.toMatch(/(?<!\\)\[2020/);
  });

  it('is of the number asked for when a series stands under several', async () => {
    const code = 'EN_MAT_DOMCMPT';
    hosts.sources.rows = [writeFigure({ area: KENYA, series: code })];
    const byNumber = await rank({ areas: ['Kenya'], series: 'Indicator 12.2.2' });
    expect(byNumber.data.series).toMatchObject({
      code,
      indicator: '12.2.2',
      metadata_urls: ['https://unstats.un.org/sdgs/metadata/files/Metadata-12-02-02.pdf'],
    });
    const byCode = await rank({ areas: ['Kenya'], series: code });
    expect(byCode.data.series?.indicator).toBe('8.4.2');
  });

  it('is of nothing for an indicator that has no published series', async () => {
    hosts.sources.coverage = hosts.sources.coverage.replace(
      / *<common:Value>ER_MRN_MPA<.*\r?\n/,
      '',
    );
    const answer = await rank({ series: '14.5.1' });
    expect(answer.data).toMatchObject({
      options: [],
      options_total: 0,
      outcome: 'no_data',
      series: { indicator: '14.5.1', state: 'no_data' },
    });
    expect(answer.notice).toMatch(/publishes no observation for any place\.$/);
  });

  it('pages the published series beside one that has no figures', async () => {
    hosts.sources.coverage = hosts.sources.coverage.replace(
      / *<common:Value>VC_DSR_MISS<.*\r?\n/,
      '',
    );
    const pages = await walk({ limit: 5, series: 'VC_DSR_MISS' });
    expect(pages.map(({ options }) => options.length)).toEqual([5, 4]);
    expect(pages.flatMap(({ options }) => options.map(({ code }) => code))).not.toContain(
      'VC_DSR_MISS',
    );
  });
});
