/**
 * @fileoverview `sdg_dataframe_query`: one read-only SELECT over the tables staged on a canvas.
 * @module mcp-server/tools/definitions/dataframe-query.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { CanvasIdSchema } from '@cyanheads/mcp-ts-core/canvas';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { createCallBudget } from '@/services/call-budget.js';
import { getCanvasStore, MAX_RESULT_BYTES, MAX_SQL_CHARS } from '@/services/canvas/canvas-store.js';
import { type CountSpec, countInput, serveCount } from '../limit-clamp.js';
import { joinNotices, renderTable } from '../render.js';
import { whileStaging } from '../staging-gate.js';

const LIMIT: CountSpec = {
  cap: 5000,
  defaultValue: 100,
  description: 'Most rows to return, even when the SQL has a larger LIMIT.',
  name: 'limit',
};

export const dataframeQueryTool = whileStaging(
  tool('sdg_dataframe_query', {
    description:
      'Run a read-only SQL SELECT over tables staged with sdg_query_data: averages by region and year, change between two years, joins between two measures, filters over thousands of rows. Needs the canvas_id that sdg_query_data returns under staged when called with stage true. Averages you compute across countries are your own, not official regional figures.',
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    input: z.object({
      canvas_id: CanvasIdSchema.describe(
        'The canvas_id that sdg_query_data returned under staged. It is not a table name.',
      ),
      sql: z
        .string()
        .min(1)
        .max(MAX_SQL_CHARS)
        .describe(
          "One SELECT in DuckDB SQL, with the table and column names that sdg_dataframe_describe gives. Name the columns you need: SELECT * brings them all, some with long source texts. Joins, common table expressions, aggregates, window functions, arithmetic, dates and common text functions run. Lambdas, JSON and struct functions do not. Where an argument sets the length of a text, as in lpad(m49, 3, '0'), write it as a number. Two measures side by side: SELECT a.area, a.year, a.value AS poverty, b.value AS water FROM df_AAAAA_11111 a JOIN df_BBBBB_22222 b USING (m49, year) WHERE a.is_headline AND b.is_headline AND a.area_kind = 'country'.",
        ),
      limit: countInput(LIMIT),
    }),
    output: z.object({
      columns: z
        .array(z.string())
        .describe(
          'Column names in the order selected. A name selected twice comes back as value and value_1, so give each an alias.',
        ),
      rows: z
        .array(z.looseObject({}).describe('One row, by column name.'))
        .describe(
          'Rows in the order of the query. COUNT(*), sums of whole numbers and exact decimals arrive as strings, so that no digit is lost.',
        ),
      row_count: z.number().int().describe('Rows returned.'),
    }),
    enrichment: {
      notice: z
        .string()
        .optional()
        .describe('What to know about this answer, or what to try next.'),
      applied_limit: z
        .number()
        .int()
        .optional()
        .describe('The limit served. Present only when the one sent was lowered.'),
      truncated: z
        .boolean()
        .optional()
        .describe('True when the query has more rows than came back. Absent otherwise.'),
      shown: z.number().int().optional().describe('Rows returned, when truncated.'),
      cap: z.number().int().optional().describe('The limit in force, when truncated.'),
    },
    errors: [
      {
        reason: 'canvas_unavailable',
        code: JsonRpcErrorCode.ServiceUnavailable,
        when: 'The SQL engine is not available',
        recovery:
          'Tables cannot be staged right now. Call sdg_query_data without stage and page through rows with offset.',
      },
      {
        reason: 'canvas_not_found',
        code: JsonRpcErrorCode.NotFound,
        when: 'canvas_id is unknown or has expired',
        recovery: 'Call sdg_query_data with stage true to stage the data again.',
        thrownBy: 'service',
      },
      {
        reason: 'missing_table',
        code: JsonRpcErrorCode.NotFound,
        when: 'The SQL names a table that is not on this canvas',
        recovery: 'Call sdg_dataframe_describe with this canvas_id to see the tables it holds.',
        thrownBy: 'service',
      },
      {
        reason: 'invalid_sql',
        code: JsonRpcErrorCode.ValidationError,
        when: 'The SQL has a syntax error, names a column, function or type that does not exist, or is over a limit on its size',
        recovery:
          'Correct what the message names. sdg_dataframe_describe lists the tables and their columns.',
        thrownBy: 'service',
      },
      {
        reason: 'sql_parse_error',
        code: JsonRpcErrorCode.ValidationError,
        when: 'The SQL could not be parsed when it was run',
        recovery: 'Fix the syntax the message names and send one read-only SELECT.',
        thrownBy: 'service',
      },
      {
        reason: 'sql_execution_error',
        code: JsonRpcErrorCode.ValidationError,
        when: 'The SQL failed on the staged values, or needs more memory than there is',
        recovery:
          'Correct the expression the message names, or leave out the rows it fails on with a WHERE clause.',
        thrownBy: 'service',
      },
      {
        reason: 'non_select_statement',
        code: JsonRpcErrorCode.ValidationError,
        when: 'The SQL is not a SELECT',
        recovery: 'Send one read-only SELECT. SQL cannot create, change or delete a table here.',
        thrownBy: 'service',
      },
      {
        reason: 'multi_statement',
        code: JsonRpcErrorCode.ValidationError,
        when: 'The SQL holds more than one statement',
        recovery: 'Send one read-only SELECT per call, and each further statement in its own.',
        thrownBy: 'service',
      },
      {
        reason: 'denied_function',
        code: JsonRpcErrorCode.ValidationError,
        when: 'The SQL calls a function that is not among those that run here, or uses one in a place where it does not run',
        recovery:
          'Use aggregates, window functions, arithmetic or common text functions in place of the function the message names.',
        thrownBy: 'service',
      },
      {
        reason: 'denied_function_in_plan',
        code: JsonRpcErrorCode.ValidationError,
        when: 'The SQL comes down to a function that is not allowed',
        recovery: 'Remove the function the message names and read only the staged tables.',
        thrownBy: 'service',
      },
      {
        reason: 'sql_read_only',
        code: JsonRpcErrorCode.ValidationError,
        when: 'The SQL names a file, or would write',
        recovery:
          'Send one read-only SELECT over the tables that sdg_dataframe_describe lists. Files cannot be read.',
        thrownBy: 'service',
      },
      {
        reason: 'system_catalog_access',
        code: JsonRpcErrorCode.ValidationError,
        when: "The SQL reads the engine's own catalog",
        recovery: 'Call sdg_dataframe_describe for the names of tables and columns instead.',
        thrownBy: 'service',
      },
      {
        reason: 'plan_operator_not_allowed',
        code: JsonRpcErrorCode.ValidationError,
        when: 'The SQL uses something other than a plain SELECT, such as SHOW TABLES',
        recovery:
          'Send one read-only SELECT with joins, aggregates, window functions or common table expressions. For names, call sdg_dataframe_describe.',
        thrownBy: 'service',
      },
    ],

    async handler({ canvas_id, limit: requested, sql }, ctx) {
      const store = getCanvasStore();
      if (!store) throw ctx.fail('canvas_unavailable', 'The SQL engine is not available.');
      const limit = serveCount(requested, LIMIT);
      if (limit.notice) ctx.enrich({ applied_limit: limit.value });

      const { columns, cutBySize, rows, truncated } = await store.query(
        { canvasId: canvas_id, limit: limit.value, sql },
        ctx,
        createCallBudget(ctx, ctx.signal),
      );
      const notice = joinNotices([
        cutBySize
          ? `Only the first ${rows.length === 1 ? 'row' : `${rows.length} rows`} came back, because one result holds at most ${MAX_RESULT_BYTES / 1_000_000} MB. Select fewer columns, shorten long text with left(column, 200), or page with ORDER BY, LIMIT and OFFSET in the SQL.`
          : undefined,
        truncated && !cutBySize
          ? `The query has more rows than the ${rows.length} returned. Aggregate, add a WHERE clause, or page with ORDER BY, LIMIT and OFFSET in the SQL.${rows.length === limit.value && limit.value < LIMIT.cap ? ` A higher limit returns more, ${LIMIT.cap} at most.` : ''}`
          : undefined,
        rows.length === 0
          ? 'No row matches. Text is compared as written, capitals included: SELECT DISTINCT on a column shows the values it holds.'
          : undefined,
        limit.notice,
      ]);
      if (notice) ctx.enrich.notice(notice);
      if (truncated) {
        ctx.enrich.truncated({
          // The operator can set a lower one, `CANVAS_DEFAULT_ROW_LIMIT`.
          cap: cutBySize ? limit.value : rows.length,
          shown: rows.length,
          ...(notice && { guidance: notice }),
        });
      }
      return { columns: [...columns], rows: [...rows], row_count: rows.length };
    },

    format: ({ columns, row_count, rows }) => [
      {
        type: 'text',
        text: `${row_count} ${row_count === 1 ? 'row' : 'rows'}.\n\n${renderTable(
          columns,
          rows.map((row) => columns.map((column) => cellText(row[column]))),
        )}`,
      },
    ],
  }),
);

/** Lists, structs and intervals as JSON, the way `rows` has them. */
function cellText(value: unknown): string | null {
  if (value === null) return null;
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}
