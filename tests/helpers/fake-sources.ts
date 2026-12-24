/**
 * @fileoverview UNdata and the metadata API behind `fetch`, answering each request by its URL: the
 * catalogue from `fixtures/catalogue`, figures and coverages from published rows. The clients, the
 * pacing and the parsers between them and a service are the real ones. Use with fake timers.
 * @module tests/helpers/fake-sources
 */

import { createFetchMock } from '@cyanheads/mcp-ts-core/testing';
import { vi } from 'vitest';
import { createMetadataClient } from '@/services/metadata/metadata-client.js';
import { type CatalogService, createCatalogService } from '@/services/sdg/catalog.js';
import { createObservationService, type ObservationService } from '@/services/sdg/observations.js';
import { createSdmxClient } from '@/services/sdg/sdmx-client.js';
import { DIMENSION_IDS } from '@/services/sdg/types.js';
import { createUpstream } from '@/services/upstream.js';
import { type Outcome, type Reply, watch } from './fake-host.js';
import { readFixture } from './fixtures.js';

const SDMX_URL = 'https://data.un.org/WS/rest';
const METADATA_URL = 'https://unstats.un.org/SDGMetadataAPI/api/Metadata/SDMXReport';

/** What a request is for, and what its URL has before and after the key, version or series. */
const ENDPOINTS = [
  ['version', `${SDMX_URL}/dataflow/all/all/latest`, ''],
  ['structure', `${SDMX_URL}/datastructure/IAEG-SDGs/SDG/`, '?references=children'],
  ['coverage', `${SDMX_URL}/availableconstraint/DF_SDG_GLH/`, ''],
  ['data', `${SDMX_URL}/data/DF_SDG_GLH/`, '?format=csv'],
  ['report', `${METADATA_URL}/G.`, '.1'],
] as const;

/** The key that leaves every position open. */
export const EVERYTHING = '..............';

/** Takes the place of the regular answer to a request, or only delays it. */
export type Disturbance = Reply | { readonly delayMs: number; readonly status?: undefined };

/** One request. */
export interface Asked {
  /** Milliseconds since the sources started. */
  readonly atMs: number;
  /** `version`, `structure 1.26`, `coverage {key}`, `data {key}` or `report {series}`. */
  readonly label: string;
  /** Aborted once nobody waits for the answer. */
  readonly signal: AbortSignal;
}

/** The two hosts. A test may change what they hold at any time. */
export interface FakeSources {
  /** Every request, in the order of arrival. */
  readonly asked: readonly Asked[];
  /** The answer to a coverage request that names no code. */
  coverage: string;
  /** Asked before every answer. `undefined` leaves the regular one. */
  disturb: (label: string) => Disturbance | undefined;
  /** Labels of the requests since the last call of this function. */
  news(): readonly string[];
  /** The most requests that were ever open at one time. */
  peak(): number;
  /** Definition reports by series. Any other series gets the empty report that the API answers with. */
  reports: Readonly<Record<string, string>>;
  /** Lines of the published table, without its header. */
  rows: readonly string[];
  structure: string;
  version: string;
}

/** The services over the two hosts. */
export interface TestServices {
  readonly catalog: CatalogService;
  readonly observations: ObservationService;
  readonly sources: FakeSources;
  stop(): void;
}

