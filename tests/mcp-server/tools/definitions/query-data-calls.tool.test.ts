/**
 * @fileoverview Tests for the size and the fate of a call of `sdg_query_data`: its pages, the count of
 * every series and place, what one call reads at most, requests that fail, and the calls that are
 * refused. The network is faked at `fetch`.
 * @module tests/mcp-server/tools/definitions/query-data-calls.tool.test
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { describe, expect, it, vi } from 'vitest';
import { membersOf } from '@/services/sdg/areas.js';
import type { Reply } from '../../../helpers/fake-host.js';
import {
  ask,
  only,
  PUBLISHED,
  pairsOf,
  type QueryAnswer,
  type QueryInput,
  refuse,
  valuesOf,
} from '../../../helpers/query-answers.js';
import { readMarkdown } from '../../../helpers/surfaces.js';
import {
  refusalOf,
  renewTools,
  shareTools,
  useFakeTime,
  writeFigure,
} from '../../../helpers/tool-services.js';

const SECOND = 1_000;

/** Long enough for a request to fail and for both of its retries to fail too. */
const RETRIES = { ms: 4 * SECOND };

/** When a call stops waiting for figures, 5 seconds before its own end. */
const WAITED_OUT = { ms: 50 * SECOND };

const DOWN: Reply = { body: 'Service Unavailable', status: 503 };

useFakeTime();

/** Every page of a call, from the first to the one that names no next. */
async function walk(input: QueryInput): Promise<QueryAnswer[]> {
  const pages: QueryAnswer[] = [];
  let offset: number | undefined = 0;
  while (offset !== undefined) {
    const page: QueryAnswer = await ask({ ...input, offset });
    pages.push(page);
    const next: number | undefined = page.data.next_offset;
    if (next !== undefined && next <= offset) throw new Error(`Page ${offset} leads to ${next}.`);
    offset = next;
  }
  return pages;
}

/** Year and value of the saved rows of one series and place, in the order of the source. */
const savedValues = (series: string, area: string): [year: number, value: number][] =>
  PUBLISHED.flatMap((line) => {
    const fields = line.split(',', 18);
    return fields[3] === series && fields[4] === area
      ? [[Number(fields[16]), Number(fields[17])] as [number, number]]
      : [];
  });

describe('an input under the name it has in another tool', () => {
  shareTools(PUBLISHED);

  it.each<[string, Record<string, unknown>]>([
    ['indicator and country', { country: 'Kenya', indicator: 'SI_POV_NAHC' }],
    ['indicators and area', { area: 'Kenya', indicators: ['SI_POV_NAHC'] }],
    ['countries', { countries: ['Kenya'], series: ['SI_POV_NAHC'] }],
  ])('is read: %s', async (_, input) => {
    // Rows from 2015 on, of eight since 1992.
    const answer = await ask({ ...input, since_year: 2015 } as unknown as QueryInput);
    expect(new Set(pairsOf(answer))).toEqual(new Set(['SI_POV_NAHC.404']));
    expect(valuesOf(answer)).toEqual([
      [2015, 36.1],
      [2020, 42.9],
      [2021, 38.6],
      [2022, 39.8],
    ]);
  });
});

