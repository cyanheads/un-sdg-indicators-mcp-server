/**
 * @fileoverview Tests for figures read by place: how a read is split into requests, what a failed or
 * unfinished one leaves, what two callers share, and how long rows are kept. Figures read by decided
 * category are in `observations-decided.test.ts`. The network is faked at `fetch`.
 * @module tests/services/sdg/observations.test
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createObservationService,
  type ObservationService,
  type PairsRead,
  type RowsByKey,
} from '@/services/sdg/observations.js';
import type { SdmxClient } from '@/services/sdg/sdmx-client.js';
import { parseObservations } from '@/services/sdg/sdmx-parse.js';
import type { Observation } from '@/services/sdg/types.js';
import { upstreamReasonOf } from '@/services/upstream-error.js';
import { type Caller, createCaller, type Reply, watch } from '../../helpers/fake-host.js';
import {
  type Disturbance,
  endOf,
  type FakeSources,
  readLines,
  resultOf,
  startServices,
  type TestServices,
  writeLine,
} from '../../helpers/fake-sources.js';
import { makeRow, readFixture } from '../../helpers/fixtures.js';

const SECOND = 1_000;
const HOUR = 3_600 * SECOND;

/** Long enough for a request to fail and for both of its retries to fail too. */
const RETRIES = 3 * SECOND;

const DOWN: Reply = { body: 'Service Unavailable', status: 503 };

/** Twenty published series, in no order of the source. */
const SERIES = [
  'SP_ACS_BSRVH2O',
  'SH_STA_MORT',
  'SI_POV_NAHC',
  'EG_ACS_ELEC',
  'SL_TLF_UEM',
  'AG_FPA_COMM',
  'SN_ITK_DEFC',
  'IT_USE_II99',
  'SE_TOT_CPLR',
  'VC_DSR_MISS',
  'SH_DYN_MORT',
  'SP_TRN_PUBL',
  'SG_DMK_JDC',
  'ER_MRN_MPA',
  'PD_AGR_LSFP',
  'SL_EMP_EARN',
  'SH_HIV_INCD',
  'EN_MAT_DOMCMPT',
  'TM_TAX_DMFN',
  'SI_RMT_COST_BC',
] as const;

/** Fifty-three places that hold data, Kenya and the World among them. */
const AREAS = `404 1 4 8 12 16 20 24 28 31 32 36 40 44 48 50 51 52 56 60 64 68 70 72 76 84 90
  92 96 100 104 108 112 116 120 124 132 136 140 144 148 226 262 426 458 484 795 833 882 894 2 5 9`.split(
  /\s+/,
);

let services: TestServices;
let sources: FakeSources;
let observations: ObservationService;

beforeAll(async () => {
  // Loads the CSV library, which the parser does on first use and no fake timer can hurry.
  await parseObservations(readFixture('mexico.csv'));
});

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-23T12:00:00Z') });
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  services = startServices();
  ({ observations, sources } = services);
});

