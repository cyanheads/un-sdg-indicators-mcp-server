/**
 * @fileoverview Tables staged for SQL: stage, describe, query, drop.
 *
 * Module contract:
 * - The caller holds the canvas id, and it is the only access control. Nothing here lists canvases.
 * - What a table holds (series, years, creation time) is kept in this process, as the canvases are.
 * - The framework bounds the number of canvases and the rows of a result. This module bounds the rows
 *   of a canvas and of all of them together, the length of a statement, and the columns and bytes of a
 *   result. `sql-guard` refuses statements whose result or cost is out of proportion to the tables.
 * - Failures carry the `data.reason` the dataframe tools declare, with no hint that names a framework
 *   method or a generic tool. An engine that cannot be loaded is `canvas_unavailable`. Running out of
 *   time is a `Timeout` without a reason, and a caller's cancellation is rethrown as it is.
 *
 * @module services/canvas/canvas-store
 */

import { setImmediate as nextTurn } from 'node:timers/promises';
import type { Context } from '@cyanheads/mcp-ts-core';
import {
  type CanvasInstance,
  type ColumnSchema,
  type ColumnType,
  type DataCanvas,
  DUCKDB_ERROR_REASONS,
  SQL_GATE_REASONS,
} from '@cyanheads/mcp-ts-core/canvas';
import { config } from '@cyanheads/mcp-ts-core/config';
import {
  McpError,
  notFound,
  rateLimited,
  serviceUnavailable,
  timeout,
  validationError,
} from '@cyanheads/mcp-ts-core/errors';
import { idGenerator, logger, withExtra } from '@cyanheads/mcp-ts-core/utils';
import type { CallBudget } from '@/services/call-budget.js';
import type { AreaKind, BreakdownName } from '@/services/sdg/types.js';
import { type M49Regions, regionsOf } from './m49-regions.js';
import { checkSql } from './sql-guard.js';

/** Longest statement a query takes, in characters. */
export const MAX_SQL_CHARS = 10_000;

const MAX_TABLES_PER_CANVAS = 20;
/** About half of the memory one canvas has by default. */
const MAX_ROWS_PER_CANVAS = 1_000_000;
/** On all canvases together, whoever staged them. */
const MAX_ROWS = 2_000_000;
/** Fourteen staged tables side by side have 490. */
const MAX_COLUMNS = 500;
/** In the names of the columns of one result, which every row repeats. */
const MAX_NAME_CHARS = 20_000;
/** Setting this on an object does nothing, so a row would come back without the column. */
const LOST_NAME = '__proto__';
/** Largest result of one query. More than twice what the widest 5,000 rows of a staged table take. */
export const MAX_RESULT_BYTES = 20_000_000;
/** Longest engine message passed on to the caller. */
const MAX_MESSAGE_CHARS = 1_000;

/** Rows appended between two turns of the event loop, so that a cancellation can arrive and other calls go on. */
const ROWS_PER_TURN = 1_000;

/** One figure to stage. Keys are the column names. The dimension columns hold labels, `Total` for `_T`. */
export type StagedRow = Readonly<Record<BreakdownName, string>> & {
  readonly area: string;
  readonly area_kind: AreaKind;
  readonly base_period: string | null;
  readonly indicator: string | null;
  readonly is_headline: boolean;
  readonly iso3: string | null;
  readonly lower: number | null;
  readonly m49: string;
  readonly nature: string | null;
  readonly note: string | null;
  readonly period_covered: string | null;
  readonly series: string;
  readonly source: string | null;
  readonly status: string | null;
  readonly title: string | null;
  readonly unit: string | null;
  readonly updated: string | null;
  readonly upper: number | null;
  readonly value: number | null;
  readonly value_scaled: number | null;
  readonly value_text: string | null;
  readonly year: number;
};

/** One row of a staged table: the figure, and the regions that its m49 leads to. */
type TableRow = StagedRow & M49Regions;

/** What to stage. */
export interface StageRequest {
  /** Adds the table to that canvas. Left out, a new canvas is made. */
  readonly canvasId?: string;
  readonly rows: readonly StagedRow[];
}

/** Where the rows went. */
export interface StagedTable {
  readonly canvasId: string;
  /** ISO 8601. */
  readonly expiresAt: string;
  readonly rowCount: number;
  readonly table: string;
}

