/**
 * @fileoverview Catalogue freshness and unresolved metadata on both response surfaces.
 * @module tests/mcp-server/tools/definitions/catalog-notices.test
 */

import { describe, expect, it, vi } from 'vitest';
import { describeIndicatorTool } from '@/mcp-server/tools/definitions/describe-indicator.tool.js';
import { getAreaProfileTool } from '@/mcp-server/tools/definitions/get-area-profile.tool.js';
import { listReferenceTool } from '@/mcp-server/tools/definitions/list-reference.tool.js';
import { queryDataTool } from '@/mcp-server/tools/definitions/query-data.tool.js';
import { rankCountriesTool } from '@/mcp-server/tools/definitions/rank-countries.tool.js';
import { searchIndicatorsTool } from '@/mcp-server/tools/definitions/search-indicators.tool.js';
import { readMarkdown } from '../../../helpers/surfaces.js';
import { answerOf, renewTools, useFakeTime, writeFigure } from '../../../helpers/tool-services.js';

useFakeTime();

const id = '14.c.1';
const area = 'IDN';
const codes = ['ER_UNCLOS_IMPLE26', 'ER_UNCLOS_RATACC26'];
const rows = codes.map((series) => writeFigure({ area: '360', series, year: 2026 }));
const search = () => answerOf(searchIndicatorsTool, { query: id });
const query = (series: string[]) => answerOf(queryDataTool, { areas: [area], series });
const rank = () => answerOf(rankCountriesTool, { series: id });
const topic = () => answerOf(getAreaProfileTool, { area, topic: id });
const targets = [
  search,
  rank,
  topic,
  () => query([id]),
  () => answerOf(getAreaProfileTool, { area, indicators: [id] }),
  () => answerOf(describeIndicatorTool, { id }),
];

function checkBoth(answer: { notice: string; text: string }, expected: string) {
  for (const surface of [answer.notice, answer.text]) {
    expect(readMarkdown(surface)).toContain(expected);
    expect(readMarkdown(surface).split(expected)).toHaveLength(2);
  }
}

describe('catalogue notices', () => {
  const hosts = renewTools(rows);
  const stale =
    'The series list and coverage were read from UNdata on 2026-12-23T12:00:00.000Z, structure version 1.26, and could not be refreshed. Figures are read separately.';
  const fail = { status: 503, body: 'Service Unavailable' };

  it('qualifies missing links until a single report resolves both codes', async () => {
    hosts.sources.disturb = (label) =>
      label.startsWith('report ER_UNCLOS_') && label.endsWith('26') ? 'hang' : undefined;
    const first = await answerOf(searchIndicatorsTool, { query: id }, { ms: 10_000 });
    expect(first.data.indicators[0]?.series).toEqual([]);
    for (const call of targets) {
      const answer = await call();
      checkBoth(answer, 'may belong to 14.c.1');
      for (const code of codes) checkBoth(answer, code);
      expect(readMarkdown(answer.notice)).toContain('sdg_query_data');
      expect(answer.notice).not.toMatch(/has no published series|No indicator matches/);
    }
    expect((await query(codes)).data.total).toBe(2);
    expect((await query(['ER_MRN_MARIN'])).notice).not.toContain('may belong');
    expect((await answerOf(searchIndicatorsTool, { query: '6.1.1' })).notice).toBe('');
    hosts.sources.disturb = () => undefined;
    await vi.advanceTimersByTimeAsync(600_000);
    const recovered = await search();
    expect(recovered.notice).toBe('');
    expect(recovered.data.indicators[0]?.series.map((s) => s.code)).toEqual(codes);
    expect((await query([id])).data.total).toBe(2);
    expect((await rank()).data.options?.map((s) => s.code)).toEqual(codes);
    expect((await topic()).data.total).toBe(2);
  });

  it('warns throughout a refresh pause, including early results, but never on bundled topics', async () => {
    vi.setSystemTime(new Date('2026-12-23T12:00:00Z'));
    expect((await search()).notice).toBe('');
    await vi.advanceTimersByTimeAsync(86_400_000);
    hosts.sources.disturb = (label) => (label === 'version' ? fail : undefined);
    const expired = await answerOf(
      listReferenceTool,
      { topic: 'about', filter: 'release' },
      { ms: 4000 },
    );
    checkBoth(expired, stale);
    expect(expired.text).not.toContain('Only the current release');
    for (const call of targets) checkBoth(await call(), stale);
    for (const topic of ['codes', 'breakdowns'] as const) {
      const past = await answerOf(listReferenceTool, { topic, offset: 5000 });
      checkBoth(past, stale);
      expect(past.notice).toContain('past the last');
    }
    for (const topic of ['goals', 'targets', 'area_groups', 'areas'] as const) {
      expect((await answerOf(listReferenceTool, { topic, limit: 1 })).notice).not.toContain(
        'refreshed',
      );
    }
    hosts.sources.disturb = () => undefined;
    await vi.advanceTimersByTimeAsync(600_000);
    expect((await search()).notice).toBe('');
  });
});
