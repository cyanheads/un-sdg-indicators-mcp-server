/**
 * @fileoverview `sdg_dataframe_describe`: the tables staged on one canvas, and what their columns mean.
 * @module mcp-server/tools/definitions/dataframe-describe.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { CanvasIdSchema } from '@cyanheads/mcp-ts-core/canvas';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { escapeMarkdownInline } from '@cyanheads/mcp-ts-core/utils';
import { createCallBudget } from '@/services/call-budget.js';
import { getCanvasStore } from '@/services/canvas/canvas-store.js';
import { renderTable } from '../render.js';
import { whileStaging } from '../staging-gate.js';

const tableSchema = z
  .object({
    name: z.string().describe('Name of the table in SQL.'),
    row_count: z.number().int().describe('Rows in the table, one per figure.'),
    series: z.array(z.string()).describe('Codes of the series in the table.'),
    years: z
      .object({
        first: z.number().int().describe('Earliest year of a figure.'),
        last: z.number().int().describe('Latest year of a figure.'),
      })
      .optional()
      .describe('Years the figures span, over all series. Absent for a table without rows.'),
    created_at: z.string().describe('When the table was staged, as ISO 8601.'),
  })
  .describe('One table.');
type TableEntry = z.infer<typeof tableSchema>;

const columnSchema = z
  .object({
    name: z.string().describe('Name of the column in SQL.'),
    type: z.string().describe('SQL type.'),
    meaning: z.string().describe('What the column holds, and when it is NULL.'),
  })
  .describe('One column.');

export const dataframeDescribeTool = whileStaging(
  tool('sdg_dataframe_describe', {
    description:
      'List the tables you have staged with sdg_query_data on one canvas, with their columns and what each column means. Read it before writing SQL for sdg_dataframe_query.',
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    input: z.object({
      canvas_id: CanvasIdSchema.describe(
        'The canvas_id that sdg_query_data returned under staged. It is not a table name.',
      ),
    }),
    output: z.object({
      canvas_id: z.string().describe('The canvas described.'),
      expires_at: z
        .string()
        .describe(
          'Scheduled expiry in ISO 8601. Using the canvas can extend it up to its lifetime limit. An unauthenticated HTTP server at capacity can reclaim an idle canvas sooner.',
        ),
      tables: z.array(tableSchema).describe('Tables on the canvas, the oldest first.'),
      columns: z
        .array(columnSchema)
        .describe('Columns of every staged table, in order. They are the same in all of them.'),
    }),
    enrichment: {
      notice: z
        .string()
        .optional()
        .describe('What to know about this answer, or what to try next.'),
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
    ],

    async handler({ canvas_id }, ctx) {
      const store = getCanvasStore();
      if (!store) throw ctx.fail('canvas_unavailable', 'The SQL engine is not available.');
      const canvas = await store.describe(canvas_id, ctx, createCallBudget(ctx, ctx.signal));
      if (canvas.tables.length === 0) {
        ctx.enrich.notice(
          'This canvas holds no table. Call sdg_query_data with stage true and this canvas_id to add one.',
        );
      }
      return {
        canvas_id: canvas.canvasId,
        expires_at: canvas.expiresAt,
        tables: canvas.tables.map(({ createdAt, name, rowCount, series, years }) => ({
          name,
          row_count: rowCount,
          series: [...series],
          ...(years && { years }),
          created_at: createdAt,
        })),
        columns: [...canvas.columns],
      };
    },

    format({ canvas_id, columns, expires_at, tables }) {
      const parts = [
        // The caller sends these names back, so they stand as code, where nothing is escaped.
        `${tables.length} ${tables.length === 1 ? 'table' : 'tables'} on canvas_id \`${canvas_id}\`, until ${expires_at}.`,
        ...(tables.length > 0 ? [tables.map(renderFacts).join('\n')] : []),
        `Columns of every staged table:\n\n${renderTable(
          ['Column', 'Type', 'Meaning'],
          columns.map(({ meaning, name, type }) => [name, type, meaning]),
        )}`,
      ];
      return [{ type: 'text', text: parts.join('\n\n') }];
    },
  }),
);

function renderFacts({ created_at, name, row_count, series, years }: TableEntry): string {
  const facts = [
    `${row_count} rows`,
    `series: ${series.length === 0 ? 'none' : escapeMarkdownInline(series.join(', '))}`,
    ...(years ? [`years: ${years.first} to ${years.last}`] : []),
    `staged: ${created_at}`,
  ];
  return `- \`${name}\`: ${facts.join(' · ')}`;
}
