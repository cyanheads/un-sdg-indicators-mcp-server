/**
 * @fileoverview Tests for `sdg_rank_countries` with `baseline_year`: the order by change, the two
 * figures behind each one, what differs between them, and every reason for a country without a change
 * to rank. Levels are tested in `rank-countries.tool.test.ts`. The network is faked at `fetch`.
 * @module tests/mcp-server/tools/definitions/rank-countries-change.tool.test
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { beforeAll, describe, expect, it } from 'vitest';
import { M49_RETRIEVED } from '@/data/m49.generated.js';
import { getAreaProfileTool } from '@/mcp-server/tools/definitions/get-area-profile.tool.js';
import { listRangesAndScores } from '../../../helpers/listed-series.js';
import {
  type RankAnswer as Answer,
  type RankData as Data,
  exampleIn,
  type RankInput as Input,
  rank,
  reasonsOf,
  refuse,
  walk,
} from '../../../helpers/rank-answers.js';
import {
  answerOf,
  type LineSpec,
  linesOf,
  renewTools,
  shareTools,
  useFakeTime,
  writeFigure,
} from '../../../helpers/tool-services.js';

useFakeTime();

const CHILD_DEATHS = 'SH_DYN_MORT';
const ELECTRICITY = 'EG_ACS_ELEC';
const HUNGER = 'SN_ITK_DEFC';

/** Rank, place and change of each row. */
const changesOf = ({ data }: Answer) =>
  data.rows.map(({ area, change, rank: place }) => [place, area, change?.absolute]);

const percentagesOf = ({ data }: Answer) =>
  data.rows.map(({ area, change, rank: place }) => [place, area, change?.percent]);