/** One column of a staged table. */
export interface StagedColumn {
  readonly meaning: string;
  readonly name: keyof TableRow;
  readonly type: ColumnType;
}

/** One table on a canvas. */
export interface CanvasTable {
  /** ISO 8601. */
  readonly createdAt: string;
  readonly name: string;
  readonly rowCount: number;
  readonly series: readonly string[];
  readonly years?: { readonly first: number; readonly last: number };
}

/** The tables of one canvas. */
export interface CanvasDescription {
  readonly canvasId: string;
  /** Of every table, in order. */
  readonly columns: readonly StagedColumn[];
  /** ISO 8601. */
  readonly expiresAt: string;
  readonly tables: readonly CanvasTable[];
}

/** Rows of a query, at most the limit asked for. */
export interface SqlResult {
  readonly columns: readonly string[];
  /** The size of the rows ended the result before their number did. Then `truncated` is true as well. */
  readonly cutBySize: boolean;
  readonly rows: readonly Readonly<Record<string, unknown>>[];
  /** The query produced more rows than were returned. */
  readonly truncated: boolean;
}

/** Used by `sdg_query_data` for `stage`, and by the three dataframe tools. */
export interface CanvasStore {
  /** Rejects with `canvas_not_found` unless the canvas is there. For a caller with slow work to do before it stages. */
  assertCanvas(canvasId: string, ctx: Context, call: CallBudget): Promise<void>;
  describe(canvasId: string, ctx: Context, call: CallBudget): Promise<CanvasDescription>;
  /** False when the table was not there. */
  drop(canvasId: string, table: string, ctx: Context, call: CallBudget): Promise<boolean>;
  query(
    request: { readonly canvasId: string; readonly limit: number; readonly sql: string },
    ctx: Context,
    call: CallBudget,
  ): Promise<SqlResult>;
  /** Stages every row as one new table. A failure leaves no table. */
  stage(request: StageRequest, ctx: Context, call: CallBudget): Promise<StagedTable>;
}

/** `nullable` has to agree with the row type, so a column that changes in one place fails to compile. */
type ColumnSpecs = {
  readonly [Name in keyof TableRow]: {
    readonly meaning: string;
    readonly nullable: null extends TableRow[Name] ? true : false;
    readonly type: ColumnType;
  };
};

const breakdownColumn = (meaning: string) =>
  ({
    meaning: `${meaning} Total when the figure is not split by it.`,
    nullable: false,
    type: 'VARCHAR',
  }) as const;

