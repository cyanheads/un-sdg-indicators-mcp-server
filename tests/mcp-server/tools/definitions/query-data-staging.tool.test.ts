/**
 * @fileoverview Tests for `stage` and `canvas_id` of `sdg_query_data`: what the table holds, which
 * canvas it goes to, and the calls that leave none. The SQL engine is the real one, and the network is
 * faked at `fetch`.
 * @module tests/mcp-server/tools/definitions/query-data-staging.tool.test
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { describe, expect, it, vi } from 'vitest';
import { initCanvasStore } from '@/services/canvas/canvas-store.js';
import { BREAKDOWN_NAMES } from '@/services/sdg/types.js';
import { openCanvas } from '../../../helpers/canvas.js';
import { listRangesAndScores } from '../../../helpers/listed-series.js';
import {
  ask,
  PUBLISHED,
  type QueryAnswer,
  type QueryInput,
  refuse,
  valuesOf,
} from '../../../helpers/query-answers.js';
import {
  describeCanvas,
  queryCanvas,
  refuseStage,
  renewCanvases,
  selectFrom,
  shareCanvases,
  stage,
} from '../../../helpers/staging.js';
import {
  linesOf,
  renewTools,
  shareTools,
  useFakeTime,
  writeFigure,
} from '../../../helpers/tool-services.js';

/** Long enough for a request to fail and for both of its retries to fail too. */
const RETRIES = { ms: 4_000 };

/** Eight figures from 1992 to 2022. */
const POVERTY = { areas: ['Kenya'], series: ['SI_POV_NAHC'] };

const CANVAS_NOT_FOUND = {
  code: JsonRpcErrorCode.NotFound,
  message: 'No canvas has this id, or it has expired.',
  reason: 'canvas_not_found',
  recovery: 'Send the call without canvas_id to start a new canvas.',
};

const TOTALS = Object.fromEntries(BREAKDOWN_NAMES.map((name) => [name, 'Total']));

useFakeTime();

/** The rows of an answer in the columns of a staged table, as far as the two have the same facts. */
const asTableRows = ({ data }: QueryAnswer): Record<string, unknown>[] =>
  data.rows.map(({ breakdown, note_ids, source_id, ...row }) => ({
    period_covered: null,
    value_text: null,
    value_scaled: null,
    lower: null,
    upper: null,
    nature: null,
    status: null,
    ...TOTALS,
    ...row,
    ...breakdown,
    note: note_ids.map((id) => data.notes.find((note) => note.id === id)?.text).join('\n') || null,
    source: data.sources.find(({ id }) => id === source_id)?.text ?? null,
  }));

const COMPARED_COLUMNS = [
  'series',
  'area',
  'm49',
  'year',
  'period_covered',
  'value',
  'value_text',
  'value_scaled',
  'lower',
  'upper',
  'nature',
  'status',
  ...BREAKDOWN_NAMES,
  'source',
  'note',
];

