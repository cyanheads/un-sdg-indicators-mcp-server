/**
 * @fileoverview Tests for `sdg_dataframe_describe`: the tables of one canvas and no other, their
 * columns, and what a caller reads where there is nothing. The SQL engine is the real one.
 * @module tests/mcp-server/tools/definitions/dataframe-describe.tool.test
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { dataframeDescribeTool } from '@/mcp-server/tools/definitions/dataframe-describe.tool.js';
import { getCanvasStore, initCanvasStore } from '@/services/canvas/canvas-store.js';
import { PUBLISHED } from '../../../helpers/query-answers.js';
import { makeStagedRow, makeStagedRows } from '../../../helpers/staged-rows.js';
import { describeCanvas, renewCanvases, stage, stageRows } from '../../../helpers/staging.js';
import { missingFrom, tablesOf } from '../../../helpers/surfaces.js';
import { refusalOf, shareTools, useFakeTime } from '../../../helpers/tool-services.js';

const NOW = Date.parse('2026-12-23T12:00:00Z');
const HOUR = 60 * 60 * 1_000;

/** The columns of a staged table with their types, in order. */
const COLUMNS = [
  ['series', 'VARCHAR'],
  ['title', 'VARCHAR'],
  ['indicator', 'VARCHAR'],
  ['area', 'VARCHAR'],
  ['m49', 'VARCHAR'],
  ['iso3', 'VARCHAR'],
  ['area_kind', 'VARCHAR'],
  ['region', 'VARCHAR'],
  ['sub_region', 'VARCHAR'],
  ['year', 'INTEGER'],
  ['period_covered', 'VARCHAR'],
  ['value', 'DOUBLE'],
  ['value_text', 'VARCHAR'],
  ['value_scaled', 'DOUBLE'],
  ['lower', 'DOUBLE'],
  ['upper', 'DOUBLE'],
  ['unit', 'VARCHAR'],
  ['base_period', 'VARCHAR'],
  ['nature', 'VARCHAR'],
  ['status', 'VARCHAR'],
  ['sex', 'VARCHAR'],
  ['age', 'VARCHAR'],
  ['location', 'VARCHAR'],
  ['wealth', 'VARCHAR'],
  ['education', 'VARCHAR'],
  ['occupation', 'VARCHAR'],
  ['place', 'VARCHAR'],
  ['category', 'VARCHAR'],
  ['disability', 'VARCHAR'],
  ['activity', 'VARCHAR'],
  ['product', 'VARCHAR'],
  ['is_headline', 'BOOLEAN'],
  ['source', 'VARCHAR'],
  ['note', 'VARCHAR'],
  ['updated', 'VARCHAR'],
];

useFakeTime();

const refuseDescribe = (canvas_id: string) =>
  refusalOf(dataframeDescribeTool, { canvas_id }, { engine: true });