describe('the pages', () => {
  shareTools(PUBLISHED);

  const POVERTY = { areas: ['Kenya', 'Argentina'], series: ['SI_POV_NAHC'] };

  it('hold every row once, and a line with the page of its first row', async () => {
    // Eight rows for Kenya and nine for Argentina, so the second page starts inside a line.
    const pages = await walk({ ...POVERTY, limit: 5 });
    expect(pages.flatMap(valuesOf)).toEqual([
      ...savedValues('SI_POV_NAHC', '404'),
      ...savedValues('SI_POV_NAHC', '32'),
    ]);
    expect(pages.map(({ data }) => data.rows.length)).toEqual([5, 5, 5, 2]);
    expect(pages.map(({ data }) => data.lines.map(({ m49 }) => m49))).toEqual([
      ['404'],
      ['32'],
      [],
      [],
    ]);
    // The change is that of the whole line, not of the part of it on the page.
    expect(pages[0]?.data.lines[0]?.change).toMatchObject({ first_year: 1992, last_year: 2022 });
    for (const { data } of pages) {
      expect(data.total).toBe(17);
      expect(data.series).toEqual(pages[0]?.data.series);
    }
  });

  it('number their own notes from 1, and hold no other', async () => {
    for (const { data } of await walk({ ...POVERTY, limit: 4 })) {
      const used = new Set(data.rows.flatMap(({ note_ids }) => note_ids));
      expect(data.notes.map(({ id }) => id)).toEqual([...used]);
      expect([...used]).toEqual(Array.from(used, (_, index) => index + 1));
    }
  });

  it('go on for the places without a figure after the rows have ended', async () => {
    const pages = await walk({
      areas: ['Kenya', 'Mexico', 'Nauru', 'Tokelau', 'Fiji', 'Samoa', 'Tonga'],
      latest_only: true,
      limit: 2,
      series: ['SH_STA_MORT'],
    });
    expect(
      pages.map(({ data }) => [data.rows.length, data.missing.map(({ area }) => area)]),
    ).toEqual([
      [2, ['Naoero', 'Tokelau']],
      [0, ['Fiji', 'Samoa']],
      [0, ['Tonga']],
    ]);
    for (const { data, notice, text } of pages) {
      expect(data).toMatchObject({ missing_total: 5, outcome: 'ok', total: 2 });
      expect(data.citation).toContain('Maternal mortality ratio (SH_STA_MORT)');
      // The figures are on the first page, so no page may read as if there were none.
      expect(notice).not.toMatch(/No figure was found|past the end/);
      expect(text).toMatch(/^Outcome: ok\. \d of 2 figures on this page\./);
    }
  });

  it('end where the rows do', async () => {
    const answer = await ask({ areas: ['Kenya'], limit: 8, series: ['SI_POV_NAHC'] });
    expect(answer.data.rows).toHaveLength(8);
    expect(answer.data).not.toHaveProperty('next_offset');
  });

  it('past the end say how much there is', async () => {
    const answer = await ask({ ...POVERTY, areas: ['Kenya', 'Mexico', 'Nauru'], offset: 40 });
    expect(answer.data).toMatchObject({
      missing: [],
      missing_total: 2,
      outcome: 'ok',
      rows: [],
      total: 8,
    });
    expect(answer.data).not.toHaveProperty('next_offset');
    expect(answer.notice).toContain(
      'offset 40 is past the end: there are 8 rows and 2 entries in missing.',
    );
  });
});

describe('the limit', () => {
  const countries = (membersOf('1') ?? []).map(({ m49 }) => m49);
  // Every country, 2000 to 2020: 5,250 rows, each with a value of its own.
  shareTools(
    countries.flatMap((area, place) =>
      Array.from({ length: 21 }, (_, index) =>
        writeFigure({ area, series: 'SG_DMK_JDC', value: place + index / 100, year: 2000 + index }),
      ),
    ),
  );

  const WORLD = { members_of: 'World', series: ['SG_DMK_JDC'] };

  it('is 100 rows unless the call has another', async () => {
    const answer = await ask(WORLD);
    expect(answer.data.rows).toHaveLength(100);
    expect(answer.data).toMatchObject({ next_offset: 100, total: 5250 });
  });

  it('is served as it is up to 5,000 rows', async () => {
    const answer = await ask({ ...WORLD, limit: 5000 });
    expect(answer.data.rows).toHaveLength(5000);
    expect(answer.data).toMatchObject({ next_offset: 5000, total: 5250 });
    expect(answer.data).not.toHaveProperty('applied_limit');
    expect(answer.notice).toBe('');
    // Row 5,000 is the second year of the 239th country, whose line begins on this page.
    expect(answer.data.rows.at(-1)).toMatchObject({ m49: countries[238], value: 238.01 });
    expect(answer.data.lines).toHaveLength(239);
  });

  it('is lowered above that, and the answer says so', async () => {
    const answer = await ask({ ...WORLD, limit: 5001, offset: 200 });
    expect(answer.data).toMatchObject({ applied_limit: 5000, next_offset: 5200 });
    expect(answer.notice).toMatch(/limit 5001 .* 5000 was applied/);
  });

  it('leaves the rest for a page that starts inside a line', async () => {
    const answer = await ask({ ...WORLD, limit: 5000, offset: 5000 });
    expect(answer.data.rows).toHaveLength(250);
    expect(answer.data.rows[0]).toMatchObject({ m49: countries[238], value: 238.02 });
    expect(answer.data.lines).toHaveLength(11);
    expect(answer.data).not.toHaveProperty('next_offset');
  });
});

