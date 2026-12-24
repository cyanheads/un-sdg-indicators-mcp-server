/**
 * @fileoverview Tests for staged tables on the real SQL engine: what is staged, how it is described,
 * how it is dropped, and which canvases a caller can reach.
 * @module tests/services/canvas/canvas-store.test
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type CanvasStore,
  getCanvasStore,
  initCanvasStore,
  type StagedRow,
} from '@/services/canvas/canvas-store.js';
import { failureOf, openCanvas, type TestCanvas } from '../../helpers/canvas.js';
import { makeStagedRow, makeStagedRows, readStagedRows } from '../../helpers/staged-rows.js';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const NOW = new Date('2026-12-23T12:00:00.000Z');

/** Well formed, and never given out. */
const UNKNOWN_CANVAS = 'AAAAAAAAAA';

/** Name, SQL type, and whether it can be NULL, in the order of the table. */
const COLUMNS = [
  ['series', 'VARCHAR', false],
  ['title', 'VARCHAR', true],
  ['indicator', 'VARCHAR', true],
  ['area', 'VARCHAR', false],
  ['m49', 'VARCHAR', false],
  ['iso3', 'VARCHAR', true],
  ['area_kind', 'VARCHAR', false],
  ['region', 'VARCHAR', true],
  ['sub_region', 'VARCHAR', true],
  ['year', 'INTEGER', false],
  ['period_covered', 'VARCHAR', true],
  ['value', 'DOUBLE', true],
  ['value_text', 'VARCHAR', true],
  ['value_scaled', 'DOUBLE', true],
  ['lower', 'DOUBLE', true],
  ['upper', 'DOUBLE', true],
  ['unit', 'VARCHAR', true],
  ['base_period', 'VARCHAR', true],
  ['nature', 'VARCHAR', true],
  ['status', 'VARCHAR', true],
  ['sex', 'VARCHAR', false],
  ['age', 'VARCHAR', false],
  ['location', 'VARCHAR', false],
  ['wealth', 'VARCHAR', false],
  ['education', 'VARCHAR', false],
  ['occupation', 'VARCHAR', false],
  ['place', 'VARCHAR', false],
  ['category', 'VARCHAR', false],
  ['disability', 'VARCHAR', false],
  ['activity', 'VARCHAR', false],
  ['product', 'VARCHAR', false],
  ['is_headline', 'BOOLEAN', false],
  ['source', 'VARCHAR', true],
  ['note', 'VARCHAR', true],
  ['updated', 'VARCHAR', true],
] as const;

const NOT_FOUND = {
  code: JsonRpcErrorCode.NotFound,
  data: { reason: 'canvas_not_found' },
  message: 'No canvas has this id, or it has expired.',
};

let server: TestCanvas;
let store: CanvasStore;
/** Whose calls the functions below make. */
let tenantId: string;

beforeEach(() => {
  // The engine works in real time. Only the clock that dates and expires things is set.
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  server = openCanvas();
  store = server.store;
  tenantId = 'default';
});

