/**
 * @fileoverview What an `sdg_rank_countries` call puts in order, on which figure, and what becomes of
 * the places that get no rank. Pure.
 *
 * Module contract:
 * - `pickSeries` and `planPlaces` settle the inputs before any figure is read.
 * - `rankPlaces` reads one decided reading of a published series, whose `where` fitted. It gives a
 *   ranking, or the reason why there can be none.
 * - A ranking holds every place asked for once: a country in `ranked` or `unranked`, any other place
 *   in `reference` or `unranked`. World and the group, when not named in `areas`, are only ever in
 *   `reference`.
 * - Nothing here is cut to a page.
 *
 * @module mcp-server/tools/rank-countries-selection
 */

import { listAreas, membersOf } from '@/services/sdg/areas.js';
import { lookUpSeries } from '@/services/sdg/catalog.js';
import { categoryLabel, hasValue, sourceNoteOf, timesPowerOfTen } from '@/services/sdg/figures.js';
import { categoryOf, groupLines, reachOf } from '@/services/sdg/headline.js';
import type { DecidedRead, RowsByKey } from '@/services/sdg/observations.js';
import type { Where } from '@/services/sdg/shapes.js';
import {
  type Area,
  type BreakdownName,
  type Catalog,
  type CategoriesInUse,
  type CategoryKey,
  type Coverage,
  DIMENSION_IDS,
  DIMENSION_NAMES,
  type DimensionId,
  type Labels,
  NATIONAL_CURRENCY,
  type Observation,
  type SeriesInfo,
  TOTAL,
} from '@/services/sdg/types.js';
import type { AreaSelection } from './area-inputs.js';

/** Which end of the scale has rank 1. */
export const RANK_ORDERS = ['highest', 'lowest'] as const;
type RankOrder = (typeof RANK_ORDERS)[number];

/** Why a place has no rank, in the order they are tested and listed. */
export const UNRANKED_REASONS = ['outside_window', 'only_other_categories', 'no_data'] as const;

/** How far before the newest figure a country's latest one may lie when the caller names no year. */
const DEFAULT_WINDOW_YEARS = 5;

/** The word `where` takes for the overall figure in every dimension, whose own labels all differ. */
const TOTAL_WORD = 'Total';

/** What the `series` input comes to. */
export type SeriesPick =
  | { readonly kind: 'one'; readonly indicator: string | null; readonly info: SeriesInfo }
  /** An indicator with several published series. */
  | { readonly kind: 'several'; readonly indicator: string; readonly series: readonly SeriesInfo[] }
  | { readonly kind: 'unknown' };

/** An indicator number stands for its one published series, or for an unpublished one when it has no other. */
export function pickSeries(catalog: Catalog, input: string): SeriesPick {
  const found = lookUpSeries(catalog, input);
  if (found.kind === 'unknown') return found;
  if (found.kind === 'series') {
    return { indicator: found.series.indicators[0] ?? null, info: found.series, kind: 'one' };
  }
  const { indicator, series } = found;
  const published = series.filter(({ state }) => state === 'published');
  if (published.length > 1) return { indicator, kind: 'several', series: published };
  const info = published[0] ?? series[0];
  return info ? { indicator, info, kind: 'one' } : { kind: 'unknown' };
}

/** The places of a call by what is done with them. */
export interface RankPlaces {
  /** World, the group ranked, then `others`, each once. */
  readonly compared: readonly Area[];
  /** To be put in order. Empty when `areas` names only regions and the like. */
  readonly countries: readonly Area[];
  /** Named in `areas`, but no country. */
  readonly others: readonly Area[];
}

const everyCountry = listAreas().filter(({ kind }) => kind === 'country');

/** Without a selection, every country of the world. */
export function planPlaces(
  world: Area,
  selection: Pick<AreaSelection, 'areas' | 'group'> = { areas: everyCountry, group: world },
): RankPlaces {
  const { areas, group } = selection;
  const others = areas.filter(({ kind }) => kind !== 'country');
  return {
    compared: [...new Set([world, ...(group ? [group] : []), ...others])],
    countries: areas.filter(({ kind }) => kind === 'country'),
    others,
  };
}