describe('the order by change', () => {
  const hosts = shareTools([
    ...linesOf('ranking/change.csv', CHILD_DEATHS, ELECTRICITY),
    ...linesOf('tools/ranking.csv', HUNGER),
  ]);

  // Deaths per 1,000 live births in 2015 and 2024: South Sudan 240.7914176 and 96.71133475, North
  // Macedonia 11.1281095 and 2.803139377, Kenya 46.78631485 and 38.84781015, Mexico 16.58374586 and
  // 13.05224287, the World 42.87560309 and 37.36716592.
  const deaths = {
    areas: ['Kenya', 'Mexico', 'North Macedonia', 'South Sudan'],
    baseline_year: 2015,
    order: 'lowest',
    series: CHILD_DEATHS,
  } satisfies Input;

  it('puts the largest fall first and shows both figures', async () => {
    const answer = await rank(deaths);
    expect(changesOf(answer)).toEqual([
      [1, 'South Sudan', -144.08008285],
      [2, 'North Macedonia', -8.324970123],
      [3, 'Kenya', -7.9385047],
      [4, 'Mexico', -3.53150299],
    ]);
    expect(answer.data).toMatchObject({
      change_in: 'absolute',
      not_ranked: [],
      order: 'lowest',
      outcome: 'ok',
      total_ranked: 4,
      window: { baseline_year: 2015, since_year: 2019 },
      years_in_ranking: { newest: 2024, oldest: 2024 },
    });
    expect(answer.data.rows[2]).toEqual({
      area: 'Kenya',
      baseline: {
        lower: 42.602,
        nature: 'country data',
        note_ids: [],
        source_id: 1,
        upper: 51.5442,
        value: 46.78631485,
        year: 2015,
      },
      change: {
        absolute: -7.9385047,
        first_year: 2015,
        last_year: 2024,
        percent: -16.97,
        unit: 'Per 1,000 live births',
      },
      comparability: [],
      iso3: 'KEN',
      lower: 31.6641,
      m49: '404',
      nature: 'country data',
      note_ids: [],
      rank: 3,
      source_id: 1,
      upper: 47.6435,
      value: 38.84781015,
      year: 2024,
    });
    expect(answer.data.reference).toMatchObject([
      {
        area: 'World',
        baseline: { value: 42.87560309, year: 2015 },
        change: { absolute: -5.50843717, first_year: 2015, last_year: 2024, percent: -12.85 },
        comparability: [],
        value: 37.36716592,
      },
    ]);
    expect(answer.text).toContain('change since: 2015, absolute');
    // Every baseline is from 2015 and every last figure from 2024, and nothing differs between them.
    expect(answer.notice).toBe('');
  });

  it('in percent is relative to the baseline', async () => {
    const answer = await rank({ ...deaths, change_in: 'percent' });
    expect(percentagesOf(answer)).toEqual([
      [1, 'North Macedonia', -74.81],
      [2, 'South Sudan', -59.84],
      [3, 'Mexico', -21.29],
      [4, 'Kenya', -16.97],
    ]);
    expect(answer.data.change_in).toBe('percent');
    expect(answer.text).toContain('change since: 2015, in percent');
  });

  it('from the highest down puts the largest rise first', async () => {
    // Percent of people in 2015 and 2024: Kenya 41.6 and 77, Uganda 18.5 and 55.3, Tanzania 26.2 and
    // 52.4, Nauru 99 and 100, South Sudan 4.8 and 5.4.
    const areas = ['Kenya', 'Nauru', 'South Sudan', 'Tanzania', 'Uganda'];
    const answer = await rank({ areas, baseline_year: 2015, series: ELECTRICITY });
    expect(changesOf(answer)).toEqual([
      [1, 'Uganda', 36.8],
      [2, 'Kenya', 35.4],
      [3, 'United Republic of Tanzania', 26.2],
      [4, 'Naoero', 1],
      [5, 'South Sudan', 0.6],
    ]);
    expect(answer.data.rows[0]?.change?.unit).toBe('percentage points');
    // The figures of three went from country data to modelled or estimated ones.
    expect(
      answer.data.rows.map(({ area, comparability }) => [
        area,
        comparability?.map(({ kind }) => kind),
      ]),
    ).toEqual([
      ['Uganda', ['nature']],
      ['Kenya', ['nature']],
      ['United Republic of Tanzania', []],
      ['Naoero', ['nature']],
      ['South Sudan', []],
    ]);
    expect(answer.data.rows[1]?.comparability).toEqual([
      { detail: '2015: country data\n2024: modelled', kind: 'nature' },
    ]);
    expect(answer.notice).toContain(
      'For 3 of 5 ranked countries the source, its method or its notes differ between the two figures, or the series breaks: read comparability before calling the change real.',
    );
  });

  it('counts the countries with a difference on all pages', async () => {
    const areas = ['Kenya', 'Nauru', 'South Sudan', 'Tanzania', 'Uganda'];
    const last = await rank({
      areas,
      baseline_year: 2015,
      limit: 1,
      offset: 4,
      series: ELECTRICITY,
    });
    expect(changesOf(last)).toEqual([[5, 'South Sudan', 0.6]]);
    expect(last.notice).toContain('For 3 of 5 ranked countries');
    expect(last.text).not.toContain('What differs between the two figures');
  });

  it.each([
    [CHILD_DEATHS, ['Kenya', 'Mexico', 'South Sudan', 'World', 'Sub-Saharan Africa'], 2015],
    [CHILD_DEATHS, ['Kenya', 'World'], 2016],
    [ELECTRICITY, ['Kenya', 'Nauru', 'Uganda', 'World'], 2015],
  ])(
    'gives in %s for %s the change that a profile gives from %s',
    async (series, areas, baseline_year) => {
      const { data } = await rank({ areas, baseline_year, series });
      const places = [...data.rows, ...data.reference];
      expect(places).toHaveLength(areas.length);
      for (const place of places) {
        const profile = await answerOf(getAreaProfileTool, {
          area: place.m49,
          baseline_year,
          indicators: [series],
        });
        const [own] = profile.data.indicators.flatMap((indicator) => indicator.series);
        expect(place.change).toBeDefined();
        expect({ change: place.change, comparability: place.comparability }).toEqual({
          change: own?.change,
          comparability: own?.comparability,
        });
      }
    },
  );

  it('ends in the year sent, and starts before it', async () => {
    const answer = await rank({ ...deaths, year: 2018 });
    expect(answer.data.rows[0]).toMatchObject({
      area: 'South Sudan',
      baseline: { value: 240.7914176, year: 2015 },
      change: { absolute: -107.0759759, first_year: 2015, last_year: 2018 },
      value: 133.7154417,
      year: 2018,
    });
    expect(answer.data.window).toEqual({ baseline_year: 2015, year: 2018 });
    // 2018 is not the latest year there is.
    expect(answer.text).not.toMatch(/latest/);
  });

  it('is of the same pages as the level, and asks the source for nothing more', async () => {
    hosts.sources.news();
    await rank({ ...deaths, series: HUNGER });
    const change = hosts.sources.news();
    await rank({ series: HUNGER });
    expect(hosts.sources.news()).toEqual([]);
    expect(change.filter((label) => label.includes(HUNGER))).toHaveLength(2);
  });

  it('has a published bound at neither end', async () => {
    // Undernourishment in 2022 and 2024: 2.5 and <2.5 in Mongolia, 3.4 and <2.5 in Brazil, <2.5 and
    // <2.5 in Chile, 3.3 and 3.1 in Mexico.
    const areas = ['Brazil', 'Chile', 'Mexico', 'Mongolia'];
    const answer = await rank({ areas, baseline_year: 2022, series: HUNGER });
    expect(changesOf(answer)).toEqual([[1, 'Mexico', -0.2]]);
    expect(reasonsOf(answer)).toEqual([
      ['Brazil', 'bound', 2024],
      ['Chile', 'bound', 2024],
      ['Mongolia', 'bound', 2024],
    ]);
    expect(answer.notice).not.toContain('share the published bound');
  });

  it('stands beside a country named in a group, whatever keeps it from a rank', async () => {
    const answer = await rank({
      areas: ['Chile', 'North Korea', 'Kenya', '\u{c5}land Islands'],
      baseline_year: 2022,
      limit: 1,
      members_of: 'World',
      series: HUNGER,
    });
    expect(answer.data.named).toMatchObject([
      {
        area: 'Chile',
        baseline: { value: null, value_text: '<2.5', year: 2022 },
        comparability: [],
        last_year: 2024,
        reason: 'bound',
        value: null,
        value_text: '<2.5',
        year: 2024,
      },
      { area: "Democratic People's Republic of Korea", last_year: 2018, reason: 'outside_window' },
      { area: 'Kenya', baseline: { value: 36.2, year: 2022 }, change: { absolute: -1.3 }, rank: 7 },
      { area: '\u{c5}land Islands', reason: 'no_data' },
    ]);
    expect(answer.data.named?.[0]).not.toHaveProperty('change');
    expect(answer.data.named?.[1]).not.toHaveProperty('year');
  });
});

