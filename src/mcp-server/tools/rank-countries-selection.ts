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
 * - An entry of `named` is the very one in `ranked` or `unranked`.
 * - Nothing here is cut to a page.
 *
 * @module mcp-server/tools/rank-countries-selection
 */

import { listAreas, membersOf } from '@/services/sdg/areas.js';
import { lookUpSeries } from '@/services/sdg/catalog.js';
import { byLabel } from '@/services/sdg/english.js';
import {
  categoryLabel,
  hasSize,
  hasValue,
  notesOf,
  sourceNoteOf,
  timesPowerOfTen,
} from '@/services/sdg/figures.js';
import {
  areCodes,
  type ChangeReading,
  categoryOf,
  changeSince,
  coveredCategories,
  groupLines,
  type Line,
  reachOf,
  TOTAL_WORD,
} from '@/services/sdg/headline.js';
import type { DecidedRead, RowsByKey } from '@/services/sdg/observations.js';
import type { Where } from '@/services/sdg/shapes.js';
import {
  type Area,
  type BreakdownName,
  type Catalog,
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

/** What a change is measured by. */
export const CHANGE_MEASURES = ['absolute', 'percent'] as const;

/** An order by change since a year. Without one, the order is by level. */
export interface ChangeOrder {
  readonly baselineYear: number;
  readonly measure: (typeof CHANGE_MEASURES)[number];
}

/** Why a place has no rank, in the order they are tested and listed. */
export const UNRANKED_REASONS = [
  'range_only',
  'no_baseline',
  'bound',
  'unit_differs',
  'baseline_not_positive',
  'outside_window',
  'only_other_categories',
  'no_data',
] as const;
type UnrankedReason = (typeof UNRANKED_REASONS)[number];

/** How far before the newest figure a country's latest one may lie when the caller names no year. */
const DEFAULT_WINDOW_YEARS = 5;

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
  /** The countries of `areas` beside a group, in the order asked. Empty without a group. */
  readonly named: readonly Area[];
  /** Named in `areas`, but no country. */
  readonly others: readonly Area[];
  /** Those of `named` that are no members of the group. */
  readonly outsiders: readonly Area[];
}

const isCountry = ({ kind }: Area): boolean => kind === 'country';

const everyCountry = listAreas().filter(isCountry);

const countryCodes: ReadonlySet<string> = new Set(everyCountry.map(({ m49 }) => m49));

/** Without a selection, every country of the world. */
export function planPlaces(
  world: Area,
  selection: Pick<AreaSelection, 'areas' | 'group' | 'named'> = {
    areas: everyCountry,
    group: world,
    named: [],
  },
): RankPlaces {
  const { areas, group } = selection;
  const others = areas.filter((area) => !isCountry(area));
  const named = group ? selection.named.filter(isCountry) : [];
  const members = new Set(group && membersOf(group.m49));
  return {
    compared: [...new Set([world, ...(group ? [group] : []), ...others])],
    countries: areas.filter(isCountry),
    named,
    others,
    outsiders: named.filter((area) => !members.has(area)),
  };
}

/** One year, or a first year. Neither when none was asked for and there was nothing to derive one from. */
export interface YearWindow {
  readonly since_year?: number;
  readonly year?: number;
}

/** What is asked of the figures. */
export interface RankRequest {
  readonly change?: ChangeOrder | undefined;
  readonly labels: Labels;
  readonly order: RankOrder;
  /** Of the series. It can explain its numbers as codes. */
  readonly title: string | null;
  readonly where?: Where | undefined;
  /** As the caller sent it. */
  readonly window: YearWindow;
}

/** The figure a place stands on. */
export interface PlaceFigure {
  readonly area: Area;
  readonly observation: Observation;
  /** In an order by change, when there is a figure to start from. */
  readonly since?: ChangeReading;
}

/** A country with its rank. Equal figures share one, and the ranks after them are skipped. */
export interface RankedFigure extends PlaceFigure {
  readonly rank: number;
}

/** A place without a rank, or without a figure to compare. */
export interface UnrankedPlace {
  readonly area: Area;
  /** Its figure in the window, when it has one. */
  readonly figure?: PlaceFigure;
  /** The year of `figure`, or for `outside_window` the newest year with a value. */
  readonly lastYear?: number;
  readonly reason: UnrankedReason;
  /** The source's own words on a year it lists without a figure. */
  readonly sourceNote?: string;
  /** The range. For `range_only`. */
  readonly valueText?: string;
}