describe('every series and place', () => {
  shareTools(PUBLISHED);

  it('has either figures or one reason, over all pages', async () => {
    const series = ['SI_POV_NAHC', 'SP_TRN_PUBL', 'SG_DMK_JDC', 'EN_WWT_TREAT_SF', 'SH_IHR_CAPS'];
    const areas = ['Kenya', 'Argentina', 'Nauru', 'Mexico', 'World', 'Tokelau'];
    const pages = await walk({
      areas,
      limit: 7,
      series: [...series, 'ER_MRN_MARIN', 'NO_SUCH_CODE'],
      start_year: 2000,
    });
    const withFigures = pages.flatMap(({ data }) =>
      data.rows.map((row) => `${row.series}.${row.m49}`),
    );
    const without = pages.flatMap(({ data }) =>
      data.missing.map((gap) => `${gap.series}.${gap.m49}`),
    );
    // In the saved rows Kenya and Nauru have cities, Argentina an urban rate, and Kenya has judges by
    // category only.
    expect([...new Set(withFigures)]).toEqual([
      'SI_POV_NAHC.404',
      'SI_POV_NAHC.32',
      'SP_TRN_PUBL.404',
      'SP_TRN_PUBL.520',
      'SP_TRN_PUBL.484',
      'SP_TRN_PUBL.1',
      'SH_IHR_CAPS.484',
    ]);
    expect(new Set(without).size).toBe(without.length);
    expect([...new Set(withFigures), ...without].toSorted()).toEqual(
      series
        .flatMap((code) => ['404', '32', '520', '484', '1', '772'].map((m49) => `${code}.${m49}`))
        .toSorted(),
    );
    for (const { data } of pages) {
      expect(data).toMatchObject({
        deferred_series: [],
        missing_total: without.length,
        total: withFigures.length,
        unknown_series: ['NO_SUCH_CODE'],
      });
      expect(data.series_without_data.map(({ code }) => code)).toEqual(['ER_MRN_MARIN']);
    }
  });
});