afterEach(async () => {
  await server.close();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** The end of the arguments of a tool call that starts now. */
const newCall = () => server.startCall({ tenantId }).args;

const stage = (rows: readonly StagedRow[], canvasId?: string) =>
  store.stage({ rows, ...(canvasId !== undefined && { canvasId }) }, ...newCall());

const select = (canvasId: string, sql: string, limit = 5_000) =>
  store.query({ canvasId, limit, sql }, ...newCall());

const describeCanvas = (canvasId: string) => store.describe(canvasId, ...newCall());

const drop = (canvasId: string, table: string) => store.drop(canvasId, table, ...newCall());

const assertCanvas = (canvasId: string) => store.assertCanvas(canvasId, ...newCall());

describe('stage', () => {
  it('makes a canvas with one table and says where the rows went and until when', async () => {
    const staged = await stage(await readStagedRows('kenya.csv', 'SI_POV_NAHC'));
    expect(staged).toStrictEqual({
      canvasId: expect.stringMatching(/^[A-Za-z0-9_-]{10}$/),
      expiresAt: '2026-12-24T12:00:00.000Z',
      rowCount: 8,
      table: expect.stringMatching(/^df_[A-Z0-9]{5}_[A-Z0-9]{5}$/),
    });
    expect(server.count()).toBe(1);
  });

  it.each([
    ['kenya.csv', 107],
    ['world.csv', 20],
    ['eleven-series.csv', 42],
    ['fifty-places.csv', 30],
    ['education-completion.csv', 30],
  ])('keeps every published row of %s as it was, in its order', async (file, count) => {
    const rows = await readStagedRows(file);
    const { canvasId, rowCount, table } = await stage(rows);
    expect(rowCount).toBe(count);
    const read = await select(canvasId, `SELECT * EXCLUDE (region, sub_region) FROM ${table}`);
    expect(read.rows).toStrictEqual(rows);
    const { columns } = await select(canvasId, `SELECT * FROM ${table}`);
    expect(columns).toEqual(COLUMNS.map(([name]) => name));
  });

  it('puts each country in its M49 regions, and no other place', async () => {
    const places = [
      ['404', 'Africa', 'Sub-Saharan Africa'],
      ['376', 'Asia', 'Western Asia'],
      ['840', 'Americas', 'Northern America'],
      // Kosovo, the World, the least developed countries.
      ['412', null, null],
      ['1', null, null],
      ['199', null, null],
    ] as const;
    const { canvasId, table } = await stage(places.map(([m49]) => makeStagedRow({ m49 })));
    const read = await select(canvasId, `SELECT m49, region, sub_region FROM ${table}`);
    expect(read.rows).toStrictEqual(
      places.map(([m49, region, sub_region]) => ({ m49, region, sub_region })),
    );
  });

  it('keeps text that SQL or a file format would trip over', async () => {
    const texts = [
      `it's "quoted", with \\ and ; -- and /* */`,
      `'; DROP TABLE x; SELECT '`,
      'two\nlines, a\ttab and a return\r\n',
      'Côte d’Ivoire · 中国 · العربية · 🇰🇪',
      'e\u0301 beside \u00e9',
      '\u00a0padded\u00a0',
      'NULL',
      '',
    ];
    const rows = texts.map((note, index) => makeStagedRow({ note, year: 2000 + index }));
    const { canvasId, table } = await stage(rows);
    const read = await select(canvasId, `SELECT note FROM ${table} ORDER BY year`);
    expect(read.rows).toStrictEqual(texts.map((note) => ({ note })));
  });

  it('keeps numbers to the last digit', async () => {
    const values = [0, -1.5, 0.1, 40.54448683, 4e-5, 712_860_625, 9_007_199_254_740_991, 1.5e300];
    const { canvasId, table } = await stage(
      values.map((value, index) => makeStagedRow({ value, year: 2000 + index })),
    );
    const read = await select(canvasId, `SELECT value FROM ${table} ORDER BY year`);
    expect(read.rows).toStrictEqual(values.map((value) => ({ value })));
  });

  it('gives the engine the documented types, and NULL only where a column can lack a value', async () => {
    const { canvasId } = await stage([makeStagedRow()]);
    const [table] = await server.objectsOn(canvasId);
    expect(table?.columns.map(({ name, nullable, type }) => [name, type, nullable])).toEqual(
      COLUMNS,
    );
  });

  it('adds a table to the canvas that the caller names', async () => {
    const first = await stage(makeStagedRows(2));
    const second = await stage(makeStagedRows(3), first.canvasId);
    expect(second.canvasId).toBe(first.canvasId);
    expect(second.table).not.toBe(first.table);
    expect(server.count()).toBe(1);
    const { tables } = await describeCanvas(first.canvasId);
    expect(tables.map(({ name, rowCount }) => [name, rowCount])).toEqual([
      [first.table, 2],
      [second.table, 3],
    ]);
  });

  it('takes a blank canvas id for none', async () => {
    const first = await stage(makeStagedRows(1));
    const second = await stage(makeStagedRows(1), '');
    expect(second.canvasId).not.toBe(first.canvasId);
    expect(server.count()).toBe(2);
  });

  describe('that fails on a row', () => {
    /** The engine refuses a NULL in this column, after the rows before it went in. */
    const rows = [...makeStagedRows(5), makeStagedRow({ area: null as unknown as string })];

    it('leaves no canvas when it was to make one', async () => {
      await failureOf(stage(rows));
      expect(server.count()).toBe(0);
    });

    it('leaves the canvas of the caller as it was', async () => {
      const kept = await stage(makeStagedRows(2));
      const before = await describeCanvas(kept.canvasId);
      await failureOf(stage(rows, kept.canvasId));
      expect(await describeCanvas(kept.canvasId)).toEqual(before);
      expect(await server.objectsOn(kept.canvasId)).toHaveLength(1);
    });
  });
});

describe('describe', () => {
  it('gives each table its rows, series, years and age, the oldest first', async () => {
    const kenya = await stage(await readStagedRows('kenya.csv'));
    vi.setSystemTime('2026-12-23T13:30:00.000Z');
    const mexico = await stage(await readStagedRows('mexico.csv'), kenya.canvasId);
    const { canvasId, expiresAt, tables } = await describeCanvas(kenya.canvasId);
    expect({ canvasId, expiresAt }).toEqual({
      canvasId: kenya.canvasId,
      expiresAt: '2026-12-24T13:30:00.000Z',
    });
    expect(tables).toStrictEqual([
      {
        createdAt: '2026-12-23T12:00:00.000Z',
        name: kenya.table,
        rowCount: 107,
        series: [
          'AG_LND_FRSTCERT',
          'AG_PRD_FIESMS',
          'DC_FTA_TOTAL',
          'EG_TBA_H2CO',
          'EN_ACS_URB_OPENSP',
          'EN_LKRV_PWAC',
          'EN_MAT_DOMCMPC',
          'EN_TWT_GENV',
          'ER_OAW_MNACD',
          'GB_POP_SCIERD',
          'GR_G14_XDC',
          'NV_IND_MANF',
          'SG_DMK_JDC',
          'SG_GEN_EQPWNN',
          'SG_PLN_RECNDI',
          'SH_BLD_ECOLI',
          'SH_DYN_MORT',
          'SH_STA_MORT',
          'SI_POV_NAHC',
          'SI_RMT_COST',
          'SL_TLF_UEM',
          'SM_POP_REFG_OR',
          'SP_TRN_PUBL',
          'VC_VAW_MARR',
        ],
        years: { first: 1992, last: 2026 },
      },
      {
        createdAt: '2026-12-23T13:30:00.000Z',
        name: mexico.table,
        rowCount: 19,
        series: ['AG_FOOD_WST', 'AG_LND_FRSTCERT', 'ER_FFS_CMPT_CD', 'SH_IHR_CAPS'],
        years: { first: 2000, last: 2024 },
      },
    ]);
  });

  it('explains the columns once for all tables, in the order of the table', async () => {
    const { canvasId } = await stage(makeStagedRows(1));
    await stage(makeStagedRows(1), canvasId);
    const { columns, tables } = await describeCanvas(canvasId);
    expect(columns.map(({ name, type }) => [name, type])).toEqual(
      COLUMNS.map(([name, type]) => [name, type]),
    );
    for (const { meaning, name } of columns) expect(meaning, name).toMatch(/^\S.{5,}\.$/);
    for (const table of tables) expect(table).not.toHaveProperty('columns');
  });

  it('lists series in the order they were staged', async () => {
    const codes = ['ZZ_LAST', 'AA_FIRST', 'MM_MIDDLE'];
    const { canvasId } = await stage([
      ...codes.map((series) => makeStagedRow({ series })),
      ...codes.toReversed().map((series) => makeStagedRow({ series, year: 2022 })),
    ]);
    expect((await describeCanvas(canvasId)).tables[0]?.series).toEqual(codes);
  });

  it('has no years for a table without rows', async () => {
    const { canvasId, rowCount, table } = await stage([]);
    expect(rowCount).toBe(0);
    expect((await describeCanvas(canvasId)).tables).toStrictEqual([
      { createdAt: '2026-12-23T12:00:00.000Z', name: table, rowCount: 0, series: [] },
    ]);
  });

  it('covers the canvas named and no other', async () => {
    const [mine, other] = [await stage(makeStagedRows(1)), await stage(makeStagedRows(2))];
    const { tables } = await describeCanvas(mine.canvasId);
    expect(tables.map(({ name }) => name)).toEqual([mine.table]);
    expect(JSON.stringify(tables)).not.toContain(other.canvasId);
  });

  it('returns a canvas whose last table was dropped, with no table', async () => {
    const { canvasId, table } = await stage(makeStagedRows(1));
    await drop(canvasId, table);
    const { columns, tables } = await describeCanvas(canvasId);
    expect(tables).toEqual([]);
    expect(columns).toHaveLength(COLUMNS.length);
  });

  it.each(['before', 'after'] as const)(
    'leaves out a table that is dropped %s the engine is asked for its tables',
    async (when) => {
      const kept = await stage(makeStagedRows(1));
      const { table } = await stage(makeStagedRows(1), kept.canvasId);
      const { describe: ask } = server.provider;
      vi.spyOn(server.provider, 'describe').mockImplementationOnce(async (...args) => {
        if (when === 'before') await drop(kept.canvasId, table);
        const found = await ask.apply(server.provider, args);
        if (when === 'after') await drop(kept.canvasId, table);
        return found;
      });
      const { tables } = await describeCanvas(kept.canvasId);
      expect(tables.map(({ name }) => name)).toEqual([kept.table]);
    },
  );
});

describe('drop', () => {
  it('deletes the table and leaves the others', async () => {
    const [kept, gone] = [await stage(makeStagedRows(1)), makeStagedRows(2)];
    const { table } = await stage(gone, kept.canvasId);
    await expect(drop(kept.canvasId, table)).resolves.toBe(true);

    const { tables } = await describeCanvas(kept.canvasId);
    expect(tables.map(({ name }) => name)).toEqual([kept.table]);
    const failure = await failureOf(select(kept.canvasId, `SELECT * FROM ${table}`));
    expect(failure.data?.reason).toBe('missing_table');
  });

  it('is false the second time', async () => {
    const { canvasId, table } = await stage(makeStagedRows(1));
    await expect(drop(canvasId, table)).resolves.toBe(true);
    await expect(drop(canvasId, table)).resolves.toBe(false);
  });

  it('is true for one of two calls that arrive together, and false for the other', async () => {
    const { canvasId, table } = await stage(makeStagedRows(1));
    const both = await Promise.all([drop(canvasId, table), drop(canvasId, table)]);
    expect(both.toSorted()).toEqual([false, true]);
  });

  it.each([
    'df_AAAAA_AAAAA',
    'sqlite_master',
    '',
    ' ',
    '../../etc/passwd',
    'x"; DROP TABLE y; --',
    '__proto__',
    `df_${'A'.repeat(5_000)}`,
  ])('is false for the name %j, which no table has', async (name) => {
    const { canvasId } = await stage(makeStagedRows(1));
    await expect(drop(canvasId, name)).resolves.toBe(false);
    expect((await describeCanvas(canvasId)).tables).toHaveLength(1);
  });

  it('is false for a table of another canvas, which stays', async () => {
    const [mine, other] = [await stage(makeStagedRows(1)), await stage(makeStagedRows(2))];
    await expect(drop(mine.canvasId, other.table)).resolves.toBe(false);
    expect((await describeCanvas(other.canvasId)).tables).toHaveLength(1);
  });
});

describe('a canvas', () => {
  /** Every way in, each by the id it is given. */
  const WAYS_IN = [
    ['assertCanvas', assertCanvas],
    ['describe', describeCanvas],
    ['drop', (id: string) => drop(id, 'df_AAAAA_AAAAA')],
    ['query', (id: string) => select(id, 'SELECT 1')],
    ['stage', (id: string) => stage(makeStagedRows(1), id)],
  ] as const;

  it('that is there is confirmed, and gets nothing from that', async () => {
    const { canvasId } = await stage(makeStagedRows(1));
    await expect(assertCanvas(canvasId)).resolves.toBeUndefined();
    expect(await server.objectsOn(canvasId)).toHaveLength(1);
  });

  describe.each(WAYS_IN)('through %s', (_, open) => {
    it.each([
      ['unknown', UNKNOWN_CANVAS],
      ['too short', 'nope'],
      ['the name of a table', 'df_AAAAA_AAAAA'],
      ['pasted with a space', `${UNKNOWN_CANVAS} `],
    ])('is not found by an id that is %s', async (_kind, id) => {
      expect(await failureOf(open(id))).toMatchObject(NOT_FOUND);
      expect(server.count()).toBe(0);
    });

    it('is not found after a day without use', async () => {
      const { canvasId } = await stage(makeStagedRows(1));
      vi.setSystemTime(NOW.getTime() + DAY - 1);
      await assertCanvas(canvasId);
      vi.setSystemTime(NOW.getTime() + 2 * DAY - 1);
      const failure = await failureOf(open(canvasId));
      expect(failure).toMatchObject(NOT_FOUND);
      expect(`${failure.message}${JSON.stringify(failure.data)}`).not.toContain(canvasId);
    });

    it('is not found by a caller of another tenant, in the same words', async () => {
      const { canvasId } = await stage(makeStagedRows(1));
      tenantId = 'another';
      expect(await failureOf(open(canvasId))).toMatchObject(NOT_FOUND);
      tenantId = 'default';
      expect((await describeCanvas(canvasId)).tables).toHaveLength(1);
    });

    it('is unavailable once the engine has stopped', async () => {
      const { canvasId } = await stage(makeStagedRows(1));
      await server.close();
      const failure = await failureOf(open(canvasId));
      expect(failure.code).toBe(JsonRpcErrorCode.ServiceUnavailable);
      expect(failure.data).toEqual({ reason: 'canvas_unavailable' });
      expect(failure.message).toBe('The SQL engine is not available.');
    });
  });

  it('lasts for a week of daily use and not longer, with what is known of its tables', async () => {
    const { canvasId } = await stage(await readStagedRows('kenya.csv'));
    const { tables } = await describeCanvas(canvasId);
    for (let hours = 20; hours < 7 * 24; hours += 20) {
      vi.setSystemTime(NOW.getTime() + hours * HOUR);
      await select(canvasId, 'SELECT 1');
    }
    vi.setSystemTime(NOW.getTime() + 7 * DAY - 1);
    expect(await describeCanvas(canvasId)).toMatchObject({
      expiresAt: '2026-12-30T12:00:00.000Z',
      tables,
    });
    vi.setSystemTime(NOW.getTime() + 7 * DAY);
    expect(await failureOf(describeCanvas(canvasId))).toMatchObject(NOT_FOUND);
  });
});

describe('a server', () => {
  it('without a directory to work in stages nothing, says so, and names no path', async () => {
    const broken = openCanvas({ tempRootPath: `${import.meta.filename}/below-a-file` });
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const failure = await failureOf(
        broken.store.stage({ rows: makeStagedRows(1) }, ...newCall()),
      );
      expect(failure.code).toBe(JsonRpcErrorCode.ServiceUnavailable);
      expect(failure.data).toEqual({ reason: 'canvas_unavailable' });
      expect(failure.message).toBe('The SQL engine is not available.');
      expect(broken.count()).toBe(0);
    }
    await broken.close();
  });

  it('with as many canvases as it allows takes tables only on those', async () => {
    const small = openCanvas({ maxCanvases: 2 });
    const stageThere = (canvasId?: string) =>
      small.store.stage(
        { rows: makeStagedRows(1), ...(canvasId !== undefined && { canvasId }) },
        ...newCall(),
      );
    const [first] = [await stageThere(), await stageThere()];
    const failure = await failureOf(stageThere());
    expect(failure.code).toBe(JsonRpcErrorCode.RateLimited);
    // The recovery is the tool's, because only some tools can stage without a canvas.
    expect(failure.data).toEqual({ reason: 'canvas_capacity_exhausted' });
    expect(failure.message).toBe('This server holds as many canvases as it allows.');
    await expect(stageThere(first.canvasId)).resolves.toMatchObject({ canvasId: first.canvasId });
    expect(small.count()).toBe(2);
    await small.close();
  });

  it('has no store while staging is off, and one over its canvases when it is on', async () => {
    initCanvasStore(undefined);
    expect(getCanvasStore()).toBeUndefined();
    initCanvasStore(server.canvas);
    await getCanvasStore()?.stage({ rows: makeStagedRows(1) }, ...newCall());
    expect(server.count()).toBe(1);
    initCanvasStore(undefined);
    expect(getCanvasStore()).toBeUndefined();
  });
});