/** The answer to a call that could be ranked, even when no country has a figure. */
export interface Ranking {
  readonly change?: ChangeOrder;
  /**
   * The one year in the window that would give the most ranked countries a rank, were it the only one:
   * by change, one after their baseline. Absent when none is ranked.
   */
  readonly fullestYear?: { readonly countries: number; readonly year: number };
  /** Whether an earlier baseline year would give a country with the reason `no_baseline` its first figure. */
  readonly hasEarlierFigures: boolean;
  /** The countries that the caller named beside a group, in the order asked. */
  readonly named: readonly (RankedFigure | UnrankedPlace)[];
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
  /** Countries asked for that it would rank. Absent when their figures were not read. */
  readonly countries?: number;
  readonly dimension: BreakdownName;
}

/** What the caller can send to get a ranking. */
export type CategoryChoice =
  | {
      /** Some dimension has categories only. */
      readonly cause: 'no_total';
      /** The combination that would rank the most countries. */
      readonly best: {
        readonly countries: number;
        /** In an order by level, countries that it would leave out because their latest figure is a range. */
        readonly rangeOnly: number;
        readonly where: Where;
      };
      /** Whether some category would rank a country by its change since an earlier year than the one asked for. */
      readonly hasEarlierChanges: boolean;
      /** Whether these countries have a figure in the years asked for, of whatever kind. */
      readonly hasFigures: boolean;
      /** In every category the latest figure of each country is a range, whatever the years. */
      readonly hasOnlyRanges: boolean;
      readonly options: readonly CategoryOption[];
    }
  | {
      /** The combination settled on has figures for no place, or only for places not asked for. */
      readonly cause: 'no_combination' | 'only_elsewhere';
      readonly options: readonly CategoryOption[];
    };

/** `codes` only in an order by change: the codes themselves have one. */
export type IncomparableCause = 'national_currency' | 'units' | 'codes';

/** What can be said of the order of the places. */
export type RankOutcome =
  | { readonly kind: 'category_needed'; readonly choice: CategoryChoice }
  | { readonly kind: 'not_comparable'; readonly cause: IncomparableCause }
  | { readonly kind: 'ranking'; readonly ranking: Ranking };

export function rankPlaces(
  places: RankPlaces,
  read: DecidedRead,
  request: RankRequest,
): RankOutcome {
  const { coverage, decision, rows } = read;
  const published = [...rows.values()].flat().filter(hasValue);
  const cause = whyIncomparable(published, request);
  if (cause) return { cause, kind: 'not_comparable' };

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

/** Settled on every place that was read, so that the answer does not depend on the ones asked for. */
function whyIncomparable(
  published: readonly Observation[],
  { change, title }: RankRequest,
): IncomparableCause | undefined {
  const unitCodes = new Set(published.map(({ unitCode }) => unitCode));
  if (unitCodes.has(NATIONAL_CURRENCY)) return 'national_currency';
  if (unitCodes.size > 1) return 'units';
  // Under the same title, a region can hold a count of countries or an average.
  const isCode = (row: Observation): boolean =>
    row.value.kind === 'number' &&
    countryCodes.has(row.area) &&
    areCodes(title, notesOf(row), [row.value.value]);
  return change && published.some(isCode) ? 'codes' : undefined;
}

function toRanking(
  { compared, countries, named, others }: RankPlaces,
  rows: RowsByKey,
  coverage: Coverage,
  request: RankRequest,
): Ranking {
  const { change, order, window: asked } = request;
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
      return observation ? [{ area, ...withStart(observation, own, request) }] : [];
    });

  const sized: SizedFigure[] = [];
  const unranked: UnrankedPlace[] = [];
  for (const figure of figuresOf(countries, Infinity)) {
    const place = placeOf(figure, change);
    if (typeof place === 'number') sized.push({ figure, size: place });
    else unranked.push(withhold(figure, place));
  }
  const ranked = inOrder(sized, order);
  // Regional figures can be a year ahead of every country's.
  const newestRanked = Math.max(...ranked.map(({ observation }) => observation.year));
  const reference = figuresOf(compared, newestRanked);
  const withFigure = new Set([...ranked, ...unranked, ...reference].map(({ area }) => area));
  unranked.push(
    ...[...countries, ...others]
      .filter((area) => !withFigure.has(area))
      .map((area) => explainAbsence(area, rows.get(area.m49), coverage, window)),
  );
  unranked.sort(
    (a, b) =>
      UNRANKED_REASONS.indexOf(a.reason) - UNRANKED_REASONS.indexOf(b.reason) ||
      byLabel(a.area.name, b.area.name),
  );
  const entries = new Map([...ranked, ...unranked].map((entry) => [entry.area, entry]));
  const fullestYear = fullestYearOf(
    ranked.flatMap(({ area, since }) =>
      rowsOf([area]).filter(
        (row) =>
          isInWindow(window, row) &&
          (since ? row.value.kind === 'number' && row.year > since.baseline.year : hasSize(row)),
      ),
    ),
  );
  return {
    hasEarlierFigures: unranked.some(
      ({ area, figure, reason }) =>
        reason === 'no_baseline' &&
        rowsOf([area]).some((row) => hasValue(row) && row.year < (figure?.observation.year ?? 0)),
    ),
    named: named.flatMap((area) => entries.get(area) ?? []),
    ranked,
    reference,
    unranked,
    window,
    ...(change && { change }),
    ...(fullestYear && { fullestYear }),
  };
}