describe('a call that baseline_year does not fit', () => {
  const hosts = shareTools(linesOf('ranking/change.csv', CHILD_DEATHS));

  it.each([
    [2015, 2015],
    [2015, 2010],
  ])(
    'is refused for %s beside the year %s, before anything is read',
    async (baseline_year, year) => {
      hosts.sources.news();
      expect(await refuse({ baseline_year, series: CHILD_DEATHS, year })).toMatchObject({
        code: JsonRpcErrorCode.ValidationError,
        message: `baseline_year ${baseline_year} is not before year ${year}.`,
        reason: 'baseline_conflict',
        recovery:
          "Send a baseline_year earlier than year, or leave year out for each country's latest figure.",
      });
      expect(hosts.sources.news()).toEqual([]);
    },
  );

  it('is answered for a year that no figure is after', async () => {
    const areas = ['Kenya', 'Mexico', 'Austria'];
    const answer = await rank({ areas, baseline_year: 2100, series: CHILD_DEATHS });
    expect(answer.data).toMatchObject({
      outcome: 'no_data',
      total_ranked: 0,
      window: { baseline_year: 2100, since_year: 2019 },
    });
    expect(reasonsOf(answer)).toEqual([
      ['Kenya', 'no_baseline', 2024],
      ['Mexico', 'no_baseline', 2024],
      ['Austria', 'no_data'],
    ]);
    expect(answer.text).toContain('no_baseline: Kenya (M49 404), figure of 2024;');
    expect(answer.notice).toBe(
      'No country asked for has a change to rank from 2100 on, and not_ranked gives the reason for each. An earlier baseline_year can give some of them a first figure.',
    );
  });

  it.each<[string, Input]>([
    ['a ranking', { series: CHILD_DEATHS }],
    ['an empty one', { areas: ['Austria'], series: CHILD_DEATHS }],
    ['series to choose from', { series: '1.5.1' }],
    ['a series nobody has', { series: 'ER_MRN_MARIN' }],
  ])('is only for change_in without it, which is ignored in %s', async (_, input) => {
    const plain = await rank(input);
    const answer = await rank({ ...input, change_in: 'percent' });
    const ignored =
      'change_in applies only with baseline_year, so it was ignored and nothing here is ordered by change.';
    expect(answer.notice).toContain(ignored);
    expect({ ...answer.data, notice: undefined }).toEqual({ ...plain.data, notice: undefined });
    expect(answer.notice.replace(ignored, '').trim()).toBe(plain.notice);
  });
});

