/**
 * @fileoverview Tests for the four requests to UNdata: the key, the URLs, and what each reply of the
 * service comes to. The network is faked at `fetch`. The bodies are the ones the service sends.
 * @module tests/services/sdg/sdmx-client.test
 */

import { JsonRpcErrorCode, McpError } from '@cyanheads/mcp-ts-core/errors';
import { logger } from '@cyanheads/mcp-ts-core/utils';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSdmxClient, formatKey, type SdmxClient } from '@/services/sdg/sdmx-client.js';
import { parseObservations } from '@/services/sdg/sdmx-parse.js';
import type { DimensionId } from '@/services/sdg/types.js';
import { createUpstream, type Upstream } from '@/services/upstream.js';
import { upstreamReasonOf } from '@/services/upstream-error.js';
import {
  createCaller,
  type FakeHost,
  installHost,
  type Outcome,
  type Reply,
  watch,
} from '../../helpers/fake-host.js';
import { readFixture } from '../../helpers/fixtures.js';

const BASE_URL = 'https://data.un.org/WS/rest';

const NOTHING_FOUND = 'NoRecordsFound';
const NO_STRUCTURES = 'Could not find requested structures';
const SQL_FAILED = 'Error executing generated SQL and populating SDMX model';
const NOT_A_NUMBER = "Conversion failed when converting the varchar value 'XYZ' to data type int.";
const SHORT_KEY = 'Not enough key values in query, expecting 15 got 4';
const UNKNOWN_PARAMETER =
  "Unknown query parameter  'startPeriodd' allowed parameters [startPeriod, endPeriod, updatedAfter, firstNObservations, lastNObservations, dimensionAtObservation, detail]";

/** Maternal mortality in Kenya in 2020 and 2021, below the header. */
const [HEADER = '', ...KENYA] = readFixture('kenya.csv').split('\r\n');
const MORTALITY = KENYA.filter((line) => line.includes(',SH_STA_MORT,404,'));
const csvOf = (lines: readonly string[]): string => `${[HEADER, ...lines].join('\r\n')}\r\n`;

const COVERAGE = readFixture('coverage-one-place.xml');

let host: FakeHost;
let upstream: Upstream;
let client: SdmxClient;

beforeAll(async () => {
  // Loads the CSV library, which the parser does on first use and no fake timer can hurry.
  await parseObservations(csvOf([]));
});

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-23T12:00:00Z') });
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  upstream = createUpstream({
    attemptTimeoutMs: 45_000,
    maxBodyBytes: 100_000_000,
    name: 'UNdata',
  });
  client = createSdmxClient({ baseUrl: BASE_URL, upstream });
});