/** Installed as `fetch` until `stop()`. */
export function startServices(rows: readonly string[] = []): TestServices {
  const startedAt = Date.now();
  const asked: Asked[] = [];
  let looked = 0;
  let open = 0;
  let peak = 0;
  const sources: FakeSources = {
    asked,
    coverage: readFixture('catalogue/coverage.xml'),
    disturb: () => undefined,
    news: () => {
      const labels = asked.slice(looked).map(({ label }) => label);
      looked = asked.length;
      return labels;
    },
    peak: () => peak,
    reports: { ER_UNCLOS_IMPLE26: readFixture('catalogue/report-unclos.xml') },
    rows,
    structure: readStructure(),
    version: '1.26',
  };

  const http = createFetchMock([
    {
      match: () => true,
      respond: async ({ signal, url }) => {
        const label = labelOf(url);
        asked.push({ atMs: Date.now() - startedAt, label, signal });
        open += 1;
        peak = Math.max(peak, open);
        try {
          return await send(replyTo(label, sources), signal);
        } finally {
          open -= 1;
        }
      },
    },
  ]);
  http.install();

  const undata = createUpstream({
    attemptTimeoutMs: 45_000,
    maxBodyBytes: 100_000_000,
    name: 'UNdata',
  });
  const metadataApi = createUpstream({
    attemptTimeoutMs: 20_000,
    maxBodyBytes: 20_000_000,
    name: "UNSD's metadata API",
  });
  const sdmx = createSdmxClient({ baseUrl: SDMX_URL, upstream: undata });
  const metadata = createMetadataClient({ baseUrl: METADATA_URL, upstream: metadataApi });
  const catalog = createCatalogService({ metadata, sdmx });
  return {
    catalog,
    observations: createObservationService({ catalog, sdmx }),
    sources,
    stop: () => {
      undata.dispose();
      metadataApi.dispose();
      http.restore();
    },
  };
}

/** The end of a promise that needs `ms` of time to get there, none by default. */
export async function endOf<T>(promise: Promise<T>, ms = 0): Promise<Outcome<T>> {
  const outcome = watch(promise);
  await vi.advanceTimersByTimeAsync(ms);
  return outcome;
}

/** The value of a promise that needs `ms` of time. Fails with its error, or when it has not ended by then. */
export async function resultOf<T>(promise: Promise<T>, ms = 0): Promise<T> {
  const { afterMs, error, value } = await endOf(promise, ms);
  if (afterMs === undefined) throw new Error(`Nothing had come of it after ${ms} ms.`);
  if (error !== undefined) throw error;
  return value as T;
}

/** The URL itself for a request that neither host serves. */
function labelOf(url: string): string {
  for (const [name, start, end] of ENDPOINTS) {
    if (!url.startsWith(start) || !url.endsWith(end)) continue;
    return `${name} ${url.slice(start.length, url.length - end.length)}`.trim();
  }
  return url;
}

function replyTo(label: string, sources: FakeSources): Reply {
  const disturbance = sources.disturb(label);
  if (disturbance === undefined) return regularReplyTo(label, sources);
  if (disturbance === 'hang' || disturbance instanceof Error) return disturbance;
  if (disturbance.status !== undefined) return disturbance;
  return { ...regularReplyTo(label, sources), delayMs: disturbance.delayMs };
}

function regularReplyTo(label: string, sources: FakeSources): Exclude<Reply, Error | string> {
  const [name, what = ''] = label.split(' ');
  switch (name) {
    case 'version':
      return {
        body: readFixture('dataflow.xml').replace(
          '<Ref id="SDG" version="1.26"',
          `<Ref id="SDG" version="${sources.version}"`,
        ),
        status: 200,
      };
    case 'structure':
      return { body: sources.structure, status: 200 };
    case 'coverage': {
      if (what === EVERYTHING) return { body: sources.coverage, status: 200 };
      const lines = selectLines(sources.rows, what);
      return lines.length > 0
        ? { body: writeCoverage(lines), status: 200 }
        : { body: 'Could not find requested structures', status: 500 };
    }
    case 'data': {
      const lines = selectLines(sources.rows, what);
      return lines.length > 0
        ? { body: writeTable(lines), status: 200 }
        : { body: 'NoRecordsFound', status: 404 };
    }
    case 'report':
      return {
        body: sources.reports[what] ?? readFixture('catalogue/report-unknown.xml'),
        status: 200,
      };
    default:
      throw new Error(`Neither host serves ${label}.`);
  }
}

function send(reply: Reply, signal: AbortSignal): Promise<Response> {
  if (reply instanceof Error) return Promise.reject(reply);
  return new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    if (reply === 'hang') return;
    const { body = '', delayMs, headers = {}, status } = reply;
    const respond = () => resolve(new Response(body, { headers, status }));
    if (delayMs === undefined) respond();
    else setTimeout(respond, delayMs);
  });
}