/** Every staged table has these columns, in this order. */
const COLUMN_SPECS: ColumnSpecs = {
  series: { type: 'VARCHAR', nullable: false, meaning: 'Series code.' },
  title: {
    type: 'VARCHAR',
    nullable: true,
    meaning: 'Series title. NULL when the source publishes none.',
  },
  indicator: {
    type: 'VARCHAR',
    nullable: true,
    meaning: 'Official indicator number. NULL when the source ties the series to none.',
  },
  area: {
    type: 'VARCHAR',
    nullable: false,
    meaning: 'Name of the place as the source writes it.',
  },
  m49: {
    type: 'VARCHAR',
    nullable: false,
    meaning: 'M49 code of the place, as text without leading zeros.',
  },
  iso3: {
    type: 'VARCHAR',
    nullable: true,
    meaning: 'ISO 3166-1 alpha-3 code. NULL for a place that has none.',
  },
  area_kind: {
    type: 'VARCHAR',
    nullable: false,
    meaning:
      "country, region, group or other. Filter on 'country' before averaging or ranking, because a region or group stands beside its own members.",
  },
  region: {
    type: 'VARCHAR',
    nullable: true,
    meaning:
      'M49 region of a country, to group by: Africa, Americas, Asia, Europe or Oceania. NULL for a region or group, and for Antarctica, Kosovo and Other non-specified areas in Eastern Asia.',
  },
  sub_region: {
    type: 'VARCHAR',
    nullable: true,
    meaning:
      'M49 sub-region of a country, such as Sub-Saharan Africa or Western Asia. NULL where region is.',
  },
  year: {
    type: 'INTEGER',
    nullable: false,
    meaning: 'Year the source files the figure under.',
  },
  period_covered: {
    type: 'VARCHAR',
    nullable: true,
    meaning: 'Period the figure covers, as the source writes it. NULL when it is simply the year.',
  },
  value: {
    type: 'DOUBLE',
    nullable: true,
    meaning:
      'The figure as published, in the unit of the row. NULL when the source publishes only a bound or a range, so an average or a sum leaves that row out.',
  },
  value_text: {
    type: 'VARCHAR',
    nullable: true,
    meaning:
      'What the source publishes in place of one number: a bound such as <2.5, or a range such as 1100 to 2100, whose ends are lower and upper. NULL when value holds a number.',
  },
  value_scaled: {
    type: 'DOUBLE',
    nullable: true,
    meaning:
      'The figure in the base unit, when it is published in thousands, millions and so on. NULL otherwise.',
  },
  lower: {
    type: 'DOUBLE',
    nullable: true,
    meaning:
      'Lower bound of the uncertainty interval, or of a published range. NULL when none is published.',
  },
  upper: {
    type: 'DOUBLE',
    nullable: true,
    meaning:
      'Upper bound of the uncertainty interval, or of a published range. NULL when none is published.',
  },
  unit: {
    type: 'VARCHAR',
    nullable: true,
    meaning: 'Unit of value, with its multiplier spelled out.',
  },
  base_period: {
    type: 'VARCHAR',
    nullable: true,
    meaning: 'Year or years an index or a constant price is relative to. NULL when there is none.',
  },
  nature: {
    type: 'VARCHAR',
    nullable: true,
    meaning:
      'How the figure came about, such as country data, estimated or modelled. NULL when the source does not say.',
  },
  status: {
    type: 'VARCHAR',
    nullable: true,
    meaning:
      'A qualification by the source that changes how the figure reads. NULL when there is none.',
  },
  sex: breakdownColumn('Sex.'),
  age: breakdownColumn('Age group.'),
  location: breakdownColumn('Urban, rural, or another degree of urbanisation.'),
  wealth: breakdownColumn('Income or wealth group.'),
  education: breakdownColumn('Level of education.'),
  occupation: breakdownColumn('Occupation.'),
  place: breakdownColumn('City, site or partner country.'),
  category: breakdownColumn('Category specific to the series.'),
  disability: breakdownColumn('Disability status.'),
  activity: breakdownColumn('Economic activity.'),
  product: breakdownColumn('Product or material.'),
  is_headline: {
    type: 'BOOLEAN',
    nullable: false,
    meaning:
      'TRUE on the rows that stand for the overall figure, the ones sdg_query_data returns when no breakdown is asked for. A series with no total for a dimension has TRUE on every category of it.',
  },
  source: {
    type: 'VARCHAR',
    nullable: true,
    meaning: 'Where the figure comes from, as published. NULL when the source does not say.',
  },
  note: {
    type: 'VARCHAR',
    nullable: true,
    meaning: 'Comments published with the figure. NULL when there are none.',
  },
  updated: {
    type: 'VARCHAR',
    nullable: true,
    meaning: 'Date the source last updated the figure, as YYYY-MM-DD text.',
  },
};

const COLUMN_NAMES = Object.keys(COLUMN_SPECS) as readonly (keyof TableRow)[];

const TABLE_SCHEMA: ColumnSchema[] = COLUMN_NAMES.map((name) => ({
  name,
  nullable: COLUMN_SPECS[name].nullable,
  type: COLUMN_SPECS[name].type,
}));

const STAGED_COLUMNS: readonly StagedColumn[] = COLUMN_NAMES.map((name) => ({
  meaning: COLUMN_SPECS[name].meaning,
  name,
  type: COLUMN_SPECS[name].type,
}));

/** Longer than any call can keep a canvas past the time its ledger has. */
const EXPIRY_GRACE_MS = 60_000;

const NAME_CHARSET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

const randomGroup = (length: number): string =>
  idGenerator.generateRandomString(length, NAME_CHARSET);

/**
 * What one canvas holds, stages still running included. Kept in this process because the canvases
 * are, and because the engine records no creation time.
 */
