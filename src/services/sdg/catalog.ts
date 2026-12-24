/**
 * @fileoverview The catalogue: structure version, code lists, series states and the areas with data;
 * and the lookups that turn a caller's series input into series.
 *
 * Module contract:
 * - Owns the one catalogue. The first call loads it, calls that arrive meanwhile share that load, and
 *   a copy older than 24 hours is refreshed by the call that finds it.
 * - After a failed refresh the previous copy stays in use, seen in `loadedAt`, and no refresh is
 *   tried for 10 minutes. With no previous copy the call rejects with the `upstream_*` error.
 * - A `Catalog` is never changed. A refresh yields a new object, even under the same version.
 *
 * @module services/sdg/catalog
 */

import type { CallBudget, Clock } from '@/services/call-budget.js';
import type { MetadataClient, ReportSeries } from '@/services/metadata/metadata-client.js';
import { SharedLoad } from '@/services/shared-load.js';
import { upstreamReasonOf, upstreamUnavailable } from '@/services/upstream-error.js';
import { withoutEdgeMarks } from './fold.js';
import { findIndicator } from './framework.js';
import type { SdmxClient } from './sdmx-client.js';
import type { ListedSeries } from './sdmx-parse.js';
import type { EmptySeries } from './shapes.js';
import type { Catalog, LabelledColumn, SeriesInfo } from './types.js';

/** What the catalogue is built from. */
export interface CatalogDeps {
  readonly clock?: Clock;
  /** Reads the titles of published series that the code list leaves out. A failure there leaves the title null. */
  readonly metadata: Pick<MetadataClient, 'getReport'>;
  readonly sdmx: SdmxClient;
}

/** Used by every tool except those answered from bundled data, and by the figures. */
export interface CatalogService {
  get(call: CallBudget): Promise<Catalog>;
}

/** How long a copy is used before the next call refreshes it. */
export const CATALOG_TTL_MS = 24 * 3_600_000;

/** Pause between a failed refresh and the next try. */
const REFRESH_PAUSE_MS = 10 * 60_000;

/**
 * What a refresh leaves of the call's time. A load takes 10 to 15 s, and a call that waited for a
 * stuck one to the end would have no time left to use the previous copy.
 */
const REFRESH_RESERVE_MS = 30_000;

/** Longest wait for the titles of unlisted series. They are not worth failing the catalogue for. */
const TITLES_LIMIT_MS = 10_000;

const MAX_TITLE_REPORTS = 3;

const CATALOG_KEY = 'catalogue';

export function createCatalogService(deps: CatalogDeps): CatalogService {
  const clock = deps.clock ?? Date.now;
  const loads = new SharedLoad<Catalog>({
    clock,
    maxWeight: 1,
    ttlMs: CATALOG_TTL_MS,
    weigh: () => 1,
  });
  /** Outlives its entry in `loads`, for the calls that follow a failed refresh. */
  let latest: Catalog | undefined;
  let pausedUntil = 0;

  const load = async (own: CallBudget): Promise<Catalog> => {
    latest = await loadCatalog(deps, clock, own);
    return latest;
  };

  return {
    async get(call) {
      const waiting = latest ? call.withReserve(REFRESH_RESERVE_MS) : call;
      if (latest && (clock() < pausedUntil || waiting.remainingMs() === 0)) return latest;
      try {
        return await loads.get(CATALOG_KEY, waiting, load);
      } catch (error) {
        if (!latest || !upstreamReasonOf(error)) throw error;
        pausedUntil = clock() + REFRESH_PAUSE_MS;
        return latest;
      }
    },
  };
}

async function loadCatalog(
  { metadata, sdmx }: CatalogDeps,
  clock: Clock,
  call: CallBudget,
): Promise<Catalog> {
  const version = await sdmx.getStructureVersion(call);
  const [structure, coverage] = await Promise.all([
    sdmx.getStructure(version, call),
    sdmx.getCoverage({}, call),
  ]);
  // Taken at its word, an empty coverage would mark every series unpublished for a day.
  if (!coverage.years) throw upstreamUnavailable('UNdata lists no figures at all.');

  const published = new Set(Array.from(coverage.series, toKey));
  const series = new Map(
    structure.series.map((listed) => [toKey(listed.code), toSeriesInfo(listed, published)]),
  );
  const unlisted = [...coverage.series].filter((code) => !series.has(toKey(code)));
  const titlesCall = call.withReserve(Math.max(0, call.remainingMs() - TITLES_LIMIT_MS));
  const entries = await readReportEntries(unlisted, metadata, titlesCall);
  for (const code of unlisted) {
    const entry = entries.get(toKey(code));
    series.set(toKey(code), {
      code,
      indicators: entry?.indicator ? [entry.indicator] : [],
      state: 'published',
      title: entry ? splitTitle(entry.title).title : null,
    });
  }

  return {
    areasWithData: coverage.areas,
    descriptions: structure.descriptions,
    labels: structure.labels,
    loadedAt: clock(),
    observations: coverage.observations,
    series,
    version,
    years: coverage.years,
  };
}

