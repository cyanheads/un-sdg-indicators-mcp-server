/**
 * @fileoverview Tests for the catalogue: what it is built from, how long a copy serves, what a failed
 * refresh leaves, and what a series input means. The network is faked at `fetch`, with excerpts of
 * the published documents behind it.
 * @module tests/services/sdg/catalog.test
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  describeEmptySeries,
  lookUpSeries,
  type SeriesLookup,
  seriesOfIndicator,
} from '@/services/sdg/catalog.js';
import type { Catalog, SeriesInfo } from '@/services/sdg/types.js';
import { createCaller, type Reply, watch } from '../../helpers/fake-host.js';
import {
  type Disturbance,
  EVERYTHING,
  endOf,
  type FakeSources,
  resultOf,
  startServices,
  type TestServices,
} from '../../helpers/fake-sources.js';
import { readFixture } from '../../helpers/fixtures.js';

const NOW = new Date('2026-12-23T12:00:00Z');
const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const DAY = 24 * 60 * MINUTE;

/** Long enough for a request to fail and for both of its retries to fail too. */
const RETRIES = 3 * SECOND;

const VERSION = 'version';
const STRUCTURE = 'structure 1.26';
const COVERAGE = `coverage ${EVERYTHING}`;
const REPORT = 'report ER_UNCLOS_IMPLE26';
const SECOND_REPORT = 'report ER_UNCLOS_RATACC26';
const WHOLE_LOAD = [VERSION, STRUCTURE, COVERAGE, REPORT];

const DOWN: Reply = { body: 'Service Unavailable', status: 503 };
const LONG_PAUSE: Reply = { headers: { 'retry-after': '120' }, status: 429 };
const NOTHING_LISTED: Reply = { body: 'Could not find requested structures', status: 500 };

let services: TestServices;
let sources: FakeSources;

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  services = startServices();
  sources = services.sources;
});