describe('one call', () => {
  const hosts = renewTools(PUBLISHED);

  /** The part of each request for figures that names the series, since the last look. */
  const seriesRead = () =>
    hosts.sources.news().flatMap((label) => /^data \.\.([^.]*)\./.exec(label)?.[1] ?? []);

  // Two series each for the first five, one each for the others: 25.
  const MANY = `3.2.1 1.4.1 8.5.2 2.1.1 1.a.2 SI_POV_NAHC SG_XPD_PR AG_PRD_FIESMSN PD_AGR_LSFP
    AG_FPA_COMM SH_STA_MORT SH_DYN_NMRT SH_HIV_INCD SH_STA_MALR SH_ACS_DTP3 SH_IHR_CAPS SE_TOT_PRFL
    SE_TOT_CPLR SH_H2O_SAFE EN_WWT_TREAT_SF`.split(/\s+/);
  const BEYOND_20 = ['SH_IHR_CAPS', 'SE_TOT_PRFL', 'SE_TOT_CPLR', 'SH_H2O_SAFE', 'EN_WWT_TREAT_SF'];

  it('takes the full lists of series, places and years before choosing rows', async () => {
    const answer = await ask({
      areas: [...Array<string>(499).fill('KEN'), 'Argentina'],
      series: [...Array<string>(999).fill('SI_POV_NAHC'), 'SH_STA_MORT'],
      years: [...Array<number>(199).fill(2015), 2022],
    });
    expect(answer.data.series.map(({ code }) => code)).toEqual(['SI_POV_NAHC', 'SH_STA_MORT']);
    expect(new Set(pairsOf(answer))).toEqual(
      new Set(['SI_POV_NAHC.404', 'SI_POV_NAHC.32', 'SH_STA_MORT.404', 'SH_STA_MORT.32']),
    );
    expect(answer.data.lines[0]?.change).toMatchObject({ first_year: 2015, last_year: 2022 });
  });

  it('accepts the entire deferred list alongside choices and deduplicates before reading', async () => {
    const areas = ['Kenya'];
    const menu = await ask({ areas, series: [...MANY, '1.5.1'], limit: 1 });
    expect(menu.data.options).toHaveLength(10);
    expect(menu.data.deferred_series).toHaveLength(25);
    expect(menu.notice).toContain('1000');
    expect(seriesRead()).toEqual([]);
    const batch = await ask({
      areas,
      series: [
        ...menu.data.deferred_series,
        'SI_POV_NAHC',
        'VC_DSR_MTMP',
        'NO_SUCH',
        'ER_MRN_MARIN',
      ],
    });
    expect(batch.data.series).toHaveLength(20);
    expect(batch.data.unknown_series).toEqual(['NO_SUCH']);
    expect(batch.data.series_without_data.map(({ code }) => code)).toEqual(['ER_MRN_MARIN']);
    expect(batch.data.deferred_series).toEqual([...BEYOND_20, 'VC_DSR_MTMP']);
  });

  it('reads 20 series, and names those that it left for the next', async () => {
    const answer = await ask({ areas: ['Kenya'], latest_only: true, series: MANY });
    expect(answer.data.series).toHaveLength(20);
    expect(answer.data.deferred_series).toEqual(BEYOND_20);
    expect(readMarkdown(answer.text)).toContain(`send again: ${BEYOND_20.join(', ')}`);
    expect(answer.notice).toMatch(/at most 20 series, .*SH_IHR_CAPS, .* and EN_WWT_TREAT_SF\./);
    expect(answer.notice).toContain('Send the codes in deferred_series in the next call.');
    // None of the five is counted as a series without a figure.
    const spokenOf = new Set(pairsOf(answer).map((pair) => pair.split('.')[0]));
    expect(BEYOND_20.filter((code) => spokenOf.has(code))).toEqual([]);

    const next = await ask({ areas: ['Kenya'], series: BEYOND_20 });
    expect(next.data.deferred_series).toEqual([]);
    expect(next.data.series.map(({ code }) => code)).toEqual(BEYOND_20);
  });

  it('reads 1,000 combinations of series and place', async () => {
    const series = ['SI_POV_NAHC', 'SH_STA_MORT', 'SH_DYN_MORT', 'SP_TRN_PUBL', 'GR_G14_XDC'];
    const answer = await ask({ latest_only: true, limit: 5000, members_of: 'World', series });
    // 250 countries for each of four.
    expect(answer.data.deferred_series).toEqual(['GR_G14_XDC']);
    expect(new Set(pairsOf(answer)).size).toBe(1000);
    expect(answer.notice).toMatch(/at most 1000 combinations .* 250 places left out GR_G14_XDC\./);
    expect(new Set(seriesRead())).toEqual(new Set(series.slice(0, 4)));
  });

  it('counts 250 places by name as it counts them by group', async () => {
    const areas = (membersOf('1') ?? []).map(({ iso3 = '' }) => iso3);
    const series = ['SI_POV_NAHC', 'SH_STA_MORT', 'SH_DYN_MORT', 'SP_TRN_PUBL', 'GR_G14_XDC'];
    const answer = await ask({ areas, latest_only: true, limit: 5000, series });
    expect(answer.data.resolved_areas).toHaveLength(250);
    expect(new Set(pairsOf(answer)).size).toBe(1000);
    expect(answer.data.deferred_series).toEqual(['GR_G14_XDC']);
    expect(answer.notice).toContain(
      'One call reads at most 1000 combinations of series and place, which for 250 places left out GR_G14_XDC. Send the codes in deferred_series in the next call.',
    );
  });

  it('counts a place named beside the group, and one more is one series less', async () => {
    const answer = await ask({
      areas: ['World', 'Kenya'],
      latest_only: true,
      members_of: 'World',
      series: ['SI_POV_NAHC', 'SH_STA_MORT', 'SP_ACS_BSRVH2O', 'SH_DYN_MORT'],
    });
    // Kenya is among the 250, and the world itself makes 251.
    expect(answer.data.deferred_series).toEqual(['SH_DYN_MORT']);
    expect(answer.notice).toContain('251 places');
    expect(answer.data.total + answer.data.missing_total).toBe(753);
    expect(answer.data.rows.at(-1)).toMatchObject({ area: 'Kenya', series: 'SP_ACS_BSRVH2O' });
  });

  it('gives both reasons when both limits are passed', async () => {
    const answer = await ask({ latest_only: true, members_of: 'World', series: MANY });
    expect(answer.data.series).toHaveLength(4);
    expect(answer.data.deferred_series).toHaveLength(21);
    expect(answer.data.deferred_series.slice(-5)).toEqual(BEYOND_20);
    expect(answer.notice).toMatch(/at most 1000 combinations .* at most 20 series/);
    const next = await ask({ members_of: 'World', series: answer.data.deferred_series });
    expect(next.data.series).toHaveLength(4);
    expect(next.data.deferred_series).toEqual(answer.data.deferred_series.slice(4));
  });

  it('asks the source once for a series and place, whatever it is asked for later', async () => {
    const child = { areas: ['Kenya'], series: ['SH_DYN_MORT'] };
    await ask({ ...child, start_year: 2024 });
    // No year is part of the request.
    const labels = hosts.sources.news().filter((label) => label.startsWith('data'));
    expect(labels).toEqual(['data ..SH_DYN_MORT.404...........']);
    await ask({ ...child, breakdown: ['sex'] });
    await ask({ ...child, areas: ['KEN'], end_year: 2020, where: { sex: 'female' } });
    expect(hosts.sources.news()).toEqual([]);
  });
});