/** The excerpt of the code lists, with the longer excerpt of the series in it. */
function readStructure(): string {
  const series = readFixture('catalogue/series-codes.xml');
  return readFixture('structure.xml').replace(
    / *<structure:Codelist id="CL_SERIES"[\s\S]*?<\/structure:Codelist>\r?\n/,
    () => series,
  );
}

/* Published rows */

/**
 * A saved table as lines. Its rows end in CRLF, and a line break inside a field is a lone LF. A table
 * saved with LF ends has no line break inside a field.
 */
function readTable(name: string): readonly string[] {
  const table = readFixture(name);
  return table.split(table.includes('\r\n') ? '\r\n' : '\n').filter((line) => line !== '');
}

const [HEADER] = readTable('kenya.csv');

/** Rows of saved tables, as the source wrote them. */
export const readLines = (...names: readonly string[]): readonly string[] =>
  names.flatMap((name) => readTable(name).slice(1));

/** Rows below the header of the source. */
export const writeTable = (lines: readonly string[]): string =>
  `${[HEADER, ...lines].join('\r\n')}\r\n`;

/** A row at every total, for a test about what is asked for rather than what is published. */
export const writeLine = (series: string, area: string, year = 2020): string =>
  `IAEG-SDGs:DF_SDG_GLH(1.26),A,G,${series},${area},${DIMENSION_IDS.map(() => '_T').join()},${year},1,A,0,PT,,C,${year},,,,,,,,,,2026-03-24T00:00:00`;

/** The 15 codes of its key and the year of a row. None of these fields is ever quoted. */
const fieldsOf = (line: string): readonly string[] => line.split(',', 17).slice(1);

const YEAR_FIELD = 15;

/** The rows of a key: an empty position takes everything, and `+` joins codes. */
export function selectLines(lines: readonly string[], key: string): readonly string[] {
  const wanted = key
    .split('.')
    .map((codes) => (codes === '' ? undefined : new Set(codes.split('+').map(decodeURIComponent))));
  if (wanted.length !== 15) throw new Error(`The key ${key} does not have 15 positions.`);
  return lines.filter((line) => {
    const fields = fieldsOf(line);
    return wanted.every((codes, position) => codes?.has(fields[position] ?? '') ?? true);
  });
}

/** The coverage of some rows, in the elements that the source writes. */
function writeCoverage(lines: readonly string[]): string {
  const rows = lines.map(fieldsOf);
  const codesAt = (position: number) => [...new Set(rows.map((row) => row[position] ?? ''))];
  const years = codesAt(YEAR_FIELD).toSorted();
  const positions = ['FREQ', 'REPORTING_TYPE', 'SERIES', 'REF_AREA', ...DIMENSION_IDS].map(
    (id, position) => {
      const values = codesAt(position).map((code) => `<common:Value>${code}</common:Value>`);
      return `<common:KeyValue id="${id}">${values.join('')}</common:KeyValue>`;
    },
  );
  return `<?xml version="1.0" encoding="utf-8"?>
<message:Structure xmlns:message="m" xmlns:structure="s" xmlns:common="c">
<message:Structures><structure:Constraints><structure:ContentConstraint id="CC">
<common:Annotations><common:Annotation id="obs_count"><common:AnnotationTitle>${rows.length}</common:AnnotationTitle></common:Annotation></common:Annotations>
<structure:CubeRegion include="true">
${positions.join('\n')}
<common:KeyValue id="TIME_PERIOD"><common:TimeRange>
<common:StartPeriod isInclusive="true">${years[0]}-01-01T00:00:00</common:StartPeriod>
<common:EndPeriod isInclusive="true">${years.at(-1)}-12-31T23:59:59</common:EndPeriod>
</common:TimeRange></common:KeyValue>
</structure:CubeRegion>
</structure:ContentConstraint></structure:Constraints></message:Structures>
</message:Structure>
`;
}