describe('a staged table', () => {
  shareTools([...PUBLISHED, ...linesOf('fifty-places.csv', 'SH_HIV_INCD')]);
  shareCanvases();

  it('holds every selected row, and the answer still only its page', async () => {
    const answer = await stage({ ...POVERTY, limit: 2, offset: 2 });
    expect(valuesOf(answer)).toEqual([
      [1997, 52.3],
      [2005, 46.8],
    ]);
    expect(answer.data).toMatchObject({ next_offset: 4, outcome: 'ok', total: 8 });
    expect(answer.staged).toEqual({
      canvas_id: expect.stringMatching(/^[\w-]{10}$/),
      expires_at: '2026-12-24T12:00:00.000Z',
      row_count: 8,
      table: expect.stringMatching(/^df_[A-Z0-9]{5}_[A-Z0-9]{5}$/),
    });
    expect(
      await selectFrom(
        answer.staged,
        `SELECT year, value FROM ${answer.staged.table} ORDER BY year`,
      ),
    ).toEqual([
      { value: 57.2, year: 1992 },
      { value: 40.3, year: 1994 },
      { value: 52.3, year: 1997 },
      { value: 46.8, year: 2005 },
      { value: 36.1, year: 2015 },
      { value: 42.9, year: 2020 },
      { value: 38.6, year: 2021 },
      { value: 39.8, year: 2022 },
    ]);
  });

  it('is announced with what to call next, and how to read on without staging again', async () => {
    const first = await stage({ ...POVERTY, limit: 2 });
    expect(first.notice).toContain('every selected row, not only this page');
    expect(first.notice).toMatch(
      /Call sdg_dataframe_describe with this canvas_id, then sdg_dataframe_query\./,
    );
    expect(first.notice).toContain('To read the next page here instead, leave stage out.');
    // Both names are sent back by the caller, so nothing in them may be escaped.
    expect(first.text).toContain(`\`${first.staged.table}\``);
    expect(first.text).toContain(`\`${first.staged.canvas_id}\``);

    const whole = await stage(POVERTY);
    expect(whole.notice).not.toContain('next page');
    expect(whole.notice).not.toContain('deferred_series');
  });

  it('is there for a page past the end too', async () => {
    const answer = await stage({ ...POVERTY, offset: 50 });
    expect(answer.data.rows).toEqual([]);
    expect(answer.staged.row_count).toBe(8);
    expect(answer.notice).toContain('offset 50 is past the end');
  });

  it('has every fact of a figure in the documented columns', async () => {
    const { staged } = await stage({
      areas: ['Kenya', 'Nauru'],
      end_year: 2023,
      latest_only: true,
      series: ['SH_STA_MORT', 'GR_G14_XDC', 'AG_PRD_FIESMSN'],
    });
    const nothing = {
      base_period: null,
      lower: null,
      note: null,
      period_covered: null,
      status: null,
      upper: null,
      value_scaled: null,
      value_text: null,
    };
    // Rows of figures.csv: SH_STA_MORT 404 of 2023, GR_G14_XDC 404 of 2023, AG_PRD_FIESMSN 520 of 2022.
    expect(
      await selectFrom(staged, `SELECT * FROM ${staged.table} ORDER BY m49, year, unit`),
    ).toEqual([
      {
        ...TOTALS,
        ...nothing,
        area: 'Kenya',
        area_kind: 'country',
        indicator: '3.1.1',
        is_headline: true,
        iso3: 'KEN',
        lower: 267.03683,
        m49: '404',
        nature: 'modelled',
        region: 'Africa',
        series: 'SH_STA_MORT',
        sex: 'Female',
        sub_region: 'Sub-Saharan Africa',
        source:
          'MMEIG estimates available at https://www.who.int/publications/i/item/9789240108462',
        title: 'Maternal mortality ratio',
        unit: 'Per 100,000 live births',
        updated: '2026-03-10',
        upper: 546.78882,
        value: 378.79578,
        year: 2023,
      },
      {
        ...TOTALS,
        ...nothing,
        area: 'Kenya',
        area_kind: 'country',
        indicator: '17.1.1',
        is_headline: true,
        iso3: 'KEN',
        m49: '404',
        nature: 'country data',
        note: 'General Government Sector',
        region: 'Africa',
        series: 'GR_G14_XDC',
        sub_region: 'Sub-Saharan Africa',
        source: 'IMF',
        title: 'Total government revenue, in local currency',
        unit: 'million local currency',
        updated: '2025-03-26',
        value: 2862960,
        value_scaled: 2_862_960_000_000,
        year: 2023,
      },
      {
        ...TOTALS,
        ...nothing,
        area: 'Naoero',
        area_kind: 'country',
        indicator: '2.1.2',
        is_headline: true,
        iso3: 'NRU',
        m49: '520',
        nature: 'estimated',
        note: 'Obs_Value = <100;  3-year average of the period 2021-2023. lower bound is <100.000',
        period_covered: '2021-2023',
        region: 'Oceania',
        series: 'AG_PRD_FIESMSN',
        sub_region: 'Micronesia',
        source: 'National Entity',
        status: 'Estimated value',
        title: 'Population in moderate or severe food insecurity (number)',
        unit: 'thousands',
        updated: '2026-07-30',
        value: null,
        value_text: '<100',
        year: 2022,
      },
    ]);
  });

  it('knows a region from a country', async () => {
    const { staged } = await stage({
      areas: ['World', 'Kenya'],
      latest_only: true,
      series: ['SP_ACS_BSRVH2O'],
    });
    expect(
      await selectFrom(
        staged,
        `SELECT area, area_kind, iso3, region, value FROM ${staged.table} ORDER BY value DESC`,
      ),
    ).toEqual([
      { area: 'World', area_kind: 'region', iso3: null, region: null, value: 91.4683609 },
      { area: 'Kenya', area_kind: 'country', iso3: 'KEN', region: 'Africa', value: 65.59659576 },
    ]);
  });

  it.each<[string, Partial<QueryInput>, readonly (readonly [number, number])[]]>([
    [
      'the years asked for',
      { end_year: 2020, start_year: 2005 },
      [
        [2005, 46.8],
        [2015, 36.1],
        [2020, 42.9],
      ],
    ],
    ['the newest year', { latest_only: true }, [[2022, 39.8]]],
  ])('holds only %s', async (_, input, values) => {
    const { staged } = await stage({ ...POVERTY, ...input, limit: 1 });
    const rows = await selectFrom(staged, `SELECT year, value FROM ${staged.table} ORDER BY year`);
    expect(rows).toEqual(values.map(([year, value]) => ({ value, year })));
  });

  it('is a new one for each call', async () => {
    const first = await stage(POVERTY);
    const second = await stage({ ...POVERTY, canvas_id: first.staged.canvas_id });
    expect(second.staged.table).not.toBe(first.staged.table);
    expect(second.staged.canvas_id).toBe(first.staged.canvas_id);
    expect((await stage(POVERTY)).staged.canvas_id).not.toBe(first.staged.canvas_id);
  });

  it('joins the one of another call on the same canvas', async () => {
    const water = await stage({ areas: ['Kenya'], series: ['SP_ACS_BSRVH2O'] });
    const { canvas_id } = water.staged;
    const toilets = await stage({ areas: ['Kenya'], canvas_id, series: ['SP_ACS_BSRVSAN'] });
    expect(toilets.staged.canvas_id).toBe(canvas_id);
    expect(
      await selectFrom(
        water.staged,
        `SELECT a.area, a.year, a.value AS water, b.value AS toilets FROM ${water.staged.table} a JOIN ${toilets.staged.table} b USING (m49, year) WHERE a.is_headline AND b.is_headline AND a.area_kind = 'country' ORDER BY year`,
      ),
    ).toEqual([
      { area: 'Kenya', toilets: 34.41336823, water: 58.15642548, year: 2015 },
      { area: 'Kenya', toilets: 40.88496399, water: 65.59659576, year: 2024 },
    ]);
  });
});

