/**
 * @fileoverview The two ways of reading figures, by place and by decided category, with the request
 * splitting and the row cache behind them.
 *
 * Module contract:
 * - Owns the row cache and the coverage cache. Both are emptied when the catalogue brings a new
 *   structure version, the coverages with every new copy of the catalogue.
 * - Rows come back whole: every year, every category, placeholders included. Year windows and the
 *   headline rule are the caller's.
 * - Nothing there: the series or place has an empty list or no entry, as each method says. Failed: the
 *   method rejects with an `upstream_*` error. Partly read: only `readPairs` can say so.
 * - Every method rejects with the reason of `call.signal` when the caller cancels, and never counts
 *   that as a deferral.
 * - Series and areas must be codes from the catalogue. An unpublished series is answered with nothing,
 *   without a request.
 *
 * @module services/sdg/observations
 */

import type { CallBudget, Clock } from '@/services/call-budget.js';
import { type LoadedEntries, SharedLoad } from '@/services/shared-load.js';
import { type UpstreamReason, upstreamReasonOf } from '@/services/upstream-error.js';
import { CATALOG_TTL_MS, type CatalogService } from './catalog.js';
import {
  categoriesInUse,
  decideCategories,
  resolvePins,
  selectRows,
  type UnmatchedCategory,
} from './headline.js';
import { formatKey, type SdmxClient, type SdmxKey } from './sdmx-client.js';
import type { Where } from './shapes.js';
import {
  type Catalog,
  type CategoriesInUse,
  type Coverage,
  type Decision,
  DIMENSION_IDS,
  type DimensionId,
  type Labels,
  type Observation,
  type Pins,
  TOTAL,
} from './types.js';

/** What the figures are built from. */
export interface ObservationDeps {
  readonly catalog: CatalogService;
  readonly clock?: Clock;
  readonly sdmx: SdmxClient;
}

/** Rows by series or by area, as the method says. Within a list: the source's order. */
export type RowsByKey = ReadonlyMap<string, readonly Observation[]>;

/** A series that `readPairs` could not finish. What was read of it is kept, so asking again continues. */
export interface DeferredSeries {
  /** The failure behind it. `upstream_timeout` also stands for "not finished in this call's time". */
  readonly reason: UpstreamReason;
  readonly series: string;
}

/** The outcome of a read by series and place. Every series asked for is in one of the two. */
export interface PairsRead {
  /** In the order asked. */
  readonly deferred: readonly DeferredSeries[];
  /**
   * Series read in full, in the order asked, each with its rows by area. Every area asked for has an
   * entry, an empty list where the source publishes nothing.
   */
  readonly read: ReadonlyMap<string, RowsByKey>;
}

/** One series in the category the headline rule settles for all places at once. */
export interface DecidedRead {
  /**
   * Categories to choose from: those in use beside `where`, or those of the whole series when `where`
   * matches nothing. `CUST_BREAKDOWN` holds codes here, or labels when `where` names a place. Either
   * way they only tell "one" from "several".
   */
  readonly choices: CategoriesInUse;
  /** The whole series, `where` set aside. Its `areas` tell "other categories only" from "no data". */
  readonly coverage: Coverage;
  /** Empty when `where` matches nothing. */
  readonly decision: Decision;
  /**
   * Rows of the decision by area, every category of an undecided dimension included. An area without
   * such rows has no entry. Empty when nothing is published for the combination.
   */
  readonly rows: RowsByKey;
  /** Entries of `where` that name no category of this series. When there are any, `rows` is empty. */
  readonly unmatched: readonly UnmatchedCategory[];
}

/** Used by the data tools and by `sdg_describe_indicator`. */
export interface ObservationService {
  /**
   * For `sdg_rank_countries` and the `overall` block of `sdg_describe_indicator`. One request for
   * coverage (a second when `where` pins a category), then one for the figures of every place. A
   * `where` that names a place reads the whole series instead of the second coverage.
   */
  readDecided(series: string, where: Where | undefined, call: CallBudget): Promise<DecidedRead>;
  /**
   * Named series for named places. Returns by itself 5 s before the call's time is up, so that the
   * caller can still answer. Rejects only when no series could be read in full, with the failure of
   * the first. It reads everything it is asked for: how many series and pairs one call may ask for is
   * the caller's rule.
   */
  readPairs(
    request: { readonly areas: readonly string[]; readonly series: readonly string[] },
    call: CallBudget,
  ): Promise<PairsRead>;
  /** Everything one place has, by series. A series without an entry has nothing there. One request. */
  readPlace(area: string, call: CallBudget): Promise<RowsByKey>;
}

