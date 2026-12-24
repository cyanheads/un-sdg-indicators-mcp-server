/**
 * @fileoverview The tools over the fake hosts: the services are initialised the way `src/index.ts` does
 * it, and a call goes through the whole contract of its tool. A test file calls `useFakeTime` once.
 * @module tests/helpers/tool-services
 */

import { setImmediate as nextTurn } from 'node:timers/promises';
import type { AnyToolDefinition, z } from '@cyanheads/mcp-ts-core';
import { runToolContract } from '@cyanheads/mcp-ts-core/testing';
import { afterAll, afterEach, beforeAll, beforeEach, vi } from 'vitest';
import { getServerConfig } from '@/config/server-config.js';
import { initMetadataClient } from '@/services/metadata/metadata-client.js';
import { initCatalogService } from '@/services/sdg/catalog.js';
import { initObservationService } from '@/services/sdg/observations.js';
import { createSdmxClient } from '@/services/sdg/sdmx-client.js';
import { parseObservations } from '@/services/sdg/sdmx-parse.js';
import { DIMENSION_IDS, type DimensionId } from '@/services/sdg/types.js';
import { createUpstream } from '@/services/upstream.js';
import { endOf, type FakeSources, readLines, resultOf, startServices } from './fake-sources.js';
import { readFixture } from './fixtures.js';

/** For a whole file: fake timers, retries without a random share, and the CSV library loaded, which no fake timer can hurry. */
export function useFakeTime(): void {
  beforeAll(async () => {
    await parseObservations(readFixture('mexico.csv'));
    vi.useFakeTimers({ now: new Date('2026-12-23T12:00:00Z') });
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
  });
  afterAll(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });
}

/** The hosts behind the tools of the test that runs. */
export interface ToolHosts {
  readonly sources: FakeSources;
}

/**
 * One start for every test of the enclosing `describe`, which must leave the sources as they are.
 * Loading the catalogue takes half a second.
 */
export function shareTools(rows: readonly string[]): ToolHosts {
  let tools: StartedTools | undefined;
  beforeAll(() => {
    tools = startTools(rows);
  });
  afterAll(() => tools?.stop());
  return hostsOf(() => tools);
}

/** A new start for each test of the enclosing `describe`, which may then change the sources. */
export function renewTools(rows: readonly string[]): ToolHosts {
  let tools: StartedTools | undefined;
  beforeEach(() => {
    tools = startTools(rows);
  });
  afterEach(() => tools?.stop());
  return hostsOf(() => tools);
}

const hostsOf = (read: () => StartedTools | undefined): ToolHosts => ({
  get sources() {
    const tools = read();
    if (!tools) throw new Error('The tools have not been started.');
    return tools.sources;
  },
});

interface StartedTools {
  readonly sources: FakeSources;
  stop(): void;
}

/** The catalogue has the series of `fixtures/tools`. */
function startTools(rows: readonly string[]): StartedTools {
  const hosts = startServices(rows);
  hosts.sources.structure = withCodeLists(hosts.sources.structure);
  hosts.sources.coverage = exchange(
    hosts.sources.coverage,
    / *<common:KeyValue id="SERIES">[\s\S]*?<\/common:KeyValue>\r?\n/,
    readFixture('tools/coverage-series.xml'),
  );

  const { metadataBaseUrl, sdmxBaseUrl } = getServerConfig();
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
  const sdmx = createSdmxClient({ baseUrl: sdmxBaseUrl, upstream: undata });
  const metadata = initMetadataClient({ baseUrl: metadataBaseUrl, upstream: metadataApi });
  const catalog = initCatalogService({ metadata, sdmx });
  initObservationService({ catalog, sdmx });
  return {
    sources: hosts.sources,
    stop: () => {
      undata.dispose();
      metadataApi.dispose();
      hosts.stop();
    },
  };
}

/** Each code list that `fixtures/tools` has more of takes the place of the shorter one. */
function withCodeLists(structure: string): string {
  const lists = readFixture('tools/code-lists.xml').matchAll(
    / *<structure:Codelist id="(\w+)"[\s\S]*?<\/structure:Codelist>\r?\n/g,
  );
  let extended = structure;
  for (const [list, id] of lists) {
    extended = exchange(
      extended,
      new RegExp(` *<structure:Codelist id="${id}"[\\s\\S]*?</structure:Codelist>\\r?\\n`),
      list,
    );
  }
  return extended;
}

function exchange(document: string, element: RegExp, replacement: string): string {
  if (!element.test(document)) throw new Error(`Nothing in the document matches ${element}.`);
  return document.replace(element, () => replacement);
}

/** An answer, read on both surfaces. */
export interface Answer<Output> {
  /** What `structuredContent` holds, the notice and `applied_limit` included. */
  readonly data: Output;
  /** The notice, or the empty string. */
  readonly notice: string;
  /** Every text block of `content`. */
  readonly text: string;
}