describe('is_headline', () => {
  shareTools([...PUBLISHED, ...linesOf('fifty-places.csv', 'SH_HIV_INCD')]);
  shareCanvases();

  it.each<[string, QueryInput]>([
    ['a series with a total', { areas: ['Kenya'], series: ['SP_ACS_BSRVH2O'] }],
    ['a series with one age group only', { areas: ['Kenya', 'Nauru'], series: ['SH_DYN_MORT'] }],
    ['a series without a total by age', { areas: ['Kenya'], series: ['SL_TLF_UEM'] }],
    ['two dimensions without a total', { areas: ['Kenya', 'Mexico'], series: ['SE_TOT_PRFL'] }],
    [
      'cities without a national figure',
      { areas: ['Kenya', 'Nauru', 'Uganda', 'Afghanistan'], series: ['SP_TRN_PUBL'] },
    ],
    [
      'a total in one place and a lone category in another',
      { areas: ['Kenya', 'Argentina', 'Afghanistan'], series: ['SI_POV_NAHC'] },
    ],
    ['an overall figure for one year only', { areas: ['Mexico'], series: ['SH_IHR_CAPS'] }],
    ['two crossed dimensions', { areas: ['Argentina'], series: ['SH_HIV_INCD'] }],
    [
      'several series at once',
      {
        areas: ['Kenya', 'Mexico', 'World'],
        series: ['SP_ACS_BSRVH2O', 'SH_STA_MORT', 'SE_TOT_PRFL', 'SG_DMK_JDC'],
      },
    ],
  ])('marks the rows of the call without a breakdown, for %s', async (_, input) => {
    const plain = await ask({ ...input, limit: 5000 });
    const { staged } = await stage({ ...input, breakdown: ['all'], limit: 1 });
    const marked = await selectFrom(
      staged,
      `SELECT ${COMPARED_COLUMNS.join(', ')} FROM ${staged.table} WHERE is_headline`,
    );
    const inOrder = (rows: readonly Record<string, unknown>[]) =>
      rows.map((row) => JSON.stringify(COMPARED_COLUMNS.map((name) => row[name]))).toSorted();
    expect(marked.length).toBeGreaterThan(0);
    expect(inOrder(marked)).toEqual(inOrder(asTableRows(plain)));
  });

  it('is true on the total, and on every category where there is none', async () => {
    const { staged } = await stage({
      areas: ['Kenya'],
      breakdown: ['all'],
      latest_only: true,
      series: ['SP_ACS_BSRVH2O', 'SL_TLF_UEM'],
    });
    expect(
      await selectFrom(
        staged,
        `SELECT series, location, age, value, is_headline FROM ${staged.table} ORDER BY value`,
      ),
    ).toEqual([
      ...[
        { age: '25 years old and over', value: 3.55 },
        { age: '15 years old and over', value: 5.44 },
        { age: '15 to 24 years old', value: 16.7 },
      ].map((row) => ({ ...row, is_headline: true, location: 'Total', series: 'SL_TLF_UEM' })),
      ...[
        { is_headline: false, location: 'Rural', value: 55.59156799 },
        { is_headline: true, location: 'Total', value: 65.59659576 },
        { is_headline: false, location: 'Urban', value: 88.8872757 },
      ].map((row) => ({ ...row, age: 'Total', series: 'SP_ACS_BSRVH2O' })),
    ]);
  });

  it('goes by the category in where, when the call also splits', async () => {
    // Argentina in 2000: women of all ages 0.1053, and three groups of them.
    const women = { areas: ['Argentina'], series: ['SH_HIV_INCD'], where: { sex: 'female' } };
    const { staged } = await stage({ ...women, breakdown: ['age'] });
    const rows = await selectFrom(
      staged,
      `SELECT sex, age, value, is_headline FROM ${staged.table} ORDER BY value`,
    );
    expect(rows).toEqual([
      { age: '50 years old and over', is_headline: false, sex: 'Female', value: 0.0113 },
      { age: 'Total', is_headline: true, sex: 'Female', value: 0.1053 },
      { age: '15 to 49 years old', is_headline: false, sex: 'Female', value: 0.19415 },
      { age: '15 to 24 years old', is_headline: false, sex: 'Female', value: 0.26371 },
    ]);
    expect(valuesOf(await ask(women))).toEqual([[2000, 0.1053]]);
  });
});