describe('a request that fails', () => {
  const hosts = renewTools(PUBLISHED);

  /** 53 countries: a request of 50 for each series, and one for the last three with both. */
  const AFRICA = {
    members_of: 'Sub-Saharan Africa',
    series: ['SI_POV_NAHC', 'SL_EMP_EARN'],
  };

  const isForEarnings = (label: string) => label.startsWith('data ..SL_EMP_EARN.');

  it.each<[string, Reply, { ms: number }, RegExp]>([
    ['is down', DOWN, RETRIES, /UNdata did not answer for SL_EMP_EARN\./],
    ['cannot be reached', new TypeError('fetch failed'), RETRIES, /not answer for SL_EMP_EARN\./],
    ['never answers', 'hang', WAITED_OUT, /The time limit came .* SL_EMP_EARN\./],
    [
      'asks for a long pause',
      { headers: { 'Retry-After': '120' }, status: 429 },
      RETRIES,
      /UNdata asked for a pause .* SL_EMP_EARN\./,
    ],
  ])('because the source %s leaves the other series served', async (_, reply, time, reason) => {
    hosts.sources.disturb = (label) => (isForEarnings(label) ? reply : undefined);
    const answer = await ask(AFRICA, time);
    expect(answer.data).toMatchObject({
      deferred_series: ['SL_EMP_EARN'],
      missing_total: 52,
      outcome: 'ok',
      total: 8,
    });
    expect(answer.data.series.map(({ code }) => code)).toEqual(['SI_POV_NAHC']);
    expect(pairsOf(answer).filter((pair) => pair.startsWith('SL_EMP_EARN'))).toEqual([]);
    expect(answer.notice).toMatch(reason);
    expect(answer.notice).toContain('Send the codes in deferred_series in the next call.');
  });

  it('is all that the next call sends again', async () => {
    hosts.sources.disturb = (label) => (isForEarnings(label) ? DOWN : undefined);
    const first = await ask(AFRICA, RETRIES);
    hosts.sources.disturb = () => undefined;
    hosts.sources.news();
    const next = await ask({ ...AFRICA, series: first.data.deferred_series });
    expect(next.data).toMatchObject({ deferred_series: [], missing_total: 53, outcome: 'no_data' });
    const request = only(hosts.sources.news());
    expect(isForEarnings(request)).toBe(true);
    // The last three came with the request that both series share.
    expect(request.split('.')[3]?.split('+')).toHaveLength(50);
  });

  it('leaves out every series that it has a part of', async () => {
    hosts.sources.disturb = (label) =>
      label.startsWith('data ..SI_POV_NAHC+SL_EMP_EARN.') ? DOWN : undefined;
    // Both have places in it, so neither is read in full, and there is nothing to answer with.
    expect(await refuse(AFRICA, RETRIES)).toMatchObject({ reason: 'upstream_unavailable' });
  });

  it('leaves a category open that no series read so far has', async () => {
    hosts.sources.disturb = (label) => (isForEarnings(label) ? DOWN : undefined);
    const answer = await ask({ ...AFRICA, limit: 200, where: { age: '15+' } }, RETRIES);
    expect(answer.data).toMatchObject({
      deferred_series: ['SL_EMP_EARN'],
      outcome: 'no_data',
      total: 0,
    });
    expect(answer.data.missing.find(({ m49 }) => m49 === '404')).toEqual({
      area: 'Kenya',
      available_breakdowns: [{ breakdown: {}, last_year: 2022 }],
      available_breakdowns_total: 1,
      m49: '404',
      reason: 'no_such_category',
      series: 'SI_POV_NAHC',
    });
    expect(answer.notice).toContain('age "15+" fits nothing');
    expect(answer.notice).toContain('Only "Total" applies.');
    expect(answer.notice).toContain('UNdata did not answer for SL_EMP_EARN.');
  });

  it('offers the total beside known splits while another series is deferred', async () => {
    hosts.sources.disturb = (label) => (isForEarnings(label) ? DOWN : undefined);
    const answer = await ask(
      { ...AFRICA, series: ['SH_DYN_MORT', 'SL_EMP_EARN'], where: { sex: 'all' } },
      RETRIES,
    );
    expect(answer.data.deferred_series).toEqual(['SL_EMP_EARN']);
    expect(answer.notice).toContain('"Female"; "Male"; "Total"');
  });

  it('names the nearest categories while a series is still to be read', async () => {
    hosts.sources.rows = Array.from({ length: 30 }, (_, index) =>
      writeFigure({
        area: '404',
        dims: { CUST_BREAKDOWN: `C${index + 1}` },
        place: `Coast_Town ${index + 1}`,
        series: 'SI_POV_NAHC',
      }),
    );
    hosts.sources.disturb = (label) => (isForEarnings(label) ? DOWN : undefined);
    const answer = await ask({ ...AFRICA, where: { place: 'Coast Town 30, Kenya' } }, RETRIES);
    expect(answer.data).toMatchObject({ deferred_series: ['SL_EMP_EARN'], outcome: 'no_data' });
    const notice = readMarkdown(answer.notice);
    expect(notice).toContain('UNdata did not answer for SL_EMP_EARN.');
    expect(notice).toMatch(
      /place "Coast Town 30, Kenya" fits no category of the figures read for these places\. They have: "Coast_Town 1"; .*; and 5 more\. /,
    );
  });

  it.each([
    ['of the length asked for', { 'Retry-After': '2' }, 2 * SECOND],
    ['of 5 seconds when none is named', {}, 5 * SECOND],
  ])('is sent again after a pause %s', async (_, headers, ms) => {
    let isPaused = true;
    hosts.sources.disturb = (label) => {
      if (!isPaused || !label.startsWith('data')) return;
      isPaused = false;
      return { headers, status: 429 };
    };
    const answer = await ask({ areas: ['Kenya'], series: ['SI_POV_NAHC'] }, { ms });
    expect(answer.data).toMatchObject({ deferred_series: [], total: 8 });
    expect(answer.notice).toBe('');
  });
});