/** One year, or a first year. Neither when none was asked for and there was nothing to derive one from. */
export interface YearWindow {
  readonly since_year?: number;
  readonly year?: number;
}

/** What is asked of the figures. */
export interface RankRequest {
  readonly labels: Labels;
  readonly order: RankOrder;
  readonly where?: Where | undefined;
  /** As the caller sent it. */
  readonly window: YearWindow;
}

/** The figure a place stands on. */
export interface PlaceFigure {
  readonly area: Area;
  readonly observation: Observation;
}

/** A country with its rank. Equal figures share one, and the ranks after them are skipped. */
export interface RankedFigure extends PlaceFigure {
  readonly rank: number;
}

/** A place without a figure to rank or compare. */
export interface UnrankedPlace {
  readonly area: Area;
  /** Newest year with a value. For `outside_window`. */
  readonly lastYear?: number;
  readonly reason: (typeof UNRANKED_REASONS)[number];
  /** The source's own words on a year it lists without a figure. */
  readonly sourceNote?: string;
}

/** The answer to a call that could be ranked, even when no country has a figure. */
export interface Ranking {
  /** The one year that has a figure for the most countries, within the window. Absent without a figure. */
  readonly fullestYear?: { readonly countries: number; readonly year: number };
  /** By rank, then by name. */
  readonly ranked: readonly RankedFigure[];
  readonly reference: readonly PlaceFigure[];
  /** By reason, then by name. */
  readonly unranked: readonly UnrankedPlace[];
  /** The one applied. */
  readonly window: YearWindow;
}

/** A category to send in `where`. */
export interface CategoryOption {
  /** The label, which `where` takes. */
  readonly category: string;
  /** Countries asked for that have a figure in it. Absent when their figures were not read. */
  readonly countries?: number;
  readonly dimension: BreakdownName;
}

/** What the caller can send to get a ranking. */
export type CategoryChoice =
  | {
      /** Some dimension has categories only. */
      readonly cause: 'no_total';
      /** The combination with the most countries. */
      readonly best: { readonly countries: number; readonly where: Where };
      readonly options: readonly CategoryOption[];
    }
  | {
      /** The combination settled on has figures for no place, or only for places not asked for. */
      readonly cause: 'no_combination' | 'only_elsewhere';
      readonly options: readonly CategoryOption[];
    };

/** What can be said of the order of the places. */
export type RankOutcome =
  | { readonly kind: 'category_needed'; readonly choice: CategoryChoice }
  /** In national currencies, or else in units that differ. */
  | { readonly kind: 'not_comparable'; readonly isNational: boolean }
  | { readonly kind: 'ranking'; readonly ranking: Ranking };

export function rankPlaces(
  places: RankPlaces,
  read: DecidedRead,
  request: RankRequest,
): RankOutcome {
  const { coverage, decision, rows } = read;
  const published = [...rows.values()].flat().filter(hasValue);
  const unitCodes = new Set(published.map(({ unitCode }) => unitCode));
  const isNational = unitCodes.has(NATIONAL_CURRENCY);
  if (isNational || unitCodes.size > 1) return { isNational, kind: 'not_comparable' };

  const { countries, others } = places;
  const asked = countries.length > 0 ? countries : others;
  const hasNoTotal = decision.noTotalFor.length > 0;
  // No category helps a place that the source does not list for the series at all.
  if (asked.some(({ m49 }) => coverage.areas.has(m49))) {
    // A region named in `areas` is not ranked, but its countries are what the caller can rank next.
    const rankable =
      countries.length > 0 ? countries : others.flatMap(({ m49 }) => membersOf(m49) ?? []);
    const counted = hasNoTotal ? countedChoice(rankable, read, request) : undefined;
    if (counted) return { choice: counted, kind: 'category_needed' };
    if (hasNoTotal || !asked.some(({ m49 }) => rows.has(m49))) {
      return { choice: openChoice(read, request), kind: 'category_needed' };
    }
  }
  // Without a settled category no row stands for its place.
  const settled: RowsByKey = hasNoTotal ? new Map() : rows;
  return { kind: 'ranking', ranking: toRanking(places, settled, coverage, request) };
}