/** Bound on all rows kept, about 65 MB of them. */
const MAX_KEPT_ROWS = 300_000;

const ROWS_TTL_MS = 6 * 3_600_000;

/** Every published series once, and room for coverages beside a pinned category. */
const MAX_KEPT_COVERAGES = 2_000;

/** One of the two largest series for 50 places is about half of what an attempt has time for. */
const MAX_PAIRS_PER_REQUEST = 50;

/** What `readPairs` leaves of the call's time. */
const ANSWER_RESERVE_MS = 5_000;

const NO_ROWS: RowsByKey = new Map();

/** An unpublished series, and the rest of the answer when `where` matches nothing. */
const NOTHING: DecidedRead = {
  choices: new Map(),
  coverage: { areas: new Set(), codes: new Map(), observations: 0, series: new Set() },
  decision: { noTotalFor: [], used: new Map() },
  rows: NO_ROWS,
  unmatched: [],
};

/** Cache key of everything one place has, by series. One entry, so that a series missing from it means "no data". */
const placeKey = (area: string): string => `place ${area}`;

/** Cache key of one series in one place, by series like a whole place. */
const pairKey = (series: string, area: string): string => `pair ${series} ${area}`;

/** One request by place. */
interface PlaceRead {
  /** Cache keys it fills, each of them also when there are no rows. */
  readonly entries: readonly string[];
  readonly id: string;
  readonly load: (own: CallBudget) => Promise<LoadedEntries<RowsByKey>>;
}

/** Why the rows under one cache key could not be read. */
interface Failure {
  readonly error: unknown;
  readonly reason: UpstreamReason;
}

