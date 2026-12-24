/**
 * @fileoverview Tests for `sdg_dataframe_drop`, with its setting on: what it deletes, what it leaves,
 * and what a caller reads when there is nothing to delete. The SQL engine is the real one.
 * @module tests/mcp-server/tools/definitions/dataframe-drop.tool.test
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { describe, expect, it, vi } from 'vitest';
import { dataframeDropTool } from '@/mcp-server/tools/definitions/dataframe-drop.tool.js';
import { initCanvasStore } from '@/services/canvas/canvas-store.js';
import { PUBLISHED } from '../../../helpers/query-answers.js';
import { makeStagedRows } from '../../../helpers/staged-rows.js';
import {
  describeCanvas,
  refuseQuery,
  renewCanvases,
  selectFrom,
  stage,
  stageRows,
} from '../../../helpers/staging.js';
import { readMarkdown } from '../../../helpers/surfaces.js';
import { answerOf, refusalOf, shareTools, useFakeTime } from '../../../helpers/tool-services.js';

// Read while the tool is imported.
vi.hoisted(() => vi.stubEnv('SDG_DATAFRAME_DROP_ENABLED', 'true'));

useFakeTime();

const drop = (canvas_id: string, table: string) =>
  answerOf(dataframeDropTool, { canvas_id, table }, { engine: true });

const refuseDrop = (canvas_id: string, table = 'df_AAAAA_AAAAA') =>
  refusalOf(dataframeDropTool, { canvas_id, table }, { engine: true });

const namesOn = async (canvas_id: string) =>
  (await describeCanvas(canvas_id)).data.tables.map(({ name }) => name);

describe('sdg_dataframe_drop', () => {
  shareTools(PUBLISHED);
  const canvases = renewCanvases();

  it('deletes a table that sdg_query_data staged, and leaves the others', async () => {
    const kept = await stage({ areas: ['Kenya'], series: ['SI_POV_NAHC'] });
    const { canvas_id } = kept.staged;
    const gone = await stage({ areas: ['Kenya'], canvas_id, series: ['SP_ACS_BSRVSAN'] });

    const answer = await drop(canvas_id, gone.staged.table);
    expect(answer.data).toEqual({ dropped: true, table: gone.staged.table });
    expect(readMarkdown(answer.text)).toBe(`Table ${gone.staged.table} was dropped.`);

    expect(await namesOn(canvas_id)).toEqual([kept.staged.table]);
    expect(await selectFrom(kept.staged, `SELECT count(*) AS n FROM ${kept.staged.table}`)).toEqual(
      [{ n: '8' }],
    );
    const refusal = await refuseQuery(canvas_id, `SELECT * FROM ${gone.staged.table}`);
    expect(refusal.reason).toBe('missing_table');
  });

  it('does nothing the second time, and says so', async () => {
    const { canvas_id, table } = await stageRows(canvases, makeStagedRows(1));
    await drop(canvas_id, table);
    const answer = await drop(canvas_id, table);
    expect(answer.data).toEqual({ dropped: false, table });
    expect(readMarkdown(answer.text)).toBe(
      `Nothing was dropped: this canvas has no table "${table}".`,
    );
  });

  it('makes room on a full canvas', async () => {
    const { canvas_id, table } = await stageRows(canvases, makeStagedRows(1));
    for (let count = 1; count < 20; count += 1) {
      await stageRows(canvases, makeStagedRows(1), canvas_id);
    }
    await expect(stageRows(canvases, makeStagedRows(1), canvas_id)).rejects.toThrow('20 tables');
    await drop(canvas_id, table);
    await expect(stageRows(canvases, makeStagedRows(1), canvas_id)).resolves.toMatchObject({
      canvas_id,
    });
  });

  it('leaves a table of another canvas, and does not say that there is one', async () => {
    const own = await stageRows(canvases, makeStagedRows(1));
    const other = await stageRows(canvases, makeStagedRows(1));
    const answer = await drop(own.canvas_id, other.table);
    expect(answer.data).toEqual({ dropped: false, table: other.table });
    const invented = await drop(own.canvas_id, 'df_AAAAA_AAAAA');
    expect(readMarkdown(answer.text).replace(other.table, 'df_AAAAA_AAAAA')).toBe(
      readMarkdown(invented.text),
    );
    expect(await namesOn(other.canvas_id)).toEqual([other.table]);
  });

  it.each([
    ['nothing', () => ''],
    ['spaces around the name', (table: string) => ` ${table} `],
    ['quotes', (table: string) => `"${table}"`],
    ['more SQL', (table: string) => `${table}; DROP TABLE ${table}`],
    ['markup', () => '<b>|`x`'],
  ])('takes a name with %s for no table, and shows it as sent', async (_, change) => {
    const { canvas_id, table } = await stageRows(canvases, makeStagedRows(1));
    const sent = change(table);
    const answer = await drop(canvas_id, sent);
    expect(answer.data).toEqual({ dropped: false, table: sent });
    expect(readMarkdown(answer.text)).toContain(`no table "${sent}"`);
    expect(await namesOn(canvas_id)).toEqual([table]);
  });

  it('refuses an unknown canvas in words that fit an expired one too', async () => {
    const other = await stageRows(canvases, makeStagedRows(1));
    const refusal = await refuseDrop('AAAAAAAAAA', other.table);
    expect(refusal).toMatchObject({
      code: JsonRpcErrorCode.NotFound,
      message: 'No canvas has this id, or it has expired.',
      reason: 'canvas_not_found',
      recovery:
        'Nothing to delete if the canvas has expired. Otherwise send the canvas_id exactly as sdg_query_data returned it under staged.',
    });
    expect(refusal.text).toContain(refusal.recovery);
    expect(refusal).toEqual(await refuseDrop('AAAAAAAAAA'));
    expect(await namesOn(other.canvas_id)).toEqual([other.table]);
  });

  it.each(['', 'df_7KQ2M_X4D9P'])('refuses "%s" with what an id looks like', async (canvas_id) => {
    const refusal = await refuseDrop(canvas_id);
    expect(refusal.code).toBe(JsonRpcErrorCode.InvalidParams);
    expect(refusal.message).toMatch(/canvas_id.*A table name is not a canvas ID/s);
  });

  it('without the SQL engine is refused', async () => {
    initCanvasStore(undefined);
    const refusal = await refuseDrop('AAAAAAAAAA');
    expect(refusal).toMatchObject({
      code: JsonRpcErrorCode.ServiceUnavailable,
      message: 'The SQL engine is not available.',
      reason: 'canvas_unavailable',
      recovery:
        'Tables cannot be staged right now. Call sdg_query_data without stage and page through rows with offset.',
    });
    expect(refusal.text).toContain(refusal.recovery);
  });

  it('declares the reasons that it can give, and no other', () => {
    expect(dataframeDropTool.errors?.map(({ reason }) => reason)).toEqual([
      'canvas_unavailable',
      'canvas_not_found',
    ]);
  });
});
