/**
 * @fileoverview The four requests this server makes to UNdata.
 *
 * Module contract:
 * - Caches nothing and shares nothing: each call is one request (with its retries).
 * - "Nothing there" is a value, an empty list or an empty coverage, never an error.
 * - Failures are those of `Upstream.get`. A partly read body is a failure, never a short list.
 *
 * @module services/sdg/sdmx-client
 */

import { logger, withExtra } from '@cyanheads/mcp-ts-core/utils';
import type { CallBudget } from '@/services/call-budget.js';
import type { ReplyVerdict, Upstream, UpstreamReply } from '@/services/upstream.js';
import {
  parseCoverage,
  parseObservations,
  parseStructure,
  parseStructureVersion,
  type SdmxStructure,
} from './sdmx-parse.js';
import { type Coverage, DIMENSION_IDS, type DimensionId, type Observation } from './types.js';

/**
 * Which rows are meant. A position left out, or an empty list, means everything. Codes must come
 * from the catalogue or from a coverage: the service answers some unknown codes with a server error.
 */
export interface SdmxKey {
  readonly areas?: readonly string[];
  readonly dims?: ReadonlyMap<DimensionId, readonly string[]>;
  readonly series?: readonly string[];
}

/** What the catalogue and the figures are built on. A test hands them an object of this shape. */
export interface SdmxClient {
  /** What the source holds for the key, in every position the key leaves open. */
  getCoverage(key: SdmxKey, call: CallBudget): Promise<Coverage>;
  /** Every row of the key, over all years. */
  getObservations(key: SdmxKey, call: CallBudget): Promise<readonly Observation[]>;
  getStructure(version: string, call: CallBudget): Promise<SdmxStructure>;
  getStructureVersion(call: CallBudget): Promise<string>;
}

/** What the client needs. The caller owns `upstream` and disposes it. */
export interface SdmxClientDeps {
  /** Without a trailing slash. */
  readonly baseUrl: string;
  readonly upstream: Upstream;
}

const NO_COVERAGE: Coverage = {
  areas: new Set(),
  codes: new Map(),
  observations: 0,
  series: new Set(),
};

/** The 15 dot-separated positions, `G` and `A` left open: `..SH_STA_MORT.404...........`. */
export function formatKey({ areas, dims, series }: SdmxKey): string {
  const breakdowns = DIMENSION_IDS.map((id) => dims?.get(id));
  return [[], [], series, areas, ...breakdowns]
    .map((codes = []) => codes.map(encodeURIComponent).join('+'))
    .join('.');
}

export function createSdmxClient({ baseUrl, upstream }: SdmxClientDeps): SdmxClient {
  return {
    getCoverage: (key, call) =>
      upstream.get(
        {
          endpoint: 'availableconstraint',
          expectedStatuses: [500],
          judge: judgeCoverage,
          parse: parseCoverage,
          url: `${baseUrl}/availableconstraint/DF_SDG_GLH/${formatKey(key)}`,
        },
        call,
      ),
    async getObservations(key, call) {
      const rows = await upstream.get(
        {
          endpoint: 'data',
          expectedStatuses: [404],
          judge: (reply) => judgeObservations(reply, key),
          parse: parseObservations,
          url: `${baseUrl}/data/DF_SDG_GLH/${formatKey(key)}?format=csv`,
        },
        call,
      );
      const repeats = countRepeats(rows);
      if (repeats > 0) {
        logger.warning(
          'UNdata sent more than one row for the same series, place, categories and year. All are kept.',
          withExtra(call.context, { repeats, rows: rows.length }),
        );
      }
      return rows;
    },
    getStructure: (version, call) =>
      upstream.get(
        {
          endpoint: 'datastructure',
          parse: parseStructure,
          url: `${baseUrl}/datastructure/IAEG-SDGs/SDG/${encodeURIComponent(version)}?references=children`,
        },
        call,
      ),
    getStructureVersion: (call) =>
      upstream.get(
        {
          endpoint: 'dataflow',
          parse: parseStructureVersion,
          url: `${baseUrl}/dataflow/all/all/latest`,
        },
        call,
      ),
  };
}

/** The service reports both "nothing there" and a bad code as a server error, told apart by the text. */
function judgeCoverage({ body, status }: UpstreamReply): ReplyVerdict<Coverage> | undefined {
  if (status !== 500) return;
  if (body.startsWith('Could not find requested structures')) {
    return { kind: 'answer', value: NO_COVERAGE };
  }
  return body.startsWith('Conversion failed') ? { kind: 'bad_request' } : undefined;
}

function judgeObservations(
  { body, status }: UpstreamReply,
  { areas = [] }: SdmxKey,
): ReplyVerdict<readonly Observation[]> | undefined {
  if (status === 404 && body.startsWith('NoRecordsFound')) return { kind: 'answer', value: [] };
  const isMalformed =
    status === 422 && /^(?:Not enough key values|Unknown query parameter)/.test(body);
  // This text only says that the service's own query failed. The key is to blame when one of its areas is no number.
  const hasBadArea =
    status === 500 &&
    body.startsWith('Error executing generated SQL') &&
    areas.some((area) => !/^\d+$/.test(area));
  return isMalformed || hasBadArea ? { kind: 'bad_request' } : undefined;
}

/** Rows that share series, place, categories and year with an earlier one. */
function countRepeats(rows: readonly Observation[]): number {
  const seenByDims = new Map<Observation['dims'], Set<string>>();
  let repeats = 0;
  for (const { area, dims, series, year } of rows) {
    const seen = seenByDims.get(dims) ?? new Set<string>();
    seenByDims.set(dims, seen);
    const cell = `${series} ${area} ${year}`;
    if (seen.has(cell)) repeats += 1;
    seen.add(cell);
  }
  return repeats;
}