interface CanvasLedger {
  /** Epoch milliseconds. The registry moves it on while a call runs, so it can be a little early. */
  expiresAt: number;
  /** Characters in the longest text that was staged in each column. */
  readonly longest: Map<string, number>;
  /** In order of creation. */
  readonly tables: Map<string, Omit<CanvasTable, 'name'>>;
}

export function createCanvasStore(canvas: DataCanvas): CanvasStore {
  const ledgers = new Map<string, CanvasLedger>();

  /** The canvas, whose time starts again, with its ledger. Without an id, a new one. */
  const acquire = async (
    canvasId: string | undefined,
    ctx: Context,
    signal: AbortSignal,
  ): Promise<{ readonly instance: CanvasInstance; readonly ledger: CanvasLedger }> => {
    const instance = await canvas.acquire(canvasId, ctx, { signal });
    const expiresAt = Date.parse(instance.expiresAt);
    const ledger = ledgers.get(instance.canvasId) ?? {
      expiresAt,
      longest: new Map(COLUMN_NAMES.map((name) => [name, 0])),
      tables: new Map(),
    };
    ledger.expiresAt = expiresAt;
    ledgers.set(instance.canvasId, ledger);
    return { instance, ledger };
  };

  const assertRoomOnServer = (rowCount: number): void => {
    const longGone = Date.now() - EXPIRY_GRACE_MS;
    let held = 0;
    for (const [canvasId, { expiresAt, tables }] of ledgers) {
      if (expiresAt < longGone) ledgers.delete(canvasId);
      else held += rowsIn(tables);
    }
    if (held + rowCount <= MAX_ROWS) return;
    throw rateLimited(
      `This server holds at most ${MAX_ROWS} staged rows, and has no room for ${rowCount} more.`,
      {
        reason: 'canvas_capacity_exhausted',
        recovery: {
          hint: 'Send the call without stage and page through rows with offset, or stage again later.',
        },
      },
    );
  };

  /** Leaves nothing of a stage that failed. A canvas made for it goes too, since no one knows its id. */
  const undoStage = async (
    instance: CanvasInstance,
    table: string,
    ctx: Context,
  ): Promise<void> => {
    try {
      if (instance.isNew) {
        await canvas.drop(instance.canvasId, ctx);
        ledgers.delete(instance.canvasId);
      } else {
        await instance.drop(table);
        ledgers.get(instance.canvasId)?.tables.delete(table);
      }
    } catch (error) {
      // The failure that ended the stage is the one the caller gets.
      logger.warning(
        'A failed stage could not be cleaned up.',
        withExtra(ctx, { error: String(error) }),
      );
    }
  };

  return {
    async assertCanvas(canvasId, ctx, call) {
      const { run, signal } = guardCanvas(call, 'Send the same call again.');
      await run(acquire(canvasId, ctx, signal));
    },

    async describe(canvasId, ctx, call) {
      const { run, signal } = guardCanvas(call, 'Send the same call again.');
      const { instance, ledger } = await run(acquire(canvasId, ctx, signal));
      const staged = await run(instance.describe({ kind: 'table', signal }));
      const inEngine = new Set(staged.map(({ name }) => name));

      // A table that is not in the engine yet is still being staged.
      const tables = Array.from(ledger.tables, ([name, table]) => ({
        name,
        ...table,
      })).filter(({ name }) => inEngine.has(name));
      return { canvasId, columns: STAGED_COLUMNS, expiresAt: instance.expiresAt, tables };
    },

    async drop(canvasId, table, ctx, call) {
      const { run, signal } = guardCanvas(call, 'Send the same call again.');
      const { instance, ledger } = await run(acquire(canvasId, ctx, signal));
      const { tables } = ledger;
      if (!tables.has(table)) return false;
      const dropped = await run(
        instance.drop(table).catch((error: unknown) => {
          // Another call that arrived with this one dropped it.
          if (error instanceof McpError && error.data?.reason === MISSING_TABLE) return false;
          throw error;
        }),
      );
      tables.delete(table);
      return dropped;
    },

    async query({ canvasId, limit, sql }, ctx, call) {
      if (sql.length > MAX_SQL_CHARS) throw statementTooLong(sql.length);
      const { run, signal } = guardCanvas(call, LIGHTER_QUERY_HINT);
      const { instance, ledger } = await run(acquire(canvasId, ctx, signal));
      // A view puts the statement through the SQL gate as it was sent, and gives its columns names of their own.
      const view = `sql_${randomGroup(10)}`;
      try {
        const stagedTables = new Set(ledger.tables.keys().map((name) => name.toLowerCase()));
        await run(checkSql(instance, { sql, stagedTables, tableColumns: ledger.longest }, signal));
        const { columns } = await run(
          instance
            .registerView(view, sql, { denySystemCatalogs: true, signal })
            .catch(rethrowStatementFault),
        );
        assertColumns(columns);
        const rowLimit = Math.min(limit, config.canvas.defaultRowLimit);
        const { rows, truncated = false } = await run(
          instance
            .query(readWithinBytes(view, columns, rowLimit), { rowLimit, signal })
            .catch(rethrowStatementFault),
        );
        const kept = rows.map(({ result }) => result).filter(isRow);
        if (kept.length === 0 && rows.length > 0) throw rowTooLarge();
        const cutBySize = kept.length < rows.length;
        return { columns, cutBySize, rows: kept, truncated: truncated || cutBySize };
      } finally {
        // It fails only on a canvas that has gone, and the view with it.
        await instance.drop(view).catch((error: unknown) => {
          logger.debug(
            'The view of a query was not dropped.',
            withExtra(ctx, { error: String(error) }),
          );
        });
      }
    },

    async stage({ canvasId, rows }, ctx, call) {
      const { run, signal } = guardCanvas(
        call,
        'Send the same call again, because the figures already read are kept. If that ends the same way, ask for fewer series or places, or leave out stage.',
      );
      const { instance, ledger } = await run(acquire(canvasId || undefined, ctx, signal));
      const table = `df_${randomGroup(5)}_${randomGroup(5)}`;
      try {
        // Checked and entered without a wait between the two, so calls that arrive together count each other.
        assertRoom(ledger, rows.length);
        assertRoomOnServer(rows.length);
        ledger.tables.set(table, { createdAt: new Date().toISOString(), ...contentsOf(rows) });

        await run(
          instance.registerTable(table, inTurns(rows, ledger), { schema: TABLE_SCHEMA, signal }),
        );
        call.signal.throwIfAborted();
        return {
          canvasId: instance.canvasId,
          expiresAt: instance.expiresAt,
          rowCount: rows.length,
          table,
        };
      } catch (error) {
        await undoStage(instance, table, ctx);
        throw error;
      }
    },
  };
}