export function createObservationService(deps: ObservationDeps): ObservationService {
  const { catalog: catalogs, clock = Date.now, sdmx } = deps;
  const slices = new SharedLoad<RowsByKey>({
    clock,
    maxWeight: MAX_KEPT_ROWS,
    ttlMs: ROWS_TTL_MS,
    weigh,
  });
  const coverages = new SharedLoad<Coverage>({
    clock,
    maxWeight: MAX_KEPT_COVERAGES,
    ttlMs: CATALOG_TTL_MS,
    weigh: () => 1,
  });
  /** Reads by place under way, by the cache keys they will fill. */
  const running = new Map<string, PlaceRead>();
  let lastCatalog: Catalog | undefined;

  /** The catalogue, once what was read under an older one is dropped. */
  const currentCatalog = async (call: CallBudget): Promise<Catalog> => {
    call.signal.throwIfAborted();
    const catalog = await catalogs.get(call);
    if (catalog !== lastCatalog) {
      coverages.clear();
      if (catalog.version !== lastCatalog?.version) {
        slices.clear();
        running.clear();
      }
      lastCatalog = catalog;
    }
    return catalog;
  };

  const placeRead = (area: string): PlaceRead => {
    const id = placeKey(area);
    return {
      entries: [id],
      id,
      load: async (own) => {
        const rows = await sdmx.getObservations({ areas: [area] }, own);
        return new Map([[id, Map.groupBy(rows, (row) => row.series)]]);
      },
    };
  };

  const pairsRead = ({ areas, series }: PairGroup): PlaceRead => {
    const key: SdmxKey = { areas, series };
    const pairs = series.flatMap((code) =>
      areas.map((area) => ({ code, entry: pairKey(code, area) })),
    );
    return {
      entries: pairs.map(({ entry }) => entry),
      id: `pairs ${formatKey(key)}`,
      load: async (own) => {
        const rows = Map.groupBy(await sdmx.getObservations(key, own), (row) =>
          pairKey(row.series, row.area),
        );
        return new Map(
          pairs.map(({ code, entry }) => {
            const found = rows.get(entry);
            return [entry, found ? new Map([[code, found]]) : NO_ROWS];
          }),
        );
      },
    };
  };

  /** Starts a read by place, or joins it. It is in `running` by the time this returns its promise. */
  const run = (read: PlaceRead, call: CallBudget): Promise<LoadedEntries<RowsByKey>> =>
    slices.load(read.id, call, async (own) => {
      for (const entry of read.entries) running.set(entry, read);
      try {
        return await read.load(own);
      } finally {
        for (const entry of read.entries) {
          if (running.get(entry) === read) running.delete(entry);
        }
      }
    });

  const readCoverage = (key: SdmxKey, call: CallBudget): Promise<Coverage> =>
    coverages.get(formatKey(key), call, (own) => sdmx.getCoverage(key, own));

  /** Every place, by area. Kept apart from the reads by place, being only part of what a place has. */
  const readEveryPlace = (key: SdmxKey, call: CallBudget): Promise<RowsByKey> =>
    slices.get(`every place ${formatKey(key)}`, call, async (own) =>
      Map.groupBy(await sdmx.getObservations(key, own), (row) => row.area),
    );

  /**
   * For a `where` that names a city, site or partner country, which only the label on a row
   * identifies. The rule has to see the rows of that place alone, so it runs on the rows themselves.
   * The largest series with such places, `ER_MTN_GRNCOV`, has 87,000 rows and took 24 s to read.
   */
  const readNamedPlace = async (
    series: string,
    where: Where | undefined,
    coverage: Coverage,
    labels: Labels,
    call: CallBudget,
  ): Promise<DecidedRead> => {
    const all = [...(await readEveryPlace({ series: [series] }, call)).values()].flat();
    const { pins, unmatched } = resolvePins(where, categoriesInUse(all), labels);
    const pinned =
      unmatched.length > 0 ? [] : selectRows(all, { open: new Set(DIMENSION_IDS), pins }).rows;
    const { rows, ...decision } = selectRows(pinned, { pins });
    return {
      choices: categoriesInUse(pinned.length > 0 ? pinned : all),
      coverage,
      decision,
      rows: Map.groupBy(rows, (row) => row.area),
      unmatched,
    };
  };

  return {
    async readDecided(series, where, call) {
      const catalog = await currentCatalog(call);
      if (!isPublished(catalog, series)) return NOTHING;

      const coverage = await readCoverage({ series: [series] }, call);
      const inUse = inUseOf(coverage);
      // Of the place codes only the total has one meaning, so it is all that `where` can match here.
      const placeCodes = coverage.codes.get('CUST_BREAKDOWN') ?? [];
      const placeTotal = placeCodes.filter((code) => code === TOTAL);
      const hasPlaces = placeCodes.length > placeTotal.length;
      const { pins, unmatched } = resolvePins(
        where,
        new Map(inUse).set('CUST_BREAKDOWN', new Set(placeTotal)),
        catalog.labels,
      );
      if (unmatched.length > 0) {
        const others = hasPlaces ? unmatched.filter(({ name }) => name !== 'place') : unmatched;
        return others.length > 0
          ? { ...NOTHING, choices: inUse, coverage, unmatched: others }
          : readNamedPlace(series, where, coverage, catalog.labels, call);
      }

      const beside =
        pins.size === 0
          ? coverage
          : await readCoverage({ dims: codesOf(pins), series: [series] }, call);
      if (beside.observations === 0) return { ...NOTHING, choices: inUse, coverage };
      const choices = inUseOf(beside);
      const decision = decideCategories(choices, { pins });
      const dims = codesOf(pins);
      for (const [dimension, category] of decision.used) dims.set(dimension, [category]);
      const rows = await readEveryPlace({ dims, series: [series] }, call);
      return { choices, coverage, decision, rows, unmatched };
    },

    async readPairs({ areas, series }, call) {
      const own = call.withReserve(ANSWER_RESERVE_MS);
      const catalog = await currentCatalog(own);
      const places = [...new Set(areas)];
      const codes = [...new Set(series)];

      // No wait from here to the first `run`: another caller would plan the same requests meanwhile.
      const found = new Map<string, RowsByKey>();
      const failed = new Map<string, Failure>();
      const reads = new Set<PlaceRead>();
      const missing = new Map<string, string[]>();
      for (const code of codes) {
        if (!isPublished(catalog, code)) continue;
        const absent: string[] = [];
        for (const area of places) {
          const [pair, place] = [pairKey(code, area), placeKey(area)];
          const kept = slices.peek(place) ?? slices.peek(pair);
          const read = running.get(pair) ?? running.get(place);
          if (kept) found.set(pair, kept);
          else if (read) reads.add(read);
          else absent.push(area);
        }
        missing.set(code, absent);
      }
      for (const group of packPairs(missing)) reads.add(pairsRead(group));

      await Promise.all(
        Array.from(reads, async (read) => {
          try {
            for (const [entry, slice] of await run(read, own)) found.set(entry, slice);
          } catch (error) {
            const reason = upstreamReasonOf(error);
            if (!reason) throw error;
            for (const entry of read.entries) failed.set(entry, { error, reason });
          }
        }),
      );
      call.signal.throwIfAborted();

      const read = new Map<string, RowsByKey>();
      const deferred: DeferredSeries[] = [];
      let firstError: unknown;
      for (const code of codes) {
        const rows = new Map<string, readonly Observation[]>();
        let failure: Failure | undefined;
        for (const area of places) {
          const [pair, place] = [pairKey(code, area), placeKey(area)];
          const slice = isPublished(catalog, code)
            ? (found.get(pair) ?? found.get(place))
            : NO_ROWS;
          if (slice) rows.set(area, slice.get(code) ?? []);
          else failure ??= entryOf(failed, pair, place);
        }
        if (failure) {
          deferred.push({ reason: failure.reason, series: code });
          firstError ??= failure.error;
        } else {
          read.set(code, rows);
        }
      }
      if (deferred.length > 0 && read.size === 0) throw firstError;
      return { deferred, read };
    },

    async readPlace(area, call) {
      await currentCatalog(call);
      const id = placeKey(area);
      return slices.peek(id) ?? entryOf(await run(placeRead(area), call), id);
    },
  };
}