/**
 * The window asked for, or else the years up to the newest value that can be ranked. Counted from a
 * range, it could leave out every country that has a number. Ranges count when there is nothing else.
 */
function windowOf(asked: YearWindow, rows: readonly Observation[]): YearWindow {
  if (asked.year !== undefined || asked.since_year !== undefined) return asked;
  const reach = reachOf(rankableRows(rows)) ?? reachOf(rows);
  return reach ? { since_year: reach.last_year - DEFAULT_WINDOW_YEARS } : {};
}

/**
 * Those of these rows that can give a country its rank. A range has no one place in an order, and no
 * older number of the same country and category stands in for it. So where there is a range, only the
 * latest row of each country and category is left, and not that one when it is the range.
 */
function rankableRows(rows: readonly Observation[]): readonly Observation[] {
  if (!rows.some(({ value }) => value.kind === 'range')) return rows;
  return linesByArea(rows.filter(hasValue)).flatMap((line) => line.rows.slice(-1).filter(hasSize));
}

/** `groupLines` for rows of several places. */
function linesByArea(rows: readonly Observation[]): readonly Line[] {
  return [...Map.groupBy(rows, ({ area }) => area).values()].flatMap(groupLines);
}

function isInWindow({ since_year = -Infinity, year }: YearWindow, row: Observation): boolean {
  return year === undefined ? row.year >= since_year : row.year === year;
}

/** The newest of these rows that has a value and lies in the window. */
function latestIn(window: YearWindow, rows: readonly Observation[]): Observation | undefined {
  return rows
    .filter((row) => hasValue(row) && isInWindow(window, row))
    .toSorted((a, b) => a.year - b.year)
    .at(-1);
}

/** A figure and what the order goes by. */
interface SizedFigure {
  readonly figure: PlaceFigure;
  readonly size: number;
}

function inOrder(figures: readonly SizedFigure[], order: RankOrder): RankedFigure[] {
  const direction = order === 'highest' ? -1 : 1;
  const sorted = figures.toSorted(
    (a, b) => direction * (a.size - b.size) || byLabel(a.figure.area.name, b.figure.area.name),
  );
  let rank = 0;
  return sorted.map(({ figure, size }, index) => {
    if (size !== sorted[index - 1]?.size) rank = index + 1;
    return { ...figure, rank };
  });
}

/** A figure of these rows of one place and category, with the change up to it where the order needs one. */
function withStart(
  observation: Observation,
  rows: readonly Observation[],
  { change, labels, title }: RankRequest,
): Omit<PlaceFigure, 'area'> {
  if (!change) return { observation };
  const byYear = rows.toSorted((a, b) => a.year - b.year);
  const since = changeSince(change.baselineYear, observation, byYear, labels, title);
  return { observation, ...(since && { since }) };
}

/**
 * What the order goes by, or the reason why the figure has no place in it. An amount is in the base
 * unit, and a bound counts as the number it names. A percentage is taken as it is shown, so that two
 * countries that show the same one tie.
 */