describe('a call without a single series read', () => {
  const hosts = renewTools(PUBLISHED);
  const POVERTY = { areas: ['Kenya'], series: ['SI_POV_NAHC', 'ER_MRN_MARIN'] };

  it.each(['data', 'version', 'structure'])(
    'is refused as something to try again when the source is down for its %s',
    async (request) => {
      hosts.sources.disturb = (label) => (label.startsWith(request) ? DOWN : undefined);
      const refusal = await refuse(POVERTY, RETRIES);
      const recovery =
        'UNdata is not answering right now. Wait a minute and send the same call again; sdg_list_reference with topic goals or areas still works.';
      expect(refusal).toMatchObject({
        code: JsonRpcErrorCode.ServiceUnavailable,
        reason: 'upstream_unavailable',
        recovery,
        retryable: true,
      });
      expect(refusal.text).toContain(recovery);
    },
  );

  it('ends within its time limit when the source never answers', async () => {
    hosts.sources.disturb = (label) => (label.startsWith('data') ? 'hang' : undefined);
    expect(await refuse(POVERTY, WAITED_OUT)).toMatchObject({
      code: JsonRpcErrorCode.Timeout,
      reason: 'upstream_timeout',
      recovery: 'Send the call again with fewer series or places; what already arrived is kept.',
      retryable: true,
    });
  });

  it('passes on how long the source asks to wait', async () => {
    hosts.sources.disturb = (label) =>
      label.startsWith('data') ? { headers: { 'Retry-After': '120' }, status: 429 } : undefined;
    expect(await refuse(POVERTY, RETRIES)).toMatchObject({
      code: JsonRpcErrorCode.RateLimited,
      reason: 'upstream_rate_limited',
      recovery:
        'UNdata is limiting requests. Wait the number of seconds given in retryAfter, or one minute, then send the same call again.',
      retryable: true,
      retryAfter: 120,
    });
  });

  it('stops waiting once the caller cancels', async () => {
    const controller = new AbortController();
    hosts.sources.disturb = (label) => (label.startsWith('data') ? 'hang' : undefined);
    setTimeout(() => controller.abort(new Error('The user pressed stop.')), SECOND);
    const refusal = await refuse(POVERTY, { ms: SECOND, signal: controller.signal });
    expect(refusal.code).toBe(JsonRpcErrorCode.RequestCancelled);
    expect(refusal.message).toContain('The user pressed stop.');
    expect(refusal.reason).toBeUndefined();
    expect(hosts.sources.asked.at(-1)?.signal.aborted).toBe(true);
  });
});