function toRanking(
  { compared, countries, others }: RankPlaces,
  rows: RowsByKey,
  coverage: Coverage,
  { order, window: asked }: RankRequest,
): Ranking {
  const rowsOf = (areas: readonly Area[]): Observation[] =>
    areas.flatMap(({ m49 }) => rows.get(m49) ?? []);
  const candidates = rowsOf(countries);
  const window = windowOf(asked, candidates.some(hasValue) ? candidates : rowsOf(compared));
  /** The latest figure up to that year, or a later one where there is no other. */
  const figuresOf = (areas: readonly Area[], upTo: number): PlaceFigure[] =>
    areas.flatMap((area) => {
      const own = rows.get(area.m49) ?? [];
      const upToYear = own.filter(({ year }) => year <= upTo);
      const observation = latestIn(window, upToYear) ?? latestIn(window, own);
      return observation ? [{ area, observation }] : [];
    });

  const ranked = inOrder(figuresOf(countries, Infinity), order);
  // Regional figures can be a year ahead of every country's.
  const newestRanked = Math.max(...ranked.map(({ observation }) => observation.year));
  const reference = figuresOf(compared, newestRanked);
  const withFigure = new Set([...ranked, ...reference].map(({ area }) => area));
  const fullestYear = fullestYearOf(candidates.filter((row) => isValueIn(window, row)));
  return {
    ranked,
    reference,
    unranked: [...countries, ...others]
      .filter((area) => !withFigure.has(area))
      .map((area) => explainAbsence(area, rows.get(area.m49), coverage, window))
      .sort(
        (a, b) =>
          UNRANKED_REASONS.indexOf(a.reason) - UNRANKED_REASONS.indexOf(b.reason) ||
          byName(a.area.name, b.area.name),
      ),
    window,
    ...(fullestYear && { fullestYear }),
  };
}

/** The window asked for, or else the years up to the newest value of these rows. */
function windowOf(asked: YearWindow, rows: readonly Observation[]): YearWindow {
  if (asked.year !== undefined || asked.since_year !== undefined) return asked;
  const reach = reachOf(rows);
  return reach ? { since_year: reach.last_year - DEFAULT_WINDOW_YEARS } : {};
}

function isInWindow({ since_year = -Infinity, year }: YearWindow, row: Observation): boolean {
  return year === undefined ? row.year >= since_year : row.year === year;
}

const isValueIn = (window: YearWindow, row: Observation): boolean =>
  hasValue(row) && isInWindow(window, row);

function latestIn(window: YearWindow, rows: readonly Observation[]): Observation | undefined {
  return rows
    .filter((row) => isValueIn(window, row))
    .toSorted((a, b) => a.year - b.year)
    .at(-1);
}

const byName = new Intl.Collator('en').compare;

function inOrder(figures: readonly PlaceFigure[], order: RankOrder): RankedFigure[] {
  const direction = order === 'highest' ? -1 : 1;
  const sorted = figures
    .map((figure) => ({ figure, size: sizeOf(figure.observation) }))
    .sort(
      (a, b) => direction * (a.size - b.size) || byName(a.figure.area.name, b.figure.area.name),
    );
  let rank = 0;
  return sorted.map(({ figure, size }, index) => {
    if (size !== sorted[index - 1]?.size) rank = index + 1;
    return { ...figure, rank };
  });
}

/** In the base unit. A bound counts as the number it names. */
function sizeOf({ series, unitMult, value }: Observation): number {
  if (value.kind === 'placeholder')
    throw new Error(`A row of ${series} without a value has no rank.`);
  return timesPowerOfTen(value.kind === 'bound' ? value.bound : value.value, unitMult);
}

/** The newest of the years that share the highest number of countries. */
function fullestYearOf(rows: readonly Observation[]): Ranking['fullestYear'] {
  let fullest: Ranking['fullestYear'];
  for (const [year, group] of Map.groupBy(rows, (row) => row.year)) {
    const countries = countAreas(group);
    const lead = countries - (fullest?.countries ?? 0);
    if (lead > 0 || (lead === 0 && year > (fullest?.year ?? 0))) fullest = { countries, year };
  }
  return fullest;
}