afterEach(() => {
  services.stop();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const get = (limitMs?: number): Promise<Catalog> =>
  services.catalog.get(createCaller(limitMs).call);

/** A copy that is due for a refresh from this moment on. */
async function loadExpired(): Promise<Catalog> {
  const copy = await resultOf(get());
  await vi.advanceTimersByTimeAsync(DAY);
  sources.news();
  return copy;
}

/** Disturbs the requests whose label starts with a key. Without any, everything is as usual again. */
function disturb(replies: Readonly<Record<string, Disturbance>>): void {
  sources.disturb = (label) =>
    Object.entries(replies).find(([start]) => label.startsWith(start))?.[1];
}

/** Takes series out of the code list. */
function unlist(...codes: readonly string[]): void {
  for (const code of codes) {
    const element = new RegExp(` *<structure:Code id="${code}">[\\s\\S]*?</structure:Code>\r\n`);
    if (!element.test(sources.structure)) throw new Error(`The code list has no ${code}.`);
    sources.structure = sources.structure.replace(element, '');
  }
}

/** Adds a series to those with published figures. */
function publish(code: string): void {
  sources.coverage = sources.coverage.replace(
    '<common:KeyValue id="SERIES">',
    `$&<common:Value>${code}</common:Value>`,
  );
}

const reportsAsked = (): readonly string[] =>
  sources.news().filter((label) => label.startsWith('report'));

describe('the first load', () => {
  it('reads the version, then code lists and coverage together, then the missing titles', async () => {
    disturb({
      coverage: { delayMs: 8 * SECOND },
      report: { delayMs: 2 * SECOND },
      structure: { delayMs: 5 * SECOND },
      version: { delayMs: SECOND },
    });
    const { afterMs, value } = await endOf(get(), 20 * SECOND);
    expect(sources.asked.map(({ atMs, label }) => [atMs, label])).toEqual([
      [0, VERSION],
      [1_000, STRUCTURE],
      [1_000, COVERAGE],
      [9_000, REPORT],
    ]);
    expect(afterMs).toBe(11_000);
    expect(value?.loadedAt).toBe(NOW.getTime() + 11_000);
  });

  it('asks for the code lists of the version that the dataflow names', async () => {
    sources.version = '1.27';
    expect((await resultOf(get())).version).toBe('1.27');
    expect(sources.news()).toContain('structure 1.27');
  });

  it('says what the database holds', async () => {
    const catalog = await resultOf(get());
    expect(catalog).toMatchObject({
      observations: 2_928_581,
      version: '1.26',
      years: { first: 1963, last: 2026 },
    });
    expect(catalog.areasWithData.size).toBe(67);
    expect(catalog.areasWithData).toContain('404');
  });

  it('is shared by every call that arrives meanwhile', async () => {
    disturb({ coverage: { delayMs: 8 * SECOND } });
    const first = watch(get());
    await vi.advanceTimersByTimeAsync(4 * SECOND);
    const second = watch(get());
    await vi.advanceTimersByTimeAsync(4 * SECOND);
    expect(first.value).toBeDefined();
    expect(second.value).toBe(first.value);
    expect(sources.news()).toEqual(WHOLE_LOAD);
  });

  it('goes on for the others when one caller cancels', async () => {
    disturb({ coverage: { delayMs: 8 * SECOND } });
    const leaving = createCaller();
    const left = watch(services.catalog.get(leaving.call));
    const other = watch(get());
    await vi.advanceTimersByTimeAsync(4 * SECOND);
    const reason = new Error('The caller left.');
    leaving.cancel(reason);
    await vi.advanceTimersByTimeAsync(4 * SECOND);
    expect(left.error).toBe(reason);
    expect(left.afterMs).toBe(4_000);
    expect(other.value?.series.size).toBe(37);
    expect(sources.news()).toEqual(WHOLE_LOAD);
  });

  it('stops when its only caller cancels, and the next call starts again', async () => {
    disturb({ coverage: 'hang' });
    const leaving = createCaller();
    const left = watch(services.catalog.get(leaving.call));
    await vi.advanceTimersByTimeAsync(SECOND);
    const reason = new Error('The caller left.');
    leaving.cancel(reason);
    await vi.advanceTimersByTimeAsync(0);
    expect(left.error).toBe(reason);
    expect(sources.asked.find(({ label }) => label === COVERAGE)?.signal.aborted).toBe(true);

    disturb({});
    sources.news();
    expect((await resultOf(get())).series.size).toBe(37);
    expect(sources.news()).toEqual(WHOLE_LOAD);
  });

  it.each<[string, Disturbance, number, object]>([
    [
      'an outage',
      DOWN,
      RETRIES,
      { code: JsonRpcErrorCode.ServiceUnavailable, data: { reason: 'upstream_unavailable' } },
    ],
    [
      'no answer at all',
      'hang',
      55 * SECOND,
      { code: JsonRpcErrorCode.Timeout, data: { reason: 'upstream_timeout' } },
    ],
    [
      'a pause longer than the call',
      LONG_PAUSE,
      0,
      {
        code: JsonRpcErrorCode.RateLimited,
        data: { reason: 'upstream_rate_limited', retryAfter: 120 },
      },
    ],
  ])('fails with the error for %s', async (_name, disturbance, ms, expected) => {
    disturb({ structure: disturbance });
    expect((await endOf(get(), ms)).error).toMatchObject(expected);
  });

  it('is tried again by the very next call after a failure', async () => {
    disturb({ coverage: DOWN });
    expect((await endOf(get(), RETRIES)).error).toBeDefined();
    disturb({});
    sources.news();
    expect((await resultOf(get())).series.size).toBe(37);
    expect(sources.news()).toEqual(WHOLE_LOAD);
  });

  it('fails on a coverage that names no series, and marks none of them unpublished', async () => {
    disturb({ coverage: NOTHING_LISTED });
    expect((await endOf(get(), RETRIES)).error).toMatchObject({
      data: { reason: 'upstream_unavailable' },
    });
  });
});

describe('a series', () => {
  it.each<[SeriesInfo['state'], SeriesInfo]>([
    [
      'published',
      {
        code: 'SH_STA_MORT',
        indicators: ['3.1.1'],
        state: 'published',
        title: 'Maternal mortality ratio',
      },
    ],
    [
      'no_data',
      {
        code: 'ER_MRN_MARIN',
        indicators: ['14.5.1'],
        state: 'no_data',
        title: 'Coverage of protected areas in relation to marine areas (Exclusive Economic Zones)',
      },
    ],
    [
      'retired',
      {
        code: 'SG_DMK_PARLYP_LC',
        indicators: ['16.7.1'],
        sourceNote: 'Metadata was updated. New series code used: SG_DMK_PARLYTHP_LC',
        state: 'retired',
        title: 'Proportion of youth in parliament (age 45 or below), Lower Chamber or Unicameral',
      },
    ],
  ])('can be %s', async (_state, expected) => {
    expect((await resultOf(get())).series.get(expected.code)).toEqual(expected);
  });

  it('is counted once, in one state', async () => {
    const states = Map.groupBy((await resultOf(get())).series.values(), ({ state }) => state);
    expect(Object.fromEntries([...states].map(([state, { length }]) => [state, length]))).toEqual({
      no_data: 5,
      published: 29,
      retired: 3,
    });
  });

  it('is published when it has figures, even with a note that it is retired', async () => {
    publish('SG_POV_DOM');
    const series = (await resultOf(get())).series.get('SG_POV_DOM');
    expect(series?.state).toBe('published');
    expect(series).not.toHaveProperty('sourceNote');
  });

  it('is one series, whatever the case of its code in the coverage', async () => {
    sources.coverage = sources.coverage.replace('>IT_USE_II99<', '>IT_USE_ii99<');
    const { series } = await resultOf(get());
    expect(series.size).toBe(37);
    expect(series.get('IT_USE_II99')).toMatchObject({ code: 'IT_USE_II99', state: 'published' });
  });

  it.each<[string, string, string, readonly string[]]>([
    ['one number', 'SH_STA_MORT', 'Maternal mortality ratio', ['3.1.1']],
    [
      'a number with a letter',
      'AG_FPA_COMM',
      'Indicator of Food Price Anomalies (IFPA)',
      ['2.c.1'],
    ],
    [
      'three numbers',
      'VC_DSR_MISS',
      'Number of missing persons due to disaster',
      ['1.5.1', '11.5.1', '13.1.1'],
    ],
    [
      'no number anywhere',
      'SG_POV_DOM',
      'Proportion of domestically generated resources allocated by the government directly to poverty reduction programmes',
      [],
    ],
    [
      'a number in the title alone',
      'SD_XPD_ESSRV',
      'Proportion of total government spending on essential services',
      ['1.a.2'],
    ],
    [
      'other brackets at the end of the title',
      'SD_XPD_ESED',
      'Proportion of total government spending on essential services, education [UIS methodology]',
      ['1.a.2'],
    ],
    [
      'other brackets at its start',
      'AG_LND_SUST_PRXTS',
      '[PROXY] Progress toward productive and sustainable agriculture, trend score',
      ['2.4.1'],
    ],
    [
      'a non-breaking space between two words',
      'EG_EGY_RNEW',
      'Installed renewable electricity-generating capacity (watts per capita)',
      ['7.b.1', '12.a.1'],
    ],
    [
      'a non-breaking space beside a plain one',
      'TM_TAX_DMFN',
      'Average tariff applied by developed countries, most-favored nation status, by type of product (%)',
      ['17.12.1'],
    ],
  ])('with %s has a clean title', async (_name, code, title, indicators) => {
    expect((await resultOf(get())).series.get(code)).toMatchObject({ indicators, title });
  });

  it('keeps a last bracket that holds no number', async () => {
    sources.structure = sources.structure.replace(
      '>Maternal mortality ratio [3.1.1]<',
      '>Maternal mortality ratio [WHO estimates]<',
    );
    expect((await resultOf(get())).series.get('SH_STA_MORT')).toMatchObject({
      indicators: ['3.1.1'],
      title: 'Maternal mortality ratio [WHO estimates]',
    });
  });
});

describe('a published series that the code list leaves out', () => {
  it('keeps known links on failed reports but uses the new UNdata coverage', async () => {
    const previous = await loadExpired();
    publish('ER_MRN_MARIN');
    disturb({ report: 'hang' });
    const next = await resultOf(get(), 10 * SECOND);
    expect(next.series.get('ER_MRN_MARIN')?.state).toBe('published');
    expect(seriesOfIndicator(next, '14.c.1')).toEqual(seriesOfIndicator(previous, '14.c.1'));
    expect(next.unreadReports).toEqual([]);
  });

  it('shares retries for unread links only, without extending coverage or changing the old copy', async () => {
    disturb({ report: 'hang' });
    const copy = await resultOf(get(), 10 * SECOND);
    sources.news();
    await vi.advanceTimersByTimeAsync(10 * MINUTE - 1);
    expect(await resultOf(get())).toBe(copy);
    expect(sources.news()).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    const { afterMs } = await endOf(get(), 10 * SECOND);
    expect(afterMs).toBe(10_000);
    // The first report consumed the entire time allowance, so the other code goes first.
    expect(sources.news()).toEqual([SECOND_REPORT]);
    disturb({ report: { delayMs: SECOND } });
    await vi.advanceTimersByTimeAsync(10 * MINUTE);
    const leaving = createCaller();
    const left = watch(services.catalog.get(leaving.call));
    const remaining = watch(Promise.all([get(), get()]));
    await vi.advanceTimersByTimeAsync(1);
    const reason = new Error('Left the retry.');
    leaving.cancel(reason);
    await vi.advanceTimersByTimeAsync(SECOND);
    expect(left.error).toBe(reason);
    expect(sources.news()).toEqual([REPORT]);
    const repaired = await resultOf(get());
    expect(remaining.value?.[0]).toBe(repaired);
    expect(remaining.value?.[1]).toBe(repaired);
    expect(repaired.loadedAt).toBe(copy.loadedAt);
    expect(copy.unreadReports).toEqual(['ER_UNCLOS_RATACC26', 'ER_UNCLOS_IMPLE26']);
    expect(copy.series.get('ER_UNCLOS_IMPLE26')?.title).toBeNull();
    expect(repaired.unreadReports).toEqual([]);
    for (const code of copy.unreadReports) {
      expect(repaired.series.get(code)?.indicators).toEqual(['14.c.1']);
    }
    await vi.advanceTimersByTimeAsync(copy.loadedAt + DAY - Date.now());
    expect((await resultOf(get())).loadedAt).toBe(Date.now());
    expect(sources.news()).toEqual([VERSION, STRUCTURE, COVERAGE]);
  });

  it('repairs missing links even while the full refresh is paused', async () => {
    disturb({ report: 'hang' });
    const copy = await resultOf(get(), 10 * SECOND);
    await vi.advanceTimersByTimeAsync(DAY);
    disturb({ version: LONG_PAUSE });
    sources.news();
    const repaired = await resultOf(get());
    expect(sources.news()).toEqual([VERSION, SECOND_REPORT, REPORT]);
    expect(repaired.loadedAt).toBe(copy.loadedAt);
    expect(repaired.series.get('ER_UNCLOS_IMPLE26')?.indicators).toEqual(['14.c.1']);
    expect(await resultOf(get())).toBe(repaired);
  });

  it('never lets a late retry put a removed series back into a new catalogue', async () => {
    disturb({ report: 'hang' });
    await resultOf(get(), 10 * SECOND);
    await vi.advanceTimersByTimeAsync(DAY - SECOND);
    disturb({ report: { delayMs: 2 * SECOND } });
    const retry = watch(get());
    await vi.advanceTimersByTimeAsync(SECOND);
    sources.version = '1.27';
    sources.coverage = sources.coverage.replace(
      /<common:Value>ER_UNCLOS_\w+26<\/common:Value>/g,
      '',
    );
    const newer = await resultOf(get());
    expect(newer.version).toBe('1.27');
    await vi.advanceTimersByTimeAsync(4 * SECOND);
    expect(retry.value).toBe(newer);
    expect(await resultOf(get())).toBe(newer);
    expect(newer.series.has('ER_UNCLOS_IMPLE26')).toBe(false);
  });

  it('cancels an abandoned metadata repair and tries again on the next call', async () => {
    disturb({ report: 'hang' });
    await resultOf(get(), 10 * SECOND);
    await vi.advanceTimersByTimeAsync(10 * MINUTE);
    const caller = createCaller();
    const cancelled = watch(services.catalog.get(caller.call));
    await vi.advanceTimersByTimeAsync(SECOND);
    const reason = new Error('Leave the metadata load.');
    caller.cancel(reason);
    await vi.advanceTimersByTimeAsync(0);
    expect(cancelled.error).toBe(reason);
    expect(sources.asked.at(-1)?.signal.aborted).toBe(true);
    disturb({});
    expect((await resultOf(get())).unreadReports).toEqual([]);
  });
  it('does not keep an obsolete link when a successful report has no entry', async () => {
    await loadExpired();
    sources.reports = {};
    const copy = await resultOf(get());
    expect(copy.series.get('ER_UNCLOS_IMPLE26')?.indicators).toEqual([]);
    sources.news();
    await vi.advanceTimersByTimeAsync(10 * MINUTE);
    expect(await resultOf(get())).toBe(copy);
    expect(sources.news()).toEqual([]);
  });
  it('takes title and indicator from its report, which serves every series it names', async () => {
    const { series } = await resultOf(get());
    expect(series.get('ER_UNCLOS_IMPLE26')).toEqual({
      code: 'ER_UNCLOS_IMPLE26',
      indicators: ['14.c.1'],
      state: 'published',
      title: 'Score for the implementation of UNCLOS and its implementing agreements (%)',
    });
    expect(series.get('ER_UNCLOS_RATACC26')).toEqual({
      code: 'ER_UNCLOS_RATACC26',
      indicators: ['14.c.1'],
      state: 'published',
      title:
        'Score for the ratification of and accession to UNCLOS and its implementing agreements (%)',
    });
    expect(reportsAsked()).toEqual([REPORT]);
  });

  it('is found in a report that writes its code in another case', async () => {
    unlist('IT_USE_II99');
    sources.reports = { IT_USE_II99: readFixture('catalogue/report-internet.xml') };
    expect((await resultOf(get())).series.get('IT_USE_II99')).toEqual({
      code: 'IT_USE_II99',
      indicators: ['17.8.1'],
      state: 'published',
      title: 'Proportion of individuals using the Internet',
    });
  });

  it.each<[string, Disturbance | undefined]>([
    ['there is no report', undefined],
    ['the report cannot be read', DOWN],
    ['the report never comes', 'hang'],
  ])('has neither when %s, and the catalogue is served', async (_name, disturbance) => {
    sources.reports = {};
    if (disturbance) disturb({ report: disturbance });
    const { series } = await resultOf(get(), 10 * SECOND);
    expect(series.get('ER_UNCLOS_IMPLE26')).toEqual({
      code: 'ER_UNCLOS_IMPLE26',
      indicators: [],
      state: 'published',
      title: null,
    });
    expect(series.size).toBe(37);
  });

  it('has neither when its report is about another series', async () => {
    unlist('ER_MRN_MARIN');
    publish('ER_MRN_MARIN');
    sources.reports = { ER_MRN_MARIN: readFixture('catalogue/report-marine.xml') };
    expect((await resultOf(get())).series.get('ER_MRN_MARIN')).toEqual({
      code: 'ER_MRN_MARIN',
      indicators: [],
      state: 'published',
      title: null,
    });
  });

  describe('beside others', () => {
    beforeEach(() => {
      unlist('ER_MRN_MPA', 'IT_USE_II99');
      sources.reports = {
        ER_MRN_MPA: readFixture('catalogue/report-marine.xml'),
        ER_UNCLOS_IMPLE26: readFixture('catalogue/report-unclos.xml'),
        IT_USE_II99: readFixture('catalogue/report-internet.xml'),
      };
    });

    it('costs three requests at most, however many there are', async () => {
      unlist('SH_DYN_MORT', 'SH_STA_MORT');
      const { series } = await resultOf(get());
      expect(reportsAsked()).toEqual([
        'report ER_MRN_MPA',
        'report ER_UNCLOS_IMPLE26',
        'report IT_USE_II99',
      ]);
      for (const code of ['ER_MRN_MPA', 'ER_UNCLOS_IMPLE26', 'ER_UNCLOS_RATACC26', 'IT_USE_II99']) {
        expect(series.get(code)?.title, code).toBeTypeOf('string');
      }
      for (const code of ['SH_DYN_MORT', 'SH_STA_MORT']) {
        expect(series.get(code)).toMatchObject({ indicators: [], state: 'published', title: null });
      }
      await vi.advanceTimersByTimeAsync(10 * MINUTE);
      expect((await resultOf(get())).unreadReports).toEqual([]);
      expect(sources.news()).toEqual(['report SH_DYN_MORT', 'report SH_STA_MORT']);
    });

    it('holds up the catalogue for ten seconds, all reports together', async () => {
      disturb({ report: { delayMs: 4 * SECOND } });
      const { afterMs, value } = await endOf(get(), 20 * SECOND);
      expect(afterMs).toBe(10_000);
      expect(value?.series.get('ER_MRN_MPA')?.title).toBeTypeOf('string');
      expect(value?.series.get('ER_UNCLOS_IMPLE26')?.title).toBeTypeOf('string');
      expect(value?.series.get('IT_USE_II99')?.title).toBeNull();
    });
  });
});

describe('a copy', () => {
  it('distinguishes fresh and expired short-budget reads even after a replacement', async () => {
    const copy = await resultOf(get());
    await vi.advanceTimersByTimeAsync(DAY - 1);
    expect(services.catalog.isExpired(await resultOf(get(1)))).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(services.catalog.isExpired(await resultOf(get(1)))).toBe(true);
    expect(services.catalog.isExpired(await resultOf(get()))).toBe(false);
    expect(services.catalog.isExpired(copy)).toBe(true);
  });
  it('serves every call for 24 hours, without a request', async () => {
    const copy = await resultOf(get());
    sources.news();
    await vi.advanceTimersByTimeAsync(DAY - 1);
    expect(await resultOf(get())).toBe(copy);
    expect(sources.news()).toEqual([]);
  });

  it('is replaced by the calls that find it a day old, and is itself left as it was', async () => {
    const copy = await loadExpired();
    const before = structuredClone(copy);
    publish('ER_MRN_MARIN');
    const calls = [watch(get()), watch(get())];
    await vi.advanceTimersByTimeAsync(0);
    const [fresh, same] = calls.map(({ value }) => value);
    expect(fresh).toMatchObject({ loadedAt: NOW.getTime() + DAY, version: '1.26' });
    expect(fresh?.series.get('ER_MRN_MARIN')?.state).toBe('published');
    expect(same).toBe(fresh);
    expect(copy).toEqual(before);
    // The report has served its 24 hours as well.
    expect(sources.news()).toEqual(WHOLE_LOAD);
  });

  it.each<[string, Readonly<Record<string, Disturbance>>, number]>([
    ['an outage', { version: DOWN }, RETRIES],
    ['a cut-off document', { structure: { body: '<Structure>', status: 200 } }, RETRIES],
    ['a coverage that names no series', { coverage: NOTHING_LISTED }, RETRIES],
    ['a long pause', { coverage: LONG_PAUSE }, 0],
    ['no answer', { structure: 'hang' }, 25 * SECOND],
  ])('stays for ten minutes after a refresh that met %s', async (_name, replies, ms) => {
    const copy = await loadExpired();
    disturb(replies);
    const { afterMs = Number.NaN, value } = await endOf(get(), ms);
    expect(value).toBe(copy);
    expect(value?.loadedAt).toBe(NOW.getTime());
    expect(sources.news()).toContain(VERSION);

    disturb({});
    await vi.advanceTimersByTimeAsync(10 * MINUTE - 1 - (ms - afterMs));
    expect(await resultOf(get())).toBe(copy);
    expect(sources.news()).toEqual([]);

    await vi.advanceTimersByTimeAsync(1);
    expect((await resultOf(get())).loadedAt).toBe(Date.now());
    expect(sources.news()).toEqual(WHOLE_LOAD);
  });

  it('leaves the call that refreshes it 30 seconds for its own work', async () => {
    const copy = await loadExpired();
    disturb({ coverage: 'hang' });
    const { call } = createCaller();
    const { afterMs, value } = await endOf(services.catalog.get(call), 25 * SECOND);
    expect(value).toBe(copy);
    expect(afterMs).toBe(25_000);
    expect(call.remainingMs()).toBe(30_000);
  });

  it('serves a call that has no time for a refresh', async () => {
    const copy = await loadExpired();
    expect(await resultOf(get(29 * SECOND))).toBe(copy);
    expect(sources.news()).toEqual([]);

    // Nothing was tried, so nothing failed: the next call with time enough refreshes.
    expect((await resultOf(get())).loadedAt).toBe(Date.now());
    expect(sources.news()).toEqual(WHOLE_LOAD);
  });

  it('is still refreshed for the caller who waits when another one gives up', async () => {
    const copy = await loadExpired();
    disturb({ coverage: { delayMs: 30 * SECOND } });
    const early = watch(get());
    await vi.advanceTimersByTimeAsync(10 * SECOND);
    const late = watch(get());
    await vi.advanceTimersByTimeAsync(20 * SECOND);
    expect(early.afterMs).toBe(25_000);
    expect(early.value).toBe(copy);
    expect(late.value?.loadedAt).toBe(NOW.getTime() + DAY + 30 * SECOND);
    expect(await resultOf(get())).toBe(late.value);
  });

  it('is no answer to a cancelled call, which is no failed refresh either', async () => {
    const copy = await loadExpired();
    disturb({ coverage: 'hang' });
    const leaving = createCaller();
    const left = watch(services.catalog.get(leaving.call));
    await vi.advanceTimersByTimeAsync(SECOND);
    const reason = new Error('The caller left.');
    leaving.cancel(reason);
    await vi.advanceTimersByTimeAsync(0);
    expect(left.error).toBe(reason);

    disturb({});
    sources.news();
    expect(await resultOf(get())).not.toBe(copy);
    expect(sources.news()).toEqual(WHOLE_LOAD);
  });
});

describe('a series input', () => {
  const codesOf = (lookup: SeriesLookup): readonly string[] =>
    lookup.kind === 'indicator' ? lookup.series.map(({ code }) => code) : [];

  it.each([
    'SH_STA_MORT',
    'sh_sta_mort',
    'Sh_Sta_Mort',
    '  SH_STA_MORT\n',
    '\u{a0}SH_STA_MORT\u{a0}',
    '(SH_STA_MORT)',
    '\u{201c}SH_STA_MORT\u{201d},',
    '`SH_STA_MORT`',
    'SH_STA_MORT:',
  ])('%j is a code', async (input) => {
    expect(lookUpSeries(await resultOf(get()), input)).toMatchObject({
      kind: 'series',
      series: { code: 'SH_STA_MORT', title: 'Maternal mortality ratio' },
    });
  });

  it.each([
    ['ER_MRN_MARIN', 'no_data'],
    ['SG_POV_DOM', 'retired'],
    ['ER_UNCLOS_RATACC26', 'published'],
  ])('can be a code that is unpublished or not listed: %s', async (code, state) => {
    expect(lookUpSeries(await resultOf(get()), code)).toMatchObject({
      kind: 'series',
      series: { code, state },
    });
  });

  it.each([
    '3.b.1',
    '3.B.1',
    ' 3.b.1 ',
    'Indicator 3.b.1',
    'indicator 3.b.1',
    'INDICATOR  3.B.1',
    'Indicator\u{a0}3.b.1',
    '(3.b.1)',
  ])('%j is an indicator', async (input) => {
    const lookup = lookUpSeries(await resultOf(get()), input);
    expect(lookup).toMatchObject({ indicator: '3.b.1', kind: 'indicator' });
    expect(codesOf(lookup)).toEqual(['SH_ACS_DTP3', 'SH_ACS_VACN']);
  });

  it.each<[string, Readonly<Record<string, SeriesInfo['state']>>]>([
    ['14.5.1', { ER_MRN_MARIN: 'no_data', ER_MRN_TOTL: 'no_data', ER_MRN_MPA: 'published' }],
    // The number of the second one stands in its title alone.
    ['1.a.2', { SG_XPD_ESSRV: 'published', SD_XPD_ESSRV: 'retired', SD_XPD_ESED: 'published' }],
    // The code list leaves out the last two.
    [
      '14.c.1',
      {
        ER_UNCLOS_RATACC: 'no_data',
        ER_UNCLOS_IMPLE: 'no_data',
        ER_UNCLOS_IMPLE26: 'published',
        ER_UNCLOS_RATACC26: 'published',
      },
    ],
    ['1.5.1', { VC_DSR_MISS: 'published' }],
    ['11.5.1', { VC_DSR_MISS: 'published' }],
    ['13.1.1', { VC_DSR_MISS: 'published' }],
  ])('%s gives its series in every state, in the source order', async (input, states) => {
    const catalog = await resultOf(get());
    const series = seriesOfIndicator(catalog, input);
    expect(series.map(({ code, state }) => [code, state])).toEqual(Object.entries(states));
    expect(codesOf(lookUpSeries(catalog, input))).toEqual(Object.keys(states));
  });

  it('is an indicator even when the source lists no series for it', async () => {
    expect(lookUpSeries(await resultOf(get()), '4.7.1')).toEqual({
      indicator: '4.7.1',
      kind: 'indicator',
      series: [],
    });
  });

  it.each([
    '',
    '   ',
    'Indicator',
    '3',
    '3.1',
    '99.1.1',
    'SH_STA_MORT, SH_DYN_MORT',
    'SH_STA_MOR',
    'maternal mortality',
    '__proto__',
    'constructor',
  ])('%j is unknown', async (input) => {
    expect(lookUpSeries(await resultOf(get()), input)).toEqual({ kind: 'unknown' });
  });
});

describe('an unpublished series', () => {
  async function describeSeries(code: string) {
    const catalog = await resultOf(get());
    const series = catalog.series.get(code);
    if (!series) throw new Error(`The excerpt has no series ${code}.`);
    return describeEmptySeries(catalog, series);
  }

  it('comes with the published series of its indicator', async () => {
    expect(await describeSeries('ER_MRN_MARIN')).toEqual({
      code: 'ER_MRN_MARIN',
      indicator: '14.5.1',
      same_indicator: [
        {
          code: 'ER_MRN_MPA',
          title:
            'Average proportion of Marine Key Biodiversity Areas (KBAs) covered by protected areas',
        },
      ],
      state: 'no_data',
      title: 'Coverage of protected areas in relation to marine areas (Exclusive Economic Zones)',
    });
  });

  it('comes with the reason that the source gives', async () => {
    expect(await describeSeries('SD_XPD_ESSRV')).toEqual({
      code: 'SD_XPD_ESSRV',
      indicator: '1.a.2',
      same_indicator: [
        {
          code: 'SG_XPD_ESSRV',
          title: 'Proportion of total government spending on essential services',
        },
        {
          code: 'SD_XPD_ESED',
          title:
            'Proportion of total government spending on essential services, education [UIS methodology]',
        },
      ],
      source_note: 'This series code has been deprecated. Refer to code SG_XPD_ESSRV.',
      state: 'retired',
      title: 'Proportion of total government spending on essential services',
    });
  });

  it('has no siblings without an indicator', async () => {
    expect(await describeSeries('SG_POV_DOM')).toMatchObject({
      indicator: null,
      same_indicator: [],
      state: 'retired',
    });
  });

  it('is never a published one', async () => {
    await expect(describeSeries('SH_STA_MORT')).rejects.toThrow('SH_STA_MORT');
  });
});

describe('the one catalogue of the process', () => {
  it('has to be created first, which loads nothing', async () => {
    vi.resetModules();
    const { getCatalogService, initCatalogService } = await import('@/services/sdg/catalog.js');
    expect(() => getCatalogService()).toThrow('initCatalogService');

    const ask = vi.fn(() => Promise.reject(new Error('Nothing is asked for yet.')));
    const service = initCatalogService({
      metadata: { getReport: ask },
      sdmx: {
        getCoverage: ask,
        getObservations: ask,
        getStructure: ask,
        getStructureVersion: ask,
      },
    });
    expect(getCatalogService()).toBe(service);
    expect(ask).not.toHaveBeenCalled();
  });
});
