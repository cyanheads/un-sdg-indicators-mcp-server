/**
 * @fileoverview What an `sdg_describe_indicator` page reads: the definition reports from one host, the
 * coverage and the figures of its series from the other.
 *
 * Module contract:
 * - The two hosts are read side by side on one call's time, and either can fail without the other.
 *   What could not be read is listed, never left out silently.
 * - It rejects with an `upstream_*` error only when nothing at all could be read, and with the reason
 *   of `call.signal` when the caller cancels.
 *
 * @module mcp-server/tools/describe-indicator-reads
 */

import type { CallBudget } from '@/services/call-budget.js';
import { type Definition, getMetadataClient } from '@/services/metadata/metadata-client.js';
import {
  type DecidedRead,
  type DeferredSeries,
  getObservationService,
  type PairsRead,
  type RowsByKey,
} from '@/services/sdg/observations.js';
import type { Area, SeriesInfo } from '@/services/sdg/types.js';
import { upstreamReasonOf } from '@/services/upstream-error.js';

/** Everything read for one page. */
export interface PageReads {
  /** Every series of the page is in exactly one `appliesTo`. */
  readonly definitions: readonly Definition[];
  /** By code, for the published series that could be read. */
  readonly figures: ReadonlyMap<string, DecidedRead>;
  /** By code, then place. Empty when no places were asked for. */
  readonly places: ReadonlyMap<string, RowsByKey>;
  /** Published series whose figures did not arrive, over all places and for the places asked for. */
  readonly unread: {
    readonly figures: readonly DeferredSeries[];
    readonly places: readonly DeferredSeries[];
  };
}

/** What is left of the call's time to answer with whatever has arrived. */
const ANSWER_RESERVE_MS = 5_000;

export async function readPage(
  series: readonly SeriesInfo[],
  areas: readonly Area[],
  call: CallBudget,
): Promise<PageReads> {
  const codes = series.filter(({ state }) => state === 'published').map(({ code }) => code);
  const reading = call.withReserve(ANSWER_RESERVE_MS);
  // The places come first in the queue: one request often answers for all of them.
  const [definitions, places, ...outcomes] = await Promise.all([
    getMetadataClient().getDefinitions(series, reading),
    // It keeps a reserve of its own.
    readPlaces(codes, areas, call),
    ...codes.map((code) => readFigures(code, reading)),
  ]);

  const failures = outcomes.filter((outcome) => outcome.kind === 'failed');
  const [failure] = failures;
  const isNothingRead =
    failures.length === outcomes.length &&
    places.read.size === 0 &&
    definitions.every(({ status }) => status === 'unavailable');
  if (failure && isNothingRead) throw failure.error;
  return {
    definitions,
    figures: new Map(
      outcomes.flatMap((outcome) =>
        outcome.kind === 'read' ? [[outcome.series, outcome.figures] as const] : [],
      ),
    ),
    places: places.read,
    unread: { figures: failures, places: places.deferred },
  };
}

type FiguresOutcome =
  | { readonly kind: 'read'; readonly figures: DecidedRead; readonly series: string }
  | (DeferredSeries & { readonly kind: 'failed'; readonly error: unknown });

async function readFigures(series: string, call: CallBudget): Promise<FiguresOutcome> {
  try {
    const figures = await getObservationService().readDecided(series, undefined, call);
    return { figures, kind: 'read', series };
  } catch (error) {
    const reason = upstreamReasonOf(error);
    if (!reason) throw error;
    return { error, kind: 'failed', reason, series };
  }
}

async function readPlaces(
  series: readonly string[],
  areas: readonly Area[],
  call: CallBudget,
): Promise<PairsRead> {
  if (series.length === 0 || areas.length === 0) return { deferred: [], read: new Map() };
  try {
    const request = { areas: areas.map(({ m49 }) => m49), series };
    return await getObservationService().readPairs(request, call);
  } catch (error) {
    const reason = upstreamReasonOf(error);
    if (!reason) throw error;
    return { deferred: series.map((code) => ({ reason, series: code })), read: new Map() };
  }
}
