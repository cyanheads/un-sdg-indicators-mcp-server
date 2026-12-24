/**
 * @fileoverview Which series an `sdg_get_area_profile` call is about, before any figure is read. Pure.
 *
 * Module contract:
 * - One function per way of asking, all with the same result. The figures of the place play no part.
 * - A series listed under several indicators is given once, under the first of them in the answer. The
 *   others are in that indicator's `alsoListedAs`.
 * - Nothing asked for is dropped: what cannot be shown under an indicator is in a list of its own.
 *
 * @module mcp-server/tools/area-profile-selection
 */

import { INDICATORS } from '@/data/framework.generated.js';
import type { IndicatorRow } from '@/data/types.js';
import { lookUpSeries, seriesOfIndicator } from '@/services/sdg/catalog.js';
import { findIndicator } from '@/services/sdg/framework.js';
import { getSearchIndex, type MatchField } from '@/services/sdg/search-index.js';
import type { Catalog, SeriesInfo } from '@/services/sdg/types.js';

/** A published series, under the indicator it is shown with. */
export interface PlacedSeries {
  readonly indicator: IndicatorRow;
  readonly info: SeriesInfo;
  /** Empty unless the call has a topic. */
  readonly matchedOn: readonly MatchField[];
}

/** How far a topic was met when no indicator matches all of it. */
export interface PartialMatch {
  /** How many of the words each indicator of the answer matches. */
  readonly count: number;
  /** Words that some indicator of the answer matches. */
  readonly matched: readonly string[];
  /** Words that only other indicators match. */
  readonly matchedElsewhere: readonly string[];
  /** Words that no indicator matches. */
  readonly unmatched: readonly string[];
}

/** What a call asks for. */
export interface ProfileSelection {
  /** Absent when some indicator matches the whole topic, and when none matches any of it. */
  readonly partialMatch?: PartialMatch;
  /** In the order of the answer: by indicator, then as the source lists them. */
  readonly series: readonly PlacedSeries[];
  /** Entries that are neither an indicator number nor a series code, as sent. */
  readonly unknown: readonly string[];
  /** Published, but tied to no indicator, because the source's list leaves them out and their report could not be read. */
  readonly unplaced: readonly SeriesInfo[];
  /** Series the caller named that have no figure for any place. */
  readonly unpublished: readonly SeriesInfo[];
}

const isPublished = ({ state }: SeriesInfo): boolean => state === 'published';

/** Every published series of the framework, or of the indicators that pass `isWanted`. In numeric order. */
export function selectByFramework(
  catalog: Catalog,
  isWanted?: (row: IndicatorRow) => boolean,
): ProfileSelection {
  const rows = isWanted ? INDICATORS.filter(isWanted) : INDICATORS;
  return {
    series: place(
      rows.map((indicator) => ({ indicator, matchedOn: [] })),
      catalog,
    ),
    unknown: [],
    unplaced: isWanted
      ? []
      : [...catalog.series.values()].filter(
          (info) => isPublished(info) && info.indicators.length === 0,
        ),
    unpublished: [],
  };
}

/** The indicators that match all of the topic, or else those that match the most of its words, best first. */
export function selectByTopic(catalog: Catalog, topic: string): ProfileSelection {
  const { form, matches, unmatchedWords, words } = getSearchIndex(catalog).search(topic);
  if (form.kind === 'series') {
    const named = selectByName(catalog, [form.value]);
    return { ...named, series: named.series.map((one) => ({ ...one, matchedOn: ['series'] })) };
  }

  const count = Math.max(0, ...matches.map(({ matchedWords }) => matchedWords.length));
  const best = matches.filter(({ matchedWords }) => matchedWords.length === count);
  const hits = best.map(({ indicator, matchedOn }) => ({ indicator: rowOf(indicator), matchedOn }));
  const met = new Set(best.flatMap(({ matchedWords }) => matchedWords));
  return {
    series: place(hits, catalog),
    unknown: [],
    unplaced: [],
    unpublished: [],
    ...(count > 0 &&
      count < words.length && {
        partialMatch: {
          count,
          matched: words.filter((word) => met.has(word)),
          matchedElsewhere: words.filter(
            (word) => !(met.has(word) || unmatchedWords.includes(word)),
          ),
          unmatched: unmatchedWords,
        },
      }),
  };
}

/**
 * The series that indicator numbers and series codes name, in numeric order. A number stands for its
 * published series, or for all it has when none is published.
 */
export function selectByName(catalog: Catalog, entries: readonly string[]): ProfileSelection {
  const unknown = new Set<string>();
  const unplaced = new Set<SeriesInfo>();
  const unpublished = new Set<SeriesInfo>();
  const wanted = new Map<string, Set<SeriesInfo>>();
  const want = (indicator: string, info: SeriesInfo): void => {
    wanted.set(indicator, (wanted.get(indicator) ?? new Set()).add(info));
  };

  const codes: SeriesInfo[] = [];
  for (const entry of entries) {
    const found = lookUpSeries(catalog, entry);
    if (found.kind === 'series') {
      codes.push(found.series);
    } else if (found.kind === 'unknown' || found.series.length === 0) {
      unknown.add(entry);
    } else {
      const published = found.series.filter(isPublished);
      for (const info of published) want(found.indicator, info);
      if (published.length === 0) for (const info of found.series) unpublished.add(info);
    }
  }
  // After the numbers, so that a code stays under the number it was also asked for by.
  for (const info of codes) {
    const [indicator] = info.indicators;
    if (!isPublished(info)) unpublished.add(info);
    else if (indicator === undefined) unplaced.add(info);
    else if (!wanted.values().some((set) => set.has(info))) want(indicator, info);
  }

  const hits = INDICATORS.filter((row) => wanted.has(row.indicator)).map((indicator) => ({
    indicator,
    matchedOn: [],
  }));
  return {
    series: place(hits, catalog, ({ indicator }, info) =>
      Boolean(wanted.get(indicator)?.has(info)),
    ),
    unknown: [...unknown],
    unplaced: [...unplaced],
    unpublished: [...unpublished],
  };
}

/** The published series of each indicator, each under the first indicator that has it. */
function place(
  hits: readonly Pick<PlacedSeries, 'indicator' | 'matchedOn'>[],
  catalog: Catalog,
  isWanted: (row: IndicatorRow, info: SeriesInfo) => boolean = () => true,
): readonly PlacedSeries[] {
  const placed = new Set<SeriesInfo>();
  return hits.flatMap(({ indicator, matchedOn }) =>
    seriesOfIndicator(catalog, indicator.indicator).flatMap((info): PlacedSeries[] => {
      if (!isPublished(info) || placed.has(info) || !isWanted(indicator, info)) return [];
      placed.add(info);
      return [{ indicator, info, matchedOn }];
    }),
  );
}

function rowOf(indicator: string): IndicatorRow {
  const row = findIndicator(indicator);
  if (!row) throw new Error(`Indicator ${indicator} is not in the bundled framework.`);
  return row;
}