describe('a published range', () => {
  const hosts = renewTools(linesOf('figures/figures.csv', 'DI_ILL_IN'));
  renewCanvases();

  it('is staged as text and two ends, and an average leaves it out', async () => {
    listRangesAndScores(hosts.sources);
    const { staged } = await stage({
      areas: ['Myanmar', 'Peru'],
      breakdown: ['all'],
      series: ['DI_ILL_IN'],
      start_year: 2017,
    });
    const rows = `SELECT year, value, value_text, value_scaled, lower, upper FROM ${staged.table} WHERE year IN (2017, 2025) ORDER BY year`;
    expect(await selectFrom(staged, rows)).toEqual([
      {
        lower: 1483,
        upper: 1949,
        value: 1657,
        value_scaled: 1_657_000_000,
        value_text: null,
        year: 2017,
      },
      {
        lower: 564,
        upper: 974,
        value: null,
        value_scaled: null,
        value_text: '564 to 974',
        year: 2025,
      },
    ]);
    const means = `SELECT avg(value) AS mean, count(*) AS n, count(value) AS numbers FROM ${staged.table}`;
    expect(await selectFrom(staged, means)).toEqual([{ mean: 1657, n: '4', numbers: '1' }]);
  });
});

describe('the texts of the source', () => {
  const COMMENT = `A 50% | "quoted", 'single'; DROP TABLE x; --\nsecond line, NULL`;

  const hosts = renewTools([]);
  renewCanvases();

  it('are staged as they are, and a figure filed twice is staged twice', async () => {
    const line = writeFigure({
      area: '404',
      comment: COMMENT,
      dims: { CUST_BREAKDOWN: 'C01' },
      place: "Al-Q\u{101}hirah (Cairo) | N'Djamena",
      series: 'SP_TRN_PUBL',
      source: 'NULL',
    });
    hosts.sources.rows = [line, line];
    const { staged } = await stage({ areas: ['Kenya'], series: ['SP_TRN_PUBL'] });
    const row = { note: COMMENT, place: "Al-Q\u{101}hirah (Cairo) | N'Djamena", source: 'NULL' };
    expect(await selectFrom(staged, `SELECT place, source, note FROM ${staged.table}`)).toEqual([
      row,
      row,
    ]);
  });
});