describe('sdg_dataframe_describe', () => {
  shareTools(PUBLISHED);
  const canvases = renewCanvases();

  afterEach(() => {
    vi.setSystemTime(NOW);
  });

  it('lists the tables that calls of sdg_query_data staged, the oldest first', async () => {
    const first = await stage({
      areas: ['Kenya'],
      series: ['SP_ACS_BSRVSAN', 'SI_POV_NAHC'],
      start_year: 2015,
    });
    const { canvas_id } = first.staged;
    vi.setSystemTime(NOW + HOUR);
    const second = await stage({ areas: ['Kenya'], canvas_id, series: ['GB_POP_SCIERD'] });
    vi.setSystemTime(NOW + 2 * HOUR);

    const { data, notice, text } = await describeCanvas(canvas_id);
    expect(data).toMatchObject({
      canvas_id,
      // A day after the last use, which is this one.
      expires_at: '2026-12-24T14:00:00.000Z',
      tables: [
        {
          created_at: '2026-12-23T12:00:00.000Z',
          name: first.staged.table,
          // Sanitation for 2015 and 2024, poverty for 2015, 2020, 2021 and 2022.
          row_count: 6,
          series: ['SP_ACS_BSRVSAN', 'SI_POV_NAHC'],
          years: { first: 2015, last: 2024 },
        },
        {
          created_at: '2026-12-23T13:00:00.000Z',
          name: second.staged.table,
          row_count: 5,
          series: ['GB_POP_SCIERD'],
          years: { first: 2007, last: 2024 },
        },
      ],
    });
    expect(notice).toBe('');
    expect(missingFrom(text, data)).toEqual([]);
    // Names that the caller sends back stand as code, with nothing escaped.
    for (const name of [canvas_id, first.staged.table, second.staged.table]) {
      expect(text).toContain(`\`${name}\``);
    }
    expect(text).toMatch(/^2 tables on canvas_id /);
  });

  it('explains every column once for all tables, on both surfaces', async () => {
    const { canvas_id } = await stageRows(canvases, makeStagedRows(3));
    await stageRows(canvases, makeStagedRows(2), canvas_id);
    const { data, text } = await describeCanvas(canvas_id);
    expect(data.columns.map(({ name, type }) => [name, type])).toEqual(COLUMNS);
    for (const table of data.tables) expect(table).not.toHaveProperty('columns');
    const [columns = [], ...others] = tablesOf(text);
    expect(others).toEqual([]);
    expect(columns).toEqual(
      data.columns.map(({ meaning, name, type }) => ({
        Column: name,
        Meaning: meaning,
        Type: type,
      })),
    );
  });

  it('says of a column when it is NULL, and of a dimension what the total is called', async () => {
    const { canvas_id } = await stageRows(canvases, makeStagedRows(1));
    const { columns } = (await describeCanvas(canvas_id)).data;
    const meaningOf = (name: string) => columns.find((column) => column.name === name)?.meaning;
    for (const name of [
      'title',
      'indicator',
      'iso3',
      'period_covered',
      'value',
      'value_text',
      'value_scaled',
      'lower',
      'upper',
      'base_period',
      'nature',
      'status',
      'source',
      'note',
    ]) {
      expect(meaningOf(name)).toContain('NULL');
    }
    for (const [name = ''] of COLUMNS.slice(20, 31)) expect(meaningOf(name)).toContain('Total');
    expect(meaningOf('is_headline')).toContain('overall figure');
    expect(meaningOf('area_kind')).toContain("Filter on 'country' before averaging");
  });

  it('covers the canvas named and no other', async () => {
    const one = await stageRows(canvases, makeStagedRows(1));
    const other = await stageRows(canvases, [makeStagedRow({ series: 'SH_STA_MORT' })]);
    const { data, text } = await describeCanvas(one.canvas_id);
    expect(data.tables.map(({ name }) => name)).toEqual([one.table]);
    expect(text).toMatch(/^1 table on canvas_id /);
    for (const hidden of [other.canvas_id, other.table, 'SH_STA_MORT']) {
      expect(`${JSON.stringify(data)}${text}`).not.toContain(hidden);
    }
  });

  it('of a canvas without a table says how to add one, and still explains the columns', async () => {
    const { canvas_id, table } = await stageRows(canvases, makeStagedRows(1));
    await getCanvasStore()?.drop(canvas_id, table, ...canvases.server.startCall().args);
    const { data, notice, text } = await describeCanvas(canvas_id);
    expect(data.tables).toEqual([]);
    expect(data.columns).toHaveLength(COLUMNS.length);
    expect(notice).toBe(
      'This canvas holds no table. Call sdg_query_data with stage true and this canvas_id to add one.',
    );
    expect(text).toMatch(/^0 tables on canvas_id /);
    expect(text).toContain('This canvas holds no table.');
  });

  it('keeps the canvas for another day', async () => {
    const { canvas_id, expires_at } = await stageRows(canvases, makeStagedRows(1));
    expect(expires_at).toBe('2026-12-24T12:00:00.000Z');
    for (const hours of [23, 46, 69]) {
      vi.setSystemTime(NOW + hours * HOUR);
      expect((await describeCanvas(canvas_id)).data.tables).toHaveLength(1);
    }
  });

  it('refuses an unknown id and an expired one in the same words, which name no other canvas', async () => {
    const gone = await stageRows(canvases, makeStagedRows(1));
    vi.setSystemTime(NOW + 24 * HOUR);
    const alive = await stageRows(canvases, makeStagedRows(1));
    const refusal = await refuseDescribe('AAAAAAAAAA');
    expect(refusal).toMatchObject({
      code: JsonRpcErrorCode.NotFound,
      message: 'No canvas has this id, or it has expired.',
      reason: 'canvas_not_found',
      recovery: 'Call sdg_query_data with stage true to stage the data again.',
    });
    expect(refusal.text).toContain(refusal.message);
    expect(refusal.text).toContain(refusal.recovery);
    expect(await refuseDescribe(gone.canvas_id)).toEqual(refusal);
    expect(JSON.stringify(refusal)).not.toContain(alive.canvas_id);
  });

  it.each(['', ' ', 'df_7KQ2M_X4D9P', '`AAAAAAAAAA`'])(
    'refuses "%s" with what an id looks like',
    async (canvas_id) => {
      const refusal = await refuseDescribe(canvas_id);
      expect(refusal.code).toBe(JsonRpcErrorCode.InvalidParams);
      expect(refusal.message).toMatch(/canvas_id.*A table name is not a canvas ID/s);
    },
  );

  it('without the SQL engine is refused with the way to go on', async () => {
    initCanvasStore(undefined);
    const refusal = await refuseDescribe('AAAAAAAAAA');
    expect(refusal).toMatchObject({
      code: JsonRpcErrorCode.ServiceUnavailable,
      message: 'The SQL engine is not available.',
      reason: 'canvas_unavailable',
      recovery:
        'Tables cannot be staged right now. Call sdg_query_data without stage and page through rows with offset.',
    });
    expect(refusal.text).toContain(refusal.recovery);
  });

  it('ends when the caller has cancelled', async () => {
    const { canvas_id } = await stageRows(canvases, makeStagedRows(1));
    const refusal = await refusalOf(
      dataframeDescribeTool,
      { canvas_id },
      { engine: true, signal: AbortSignal.abort(new Error('the client went away')) },
    );
    expect(refusal.code).toBe(JsonRpcErrorCode.RequestCancelled);
    expect(refusal.message).toContain('the client went away');
  });

  it('declares the reasons that it can give, and no other', () => {
    expect(dataframeDescribeTool.errors?.map(({ reason }) => reason)).toEqual([
      'canvas_unavailable',
      'canvas_not_found',
    ]);
  });
});