function placeOf(
  { observation, since }: Omit<PlaceFigure, 'area'>,
  order: ChangeOrder | undefined,
): number | UnrankedReason {
  const { series, unitMult, value } = observation;
  if (value.kind === 'placeholder') {
    throw new Error(`A row of ${series} without a value has no place in an order.`);
  }
  if (value.kind === 'range') return 'range_only';
  if (!order) return timesPowerOfTen(value.kind === 'bound' ? value.bound : value.value, unitMult);
  if (!since) return 'no_baseline';
  const { baseline, change } = since;
  if (value.kind === 'bound' || baseline.value.kind !== 'number') return 'bound';
  if (!change) return 'unit_differs';
  if (order.measure === 'absolute') return timesPowerOfTen(change.absolute, unitMult);
  // Relative to a negative figure, a percentage has no size that compares with others.
  return change.percent === null || baseline.value.value < 0
    ? 'baseline_not_positive'
    : change.percent;
}

/** For a country that has a figure in the window and no rank. */
function withhold(figure: PlaceFigure, reason: UnrankedReason): UnrankedPlace {
  const { area, observation } = figure;
  const { value, year } = observation;
  return {
    area,
    figure,
    lastYear: year,
    reason,
    ...(value.kind === 'range' && { valueText: value.text }),
  };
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

/** For a place that has no figure in the window. */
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

/**
 * Every category that these countries have in a dimension without a total, with the number of them it
 * would rank, each within the window it would get by itself. Undefined when they have none.
 */
function countedChoice(
  countries: readonly Area[],
  { decision, rows }: DecidedRead,
  request: RankRequest,
): CategoryChoice | undefined {
  const { change, labels, window: asked } = request;
  const published = countries.flatMap(({ m49 }) => rows.get(m49) ?? []).filter(hasValue);
  const countIn = (group: readonly Observation[], order = change) => {
    const window = windowOf(asked, group);
    const inWindow = group.filter((row) => isInWindow(window, row));
    const countries = countAreas(
      order ? withChange(group, window, { ...request, change: order }) : rankableRows(inWindow),
    );
    return { countries, rangeOnly: countAreas(inWindow) - countries };
  };
  const options = decision.noTotalFor.flatMap((dimension) =>
    Array.from(
      Map.groupBy(published, (row) => categoryOf(row, dimension)),
      ([category, group]) => ({
        ...toOption(dimension, category, labels),
        countries: countIn(group).countries,
      }),
    ).sort((a, b) => b.countries - a.countries || byLabel(a.category, b.category)),
  );

  const lines = groupLines(published);
  const [best] = lines
    .map(({ categories, rows: line }) => ({ categories, ...countIn(line) }))
    .sort((a, b) => b.countries - a.countries);
  if (!best) return;
  const hasChangesFrom = (baselineYear: number): boolean =>
    change !== undefined &&
    lines.some(({ rows: line }) => countIn(line, { ...change, baselineYear }).countries > 0);
  const earlierYears = new Set(
    published.flatMap(({ year }) => (change && year < change.baselineYear ? year : [])),
  );
  const where: Where = {};
  for (const dimension of decision.noTotalFor) {
    const category = best.categories.get(dimension) ?? TOTAL;
    where[DIMENSION_NAMES[dimension]] = toOption(dimension, category, labels).category;
  }
  return {
    best: { countries: best.countries, rangeOnly: best.rangeOnly, where },
    cause: 'no_total',
    // Only an order by change that ranks nobody asks for it.
    hasEarlierChanges: best.countries === 0 && [...earlierYears].some(hasChangesFrom),
    hasFigures: published.some((row) => isInWindow(asked, row)),
    hasOnlyRanges: rankableRows(published).length === 0,
    options,
  };
}

/** The latest row in the window of each country and category whose change would get a rank. */
function withChange(
  rows: readonly Observation[],
  window: YearWindow,
  request: RankRequest,
): readonly Observation[] {
  return linesByArea(rows).flatMap((line) => {
    const last = latestIn(window, line.rows);
    if (!last) return [];
    const place = placeOf(withStart(last, line.rows, request), request.change);
    return typeof place === 'number' ? [last] : [];
  });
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
  const inUse = isElsewhere ? coveredCategories(coverage) : choices;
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