describe('the canvas', () => {
  const hosts = shareTools(PUBLISHED);
  const canvases = renewCanvases();

  it('that is unknown is refused before the source is asked', async () => {
    const { staged } = await stage(POVERTY);
    hosts.sources.news();
    const refusal = await refuseStage({
      areas: ['Mexico'],
      canvas_id: 'AAAAAAAAAA',
      series: ['SH_STA_MORT'],
    });
    expect(refusal).toMatchObject(CANVAS_NOT_FOUND);
    expect(refusal.text).toContain(CANVAS_NOT_FOUND.message);
    expect(refusal.text).toContain(CANVAS_NOT_FOUND.recovery);
    expect(hosts.sources.news()).toEqual([]);
    // There is another one, and nothing says so.
    expect(JSON.stringify(refusal)).not.toContain(staged.canvas_id);
    expect(JSON.stringify(refusal)).not.toContain(staged.table);
    expect(canvases.server.count()).toBe(1);
  });

  it('that has expired is refused in the same words as one that never was', async () => {
    const { staged } = await stage(POVERTY);
    vi.setSystemTime(Date.now() + 24 * 60 * 60 * 1_000);
    try {
      const refusal = await refuseStage({ ...POVERTY, canvas_id: staged.canvas_id });
      expect(refusal).toEqual(await refuseStage({ ...POVERTY, canvas_id: 'AAAAAAAAAA' }));
      expect(refusal).toMatchObject(CANVAS_NOT_FOUND);
    } finally {
      vi.setSystemTime(Date.now() - 24 * 60 * 60 * 1_000);
    }
  });

  it.each([
    ['the name of a table', 'df_7KQ2M_X4D9P'],
    ['an id with an internal space', 'AAAAA AAAAA'],
    ['an id in quotes', '"AAAAAAAAAA"'],
    ['a blank', ' '],
  ])('cannot be %s, and the refusal says what an id looks like', async (_, canvas_id) => {
    const refusal = await refuseStage({ ...POVERTY, canvas_id });
    expect(refusal.code).toBe(JsonRpcErrorCode.InvalidParams);
    expect(refusal.message).toContain('canvas_id');
    expect(refusal.message).toMatch(/10 characters .* A table name is not a canvas ID/);
  });

  it('stages on the same canvas when the id has surrounding spaces', async () => {
    const { staged } = await stage(POVERTY);
    const second = await stage({ ...POVERTY, canvas_id: ` ${staged.canvas_id} ` });
    expect(second.staged.canvas_id).toBe(staged.canvas_id);
    expect(second.staged.table).not.toBe(staged.table);
    expect(canvases.server.count()).toBe(1);
  });

  it('is a new one when canvas_id is the empty string', async () => {
    const { data, staged } = await stage({ ...POVERTY, canvas_id: '' });
    expect(staged.row_count).toBe(8);
    expect(data.outcome).toBe('ok');
    expect(canvases.server.count()).toBe(1);
  });

  it('is ignored without stage, and the answer says so', async () => {
    const { staged } = await stage(POVERTY);
    for (const canvas_id of [staged.canvas_id, 'AAAAAAAAAA']) {
      const answer = await ask({ ...POVERTY, canvas_id });
      expect(answer.data).not.toHaveProperty('staged');
      expect(answer.data.total).toBe(8);
      expect(answer.notice).toBe(
        'canvas_id was ignored, because it applies only with stage set to true.',
      );
    }
    expect((await describeCanvas(staged.canvas_id)).data.tables).toHaveLength(1);
  });

  it('is not made without stage', async () => {
    const answer = await ask({ ...POVERTY, canvas_id: '' });
    expect(answer.data).not.toHaveProperty('staged');
    expect(answer.notice).toBe('');
    expect(answer.text).not.toMatch(/SQL|canvas|dataframe/i);
    expect(canvases.server.count()).toBe(0);
  });
});

