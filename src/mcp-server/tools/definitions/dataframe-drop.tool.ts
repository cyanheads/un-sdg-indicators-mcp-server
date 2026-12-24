/**
 * @fileoverview `sdg_dataframe_drop`: deletes one staged table.
 * @module mcp-server/tools/definitions/dataframe-drop.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { CanvasIdSchema } from '@cyanheads/mcp-ts-core/canvas';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { escapeMarkdownInline } from '@cyanheads/mcp-ts-core/utils';
import { createCallBudget } from '@/services/call-budget.js';
import { getCanvasStore } from '@/services/canvas/canvas-store.js';
import { whileDropEnabled } from '../staging-gate.js';

export const dataframeDropTool = whileDropEnabled(
  tool('sdg_dataframe_drop', {
    description: 'Delete a table you staged with sdg_query_data before it expires.',
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: true,
      openWorldHint: false,
    },
    input: z.object({
      canvas_id: CanvasIdSchema.describe(
        'The canvas_id that sdg_query_data returned under staged. It is not a table name.',
      ),
      table: z
        .string()
        .describe(
          'Name of the table to delete, such as df_7KQ2M_X4D9P, as sdg_query_data returned it under staged.',
        ),
    }),
    output: z.object({
      table: z.string().describe('The table named in the call.'),
      dropped: z
        .boolean()
        .describe('True when the table was deleted, false when the canvas had no such table.'),
    }),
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
        recovery:
          'Nothing to delete if the canvas has expired. Otherwise send the canvas_id exactly as sdg_query_data returned it under staged.',
        thrownBy: 'service',
      },
    ],

    async handler({ canvas_id, table }, ctx) {
      const store = getCanvasStore();
      if (!store) throw ctx.fail('canvas_unavailable', 'The SQL engine is not available.');
      const dropped = await store.drop(canvas_id, table, ctx, createCallBudget(ctx, ctx.signal));
      return { table, dropped };
    },

    format: ({ dropped, table }) => [
      {
        type: 'text',
        text: escapeMarkdownInline(
          dropped
            ? `Table ${table} was dropped.`
            : `Nothing was dropped: this canvas has no table "${table}".`,
        ),
      },
    ],
  }),
);