/** A refusal, as the caller gets it. */
export interface Refusal {
  readonly code: number;
  readonly message: string;
  readonly reason: string | undefined;
  readonly recovery: string | undefined;
  readonly retryAfter: number | undefined;
  readonly retryable: boolean | undefined;
  readonly text: string;
}

type Input<Tool extends AnyToolDefinition> = Parameters<typeof runToolContract<Tool>>[1];
type OutputOf<Tool extends AnyToolDefinition> = z.infer<Tool['output']> & {
  readonly applied_limit?: number;
  readonly notice?: string;
};

export interface CallOptions {
  /** The call uses the SQL engine, which works in real time. After `ms` it is waited for, however long it takes. */
  readonly engine?: boolean;
  /** How far the clock moves. None is enough when every request is answered at once. */
  readonly ms?: number;
  readonly signal?: AbortSignal;
}

const run = <Tool extends AnyToolDefinition>(
  tool: Tool,
  input: Input<Tool>,
  { engine = false, ms = 0, signal }: CallOptions,
) =>
  (engine ? finishOf : resultOf)(
    runToolContract(tool, input, signal ? { context: { signal } } : {}),
    ms,
  );

/** The value of a promise that waits for the SQL engine. The clock stands still meanwhile. */
async function finishOf<T>(promise: Promise<T>, ms: number): Promise<T> {
  const outcome = await endOf(promise, ms);
  while (outcome.afterMs === undefined) {
    await nextTurn();
    await vi.advanceTimersByTimeAsync(0);
  }
  if (outcome.error !== undefined) throw outcome.error;
  return outcome.value as T;
}

const textOf = ({ content }: Awaited<ReturnType<typeof runToolContract>>): string =>
  content.map((block) => (block.type === 'text' ? block.text : '')).join('\n');

/** Fails with the refusal when the tool refuses. */
export async function answerOf<Tool extends AnyToolDefinition>(
  tool: Tool,
  input: Input<Tool>,
  options: CallOptions = {},
): Promise<Answer<OutputOf<Tool>>> {
  const result = await run(tool, input, options);
  if (result.isError) throw new Error(textOf(result));
  const data = result.structuredContent as OutputOf<Tool>;
  return { data, notice: data.notice ?? '', text: textOf(result) };
}

/** Fails when the tool answers. */
export async function refusalOf<Tool extends AnyToolDefinition>(
  tool: Tool,
  input: Input<Tool>,
  options: CallOptions = {},
): Promise<Refusal> {
  const result = await run(tool, input, options);
  if (!result.isError) throw new Error(`The tool answered: ${textOf(result)}`);
  const { code, data, message } = (result.structuredContent as { error: ErrorEnvelope }).error;
  return {
    code,
    message,
    reason: data?.reason,
    recovery: data?.recovery?.hint,
    retryable: data?.retryable,
    retryAfter: data?.retryAfter,
    text: textOf(result),
  };
}

interface ErrorEnvelope {
  readonly code: number;
  readonly data?: {
    readonly reason?: string;
    readonly recovery?: { readonly hint?: string };
    readonly retryable?: boolean;
    readonly retryAfter?: number;
  };
  readonly message: string;
}

/* Rows */

/** The rows of a saved table for these series. */
export const linesOf = (file: string, ...series: readonly string[]): readonly string[] =>
  readLines(file).filter((line) => series.includes(line.split(',', 4)[3] ?? ''));

/** One figure at every total, unless `dims` says otherwise. */
export interface LineSpec {
  readonly area: string;
  readonly comment?: string;
  readonly dims?: Partial<Record<DimensionId, string>>;
  readonly lower?: number;
  /** The label of the `CUST_BREAKDOWN` code. */
  readonly place?: string;
  readonly series: string;
  readonly source?: string;
  readonly unit?: string;
  readonly upper?: number;
  /** As the source writes it: a number, `NaN`, or blank beside a comment. */
  readonly value?: number | string;
  readonly year?: number;
}

/** A line in the columns of the published table, for a case that no saved row shows. */
export function writeFigure({
  area,
  comment = '',
  dims = {},
  lower,
  place = '',
  series,
  source = '',
  unit = 'PT',
  upper,
  value = 1,
  year = 2020,
}: LineSpec): string {
  const categories = DIMENSION_IDS.map((id) => dims[id] ?? '_T').join();
  return `IAEG-SDGs:DF_SDG_GLH(1.26),A,G,${series},${area},${categories},${year},${value},A,0,${unit},,C,${year},${quote(comment)},,${upper ?? ''},${lower ?? ''},${quote(source)},,,,${quote(place)},2026-03-24T00:00:00`;
}

const quote = (text: string): string =>
  /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