/** Series codes match without regard to case. */
const toKey = (code: string): string => code.toUpperCase();

function toSeriesInfo(listed: ListedSeries, published: ReadonlySet<string>): SeriesInfo {
  const { code, retiredNote } = listed;
  const { numbers, title } = splitTitle(listed.title);
  // A few unpublished series are tied to their indicator by the title alone.
  const indicators = listed.indicators.length > 0 ? listed.indicators : numbers;
  if (published.has(toKey(code))) return { code, indicators, state: 'published', title };
  if (retiredNote === undefined) return { code, indicators, state: 'no_data', title };
  return {
    code,
    indicators,
    state: 'retired',
    title,
    ...(retiredNote !== '' && { sourceNote: retiredNote }),
  };
}

/** Parts a title from the indicator numbers it may end with: `[1.5.1, 11.5.1]`. Other brackets belong to the title. */
function splitTitle(published: string): {
  readonly numbers: readonly string[];
  readonly title: string | null;
} {
  // `\s` includes the non-breaking space, which the source also puts next to a plain one.
  const text = published.replace(/\s+/g, ' ').trim();
  const [ending = '', numbers = ''] = / ?\[(\d[\da-z., ]*)\]$/.exec(text) ?? [];
  return {
    numbers: numbers.split(',').flatMap((number) => number.trim() || []),
    title: text.slice(0, text.length - ending.length) || null,
  };
}

/** What the reports say of these series, by upper-cased code. One report often names several of them. */
async function readReportEntries(
  codes: readonly string[],
  metadata: CatalogDeps['metadata'],
  call: CallBudget,
): Promise<ReadonlyMap<string, ReportSeries>> {
  const entries = new Map<string, ReportSeries>();
  let requests = 0;
  for (const code of codes) {
    if (entries.has(toKey(code)) || requests === MAX_TITLE_REPORTS) continue;
    requests += 1;
    try {
      const report = await metadata.getReport(code, call);
      for (const entry of report?.series ?? []) {
        if (entry.code) entries.set(toKey(entry.code), entry);
      }
    } catch (error) {
      // An upstream failure costs only the title, which is then null.
      if (!upstreamReasonOf(error)) throw error;
    }
  }
  return entries;
}

let _service: CatalogService | undefined;

/** Called once in `setup()`. Loads nothing. */
export function initCatalogService(deps: CatalogDeps): CatalogService {
  _service = createCatalogService(deps);
  return _service;
}

export function getCatalogService(): CatalogService {
  if (!_service) throw new Error('Catalogue used before initCatalogService().');
  return _service;
}

/** What a series input means. */
export type SeriesLookup =
  | { readonly kind: 'series'; readonly series: SeriesInfo }
  /** An indicator of the framework, with its series in every state, in the source's order. */
  | {
      readonly kind: 'indicator';
      readonly indicator: string;
      readonly series: readonly SeriesInfo[];
    }
  | { readonly kind: 'unknown' };

/** Takes a series code in any case, or an indicator number as `findIndicator` does. Marks around either do not matter. */
export function lookUpSeries(catalog: Catalog, input: string): SeriesLookup {
  const series = catalog.series.get(toKey(withoutEdgeMarks(input)));
  if (series) return { kind: 'series', series };
  const indicator = findIndicator(input)?.indicator;
  if (indicator === undefined) return { kind: 'unknown' };
  return { kind: 'indicator', indicator, series: seriesOfIndicator(catalog, indicator) };
}

/** Every listed series of an indicator, in every state, in the source's order. */
export function seriesOfIndicator(catalog: Catalog, indicator: string): readonly SeriesInfo[] {
  return [...catalog.series.values()].filter((series) => series.indicators.includes(indicator));
}

/** The result shape for an unpublished series named by the caller. Not for a `published` one. */
export function describeEmptySeries(catalog: Catalog, series: SeriesInfo): EmptySeries {
  const { code, sourceNote, state, title } = series;
  if (state === 'published') throw new Error(`Series ${code} has published figures.`);
  const [indicator = null] = series.indicators;
  const siblings = indicator === null ? [] : seriesOfIndicator(catalog, indicator);
  return {
    code,
    indicator,
    same_indicator: siblings
      .filter((sibling) => sibling.state === 'published')
      .map((sibling) => ({ code: sibling.code, title: sibling.title })),
    state,
    title,
    ...(sourceNote !== undefined && { source_note: sourceNote }),
  };
}

/** The label of a code, or the code itself where the source gives none. */
export function labelOf(catalog: Catalog, column: LabelledColumn, code: string): string {
  return catalog.labels.get(column)?.get(code) ?? code;
}
