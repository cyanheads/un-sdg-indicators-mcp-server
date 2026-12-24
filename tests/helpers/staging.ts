/**
 * @fileoverview SQL staging over the fake hosts: the canvases behind the tools are on the real SQL
 * engine, and the calls to the tools wait for it. Use with fake timers.
 * @module tests/helpers/staging
 */

import { afterAll, afterEach, beforeAll, beforeEach, expect } from 'vitest';
import { dataframeDescribeTool } from '@/mcp-server/tools/definitions/dataframe-describe.tool.js';
import { dataframeQueryTool } from '@/mcp-server/tools/definitions/dataframe-query.tool.js';
import { getCanvasStore, initCanvasStore, type StagedRow } from '@/services/canvas/canvas-store.js';
import { openCanvas, type TestCanvas, type TestCanvasOptions } from './canvas.js';
import { ask, type QueryAnswer, type QueryInput, refuse } from './query-answers.js';
import { readMarkdown } from './surfaces.js';
import { answerOf, type CallOptions, type Refusal, refusalOf } from './tool-services.js';

/** The canvases behind the tools of the test that runs. */
export interface CanvasHost {
  readonly server: TestCanvas;
}

/** Canvases for every test of the enclosing `describe`. */
export function shareCanvases(options?: TestCanvasOptions): CanvasHost {
  return hostCanvases(beforeAll, afterAll, options);
}

/** New canvases for each test of the enclosing `describe`. */
export function renewCanvases(options?: TestCanvasOptions): CanvasHost {
  return hostCanvases(beforeEach, afterEach, options);
}

function hostCanvases(
  before: typeof beforeAll | typeof beforeEach,
  after: typeof afterAll | typeof afterEach,
  options?: TestCanvasOptions,
): CanvasHost {
  let server: TestCanvas | undefined;
  before(() => {
    server = openCanvas(options);
    initCanvasStore(server.canvas);
  });
  after(async () => {
    initCanvasStore(undefined);
    await server?.close();
  });
  return {
    get server() {
      if (!server) throw new Error('The canvases have not been opened.');
      return server;
    },
  };
}

type Staged = NonNullable<Extract<QueryAnswer['data'], { staged?: unknown }>['staged']>;

/** An answer with the table that the call has staged. */
export type StagedAnswer = QueryAnswer & { readonly staged: Staged };

/** Fails when the call stages nothing. */
export async function stage(input: QueryInput, options: CallOptions = {}): Promise<StagedAnswer> {
  const answer = await ask({ ...input, stage: true }, { ...options, engine: true });
  const staged = 'staged' in answer.data ? answer.data.staged : undefined;
  if (!staged) throw new Error(`Nothing was staged: ${answer.text}`);
  return { ...answer, staged };
}

/** Fails when the call answers. */
export const refuseStage = (input: QueryInput, options: CallOptions = {}): Promise<Refusal> =>
  refuse({ ...input, stage: true }, { ...options, engine: true });

/** Puts rows on a canvas past `sdg_query_data`, for a table that no call to it gives. */
export async function stageRows(
  { server }: CanvasHost,
  rows: readonly StagedRow[],
  canvas_id?: string,
): Promise<Staged> {
  const store = getCanvasStore();
  if (!store) throw new Error('The tools have no canvas.');
  const { canvasId, expiresAt, rowCount, table } = await store.stage(
    { rows, ...(canvas_id !== undefined && { canvasId: canvas_id }) },
    ...server.startCall().args,
  );
  return { canvas_id: canvasId, expires_at: expiresAt, row_count: rowCount, table };
}

export const describeCanvas = (canvas_id: string) =>
  answerOf(dataframeDescribeTool, { canvas_id }, { engine: true });

/** An answer whose surfaces hold the same cells. */
export async function queryCanvas(canvas_id: string, sql: string, limit?: number) {
  const answer = await answerOf(
    dataframeQueryTool,
    { canvas_id, sql, ...(limit !== undefined && { limit }) },
    { engine: true },
  );
  const { columns, row_count, rows } = answer.data;
  expect(readCells(answer.text)).toEqual([
    columns,
    ...rows.map((row) => columns.map((column) => asText(row[column]))),
  ]);
  expect(answer.text).toMatch(new RegExp(`^${row_count} rows?\\.\\n`));
  return answer;
}

/** What a caller has to be able to tell apart in a cell: nothing, a text, and the JSON of a list. */
const asText = (value: unknown): string | null =>
  value === null || typeof value === 'string'
    ? value
    : typeof value === 'object'
      ? JSON.stringify(value)
      : String(value);

/** The headings and the rows of the first table, null where a cell is an emphasised NULL. */
function readCells(markdown: string): (string | null)[][] {
  const [table = ''] = /^\|.*(?:\n\|.*)*/m.exec(markdown) ?? [];
  const [headings = '', , ...rows] = table.split('\n');
  return [headings, ...rows].map((line) =>
    line
      .slice(2, -2)
      .split(' | ')
      .map((cell) => (cell === '*NULL*' ? null : readMarkdown(cell))),
  );
}

export const refuseQuery = (canvas_id: string, sql: string, limit?: number): Promise<Refusal> =>
  refusalOf(
    dataframeQueryTool,
    { canvas_id, sql, ...(limit !== undefined && { limit }) },
    { engine: true },
  );

/** The rows of a query, as the caller reads them from `structuredContent`. */
export const selectFrom = async (
  { canvas_id }: Pick<Staged, 'canvas_id'>,
  sql: string,
): Promise<readonly Record<string, unknown>[]> =>
  (await queryCanvas(canvas_id, sql, 5000)).data.rows;