const countAreas = (rows: readonly Observation[]): number =>
  new Set(rows.map(({ area }) => area)).size;

function explainAbsence(
  area: Area,
  rows: readonly Observation[] | undefined,
  coverage: Coverage,
  window: YearWindow,
): UnrankedPlace {
  if (!rows) {
    const isListed = coverage.areas.has(area.m49);
    return { area, reason: isListed ? 'only_other_categories' : 'no_data' };
  }
  const lastYear = reachOf(rows)?.last_year;
  if (lastYear === undefined) return { area, reason: 'no_data', ...sourceNoteOf(rows) };
  const inWindow = rows.filter((row) => isInWindow(window, row));
  return { area, lastYear, reason: 'outside_window', ...sourceNoteOf(inWindow) };
}

const byLabel = new Intl.Collator('en', { numeric: true }).compare;

/**
 * Every category that these countries have in a dimension without a total, with the number of them it
 * would rank, each within the window it would get by itself. Undefined when they have none.
 */
function countedChoice(
  countries: readonly Area[],
  { decision, rows }: DecidedRead,
  { labels, window: asked }: RankRequest,
): CategoryChoice | undefined {
  const published = countries.flatMap(({ m49 }) => rows.get(m49) ?? []).filter(hasValue);
  const countIn = (group: readonly Observation[]): number => {
    const window = windowOf(asked, group);
    return countAreas(group.filter((row) => isInWindow(window, row)));
  };
  const options = decision.noTotalFor.flatMap((dimension) =>
    Array.from(
      Map.groupBy(published, (row) => categoryOf(row, dimension)),
      ([category, group]) => ({
        ...toOption(dimension, category, labels),
        countries: countIn(group),
      }),
    ).sort((a, b) => b.countries - a.countries || byLabel(a.category, b.category)),
  );

  const [best] = groupLines(published)
    .map(({ categories, rows: line }) => ({ categories, countries: countIn(line) }))
    .sort((a, b) => b.countries - a.countries);
  if (!best) return;
  const where: Where = {};
  for (const dimension of decision.noTotalFor) {
    const category = best.categories.get(dimension) ?? TOTAL;
    where[DIMENSION_NAMES[dimension]] = toOption(dimension, category, labels).category;
  }
  return { best: { countries: best.countries, where }, cause: 'no_total', options };
}

/**
 * The categories of every dimension that has more than one, from the codes in use. The total is among
 * them only where the caller sent something else, since a dimension left out of `where` is at its total
 * already. A code of `CUST_BREAKDOWN` names no place by itself, so it is left out.
 */
function openChoice(
  { choices, coverage, decision, rows }: DecidedRead,
  { labels, where }: RankRequest,
): CategoryChoice {
  const isElsewhere = rows.size > 0 && decision.noTotalFor.length === 0;
  // The categories beside a `where` that fits other places say nothing of the ones asked for.
  const inUse: CategoriesInUse = isElsewhere
    ? new Map(Array.from(coverage.codes, ([dimension, codes]) => [dimension, new Set(codes)]))
    : choices;
  const options = DIMENSION_IDS.flatMap((dimension) => {
    const categories = [...(inUse.get(dimension) ?? [])];
    if (categories.length < 2) return [];
    const isPinned = where?.[DIMENSION_NAMES[dimension]]?.trim();
    return categories
      .filter((category) =>
        category === TOTAL
          ? isPinned
          : dimension !== 'CUST_BREAKDOWN' || !labels.get(dimension)?.has(category),
      )
      .map((category) => toOption(dimension, category, labels))
      .sort((a, b) => byLabel(a.category, b.category));
  });
  return { cause: isElsewhere ? 'only_elsewhere' : 'no_combination', options };
}

const toOption = (
  dimension: DimensionId,
  category: CategoryKey,
  labels: Labels,
): CategoryOption => ({
  category: category === TOTAL ? TOTAL_WORD : categoryLabel(dimension, category, labels),
  dimension: DIMENSION_NAMES[dimension],
});