/** Runs canvas calls within the time and the cancellation of one tool call, and turns their failures into the declared ones. */
function guardCanvas(
  call: CallBudget,
  overTimeHint: string,
): { readonly signal: AbortSignal; run<T>(work: Promise<T>): Promise<T> } {
  const signal = AbortSignal.any([call.signal, AbortSignal.timeout(call.remainingMs())]);
  return {
    signal,
    async run(work) {
      try {
        return await work;
      } catch (error) {
        call.signal.throwIfAborted();
        if (signal.aborted) {
          throw timeout(
            'The SQL engine did not finish within the time limit.',
            { recovery: { hint: overTimeHint } },
            { cause: error },
          );
        }
        throw toDeclaredError(error);
      }
    },
  };
}

const rowsIn = (tables: CanvasLedger['tables']): number =>
  tables.values().reduce((sum, table) => sum + table.rowCount, 0);

function assertRoom({ tables }: CanvasLedger, rowCount: number): void {
  const held = rowsIn(tables);
  if (tables.size < MAX_TABLES_PER_CANVAS && held + rowCount <= MAX_ROWS_PER_CANVAS) return;
  throw rateLimited(
    `One canvas holds at most ${MAX_TABLES_PER_CANVAS} tables and ${MAX_ROWS_PER_CANVAS} rows in all. This one has ${tables.size} tables with ${held} rows, and the call would add ${rowCount}.`,
    {
      reason: 'canvas_capacity_exhausted',
      retryable: false,
      recovery: {
        hint: 'Send the call without canvas_id to start a new canvas, or with fewer series or places.',
      },
    },
  );
}