describe('a call without a figure', () => {
  shareTools(PUBLISHED);
  const canvases = renewCanvases();

  it.each<[string, QueryInput]>([
    ['nothing is published for the place', { areas: ['Nauru'], series: ['SH_STA_MORT'] }],
    ['there is nothing in the years', { ...POVERTY, end_year: 1991 }],
    ['nobody has the series', { areas: ['Kenya'], series: ['ER_MRN_MARIN'] }],
  ])('stages no table when %s, and says why', async (_, input) => {
    const { staged } = await stage(POVERTY);
    for (const canvas_id of ['', staged.canvas_id]) {
      const answer = await ask({ ...input, canvas_id, stage: true }, { engine: true });
      expect(answer.data).toMatchObject({ outcome: 'no_data', total: 0 });
      expect(answer.data).not.toHaveProperty('staged');
      expect(answer.notice).toContain(
        'No table was staged, because there is no figure to put in one.',
      );
      expect(answer.notice).not.toContain('sdg_dataframe');
    }
    expect(canvases.server.count()).toBe(1);
    expect(await canvases.server.objectsOn(staged.canvas_id)).toHaveLength(1);
  });

  it('stages no table when there are series to pick from first', async () => {
    const answer = await ask({ areas: ['Kenya'], series: ['1.5.1'], stage: true });
    expect(answer.data.outcome).toBe('choose_series');
    expect(answer.data).not.toHaveProperty('staged');
    expect(canvases.server.count()).toBe(0);
  });

  it('leaves no canvas behind when it is refused', async () => {
    const refusal = await refuseStage({ ...POVERTY, where: { sex: 'female' } });
    expect(refusal.reason).toBe('unknown_breakdown');
    expect(canvases.server.count()).toBe(0);
  });
});