describe('a change of other sources', () => {
  const hosts = renewTools([]);

  const PLACES = {
    France: '250',
    Italy: '380',
    Kenya: '404',
    Mexico: '484',
    Peru: '604',
    Uganda: '800',
  } as const;
  type Place = keyof typeof PLACES;
  const ALL = Object.keys(PLACES) as Place[];
  const series = 'IT_USE_II99';

  /** Position of the columns that `writeFigure` leaves alone. No field before them is ever quoted. */
  const COLUMNS = { BASE_PER: 21, OBS_STATUS: 18, UNIT_MULT: 19 } as const;
  type Columns = Partial<Record<keyof typeof COLUMNS, string>>;

  const figure = (
    place: Place | 'World',
    year: number,
    value: number | string,
    { columns = {}, ...more }: Partial<LineSpec> & { readonly columns?: Columns } = {},
  ): string =>
    Object.entries(columns).reduce(
      (line, [column, text]) =>
        line
          .split(',')
          .with(COLUMNS[column as keyof typeof COLUMNS], text)
          .join(),
      writeFigure({
        area: place === 'World' ? '1' : PLACES[place],
        series,
        value,
        year,
        ...more,
      }),
    );
  const bound = (place: Place, year: number) =>
    figure(place, year, '', { comment: 'Obs_Value = <2.5;' });
  const range = (place: Place | 'World', year: number) =>
    figure(place, year, 'NaN', { lower: 10, upper: 20 });

  /** A place that goes from one value in 2015 to another in 2020. */
  const from = (place: Place, first: number, last: number, more?: Parameters<typeof figure>[3]) => [
    figure(place, 2015, first, more),
    figure(place, 2020, last, more),
  ];

  const byChange = (input: Partial<Input> = {}) =>
    rank({ areas: ALL, baseline_year: 2015, series, ...input });

  it('gives each reason for a country without a change to rank, in one order', async () => {
    hosts.sources.rows = [
      ...from('Italy', 1, 2),
      range('Kenya', 2015),
      range('Kenya', 2020),
      figure('Uganda', 2014, 5),
      figure('Uganda', 2016, 'NaN', { comment: 'Not published' }),
      figure('Uganda', 2020, 6),
      range('France', 2015),
      figure('France', 2020, 15),
      figure('Mexico', 2015, 3),
      figure('Mexico', 2020, 3, { columns: { UNIT_MULT: '3' } }),
      figure('Peru', 2009, 1),
    ];
    const answer = await byChange({ areas: [...ALL, 'Chad'], members_of: 'World' });
    expect(changesOf(answer)).toEqual([[1, 'Italy', 1]]);
    expect(answer.data.not_ranked.slice(0, 5)).toEqual([
      { area: 'Kenya', last_year: 2020, m49: '404', reason: 'range_only', value_text: '10 to 20' },
      { area: 'Uganda', last_year: 2020, m49: '800', reason: 'no_baseline' },
      { area: 'France', last_year: 2020, m49: '250', reason: 'bound' },
      { area: 'Mexico', last_year: 2020, m49: '484', reason: 'unit_differs' },
      { area: 'Peru', last_year: 2009, m49: '604', reason: 'outside_window' },
    ]);
    // Beside the reason, `named` has the figures there are.
    expect(
      answer.data.named?.map(({ area, baseline, change, comparability, reason, year }) => [
        area,
        reason ?? 'ranked',
        year,
        baseline?.year,
        change?.absolute,
        comparability !== undefined,
      ]),
    ).toEqual([
      ['France', 'bound', 2020, 2015, undefined, true],
      ['Italy', 'ranked', 2020, 2015, 1, true],
      ['Kenya', 'range_only', 2020, 2015, undefined, true],
      ['Mexico', 'unit_differs', 2020, 2015, undefined, true],
      ['Peru', 'outside_window', undefined, undefined, undefined, false],
      ['Uganda', 'no_baseline', 2020, undefined, undefined, false],
      ['Chad', 'no_data', undefined, undefined, undefined, false],
    ]);
  });

  it('is of two figures of one base period', async () => {
    const at = (BASE_PER: string) => ({ columns: { BASE_PER }, unit: 'CON_USD' });
    hosts.sources.rows = [
      ...from('Kenya', 100, 130, at('2015')),
      ...from('Uganda', 100, 120, at('2021')),
      figure('France', 2015, 100, at('2015')),
      figure('France', 2020, 110, at('2021')),
    ];
    const answer = await byChange({ areas: ['Kenya', 'Uganda', 'France'] });
    expect(changesOf(answer)).toEqual([
      [1, 'Kenya', 30],
      [2, 'Uganda', 20],
    ]);
    expect(reasonsOf(answer)).toEqual([['France', 'unit_differs', 2020]]);
    expect(answer.data.series?.base_period?.split('; ').toSorted()).toEqual(['2015', '2021']);
  });

  it('starts at the first figure from the year on, a bound or a range among them', async () => {
    hosts.sources.rows = [
      // The number of 2017 does not stand in for the figure of 2016.
      bound('Kenya', 2016),
      figure('Kenya', 2017, 3),
      figure('Kenya', 2020, 4),
      // A year listed without a figure is no start.
      figure('Uganda', 2015, 'NaN', { comment: 'Not published' }),
      figure('Uganda', 2018, 3),
      figure('Uganda', 2020, 5),
      ...from('Italy', 9, 9),
    ];
    const answer = await byChange({ areas: ['Kenya', 'Uganda', 'Italy'] });
    expect(changesOf(answer)).toEqual([
      [1, 'Uganda', 2],
      [2, 'Italy', 0],
    ]);
    expect(answer.data.rows[0]?.baseline?.year).toBe(2018);
    expect(reasonsOf(answer)).toEqual([['Kenya', 'bound', 2020]]);
  });

  describe('from a baseline of 0 or below', () => {
    const publish = () => {
      hosts.sources.rows = [
        ...from('France', 4, 5),
        ...from('Italy', 0, 0),
        ...from('Kenya', 0, 3),
        ...from('Mexico', -2, 3),
        ...from('Peru', 5, 5),
        ...from('Uganda', 4, 0),
      ];
    };

    it('is ranked by its amount', async () => {
      publish();
      const answer = await byChange();
      expect(changesOf(answer)).toEqual([
        [1, 'Mexico', 5],
        [2, 'Kenya', 3],
        [3, 'France', 1],
        [4, 'Italy', 0],
        [4, 'Peru', 0],
        [6, 'Uganda', -4],
      ]);
      // A percentage of 0 does not exist, and both surfaces say so.
      expect(answer.data.rows.map(({ change }) => change?.percent)).toEqual([
        250,
        null,
        25,
        null,
        0,
        -100,
      ]);
      expect(answer.data.not_ranked).toEqual([]);
    });

    it('is not ranked in percent', async () => {
      publish();
      const answer = await byChange({ change_in: 'percent', members_of: 'World' });
      expect(percentagesOf(answer)).toEqual([
        [1, 'France', 25],
        [2, 'Peru', 0],
        [3, 'Uganda', -100],
      ]);
      expect(reasonsOf(answer).slice(0, 4)).toEqual([
        ['Italy', 'baseline_not_positive', 2020],
        ['Kenya', 'baseline_not_positive', 2020],
        ['Mexico', 'baseline_not_positive', 2020],
        ['Afghanistan', 'no_data'],
      ]);
      // The change is known, and the caller asked for the country by name.
      expect(answer.data.named?.find(({ area }) => area === 'Mexico')).toMatchObject({
        change: { absolute: 5, percent: 250 },
        reason: 'baseline_not_positive',
      });
    });
  });

  it('goes by the size of the change, not by the number before its multiplier', async () => {
    const thousand = { columns: { UNIT_MULT: '3' }, unit: 'NUMBER' };
    hosts.sources.rows = [
      ...from('Kenya', 1, 3, thousand),
      ...from('Uganda', 100, 2_000, { unit: 'NUMBER' }),
      ...from('Italy', 100, 2_100, { unit: 'NUMBER' }),
    ];
    const answer = await byChange({ areas: ['Kenya', 'Uganda', 'Italy'] });
    expect(changesOf(answer)).toEqual([
      [1, 'Italy', 2_000],
      [1, 'Kenya', 2],
      [3, 'Uganda', 1_900],
    ]);
    expect(answer.data.rows[1]).toMatchObject({
      baseline: { value: 1, value_scaled: 1_000 },
      change: { unit: 'thousands' },
      value_scaled: 3_000,
    });
  });

  it('gives those that show one percentage one rank, also across two pages', async () => {
    hosts.sources.rows = [
      ...from('France', 10, 12),
      ...from('Italy', 100, 120),
      // 19.9973 and 20.0025, shown as 20.
      ...from('Kenya', 7_301, 8_761),
      ...from('Peru', 8_009, 9_611),
      ...from('Uganda', 10, 11),
    ];
    const areas = ALL.filter((place) => place !== 'Mexico');
    const pages = await walk({
      areas,
      baseline_year: 2015,
      change_in: 'percent',
      limit: 3,
      series,
    });
    const rows = pages.flatMap((page) => page.rows);
    expect(rows.map(({ area, change, rank: place }) => [place, area, change?.percent])).toEqual([
      [1, 'France', 20],
      [1, 'Italy', 20],
      [1, 'Kenya', 20],
      [1, 'Peru', 20],
      [5, 'Uganda', 10],
    ]);
  });

  it('says what the series states between the two figures', async () => {
    const source = 'Survey';
    hosts.sources.rows = [
      figure('Kenya', 2015, 1, { source }),
      figure('Kenya', 2017, 'NaN', { columns: { OBS_STATUS: 'B' }, comment: 'New frame', source }),
      figure('Kenya', 2020, 2, { source: 'Census' }),
      // A break in the first year or after the last figure is not between the two.
      figure('Uganda', 2015, 1, { comment: 'Break in series: 2015', source }),
      figure('Uganda', 2020, 3, { comment: 'Break in series: 2015', source }),
      figure('Uganda', 2021, 4, { comment: 'Break in series: 2021', source }),
    ];
    const answer = await byChange({ areas: ['Kenya'], year: 2020 });
    expect(answer.data.rows[0]?.comparability).toMatchObject([
      { detail: '2015: Survey\n2020: Census', kind: 'source' },
      { kind: 'series_break' },
    ]);
    expect(answer.data.sources).toEqual([
      { id: 1, text: 'Census' },
      { id: 2, text: 'Survey' },
    ]);
    expect(answer.data.citation).toMatch(/Sources: Census; Survey\.$/);
    expect(answer.notice).toBe(
      'Only Kenya is ranked, so its rank says nothing. Send members_of as well, such as World, and named shows where it stands. For the one ranked country the source, its method or its notes differ between the two figures, or the series breaks: read comparability before calling the change real.',
    );
  });

  it('is left out of a comparison that has none, whose figure stays', async () => {
    hosts.sources.rows = [...from('Kenya', 1, 2), figure('World', 2020, 7)];
    const alone = await byChange();
    expect(alone.data.reference).toEqual([
      { area: 'World', m49: '1', nature: 'country data', note_ids: [], value: 7, year: 2020 },
    ]);
  });

  it('compares with a range as it is, without a difference', async () => {
    hosts.sources.rows = [...from('Kenya', 1, 2), figure('World', 2016, 7), range('World', 2020)];
    const { data } = await byChange();
    expect(data.reference).toMatchObject([
      { area: 'World', baseline: { value: 7, year: 2016 }, value_text: '10 to 20' },
    ]);
    expect(data.reference[0]).not.toHaveProperty('change');
    expect(data.reference[0]).toHaveProperty('comparability');
  });

  describe('says in the notice', () => {
    const noticeOf = async (rows: readonly string[], input: Partial<Input> = {}) => {
      hosts.sources.rows = [...rows];
      return (await byChange(input)).notice;
    };
    const pair = (place: Place, first: number, last = 2020) => [
      figure(place, first, 1),
      figure(place, last, 2),
    ];

    const START = "Each change starts at the country's first figure from 2015 on:";
    it.each<[string, readonly string[], string]>([
      ['nothing when all start in the year', [...pair('Kenya', 2015), ...pair('Uganda', 2015)], ''],
      [
        'that some start later',
        [
          ...pair('Kenya', 2015),
          ...pair('Uganda', 2015),
          ...pair('Italy', 2018),
          ...pair('Peru', 2016),
        ],
        `${START} 2 of 4 start in 2015, the others up to 2018. The two figures are 2 to 5 years apart, and no change is scaled to one length.`,
      ],
      [
        'that one of two starts later',
        [...pair('Kenya', 2015), ...pair('Peru', 2016)],
        `${START} 1 of 2 starts in 2015, the other in 2016. The two figures are 4 to 5 years apart, and no change is scaled to one length.`,
      ],
      [
        'that several start in one later year',
        [...pair('Kenya', 2015), ...pair('Peru', 2016), ...pair('Italy', 2016)],
        `${START} 1 of 3 starts in 2015, the others in 2016. The two figures are 4 to 5 years apart, and no change is scaled to one length.`,
      ],
      [
        'that all start in one later year',
        [...pair('Kenya', 2019), ...pair('Peru', 2019)],
        `${START} all start in 2019. The two figures are 1 year apart for every country.`,
      ],
      [
        'that all start in several later years',
        [...pair('Kenya', 2017), ...pair('Peru', 2016)],
        `${START} none starts in 2015, and the first figures are from 2016 to 2017. The two figures are 3 to 4 years apart, and no change is scaled to one length.`,
      ],
      [
        'that the only one starts later',
        pair('Peru', 2016),
        "The change starts in 2016, at the country's first figure from 2015 on.",
      ],
    ])('%s', async (_, rows, notice) => {
      expect(await noticeOf(rows, { members_of: 'World' })).toBe(notice);
    });

    it('when the changes end, and a year for the most of them that is after every start', async () => {
      const notice = await noticeOf([
        // The most have a figure for 2015, and it is where they start.
        ...(['Kenya', 'Uganda', 'Italy', 'Peru'] as const).map((place) => figure(place, 2015, 1)),
        figure('Kenya', 2018, 2),
        figure('Uganda', 2018, 2),
        figure('Uganda', 2020, 3),
        figure('Italy', 2019, 3),
        figure('Peru', 2020, 3),
        // Nothing is subtracted from a bound, so it does not count for its year.
        bound('Italy', 2016),
        bound('Uganda', 2016),
        bound('Peru', 2016),
      ]);
      expect(notice).toBe(
        "The changes end between 2018 and 2020, each at the country's latest figure. Send year to end all of them in one year. 2020 has a figure for the most of them, 2 of 4.",
      );
      expect((await byChange({ year: 2020 })).data.total_ranked).toBe(2);
    });

    const NONE =
      'No country asked for has a change to rank from 2015 on, and not_ranked gives the reason for each.';
    const single = [figure('Kenya', 2020, 1), figure('Uganda', 2020, 1)];
    const older = figure('Uganda', 2012, 1);
    it.each<[string, readonly string[], Partial<Input>, string]>([
      ['without an earlier figure', single, {}, NONE],
      [
        'with an earlier one of some',
        [...single, older],
        {},
        `${NONE} An earlier baseline_year can give some of them a first figure.`,
      ],
      [
        'with an earlier one of the only country',
        [...single, older],
        { areas: ['Uganda'] },
        `${NONE} An earlier baseline_year can give it a first figure.`,
      ],
      [
        'beside a country with a range',
        [range('Kenya', 2020), figure('Uganda', 2020, 1)],
        {},
        NONE,
      ],
      ['in percent of 0', from('Kenya', 0, 1), { change_in: 'percent' }, NONE],
    ])('that there is nothing to rank %s', async (_, rows, input, notice) => {
      expect(await noticeOf(rows, input)).toBe(notice);
    });

    it.each<[string, readonly string[], Partial<Input>, RegExp]>([
      [
        'only ranges',
        [range('Kenya', 2015), range('Kenya', 2020)],
        {},
        /^For every country asked for that has a figure since 2015, the latest one is only a range/,
      ],
      [
        'no figure in the year sent',
        pair('Kenya', 2015),
        { year: 2019 },
        /^No country asked for has a figure for 2019\. The newest is from 2020/,
      ],
      ['no figure at all', [older], { areas: ['Kenya'] }, /^The source has no figure of/],
    ])('what a level would lack too: %s', async (_, rows, input, notice) => {
      expect(await noticeOf(rows, input)).toMatch(notice);
    });

    it('all of this at once, each for all pages', async () => {
      const notice = await noticeOf(
        [
          ...from('Kenya', 1, 2, { source: 'Survey' }),
          figure('Uganda', 2017, 1, { source: 'Survey' }),
          figure('Uganda', 2019, 5, { source: 'Census' }),
          ...from('Mexico', 1, 9),
        ],
        { areas: ['Mexico', 'Kenya'], limit: 300, members_of: 'Sub-Saharan Africa', offset: 99 },
      );
      expect(notice).toBe(
        [
          'Mexico is not in Sub-Saharan Africa and is ranked with its countries, which moves the ranks after it.',
          `${START} 2 of 3 start in 2015, the other in 2017. The two figures are 2 to 5 years apart, and no change is scaled to one length.`,
          "The changes end between 2019 and 2020, each at the country's latest figure. Send year to end all of them in one year. 2020 has a figure for the most of them, 2 of 3.",
          'For 1 of 3 ranked countries the source, its method or its notes differ between the two figures, or the series breaks: read comparability before calling the change real.',
          `Membership of Sub-Saharan Africa follows the UNSD M49 table as read on ${M49_RETRIEVED}. A recent change may not be in it.`,
          'offset 99 is past the end: the longest list here has 51 entries.',
          'limit 300 is above the most this tool serves, so 250 was applied.',
        ].join(' '),
      );
    });
  });

  it('is counted for each category to choose from', async () => {
    const female = { dims: { SEX: 'F' } };
    const male = { dims: { SEX: 'M' } };
    hosts.sources.rows = [
      ...from('Kenya', 1, 2, female),
      ...from('Uganda', 0, 2, female),
      ...from('Italy', 1, 2, male),
      figure('Kenya', 2020, 5, male),
      figure('Uganda', 2020, 5, male),
      figure('France', 2020, 5, male),
    ];
    const countsOf = ({ data }: Answer) =>
      data.options.map(({ category, countries }) => [category, countries]);
    const level = await rank({ areas: ALL, series });
    expect(countsOf(level)).toEqual([
      ['Male', 4],
      ['Female', 2],
    ]);
    const change = await byChange();
    expect(change.data).toMatchObject({ change_in: 'absolute', window: { baseline_year: 2015 } });
    expect(countsOf(change)).toEqual([
      ['Female', 2],
      ['Male', 1],
    ]);
    expect(change.notice).toBe(
      `${series} has no overall figure by sex. Send where with one category for each dimension in options. The most countries, 2, have a change to rank from 2015 on for {"sex":"Female"}.`,
    );
    const chosen = await byChange({ where: exampleIn(change) });
    expect(chosen.data.total_ranked).toBe(2);
    const percent = await byChange({ change_in: 'percent' });
    expect(countsOf(percent)).toEqual([
      ['Female', 1],
      ['Male', 1],
    ]);
    expect(percent.notice).toBe(
      `${series} has no overall figure by sex. No category has a change to rank from 2015 on for more than one of the countries asked for, so none puts them in order. Call sdg_query_data with breakdown all to see what each of them has.`,
    );
    const late = await byChange({ baseline_year: 2020 });
    expect(late.notice).toBe(
      `${series} has no overall figure by sex. No country asked for has a change to rank from 2020 on in any category: send an earlier baseline_year, or leave it out to rank by the figures themselves.`,
    );
    // Without a figure in the year sent, no baseline helps.
    const absent = await byChange({ year: 2030 });
    expect(absent.notice).toBe(
      `${series} has no overall figure by sex. No country asked for has a figure that can be ranked in any category in the years sent: leave out year and since_year for the latest ones.`,
    );
  });

  it.each([2015, 1960])(
    'advises no earlier year than %i where none gives a change in any category',
    async (baseline_year) => {
      hosts.sources.rows = [
        figure('Kenya', 2020, 5, { dims: { SEX: 'F' } }),
        figure('Uganda', 2020, 5, { dims: { SEX: 'M' } }),
        // Nothing is subtracted from a bound.
        figure('Uganda', 2012, '', { comment: 'Obs_Value = <2.5;', dims: { SEX: 'M' } }),
      ];
      const { data, notice } = await byChange({ baseline_year });
      expect(data.outcome).toBe('category_needed');
      expect(notice).toBe(
        `${series} has no overall figure by sex. No country asked for has a change to rank from ${baseline_year} on in any category, and no earlier baseline_year gives one: leave it out to rank by the figures themselves.`,
      );
    },
  );

  it.each<[string, Data['outcome'], Input]>([
    ['series to choose from', 'choose_series', { series: '1.5.1' }],
    ['a series nobody has', 'no_data', { series: 'ER_MRN_MARIN' }],
    ['a category to choose', 'category_needed', { series: 'SL_TLF_UEM' }],
    ['two units', 'not_comparable', { series: 'SG_XPD_ESSRV' }],
    ['national currencies', 'not_comparable', { change_in: 'percent', series: 'SL_EMP_EARN' }],
    ['no country', 'no_data', { areas: ['Europe'], series }],
  ])('is said to be asked for with %s too', async (_, outcome, input) => {
    hosts.sources.rows = [
      ...from('Uganda', 1, 2),
      ...from('Uganda', 1, 2, { dims: { AGE: 'Y15T24' }, series: 'SL_TLF_UEM' }),
      ...from('Uganda', 1, 2, { dims: { AGE: 'Y_GE25' }, series: 'SL_TLF_UEM' }),
      ...from('Uganda', 1, 2, { series: 'SG_XPD_ESSRV' }),
      ...from('Kenya', 1, 2, { series: 'SG_XPD_ESSRV', unit: 'NUMBER' }),
      ...from('Kenya', 1, 2, { series: 'SL_EMP_EARN', unit: 'CUR_LCU' }),
    ];
    const { data, notice } = await rank({ ...input, baseline_year: 2015 });
    expect(data).toMatchObject({
      change_in: input.change_in ?? 'absolute',
      outcome,
      window: { baseline_year: 2015 },
    });
    expect(notice).not.toContain('change_in applies');
  });
});