async function* inTurns(
  rows: readonly StagedRow[],
  { longest }: CanvasLedger,
): AsyncGenerator<TableRow> {
  for (const [index, figure] of rows.entries()) {
    if (index % ROWS_PER_TURN === 0) await nextTurn();
    const row = { ...figure, ...regionsOf(figure.m49) };
    yield row;
    for (const [name, value] of Object.entries(row)) {
      if (typeof value !== 'string' || value.length <= (longest.get(name) ?? 0)) continue;
      longest.set(name, value.length);
    }
  }
}

/** The series in the order they were staged, and the years they span. */
function contentsOf(
  rows: readonly StagedRow[],
): Pick<CanvasTable, 'rowCount' | 'series' | 'years'> {
  const series = new Set<string>();
  let first = Number.POSITIVE_INFINITY;
  let last = Number.NEGATIVE_INFINITY;
  for (const row of rows) {
    series.add(row.series);
    first = Math.min(first, row.year);
    last = Math.max(last, row.year);
  }
  return {
    rowCount: rows.length,
    series: [...series],
    ...(rows.length > 0 && { years: { first, last } }),
  };
}

/**
 * Reads the first `limit` rows of a view and one more. Each row comes back as one struct, NULL from
 * the row on that takes the result past its size, so the bound holds before anything leaves the
 * engine. The struct is addressed by the view's random name, which no column of the caller's can hide.
 * Columns are measured one by one, which makes no copy of the row.
 */
function readWithinBytes(view: string, columns: readonly string[], limit: number): string {
  const sizes = columns.map((name) => `strlen(${view}."${name.replaceAll('"', '""')}"::VARCHAR)`);
  const rowBytes = `list_sum([${Buffer.byteLength(JSON.stringify(columns))}, ${sizes.join(', ')}])`;
  return `SELECT CASE WHEN sum(${rowBytes}) OVER (ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) <= ${MAX_RESULT_BYTES} THEN ${view} END AS result FROM (SELECT * FROM ${view} LIMIT ${limit + 1}) AS ${view}`;
}

const isRow = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null;

const statementTooLong = (length: number): McpError =>
  validationError(
    `The statement is ${length} characters long. The most one query takes is ${MAX_SQL_CHARS}.`,
    {
      reason: SQL_GATE_REASONS.invalidSql,
      recovery: { hint: 'Shorten the statement, or split the work over several queries.' },
    },
  );

function assertColumns(names: readonly string[]): void {
  const refuse = (message: string, hint: string): McpError =>
    validationError(message, { reason: SQL_GATE_REASONS.invalidSql, recovery: { hint } });

  if (names.length > MAX_COLUMNS) {
    throw refuse(
      `The query returns ${names.length} columns. The most one result may have is ${MAX_COLUMNS}.`,
      'Name the columns you need instead of selecting all of them.',
    );
  }
  const length = names.reduce((sum, name) => sum + name.length, 0);
  if (length > MAX_NAME_CHARS) {
    throw refuse(
      `The names of the columns take ${length} characters. The most one result may have is ${MAX_NAME_CHARS}.`,
      'Give the columns shorter names with AS.',
    );
  }
  if (names.includes(LOST_NAME)) {
    throw refuse(
      `A column of the result cannot be called ${LOST_NAME}.`,
      'Give it another name with AS.',
    );
  }
}

const rowTooLarge = (): McpError =>
  validationError(
    `The first row alone is larger than the ${MAX_RESULT_BYTES} bytes one result may have.`,
    {
      reason: DUCKDB_ERROR_REASONS.sqlExecutionError,
      recovery: { hint: 'Select fewer columns, or shorten long text with left(column, 200).' },
    },
  );

const LIGHTER_QUERY_HINT =
  'Filter or aggregate each table before joining or sorting it, and select only the columns you need.';

/** Gives a reason to the faults of a statement that the canvas files under those of the engine. */
function rethrowStatementFault(error: unknown): never {
  if (!(error instanceof McpError) || error.data?.reason !== undefined) throw error;
  const reason = DUCKDB_ERROR_REASONS.sqlExecutionError;
  if (error.message.includes('Out of Memory Error')) {
    throw validationError(
      'The query needs more memory than one canvas has.',
      { reason, recovery: { hint: LIGHTER_QUERY_HINT } },
      { cause: error },
    );
  }
  if (ENGINE_ERROR.exec(error.message)?.[1] === undefined) throw error;
  throw validationError(error.message, { reason }, { cause: error });
}