describe('a deferred series', () => {
  const hosts = renewTools(PUBLISHED);
  renewCanvases();

  it('is not in the table, and becomes a second one on the same canvas', async () => {
    hosts.sources.disturb = (label) =>
      label.startsWith('data ..SL_EMP_EARN.')
        ? { body: 'Service Unavailable', status: 503 }
        : undefined;
    // 53 countries, so each series has a request of its own.
    const first = await stage(
      { members_of: 'Sub-Saharan Africa', series: ['SI_POV_NAHC', 'SL_EMP_EARN'] },
      RETRIES,
    );
    expect(first.data.deferred_series).toEqual(['SL_EMP_EARN']);
    expect(first.staged.row_count).toBe(8);
    expect(first.notice).toContain(
      'send them with stage and this canvas_id, and they become a second table with the same columns',
    );
    const { canvas_id } = first.staged;

    hosts.sources.disturb = () => undefined;
    const second = await stage({
      areas: ['Afghanistan'],
      canvas_id,
      series: first.data.deferred_series,
    });
    expect(second.staged).toMatchObject({ canvas_id, row_count: 2 });
    expect(second.notice).not.toContain('second table');

    const { data } = await describeCanvas(canvas_id);
    expect(data.tables.map(({ name, row_count, series }) => [name, row_count, series])).toEqual([
      [first.staged.table, 8, ['SI_POV_NAHC']],
      [second.staged.table, 2, ['SL_EMP_EARN']],
    ]);
    const both = await queryCanvas(
      canvas_id,
      `SELECT series, count(*) AS n FROM (SELECT * FROM ${first.staged.table} UNION ALL SELECT * FROM ${second.staged.table}) GROUP BY series ORDER BY series`,
    );
    expect(both.data.rows).toEqual([
      { n: '8', series: 'SI_POV_NAHC' },
      { n: '2', series: 'SL_EMP_EARN' },
    ]);
  });

  it('fails the call when no other was read, and leaves no canvas', async () => {
    hosts.sources.disturb = (label) =>
      label.startsWith('data') ? { body: 'Service Unavailable', status: 503 } : undefined;
    expect(await refuseStage(POVERTY, RETRIES)).toMatchObject({ reason: 'upstream_unavailable' });
  });
});

describe('a canvas that has 20 tables', () => {
  shareTools(PUBLISHED);
  const canvases = renewCanvases();

  it('takes no other, and waiting does not help', async () => {
    const { canvas_id } = (await stage(POVERTY)).staged;
    for (let count = 1; count < 20; count += 1) await stage({ ...POVERTY, canvas_id });

    const refusal = await refuseStage({ ...POVERTY, canvas_id });
    expect(refusal).toMatchObject({
      code: JsonRpcErrorCode.RateLimited,
      message:
        'One canvas holds at most 20 tables and 1000000 rows in all. This one has 20 tables with 160 rows, and the call would add 8.',
      reason: 'canvas_capacity_exhausted',
      recovery:
        'Send the call without canvas_id to start a new canvas, or with fewer series or places.',
      retryable: false,
    });
    expect(refusal.text).toContain(refusal.recovery);
    expect(await canvases.server.objectsOn(canvas_id)).toHaveLength(20);
    // The advice works.
    expect((await stage(POVERTY)).staged.canvas_id).not.toBe(canvas_id);
  });
});

describe('a server that holds all the canvases it allows', () => {
  shareTools(PUBLISHED);
  const canvases = renewCanvases({ maxCanvases: 1 });

  it('takes no new one until another goes, and still adds to those there are', async () => {
    const { canvas_id } = (await stage(POVERTY)).staged;
    const refusal = await refuseStage(POVERTY);
    expect(refusal).toMatchObject({
      code: JsonRpcErrorCode.RateLimited,
      message: 'This server holds as many canvases as it allows.',
      reason: 'canvas_capacity_exhausted',
      recovery:
        'Pass a canvas_id you already hold, or send the call without stage and page through rows with offset.',
      retryable: true,
    });
    expect(refusal.text).toContain(refusal.recovery);
    expect(JSON.stringify(refusal)).not.toContain(canvas_id);

    expect((await stage({ ...POVERTY, canvas_id })).staged.canvas_id).toBe(canvas_id);
    expect((await ask(POVERTY)).data.total).toBe(8);
    expect(canvases.server.count()).toBe(1);
  });
});