afterEach(() => {
  upstream.dispose();
  host?.restore();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

/** Lets a request end, both of its retries included. */
async function finish<T>(promise: Promise<T>): Promise<Outcome<T>> {
  const outcome = watch(promise);
  await vi.advanceTimersByTimeAsync(3_000);
  return outcome;
}

const askRows = (areas: readonly string[] = ['404'], series: readonly string[] = ['SH_STA_MORT']) =>
  finish(client.getObservations({ areas, series }, createCaller().call));
const askCoverage = (areas: readonly string[] = ['404']) =>
  finish(client.getCoverage({ areas, series: ['SH_STA_MORT'] }, createCaller().call));

const repeated = (reply: Reply): readonly Reply[] => [reply, reply, reply];

/** The server built a request that the service cannot read: no retry, and no blame on the service. */
function expectOwnFault({ error }: Outcome<unknown>): void {
  expect(error).toMatchObject({ code: JsonRpcErrorCode.InternalError });
  expect(upstreamReasonOf(error)).toBeUndefined();
  expect(host.requests).toHaveLength(1);
}

/** The service is at fault: two retries, then the error a tool declares. */
function expectOutage({ error }: Outcome<unknown>): void {
  expect(error).toMatchObject({
    code: JsonRpcErrorCode.ServiceUnavailable,
    data: { reason: 'upstream_unavailable' },
  });
  expect(host.requests).toHaveLength(3);
}

/** The service will not answer this, however often it is asked. */
function expectRefusal({ error }: Outcome<unknown>): void {
  expect(error).toMatchObject({
    code: JsonRpcErrorCode.ServiceUnavailable,
    data: { reason: 'upstream_unavailable', retryable: false },
  });
  expect(host.requests).toHaveLength(1);
}

describe('a key', () => {
  it.each<[string, Parameters<typeof formatKey>[0], string]>([
    ['everything', {}, '..............'],
    ['one series', { series: ['SH_STA_MORT'] }, '..SH_STA_MORT............'],
    ['one place', { areas: ['404'] }, '...404...........'],
    [
      'one series in one place',
      { areas: ['404'], series: ['SH_STA_MORT'] },
      '..SH_STA_MORT.404...........',
    ],
    [
      'several series and places',
      { areas: ['4', '404', '484'], series: ['SN_ITK_DEFC', 'SL_TLF_UEM'] },
      '..SN_ITK_DEFC+SL_TLF_UEM.4+404+484...........',
    ],
    [
      'the codes in use beside "female"',
      { dims: new Map([['SEX', ['F']]]), series: ['VC_IHR_PSRC'] },
      '..VC_IHR_PSRC..F..........',
    ],
    [
      'lists that are empty',
      { areas: [], dims: new Map([['SEX', []]]), series: [] },
      '..............',
    ],
  ])('for %s has 15 positions', (_name, key, expected) => {
    expect(formatKey(key)).toBe(expected);
    expect(expected.split('.')).toHaveLength(15);
  });

  it.each<[DimensionId, number]>([
    ['SEX', 5],
    ['AGE', 6],
    ['URBANISATION', 7],
    ['INCOME_WEALTH_QUANTILE', 8],
    ['EDUCATION_LEV', 9],
    ['OCCUPATION', 10],
    ['CUST_BREAKDOWN', 11],
    ['COMPOSITE_BREAKDOWN', 12],
    ['DISABILITY_STATUS', 13],
    ['ACTIVITY', 14],
    ['PRODUCT', 15],
  ])('has %s in position %i', (dimension, position) => {
    const positions = formatKey({ dims: new Map([[dimension, ['_T', 'X1']]]) }).split('.');
    expect(positions).toHaveLength(15);
    expect(positions.flatMap((codes, index) => (codes === '' ? [] : [[index + 1, codes]]))).toEqual(
      [[position, '_T+X1']],
    );
  });

  it('keeps the order of the positions, not that of the caller', () => {
    const dims = new Map<DimensionId, readonly string[]>([
      ['PRODUCT', ['MF1']],
      ['SEX', ['_T']],
    ]);
    expect(formatKey({ dims, series: ['EN_MAT_DOMCMPC'] })).toBe(
      '..EN_MAT_DOMCMPC.._T..........MF1',
    );
  });

  it('cannot be widened by what a code holds', () => {
    expect(formatKey({ series: ['A+B', 'C/D?E#F'] })).toBe('..A%2BB+C%2FD%3FE%23F............');
  });
});

describe('a request', () => {
  const structure = readFixture('structure.xml');
  const dataflows = readFixture('dataflow.xml');

  it.each<
    [string, string, (call: ReturnType<typeof createCaller>['call']) => Promise<unknown>, string]
  >([
    [
      'figures',
      csvOf(MORTALITY),
      (call) => client.getObservations({ areas: ['404'], series: ['SH_STA_MORT'] }, call),
      // No year: the service takes 10 to 25 s longer over a key with one.
      '/data/DF_SDG_GLH/..SH_STA_MORT.404...........?format=csv',
    ],
    [
      'a coverage',
      COVERAGE,
      (call) => client.getCoverage({ areas: ['492'], series: ['SH_STA_MORT'] }, call),
      '/availableconstraint/DF_SDG_GLH/..SH_STA_MORT.492...........',
    ],
    [
      'the overall coverage',
      COVERAGE,
      (call) => client.getCoverage({}, call),
      '/availableconstraint/DF_SDG_GLH/..............',
    ],
    [
      'the version of the structure',
      dataflows,
      (call) => client.getStructureVersion(call),
      '/dataflow/all/all/latest',
    ],
    [
      'the structure',
      structure,
      (call) => client.getStructure('1.26', call),
      '/datastructure/IAEG-SDGs/SDG/1.26?references=children',
    ],
  ])(
    'for %s names what it wants and asks for English, a retry too',
    async (_name, body, ask, path) => {
      host = installHost([{ status: 503 }, { status: 200, body }]);
      const { error, value } = await finish(ask(createCaller().call));
      expect(error).toBeUndefined();
      expect(value).toBeDefined();
      expect(host.requests.map(({ method, url }) => [method, url])).toEqual([
        ['GET', `${BASE_URL}${path}`],
        ['GET', `${BASE_URL}${path}`],
      ]);
      expect(host.requests.map(({ headers }) => headers.get('accept-language'))).toEqual([
        'en',
        'en',
      ]);
    },
  );
});

describe('/data', () => {
  it('gives the rows of a 200', async () => {
    host = installHost([{ status: 200, body: csvOf(MORTALITY) }]);
    const { value } = await askRows();
    expect(value?.map(({ area, series, value, year }) => [series, area, year, value])).toEqual([
      ['SH_STA_MORT', '404', 2020, { kind: 'number', value: 421.1587 }],
      ['SH_STA_MORT', '404', 2021, { kind: 'number', value: 420.85372 }],
    ]);
  });

  it('leaves places out that have no data, without a word', async () => {
    host = installHost([{ status: 200, body: csvOf(MORTALITY) }]);
    const { error, value } = await askRows(['404', '674']);
    expect(error).toBeUndefined();
    expect(new Set(value?.map(({ area }) => area))).toEqual(new Set(['404']));
  });

  it('404 NoRecordsFound is an empty list', async () => {
    host = installHost([{ status: 404, body: NOTHING_FOUND }]);
    expect(await askRows()).toMatchObject({ value: [] });
    expect(host.requests).toHaveLength(1);
  });

  it('any other 404 is a refusal, not an empty list', async () => {
    host = installHost([{ status: 404, body: '<html><body>Not Found</body></html>' }]);
    expectRefusal(await askRows());
  });

  it.each([
    ['the only area', ['KEN']],
    ['one of the areas', ['404', 'XYZ']],
  ])(
    '500 "Error executing generated SQL" is a bad key when %s is no number',
    async (_name, areas) => {
      host = installHost(repeated({ status: 500, body: SQL_FAILED }));
      expectOwnFault(await askRows(areas));
    },
  );

  it.each([
    ['numeric areas', ['404', '4']],
    ['no area at all', []],
  ])(
    '500 "Error executing generated SQL" with %s is a fault of the service',
    async (_name, areas) => {
      host = installHost(repeated({ status: 500, body: SQL_FAILED }));
      expectOutage(await askRows(areas));
    },
  );

  it('500 "Error executing generated SQL" that passes is not noticed', async () => {
    host = installHost([
      { status: 500, body: SQL_FAILED },
      { status: 200, body: csvOf(MORTALITY) },
    ]);
    expect((await askRows()).value).toHaveLength(2);
  });

  it('500 languageTag1 is a fault like any other', async () => {
    host = installHost(repeated({ status: 500, body: 'languageTag1' }));
    expectOutage(await askRows());
  });

  it.each([SHORT_KEY, UNKNOWN_PARAMETER])('422 "%s" is a bad request', async (body) => {
    host = installHost(repeated({ status: 422, body }));
    expectOwnFault(await askRows());
  });

  it('422 with another text is a refusal', async () => {
    host = installHost(repeated({ status: 422, body: 'Unprocessable' }));
    expectRefusal(await askRows());
  });

  it.each([
    [500, NO_STRUCTURES],
    [500, NOT_A_NUMBER],
  ])('%i "%s", which belongs to the other endpoint, is a fault', async (status, body) => {
    host = installHost(repeated({ status, body }));
    expectOutage(await askRows());
  });
});

describe('/availableconstraint', () => {
  it('gives the coverage of a 200', async () => {
    host = installHost([{ status: 200, body: COVERAGE }]);
    expect((await askCoverage(['492'])).value).toMatchObject({
      areas: new Set(['492']),
      observations: 24,
      years: { first: 2000, last: 2023 },
    });
  });

  it('500 "Could not find requested structures" is an empty coverage', async () => {
    host = installHost([{ status: 500, body: NO_STRUCTURES }]);
    const { value } = await askCoverage();
    expect(value).toMatchObject({ areas: new Set(), observations: 0, series: new Set() });
    expect(value).not.toHaveProperty('years');
    expect([...(value?.codes.values() ?? [])].flat()).toEqual([]);
    expect(host.requests).toHaveLength(1);
  });

  it('500 "Conversion failed" is a bad key', async () => {
    host = installHost(repeated({ status: 500, body: NOT_A_NUMBER }));
    expectOwnFault(await askCoverage(['XYZ']));
  });

  it.each([SQL_FAILED, 'languageTag1', ''])('500 "%s" is a fault', async (body) => {
    host = installHost(repeated({ status: 500, body }));
    expectOutage(await askCoverage());
  });

  it('404 NoRecordsFound, which belongs to the other endpoint, is a refusal', async () => {
    host = installHost([{ status: 404, body: NOTHING_FOUND }]);
    expectRefusal(await askCoverage());
  });
});

describe('the structure', () => {
  it.each<[string, () => Promise<unknown>]>([
    ['the version', () => client.getStructureVersion(createCaller().call)],
    ['the code lists', () => client.getStructure('9.99', createCaller().call)],
  ])('%s that the service cannot find is a fault, not an empty answer', async (_name, ask) => {
    host = installHost(repeated({ status: 500, body: NO_STRUCTURES }));
    expectOutage(await finish(ask()));
  });

  it('comes as the source has it', async () => {
    host = installHost([
      { status: 200, body: readFixture('dataflow.xml') },
      { status: 200, body: readFixture('structure.xml') },
    ]);
    const version = await finish(client.getStructureVersion(createCaller().call));
    expect(version.value).toBe('1.26');
    const structure = await finish(client.getStructure('1.26', createCaller().call));
    expect(structure.value?.labels.get('REF_AREA')?.get('404')).toBe('Kenya');
  });
});

describe('a body that is not complete', () => {
  const table = csvOf(MORTALITY);
  const cutTable = table.slice(0, table.lastIndexOf('SH_STA_MORT'));
  const cutCoverage = COVERAGE.slice(0, COVERAGE.lastIndexOf('</message:Structures>'));
  const page = '<!DOCTYPE html>\r\n<html><body>Down for maintenance</body></html>\r\n';

  it('is asked for again, and the whole one is used', async () => {
    host = installHost([
      { status: 200, body: cutTable },
      { status: 200, body: table },
      { status: 200, body: cutCoverage },
      { status: 200, body: COVERAGE },
    ]);
    expect((await askRows()).value).toHaveLength(2);
    expect((await askCoverage(['492'])).value?.observations).toBe(24);
    expect(host.requests).toHaveLength(4);
  });

  it.each<[string, () => Promise<Outcome<unknown>>, string]>([
    ['a table cut off in a row', () => askRows(), cutTable],
    ['a page instead of a table', () => askRows(), page],
    ['a coverage cut off', () => askCoverage(), cutCoverage],
    ['a page instead of a coverage', () => askCoverage(), page],
    ['a coverage without a count', () => askCoverage(), COVERAGE.replace('obs_count', 'other')],
    [
      'dataflows without the SDG one',
      () => finish(client.getStructureVersion(createCaller().call)),
      readFixture('dataflow.xml').replaceAll('DF_SDG_GLH', 'DF_OTHER'),
    ],
    [
      'a structure cut off',
      () => finish(client.getStructure('1.26', createCaller().call)),
      readFixture('structure.xml').slice(0, -200),
    ],
  ])('is an outage when it stays so: %s', async (_name, ask, body) => {
    host = installHost(repeated({ status: 200, body }));
    const outcome = await ask();
    expectOutage(outcome);
    // Neither the framework's own reasons nor a piece of the body gets out.
    const { error } = outcome;
    if (!(error instanceof McpError)) throw new Error('Not an McpError.');
    expect(error.data).toEqual({ reason: 'upstream_unavailable' });
    expect(error.message).not.toMatch(/SH_STA|IAEG|html|xml|maintenance/i);
  });
});

describe('the log', () => {
  it('has no error for an ordinary empty answer', async () => {
    const logged = vi.spyOn(logger, 'error');
    host = installHost([
      { status: 404, body: NOTHING_FOUND },
      { status: 500, body: NO_STRUCTURES },
      { status: 500, body: 'languageTag1' },
      { status: 200, body: csvOf(MORTALITY) },
    ]);
    await askRows();
    await askCoverage();
    expect(logged).not.toHaveBeenCalled();
    // The same status with another text is one.
    await askRows();
    expect(logged).toHaveBeenCalled();
  });

  const [first = '', second = ''] = MORTALITY;

  it('has one warning for repeated rows, all of which are kept', async () => {
    const warned = vi.spyOn(logger, 'warning');
    const other = first.replace(',421.1587,', ',400,');
    host = installHost([{ status: 200, body: csvOf([first, second, other, first]) }]);
    const { value } = await askRows();
    expect(value?.map(({ year, value }) => [year, value])).toEqual([
      [2020, { kind: 'number', value: 421.1587 }],
      [2021, { kind: 'number', value: 420.85372 }],
      [2020, { kind: 'number', value: 400 }],
      [2020, { kind: 'number', value: 421.1587 }],
    ]);
    expect(warned).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['year', first, second],
    ['place', first, first.replace(',SH_STA_MORT,404,', ',SH_STA_MORT,484,')],
    ['series', first, first.replace(',SH_STA_MORT,', ',SH_STA_MMR,')],
    ['category', first, first.replace(',404,F,', ',404,_T,')],
  ])('has no warning for rows that differ by their %s', async (_name, one, another) => {
    expect(another).not.toBe(one);
    const warned = vi.spyOn(logger, 'warning');
    host = installHost([{ status: 200, body: csvOf([one, another]) }]);
    expect((await askRows()).value).toHaveLength(2);
    expect(warned).not.toHaveBeenCalled();
  });

  it('has no warning for a whole excerpt of the source', async () => {
    const warned = vi.spyOn(logger, 'warning');
    host = installHost([{ status: 200, body: readFixture('kenya.csv') }]);
    expect((await askRows()).value?.length).toBeGreaterThan(100);
    expect(warned).not.toHaveBeenCalled();
  });
});