const MISSING_TABLE = 'missing_table';

/** What a caller can put right in the SQL. */
const SQL_REASONS: ReadonlySet<unknown> = new Set([
  MISSING_TABLE,
  DUCKDB_ERROR_REASONS.sqlExecutionError,
  DUCKDB_ERROR_REASONS.sqlParseError,
  DUCKDB_ERROR_REASONS.sqlReadOnly,
  SQL_GATE_REASONS.deniedFunction,
  SQL_GATE_REASONS.deniedFunctionInPlan,
  SQL_GATE_REASONS.invalidSql,
  SQL_GATE_REASONS.multiStatement,
  SQL_GATE_REASONS.nonSelectStatement,
  SQL_GATE_REASONS.planOperatorNotAllowed,
  SQL_GATE_REASONS.systemCatalogAccess,
]);

/** Only the reason and the hint go out as data. What else the canvas reports stays on the cause, for the log. */
function toDeclaredError(error: unknown): McpError {
  const reason = error instanceof McpError ? error.data?.reason : undefined;
  if (error instanceof McpError && SQL_REASONS.has(reason)) return toSqlError(error, reason);
  if (reason === 'canvas_not_found' || reason === 'canvas_id_malformed') {
    return notFound(
      'No canvas has this id, or it has expired.',
      { reason: 'canvas_not_found' },
      { cause: error },
    );
  }
  if (reason === 'canvas_capacity_exhausted') {
    return rateLimited(
      'This server holds as many canvases as it allows.',
      { reason },
      { cause: error },
    );
  }
  return serviceUnavailable(
    'The SQL engine is not available.',
    { reason: 'canvas_unavailable' },
    { cause: error },
  );
}

/** The engine's class on a message, captured when that class speaks about the statement. The text of the others stays in the log. */
const ENGINE_ERROR =
  /\b(?:(Binder|Catalog|Conversion|Invalid Input|Not implemented|Out of Range|Parser|Syntax)|\w+) Error: /;

const DESCRIBE_TOOL = 'sdg_dataframe_describe';

function toSqlError(error: McpError, reason: unknown): McpError {
  const engine = ENGINE_ERROR.exec(error.message);
  const isAboutStatement = !engine || engine[1] !== undefined;
  const hint = isAboutStatement ? hintOf(error, reason) : undefined;
  return new McpError(
    error.code,
    isAboutStatement
      ? firstParagraph(error.message.slice(engine?.index ?? 0))
      : 'The SQL engine could not run this statement.',
    { reason, ...(hint !== undefined && { recovery: { hint } }) },
    { cause: error, ...(error.literals && { literals: error.literals }) },
  );
}

/** After a blank line the engine prints an excerpt of the statement it ran, or settings to change. Neither is the caller's. */
function firstParagraph(text: string): string {
  const end = text.indexOf('\n\n');
  return text.slice(0, Math.min(end === -1 ? text.length : end, MAX_MESSAGE_CHARS));
}

/** The framework's hint, with this server's tool in place of the generic one. Without a hint the tool's own recovery is shown. */
function hintOf(error: McpError, reason: unknown): string | undefined {
  if (reason === MISSING_TABLE) {
    return `Call ${DESCRIBE_TOOL} with this canvas_id to see the tables it holds.`;
  }
  // SHOW TABLES ends here, and the framework's hint does not say where the names are.
  if (reason === SQL_GATE_REASONS.planOperatorNotAllowed) return;
  const recovery = error.data?.recovery;
  if (!isRow(recovery) || typeof recovery.hint !== 'string') return;
  // No tool defines views, so a hint to redefine one cannot be followed.
  if (/\bview\b/.test(recovery.hint)) return;
  return recovery.hint.replaceAll("this server's dataframe-describe tool", DESCRIBE_TOOL);
}

let _store: CanvasStore | undefined;

/** Called once in `setup()` with `core.canvas`, which is undefined when staging is off. */
export function initCanvasStore(canvas: DataCanvas | undefined): void {
  _store = canvas && createCanvasStore(canvas);
}

/** Undefined when staging is off. */
export function getCanvasStore(): CanvasStore | undefined {
  return _store;
}