/** Series and areas in every combination. */
interface PairGroup {
  readonly areas: readonly string[];
  readonly series: string[];
}

/**
 * Areas missing per series, as groups for one request each. A request covers every combination, so
 * only series that miss the same areas share one, and nothing kept or under way is asked for again.
 * Groups follow the caller's order, so that the first series are complete first.
 */
function packPairs(missing: ReadonlyMap<string, readonly string[]>): readonly PairGroup[] {
  const groups: PairGroup[] = [];
  for (const [code, areas] of missing) {
    for (let start = 0; start < areas.length; start += MAX_PAIRS_PER_REQUEST) {
      const part = areas.slice(start, start + MAX_PAIRS_PER_REQUEST);
      const open = groups.find(
        (group) =>
          (group.series.length + 1) * part.length <= MAX_PAIRS_PER_REQUEST &&
          group.areas.join() === part.join(),
      );
      if (open) open.series.push(code);
      else groups.push({ areas: part, series: [code] });
    }
  }
  return groups;
}

/** Rows in a slice. An empty one still takes room. */
function weigh(slice: RowsByKey): number {
  let rows = 0;
  for (const list of slice.values()) rows += list.length;
  return Math.max(1, rows);
}

/** The first of the keys that is there. A read answers for every key it names, so finding none is a fault here, never "no data". */
function entryOf<V>(entries: ReadonlyMap<string, V>, ...keys: readonly string[]): V {
  for (const key of keys) {
    const entry = entries.get(key);
    if (entry !== undefined) return entry;
  }
  throw new Error(`Nothing was read under ${keys.join(' or ')}.`);
}

const isPublished = (catalog: Catalog, series: string): boolean =>
  catalog.series.get(series.toUpperCase())?.state === 'published';

const inUseOf = (coverage: Coverage): CategoriesInUse =>
  new Map(Array.from(coverage.codes, ([dimension, codes]) => [dimension, new Set(codes)]));

const codesOf = (pins: Pins): Map<DimensionId, readonly string[]> =>
  new Map(Array.from(pins, ([dimension, codes]) => [dimension, [...codes]]));

let _service: ObservationService | undefined;

/** Called once in `setup()`. */
export function initObservationService(deps: ObservationDeps): ObservationService {
  _service = createObservationService(deps);
  return _service;
}

export function getObservationService(): ObservationService {
  if (!_service) throw new Error('Observations used before initObservationService().');
  return _service;
}