describe('a caller that cancels while the table is written', () => {
  shareTools(PUBLISHED);
  const canvases = renewCanvases();

  /** Cancels a call that stages, `before` or `after` the engine has its rows. */
  async function cancelStage(moment: 'after' | 'before', input: QueryInput) {
    const controller = new AbortController();
    const { provider } = canvases.server;
    const register = provider.registerTable.bind(provider);
    vi.spyOn(provider, 'registerTable').mockImplementationOnce(async (...args) => {
      if (moment === 'before') controller.abort(new Error('the client went away'));
      const table = await register(...args);
      controller.abort(new Error('the client went away'));
      return table;
    });
    return await refuseStage(input, { signal: controller.signal });
  }

  it.each(['before', 'after'] as const)(
    'gets its cancellation, and no canvas is left, %s the rows are in',
    async (moment) => {
      const refusal = await cancelStage(moment, POVERTY);
      expect(refusal.code).toBe(JsonRpcErrorCode.RequestCancelled);
      expect(refusal.message).toContain('the client went away');
      expect(canvases.server.count()).toBe(0);
    },
  );

  it.each(['before', 'after'] as const)(
    'finds its canvas as it was, %s the rows are in',
    async (moment) => {
      const { canvas_id, table } = (await stage(POVERTY)).staged;
      const refusal = await cancelStage(moment, { ...POVERTY, canvas_id });
      expect(refusal.code).toBe(JsonRpcErrorCode.RequestCancelled);
      expect((await canvases.server.objectsOn(canvas_id)).map(({ name }) => name)).toEqual([table]);
      expect((await describeCanvas(canvas_id)).data.tables.map(({ name }) => name)).toEqual([
        table,
      ]);
    },
  );
});

describe('without the SQL engine', () => {
  const hosts = renewTools(PUBLISHED);
  const UNAVAILABLE = {
    code: JsonRpcErrorCode.ServiceUnavailable,
    message: 'The SQL engine is not available.',
    reason: 'canvas_unavailable',
    recovery: 'Send the call without stage and page through rows with offset.',
  };

  it('stage is refused before the source is asked, and the figures can be had without it', async () => {
    initCanvasStore(undefined);
    const refusal = await refuse({ ...POVERTY, stage: true });
    expect(refusal).toMatchObject(UNAVAILABLE);
    expect(refusal.text).toContain(UNAVAILABLE.recovery);
    expect(hosts.sources.news()).toEqual([]);
    expect((await ask(POVERTY)).data.total).toBe(8);
  });

  it('stage is refused in the same words when the engine cannot start', async () => {
    const broken = openCanvas({ tempRootPath: `${import.meta.filename}/below-a-file` });
    initCanvasStore(broken.canvas);
    try {
      const refusal = await refuseStage(POVERTY);
      expect(refusal).toMatchObject(UNAVAILABLE);
      expect(refusal.text).not.toContain('below-a-file');
    } finally {
      initCanvasStore(undefined);
      await broken.close();
    }
  });
});

describe('with staging turned off', () => {
  it('nothing the tool advertises or declares speaks of it', async () => {
    vi.stubEnv('CANVAS_PROVIDER_TYPE', 'none');
    vi.resetModules();
    try {
      const { queryDataTool } = await import('@/mcp-server/tools/definitions/query-data.tool.js');
      expect(queryDataTool.description).toBe(
        'Get official SDG figures for the measures, places and years you choose. Use it to follow a trend, compare two years or a few places, or split a figure by sex, age, urban or rural, wealth or education. Takes series codes or indicator numbers from sdg_search_indicators or sdg_get_area_profile. Names the source of each figure, the years with no published value, and the places and series that have none. Use sdg_rank_countries to put countries in order.',
      );
      expect(Object.keys(queryDataTool.input.shape)).toEqual([
        'series',
        'areas',
        'members_of',
        'start_year',
        'end_year',
        'years',
        'latest_only',
        'breakdown',
        'where',
        'limit',
        'offset',
      ]);
      expect(queryDataTool.output.shape).not.toHaveProperty('staged');
      expect(JSON.stringify(queryDataTool.errors)).not.toMatch(/\bSQL\b|\bstag|canvas/i);
      expect(queryDataTool.errors?.map(({ reason }) => reason)).toHaveLength(11);
    } finally {
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  });
});