afterEach(() => {
  services.stop();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

/** Loads the catalogue, so that the requests after it are for figures alone. */
async function openCatalog(): Promise<void> {
  await resultOf(services.catalog.get(createCaller().call));
  sources.news();
}

/** One row for every series of `SERIES` in every place of `AREAS`. */
function publishEverywhere(): void {
  sources.rows = SERIES.flatMap((code) => AREAS.map((area) => writeLine(code, area)));
}

const readPairs = (
  series: readonly string[],
  areas: readonly string[],
  { call }: Pick<Caller, 'call'> = createCaller(),
): Promise<PairsRead> => observations.readPairs({ areas, series }, call);

const readPlace = (
  area: string,
  { call }: Pick<Caller, 'call'> = createCaller(),
): Promise<RowsByKey> => observations.readPlace(area, call);

/** The answer to every request for figures of one of these series. */
function disturbSeries(replies: Readonly<Record<string, Disturbance>>): void {
  sources.disturb = (label) =>
    label.startsWith('data ')
      ? Object.entries(replies).find(([code]) => seriesOf(label).includes(code))?.[1]
      : undefined;
}

const positionOf = (label: string, position: number): readonly string[] =>
  (label.split(' ')[1]?.split('.')[position] ?? '').split('+');
const seriesOf = (label: string): readonly string[] => positionOf(label, 2);
const areasOf = (label: string): readonly string[] => positionOf(label, 3);

/** `SH_STA_MORT 404` for every series and place that the requests ask for. */
const cellsOf = (labels: readonly string[]): readonly string[] =>
  labels.flatMap((label) =>
    seriesOf(label).flatMap((code) => areasOf(label).map((area) => `${code} ${area}`)),
  );

const cellsBetween = (series: readonly string[], areas: readonly string[]): readonly string[] =>
  series.flatMap((code) => areas.map((area) => `${code} ${area}`));

/** Series by places, such as `5x10`. */
const sizesOf = (labels: readonly string[]): readonly string[] =>
  labels.map((label) => `${seriesOf(label).length}x${areasOf(label).length}`);

/** What rows say, without the fields that are the same all over an excerpt. */
const figuresOf = (rows: readonly Observation[] | undefined) =>
  rows?.map(({ value, year }) => [year, value.kind === 'number' ? value.value : value.kind]);

/** A full answer: every cell of it filled with its own rows. */
function expectEveryCell(
  { deferred, read }: PairsRead,
  series: readonly string[],
  areas: readonly string[],
): void {
  expect(deferred).toEqual([]);
  expect([...read.keys()]).toEqual(series);
  for (const [code, rowsByArea] of read) {
    expect([...rowsByArea.keys()]).toEqual(areas);
    for (const [area, rows] of rowsByArea) {
      expect(rows.map((row) => `${row.series} ${row.area}`)).toEqual([`${code} ${area}`]);
    }
  }
}

describe('a whole place', () => {
  beforeEach(async () => {
    sources.rows = readLines('kenya.csv', 'mexico.csv');
    await openCatalog();
  });

  it('is one request, with the rows by series in the order of the source', async () => {
    const place = await resultOf(readPlace('404'));
    expect(sources.news()).toEqual(['data ...404...........']);
    expect(place.size).toBe(27);
    expect(figuresOf(place.get('SI_POV_NAHC'))).toEqual([
      [1992, 57.2],
      [1994, 40.3],
      [1997, 52.3],
      [2005, 46.8],
      [2015, 36.1],
      [2020, 42.9],
      [2021, 38.6],
      [2022, 39.8],
    ]);
    expect(new Set([...place.values()].flat().map(({ area }) => area))).toEqual(new Set(['404']));
  });

  it('keeps every category and placeholder', async () => {
    const place = await resultOf(readPlace('404'));
    expect(place.get('SP_TRN_PUBL')?.map(({ placeLabel }) => placeLabel)).toEqual([
      'Eldoret',
      'Kisumu',
      'Malaba',
      'Meru',
      'Mombasa',
      'Nairobi',
      'Nakuru',
      'Nyeri',
    ]);
    expect(figuresOf(place.get('ER_MTN_DGRDA'))).toEqual([
      [2015, 'placeholder'],
      [2018, 'placeholder'],
      [2021, 'placeholder'],
    ]);
  });

  it('has no entry for a series without data there', async () => {
    expect((await resultOf(readPlace('404'))).has('AG_FOOD_WST')).toBe(false);
  });

  it('can hold nothing at all, which is asked once', async () => {
    expect((await resultOf(readPlace('9'))).size).toBe(0);
    expect((await resultOf(readPlace('9'))).size).toBe(0);
    expect(sources.news()).toEqual(['data ...9...........']);
  });

  it('is asked for once by two callers at the same time', async () => {
    sources.disturb = () => ({ delayMs: 5 * SECOND });
    const calls = [watch(readPlace('404')), watch(readPlace('404'))];
    await vi.advanceTimersByTimeAsync(5 * SECOND);
    expect(calls.map(({ value }) => value?.size)).toEqual([27, 27]);
    expect(sources.news()).toEqual(['data ...404...........']);
  });

  it('answers for every series of that place afterwards, also for one without data there', async () => {
    await resultOf(readPlace('404'));
    sources.news();
    const { deferred, read } = await resultOf(readPairs(['SH_ACS_DTP3', 'SH_STA_MORT'], ['404']));
    expect(deferred).toEqual([]);
    expect(read.get('SH_ACS_DTP3')).toEqual(new Map([['404', []]]));
    expect(figuresOf(read.get('SH_STA_MORT')?.get('404'))).toEqual([
      [2020, 421.1587],
      [2021, 420.85372],
    ]);
    expect(sources.news()).toEqual([]);
  });

  it('answers for no other place', async () => {
    await resultOf(readPlace('404'));
    sources.news();
    const { read } = await resultOf(readPairs(['SI_POV_NAHC'], ['404', '484']));
    expect(sources.news()).toEqual(['data ..SI_POV_NAHC.484...........']);
    expect(read.get('SI_POV_NAHC')?.get('404')).toHaveLength(8);
    expect(read.get('SI_POV_NAHC')?.get('484')).toEqual([]);
  });

  it('is not pieced together from single series', async () => {
    await resultOf(readPairs(['SH_STA_MORT'], ['404']));
    sources.news();
    expect((await resultOf(readPlace('404'))).size).toBe(27);
    expect(sources.news()).toEqual(['data ...404...........']);
  });

  it('serves a pair that joins while it is being read', async () => {
    sources.disturb = () => ({ delayMs: 5 * SECOND });
    const place = watch(readPlace('404'));
    await vi.advanceTimersByTimeAsync(SECOND);
    const pairs = watch(readPairs(['SH_STA_MORT', 'SH_ACS_DTP3'], ['404', '484']));
    await vi.advanceTimersByTimeAsync(5 * SECOND);
    expect(place.value?.size).toBe(27);
    expect(pairs.value?.deferred).toEqual([]);
    expect(pairs.value?.read.get('SH_STA_MORT')?.get('404')).toHaveLength(2);
    expect(pairs.value?.read.get('SH_ACS_DTP3')?.get('404')).toEqual([]);
    expect(sources.news()).toEqual([
      'data ...404...........',
      'data ..SH_STA_MORT+SH_ACS_DTP3.484...........',
    ]);
  });

  it('goes on for a pair that joined it when its own caller cancels', async () => {
    sources.disturb = () => ({ delayMs: 5 * SECOND });
    const leaving = createCaller();
    const place = watch(readPlace('404', leaving));
    const pairs = watch(readPairs(['SH_STA_MORT'], ['404']));
    await vi.advanceTimersByTimeAsync(SECOND);
    const reason = new Error('The caller left.');
    leaving.cancel(reason);
    await vi.advanceTimersByTimeAsync(4 * SECOND);
    expect(place.error).toBe(reason);
    expect(pairs.value?.read.get('SH_STA_MORT')?.get('404')).toHaveLength(2);
    expect(sources.news()).toEqual(['data ...404...........']);
  });

  it('fails with the error of the upstream, and is asked for again', async () => {
    sources.disturb = () => DOWN;
    expect((await endOf(readPlace('404'), RETRIES)).error).toMatchObject({
      code: JsonRpcErrorCode.ServiceUnavailable,
      data: { reason: 'upstream_unavailable' },
    });
    sources.disturb = () => undefined;
    expect((await resultOf(readPlace('404'))).size).toBe(27);
  });
});

describe('a read by series and place', () => {
  beforeEach(async () => {
    publishEverywhere();
    await openCatalog();
  });

  it.each<[number, number, readonly string[]]>([
    [1, 1, ['1x1']],
    [20, 1, ['20x1']],
    [1, 50, ['1x50']],
    [2, 25, ['2x25']],
    [2, 26, ['1x26', '1x26']],
    [10, 10, ['5x10', '5x10']],
    [7, 8, ['1x8', '6x8']],
    [1, 51, ['1x1', '1x50']],
    [3, 53, ['1x50', '1x50', '1x50', '3x3']],
    [20, 50, Array<string>(20).fill('1x50')],
  ])('of %i series for %i places is split into %j', async (seriesCount, areaCount, sizes) => {
    const [series, areas] = [SERIES.slice(0, seriesCount), AREAS.slice(0, areaCount)];
    const answer = await resultOf(readPairs(series, areas));
    const asked = sources.news();
    expect(sizesOf(asked).toSorted()).toEqual(sizes);
    expect(cellsOf(asked).toSorted()).toEqual(cellsBetween(series, areas).toSorted());
    expectEveryCell(answer, series, areas);
  });

  it('sends two requests at a time', async () => {
    sources.disturb = () => ({ delayMs: SECOND });
    const { afterMs } = await endOf(readPairs(SERIES, AREAS.slice(0, 50)), 20 * SECOND);
    expect(afterMs).toBe(10_000);
    expect(sources.peak()).toBe(2);
  });

  it('asks nothing for no series or no places', async () => {
    expect(await resultOf(readPairs([], ['404']))).toEqual({ deferred: [], read: new Map() });
    expect(await resultOf(readPairs(['SH_STA_MORT'], []))).toEqual({
      deferred: [],
      read: new Map([['SH_STA_MORT', new Map()]]),
    });
    expect(sources.news()).toEqual([]);
  });

  it('asks once for what is named twice', async () => {
    const answer = await resultOf(readPairs(['SH_STA_MORT', 'SH_STA_MORT'], ['404', '4', '404']));
    expect(sources.news()).toEqual(['data ..SH_STA_MORT.404+4...........']);
    expectEveryCell(answer, ['SH_STA_MORT'], ['404', '4']);
  });

  it('asks only for the cells it does not have', async () => {
    await resultOf(readPairs(['SH_STA_MORT', 'EG_ACS_ELEC'], ['404', '4']));
    sources.news();
    const [series, areas] = [
      ['EG_ACS_ELEC', 'SL_TLF_UEM', 'SH_STA_MORT'],
      ['4', '404', '8'],
    ];
    expectEveryCell(await resultOf(readPairs(series, areas)), series, areas);
    expect(cellsOf(sources.news()).toSorted()).toEqual([
      'EG_ACS_ELEC 8',
      'SH_STA_MORT 8',
      'SL_TLF_UEM 4',
      'SL_TLF_UEM 404',
      'SL_TLF_UEM 8',
    ]);
  });

  it('knows a cell without rows from one that it never asked for', async () => {
    sources.rows = [writeLine('SH_STA_MORT', '404')];
    const nothing = new Map([['4', []]]);
    expect((await resultOf(readPairs(['SH_STA_MORT'], ['4']))).read.get('SH_STA_MORT')).toEqual(
      nothing,
    );
    expect((await resultOf(readPairs(['SH_STA_MORT'], ['4']))).read.get('SH_STA_MORT')).toEqual(
      nothing,
    );
    expect(sources.news()).toEqual(['data ..SH_STA_MORT.4...........']);
    await resultOf(readPairs(['SH_STA_MORT'], ['8']));
    expect(sources.news()).toEqual(['data ..SH_STA_MORT.8...........']);
  });

  it('answers for an unpublished series without a request, in its place among the others', async () => {
    const { deferred, read } = await resultOf(
      readPairs(['ER_MRN_MARIN', 'SH_STA_MORT', 'SG_POV_DOM'], ['404', '4']),
    );
    const nothing = new Map([
      ['404', []],
      ['4', []],
    ]);
    expect(deferred).toEqual([]);
    expect([...read.keys()]).toEqual(['ER_MRN_MARIN', 'SH_STA_MORT', 'SG_POV_DOM']);
    expect(read.get('ER_MRN_MARIN')).toEqual(nothing);
    expect(read.get('SG_POV_DOM')).toEqual(nothing);
    expect(sources.news()).toEqual(['data ..SH_STA_MORT.404+4...........']);

    await resultOf(readPairs(['ER_MRN_MARIN'], ['404']));
    expect(sources.news()).toEqual([]);
  });
});

describe('a read of which a part fails', () => {
  const [firstFive, lastFive] = [SERIES.slice(0, 5), SERIES.slice(5, 10)];
  const ten = [...firstFive, ...lastFive];
  const places = AREAS.slice(0, 10);

  beforeEach(async () => {
    publishEverywhere();
    await openCatalog();
  });

  it.each<[string, Disturbance, number, string]>([
    ['an outage', DOWN, 3 * SECOND, 'upstream_unavailable'],
    [
      'a pause longer than the call',
      { headers: { 'retry-after': '120' }, status: 429 },
      0,
      'upstream_rate_limited',
    ],
    ['no answer', 'hang', 50 * SECOND, 'upstream_timeout'],
  ])('defers its series after %s and serves the others', async (_name, reply, ms, reason) => {
    disturbSeries({ [lastFive[0] ?? '']: reply });
    const { afterMs, value } = await endOf(readPairs(ten, places), 55 * SECOND);
    expect(afterMs).toBeLessThanOrEqual(ms);
    expect(value?.deferred).toEqual(lastFive.map((series) => ({ reason, series })));
    expect(value && [...value.read.keys()]).toEqual(firstFive);
  });

  it('asks a second time only for what is missing', async () => {
    disturbSeries({ [lastFive[0] ?? '']: DOWN });
    await resultOf(readPairs(ten, places), RETRIES);
    disturbSeries({});
    sources.news();
    expectEveryCell(await resultOf(readPairs(ten, places)), ten, places);
    expect(cellsOf(sources.news())).toEqual(cellsBetween(lastFive, places));
  });

  it('asks a second time for no more than that call names', async () => {
    disturbSeries({ [lastFive[0] ?? '']: DOWN });
    await resultOf(readPairs(ten, places), RETRIES);
    disturbSeries({});
    sources.news();
    await resultOf(readPairs(lastFive.slice(1, 2), places.slice(0, 1)));
    expect(sources.news()).toEqual([`data ..${lastFive[1]}.${places[0]}...........`]);
  });

  it('defers a series once, however often it is named', async () => {
    disturbSeries({ SH_STA_MORT: DOWN });
    const { deferred } = await resultOf(
      readPairs(['SH_STA_MORT', 'ER_MRN_MARIN', 'SH_STA_MORT'], ['404']),
      RETRIES,
    );
    expect(deferred).toEqual([{ reason: 'upstream_unavailable', series: 'SH_STA_MORT' }]);
  });

  it('keeps the finished places of a series that it defers', async () => {
    const pair = ['SH_STA_MORT', 'EG_ACS_ELEC'];
    // Three requests: 50 places of each series, and the last 3 places of both together.
    sources.disturb = (label) =>
      label.startsWith('data ..EG_ACS_ELEC.') && areasOf(label).length === 50 ? DOWN : undefined;
    const first = await resultOf(readPairs(pair, AREAS), RETRIES);
    expect([...first.read.keys()]).toEqual(['SH_STA_MORT']);
    expect(first.deferred).toEqual([{ reason: 'upstream_unavailable', series: 'EG_ACS_ELEC' }]);

    sources.disturb = () => undefined;
    sources.news();
    expectEveryCell(await resultOf(readPairs(pair, AREAS)), pair, AREAS);
    expect(cellsOf(sources.news()).toSorted()).toEqual(
      cellsBetween(['EG_ACS_ELEC'], AREAS.slice(0, 50)).toSorted(),
    );
  });

  it('returns 5 seconds before its time is up, and stops what is unfinished', async () => {
    disturbSeries({ [lastFive[0] ?? '']: 'hang' });
    const caller = createCaller();
    const { afterMs, value } = await endOf(readPairs(ten, places, caller), 50 * SECOND);
    expect(afterMs).toBe(50_000);
    expect(caller.call.remainingMs()).toBe(5_000);
    expect(value?.deferred).toHaveLength(5);
    expect(sources.asked.at(-1)?.signal.aborted).toBe(true);
  });

  /** The same rows behind services that have not loaded the catalogue yet. */
  function startCold(): void {
    services.stop();
    services = startServices(sources.rows);
    ({ observations, sources } = services);
  }

  it('returns as early when the catalogue is all it waited for', async () => {
    startCold();
    sources.disturb = () => 'hang';
    const { afterMs, error } = await endOf(readPairs(ten, places), 55 * SECOND);
    expect(afterMs).toBe(50_000);
    expect(error).toMatchObject({ data: { reason: 'upstream_timeout' } });
  });

  it('counts the time that the catalogue took', async () => {
    startCold();
    sources.disturb = (label) => {
      if (label.startsWith('coverage')) return { delayMs: 8 * SECOND };
      return seriesOf(label).includes(lastFive[0] ?? '') ? 'hang' : undefined;
    };
    const { afterMs, value } = await endOf(readPairs(ten, places), 55 * SECOND);
    expect(afterMs).toBe(50_000);
    expect(value?.deferred.map(({ series }) => series)).toEqual(lastFive);
  });

  it('serves the first series that fit in its time, and the rest when it is sent again', async () => {
    const fifty = AREAS.slice(0, 50);
    sources.disturb = () => ({ delayMs: 8 * SECOND });
    const first = await endOf(readPairs(SERIES, fifty), 55 * SECOND);
    // Six rounds of two requests end by 48 s. The seventh is cut off.
    expect(first.afterMs).toBe(50_000);
    expect(first.value && [...first.value.read.keys()]).toEqual(SERIES.slice(0, 12));
    expect(first.value?.deferred).toEqual(
      SERIES.slice(12).map((series) => ({ reason: 'upstream_timeout', series })),
    );

    sources.news();
    const second = await endOf(readPairs(SERIES, fifty), 55 * SECOND);
    expect(second.afterMs).toBe(32_000);
    if (!second.value) throw second.error;
    expectEveryCell(second.value, SERIES, fifty);
    expect(cellsOf(sources.news()).toSorted()).toEqual(
      cellsBetween(SERIES.slice(12), fifty).toSorted(),
    );
  });

  it('rejects when nothing could be read, with the failure of the first series', async () => {
    disturbSeries({ [firstFive[0] ?? '']: 'hang', [lastFive[0] ?? '']: DOWN });
    const { error } = await endOf(readPairs(ten, places), 55 * SECOND);
    expect(error).toMatchObject({
      code: JsonRpcErrorCode.Timeout,
      data: { reason: 'upstream_timeout' },
    });
  });

  it('is an answer, not a failure, when an unpublished series is all it could tell of', async () => {
    disturbSeries({ SH_STA_MORT: DOWN });
    const { deferred, read } = await resultOf(
      readPairs(['SH_STA_MORT', 'ER_MRN_MARIN'], ['404']),
      RETRIES,
    );
    expect(deferred).toEqual([{ reason: 'upstream_unavailable', series: 'SH_STA_MORT' }]);
    expect([...read.keys()]).toEqual(['ER_MRN_MARIN']);
  });

  it('rejects on a fault of this server, which no second call would mend', async () => {
    disturbSeries({
      [lastFive[0] ?? '']: { body: 'Not enough key values in query', status: 422 },
    });
    const { error } = await endOf(readPairs(ten, places), RETRIES);
    expect(error).toMatchObject({ code: JsonRpcErrorCode.InternalError });
    expect(upstreamReasonOf(error)).toBeUndefined();
  });
});

describe('callers that overlap', () => {
  beforeEach(async () => {
    publishEverywhere();
    await openCatalog();
    sources.disturb = () => ({ delayMs: 5 * SECOND });
  });

  it('ask for no cell twice, and each gets all of its own', async () => {
    const [one, two] = [
      { areas: AREAS.slice(0, 5), series: SERIES.slice(0, 4) },
      { areas: AREAS.slice(0, 6), series: SERIES.slice(2, 6) },
    ];
    const first = watch(readPairs(one.series, one.areas));
    await vi.advanceTimersByTimeAsync(SECOND);
    const second = watch(readPairs(two.series, two.areas));
    await vi.advanceTimersByTimeAsync(20 * SECOND);
    if (!first.value || !second.value) throw first.error ?? second.error;
    expectEveryCell(first.value, one.series, one.areas);
    expectEveryCell(second.value, two.series, two.areas);

    const cells = cellsOf(sources.news());
    expect(new Set(cells).size).toBe(cells.length);
    expect(new Set(cells)).toEqual(
      new Set([...cellsBetween(one.series, one.areas), ...cellsBetween(two.series, two.areas)]),
    );
  });

  it('share the failure of a request too', async () => {
    sources.disturb = () => DOWN;
    const calls = [
      watch(readPairs(['SH_STA_MORT', 'ER_MRN_MARIN'], ['404'])),
      watch(readPairs(['SH_STA_MORT', 'ER_MRN_MARIN'], ['404'])),
    ];
    await vi.advanceTimersByTimeAsync(RETRIES);
    const deferred = [{ reason: 'upstream_unavailable', series: 'SH_STA_MORT' }];
    expect(calls.map(({ value }) => value?.deferred)).toEqual([deferred, deferred]);
    expect(sources.news()).toHaveLength(3);
  });

  it('do not lose what they wait for when one of them cancels', async () => {
    const areas = AREAS.slice(0, 10);
    const leaving = createCaller();
    const left = watch(readPairs(SERIES.slice(0, 10), areas, leaving));
    const staying = watch(readPairs(SERIES.slice(0, 5), areas));
    await vi.advanceTimersByTimeAsync(SECOND);
    const reason = new Error('The caller left.');
    leaving.cancel(reason);
    await vi.advanceTimersByTimeAsync(0);
    expect(left.error).toBe(reason);
    // Of the two requests only the one that nobody else waits for is stopped.
    expect(sources.asked.slice(-2).map(({ signal }) => signal.aborted)).toEqual([false, true]);

    await vi.advanceTimersByTimeAsync(4 * SECOND);
    if (!staying.value) throw staying.error;
    expectEveryCell(staying.value, SERIES.slice(0, 5), areas);
    expect(sources.news()).toHaveLength(2);
  });

  it('do not lose it either when the one who asked first runs out of time', async () => {
    const early = watch(readPairs(['SH_STA_MORT'], ['404'], createCaller(8 * SECOND)));
    const late = watch(readPairs(['SH_STA_MORT'], ['404']));
    await vi.advanceTimersByTimeAsync(5 * SECOND);
    expect(early).toMatchObject({
      afterMs: 3_000,
      error: { data: { reason: 'upstream_timeout' } },
    });
    if (!late.value) throw late.error;
    expectEveryCell(late.value, ['SH_STA_MORT'], ['404']);
    expect(sources.news()).toHaveLength(1);
  });

  it('can start again right after the only one cancelled', async () => {
    const leaving = createCaller();
    const left = watch(readPairs(['SH_STA_MORT'], ['404'], leaving));
    await vi.advanceTimersByTimeAsync(SECOND);
    leaving.cancel(new Error('The caller left.'));
    const next = watch(readPairs(['SH_STA_MORT'], ['404']));
    await vi.advanceTimersByTimeAsync(5 * SECOND);
    expect(left.error).toEqual(new Error('The caller left.'));
    if (!next.value) throw next.error;
    expectEveryCell(next.value, ['SH_STA_MORT'], ['404']);
  });
});

describe('a cancelled call', () => {
  it('is rejected with its own reason, even where everything is kept', async () => {
    sources.rows = readLines('kenya.csv');
    await resultOf(readPlace('404'));
    await resultOf(observations.readDecided('SI_POV_NAHC', undefined, createCaller().call));
    sources.news();
    const leaving = createCaller();
    const reason = new Error('The caller left.');
    leaving.cancel(reason);
    const outcomes = [
      await endOf(readPlace('404', leaving)),
      await endOf(readPairs(['SH_STA_MORT'], ['404'], leaving)),
      await endOf(readPairs(['ER_MRN_MARIN'], ['404'], leaving)),
      await endOf(observations.readDecided('SI_POV_NAHC', undefined, leaving.call)),
    ];
    for (const { error } of outcomes) expect(error).toBe(reason);
    expect(sources.news()).toEqual([]);
  });

  it('never counts its cancellation as a deferral', async () => {
    publishEverywhere();
    await openCatalog();
    disturbSeries({ [SERIES[5]]: 'hang' });
    const leaving = createCaller();
    const left = watch(readPairs(SERIES.slice(0, 10), AREAS.slice(0, 10), leaving));
    await vi.advanceTimersByTimeAsync(SECOND);
    const reason = new Error('The caller left.');
    leaving.cancel(reason);
    await vi.advanceTimersByTimeAsync(0);
    expect(left.error).toBe(reason);
  });
});

describe('rows', () => {
  beforeEach(async () => {
    sources.rows = [...readLines('kenya.csv'), writeLine('SH_STA_MORT', '484')];
    await openCatalog();
  });

  const readWhole = (ms?: number) => resultOf(readPlace('404'), ms);
  const readPair = (ms?: number) => resultOf(readPairs(['SH_STA_MORT'], ['484']), ms);
  const readCategory = () =>
    resultOf(observations.readDecided('SI_POV_NAHC', undefined, createCaller().call));

  const WHOLE = 'data ...404...........';
  const PAIR = 'data ..SH_STA_MORT.484...........';
  const CATEGORY = 'data ..SI_POV_NAHC.._T._T._T._T._T._T._T._T._T._T._T';
  const CATEGORY_COVERAGE = 'coverage ..SI_POV_NAHC............';
  const catalogOf = (version: string) => [
    'version',
    `structure ${version}`,
    'coverage ..............',
    'report ER_UNCLOS_IMPLE26',
  ];

  it('are kept for six hours from their arrival, and coverages for longer', async () => {
    sources.disturb = () => ({ delayMs: 5 * SECOND });
    await readWhole(5 * SECOND);
    await readPair(5 * SECOND);
    sources.disturb = () => undefined;
    await readCategory();
    expect(sources.news()).toEqual([WHOLE, PAIR, CATEGORY_COVERAGE, CATEGORY]);

    const readAll = async () => {
      await readWhole();
      await readPair();
      await readCategory();
      return sources.news();
    };
    await vi.advanceTimersByTimeAsync(6 * HOUR - 5 * SECOND - 1);
    expect(await readAll()).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(await readAll()).toEqual([WHOLE]);
    await vi.advanceTimersByTimeAsync(5 * SECOND);
    expect(await readAll()).toEqual([PAIR, CATEGORY]);
  });

  /** At the end the catalogue is due, and all that is kept is an hour old. */
  async function readAnHourBeforeRefresh(): Promise<void> {
    await vi.advanceTimersByTimeAsync(23 * HOUR);
    await readWhole();
    await readPair();
    await readCategory();
    await vi.advanceTimersByTimeAsync(HOUR);
    sources.news();
  }

  it('outlive a new copy of the catalogue under the same version, unlike coverages', async () => {
    await readAnHourBeforeRefresh();
    expect((await readWhole()).size).toBe(27);
    expect(sources.news()).toEqual(catalogOf('1.26'));
    await readPair();
    await readCategory();
    expect(sources.news()).toEqual([CATEGORY_COVERAGE]);
  });

  it('are dropped with everything else when the structure has a new version', async () => {
    await readAnHourBeforeRefresh();
    sources.version = '1.27';
    await readWhole();
    await readPair();
    await readCategory();
    expect(sources.news()).toEqual([
      ...catalogOf('1.27'),
      WHOLE,
      PAIR,
      CATEGORY_COVERAGE,
      CATEGORY,
    ]);
  });

  it('of the old version are neither joined nor kept once there is a new one', async () => {
    await vi.advanceTimersByTimeAsync(24 * HOUR - SECOND);
    sources.disturb = (label) => (label.startsWith('data') ? { delayMs: 20 * SECOND } : undefined);
    const old = watch(readPlace('404'));
    await vi.advanceTimersByTimeAsync(SECOND);

    sources.version = '1.27';
    sources.rows = [writeLine('SH_STA_MORT', '404')];
    sources.news();
    const fresh = watch(readPlace('404'));
    await vi.advanceTimersByTimeAsync(19 * SECOND);
    expect(old.value?.size).toBe(27);

    // The old rows have two years for this pair. The new ones are still on their way.
    const pair = watch(readPairs(['SH_STA_MORT'], ['404']));
    await vi.advanceTimersByTimeAsync(SECOND);
    expect(fresh.value?.size).toBe(1);
    expect(pair.value?.read.get('SH_STA_MORT')?.get('404')).toHaveLength(1);
    expect((await readWhole()).size).toBe(1);
    expect(sources.news()).toEqual([...catalogOf('1.27'), WHOLE]);
  });
});

/** Rows by the hundred thousand, made without the parser. The client is the one thing replaced here. */
describe('the bound on kept rows', () => {
  /** Serves so many rows of one series for a place. */
  function startCounting(rowsByArea: Readonly<Record<string, number>>) {
    const asked: string[] = [];
    const unused = () => Promise.reject(new Error('Only figures are read here.'));
    const sdmx: SdmxClient = {
      getCoverage: unused,
      getObservations: async ({ areas = [], series: [code = 'SH_STA_MORT'] = [] }) => {
        asked.push(areas.join('+'));
        return areas.flatMap((area) =>
          Array<Observation>(rowsByArea[area] ?? 0).fill(makeRow({ area, series: code })),
        );
      },
      getStructure: unused,
      getStructureVersion: unused,
    };
    observations = createObservationService({ catalog: services.catalog, sdmx });
    const rowsIn = async (area: string) =>
      (await resultOf(readPlace(area))).get('SH_STA_MORT')?.length;
    return { asked, rowsIn };
  }

  it('drops the place that was used the longest time ago', async () => {
    const { asked, rowsIn } = startCounting({ 4: 1, 8: 1, 12: 299_998, 404: 1 });
    for (const area of ['4', '8', '12']) await rowsIn(area);
    // Exactly 300,000 rows. Every one of them is still there, and Albania's is now the oldest.
    for (const area of ['4', '12']) await rowsIn(area);
    expect(asked).toEqual(['4', '8', '12']);

    await rowsIn('404');
    for (const area of ['4', '12', '404']) await rowsIn(area);
    expect(asked).toEqual(['4', '8', '12', '404']);
    await rowsIn('8');
    expect(asked).toEqual(['4', '8', '12', '404', '8']);
  });

  it('serves a larger answer whole, without keeping it or dropping anything for it', async () => {
    const { asked, rowsIn } = startCounting({ 4: 1, 12: 300_001 });
    await rowsIn('4');
    expect(await rowsIn('12')).toBe(300_001);
    expect(await rowsIn('12')).toBe(300_001);
    await rowsIn('4');
    expect(asked).toEqual(['4', '12', '12']);
  });

  it('does not cut a read whose requests are too large to be kept together', async () => {
    const { asked } = startCounting({ 4: 200_000 });
    const { deferred, read } = await resultOf(
      readPairs(['SH_STA_MORT', 'EG_ACS_ELEC'], AREAS.slice(0, 26)),
    );
    expect(asked).toHaveLength(2);
    expect(deferred).toEqual([]);
    expect([...read.values()].map((rowsByArea) => rowsByArea.get('4')?.length)).toEqual([
      200_000, 200_000,
    ]);
  });
});

describe('the one service of the process', () => {
  it('has to be created first, which loads nothing', async () => {
    vi.resetModules();
    const { getObservationService, initObservationService } = await import(
      '@/services/sdg/observations.js'
    );
    expect(() => getObservationService()).toThrow('initObservationService');
    const ask = vi.fn(() => Promise.reject(new Error('Nothing is asked for yet.')));
    const service = initObservationService({
      catalog: { get: ask, isExpired: vi.fn(() => false) },
      sdmx: {
        getCoverage: ask,
        getObservations: ask,
        getStructure: ask,
        getStructureVersion: ask,
      },
    });
    expect(getObservationService()).toBe(service);
    expect(ask).not.toHaveBeenCalled();
  });
});