describe('a call that names nothing to read', () => {
  const hosts = renewTools(PUBLISHED);
  const POVERTY = { areas: ['Kenya'], series: ['SI_POV_NAHC'] };

  const AREA_REQUIRED = {
    code: JsonRpcErrorCode.ValidationError,
    reason: 'area_required',
    recovery: 'Add areas, or members_of with a region such as World.',
  };
  const CONFLICTING_YEARS = {
    code: JsonRpcErrorCode.ValidationError,
    reason: 'conflicting_years',
    recovery:
      'For exact years drop start_year, end_year and latest_only. For a range or the newest value drop years.',
  };
  const NO_MEMBERS = {
    code: JsonRpcErrorCode.ValidationError,
    reason: 'no_member_list',
    recovery:
      'Call sdg_list_reference with topic area_groups to see the groups that can be expanded.',
  };
  const AMBIGUOUS = {
    code: JsonRpcErrorCode.ValidationError,
    reason: 'ambiguous_area',
    recovery: 'Send the M49 code of the place you mean, as listed in the message.',
  };

  it.each<[string, Partial<QueryInput>, object, readonly string[]]>([
    [
      'years in the wrong order',
      { end_year: 2015, start_year: 2020 },
      {
        code: JsonRpcErrorCode.ValidationError,
        reason: 'invalid_years',
        recovery: 'Swap start_year and end_year, or drop one.',
      },
      ['2020', '2015'],
    ],
    [
      'exact years beside a range',
      { end_year: 2020, start_year: 2015, years: [2015, 2020] },
      CONFLICTING_YEARS,
      ['start_year 2015 and end_year 2020'],
    ],
    [
      'exact years beside the newest one',
      { latest_only: true, years: [2015] },
      CONFLICTING_YEARS,
      ['latest_only'],
    ],
    ['no place', { areas: undefined }, AREA_REQUIRED, ['areas', 'members_of']],
    ['an empty list', { areas: [] }, AREA_REQUIRED, []],
    ['blanks only', { areas: ['', ' '], members_of: '' }, AREA_REQUIRED, []],
    [
      'an ambiguous place',
      { areas: ['Congo'] },
      AMBIGUOUS,
      ['Congo (M49 178)', 'Democratic Republic of the Congo (M49 180)'],
    ],
    ['an ambiguous group', { members_of: 'Micronesia' }, AMBIGUOUS, ['M49 583', 'M49 57']],
    ['an ambiguous place among unknown ones', { areas: ['Atlantis', 'Congo'] }, AMBIGUOUS, ['178']],
    [
      'an unknown place',
      { areas: ['Atlantis'] },
      {
        code: JsonRpcErrorCode.NotFound,
        reason: 'unknown_area',
        recovery:
          'Call sdg_list_reference with topic areas and a filter to find the name or code. For a city, send its country in areas and the city as place in where.',
      },
      ['Atlantis'],
    ],
    ['a country for a group', { members_of: 'Kenya' }, NO_MEMBERS, ['Kenya (M49 404)']],
    ['a group without a list', { members_of: '514' }, NO_MEMBERS, ['Developed regions']],
  ])('is refused for %s before the source is asked', async (_, input, expected, named) => {
    const refusal = await refuse({ ...POVERTY, ...input } as QueryInput);
    expect(refusal).toMatchObject(expected);
    for (const name of named) expect(refusal.message).toContain(name);
    expect(refusal.text).toContain(refusal.recovery);
    expect(hosts.sources.news()).toEqual([]);
  });

  it.each([
    ['unknown ones', ['SI_POV_NAHCC', '1.2.9'], ['SI_POV_NAHCC', '1.2.9']],
    ['blanks only', ['', '  '], ['blank']],
  ])('is refused for series that are %s', async (_, series, named) => {
    const refusal = await refuse({ ...POVERTY, series });
    expect(refusal).toMatchObject({
      code: JsonRpcErrorCode.NotFound,
      reason: 'unknown_series',
      recovery: 'Call sdg_search_indicators with plain words to find the code.',
    });
    for (const name of named) expect(refusal.message).toContain(name);
    expect(hosts.sources.news().filter((label) => label.startsWith('data'))).toEqual([]);
  });

  it.each<[string, Record<string, unknown>]>([
    ['series', { series: [] }],
    ['series', { series: Array.from({ length: 1001 }, () => 'SI_POV_NAHC') }],
    ['areas', { areas: Array.from({ length: 501 }, () => 'Kenya') }],
    // Its own figure, or those of its countries.
    ['region', { region: 'Sub-Saharan Africa' }],
    ['group', { group: 'Sub-Saharan Africa' }],
    ['breakdown', { breakdown: ['gender'] }],
    ['start_year', { start_year: 2015.5 }],
    ['years', { years: [2015.5] }],
    ['years', { years: Array.from({ length: 201 }, (_, index) => 1970 + index) }],
    ['limit', { limit: 0 }],
    ['offset', { offset: -1 }],
  ])('has %s named as the input at fault for %j', async (name, input) => {
    const refusal = await refuse({ ...POVERTY, ...input } as QueryInput);
    expect(refusal.code).toBe(JsonRpcErrorCode.InvalidParams);
    expect(refusal.message).toContain(name);
  });

  it('has a limit above the cap refused where the operator wants it so', async () => {
    vi.stubEnv('SDG_CLAMP_LIMITS', 'false');
    vi.resetModules();
    try {
      const strict = await import('@/mcp-server/tools/definitions/query-data.tool.js');
      const refusal = await refusalOf(strict.queryDataTool, { ...POVERTY, limit: 5001 });
      expect(refusal.code).toBe(JsonRpcErrorCode.InvalidParams);
      expect(refusal.message).toContain('limit');
      expect(refusal.message).toContain('5000');
    } finally {
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  });
});