describe('a measure whose numbers are codes', () => {
  // Youth employment strategies by a legend in each comment: "0 - No strategy", up to 3.
  const hosts = shareTools(linesOf('figures/figures.csv', 'SL_CPA_YEMP', 'DI_ILL_IN'));
  beforeAll(() => listRangesAndScores(hosts.sources));

  it('is ranked by the codes, and never by the difference between two of them', async () => {
    const series = 'SL_CPA_YEMP';
    const level = await rank({ series });
    expect(level.data.outcome).toBe('ok');
    const inputs: Partial<Input>[] = [{}, { change_in: 'percent' }, { areas: ['Austria'] }];
    for (const input of inputs) {
      const answer = await rank({ ...input, baseline_year: 2015, series });
      expect(answer.data).toMatchObject({
        not_ranked: [],
        outcome: 'not_comparable',
        reference: [],
        rows: [],
      });
      expect(answer.notice).toBe(
        'The numbers of SL_CPA_YEMP are codes that its title or a note explains, so the difference between two of them is no amount. Nothing is ranked by change: leave out baseline_year to rank by the codes, or call sdg_query_data with years to see them side by side.',
      );
    }
  });

  it('is not one with amounts beside it, which are ranked', async () => {
    // Drug trafficking in million USD. Mexico has numbers to 2018, Peru to 2017.
    const answer = await rank({
      areas: ['Mexico', 'Myanmar', 'Peru'],
      baseline_year: 2015,
      series: 'DI_ILL_IN',
      where: { category: 'Illicit Financial Flows: Drug trafficking' },
    });
    expect(answer.data.outcome).toBe('ok');
    expect(reasonsOf(answer)).toEqual([['Myanmar', 'range_only', 2025]]);
  });
});
