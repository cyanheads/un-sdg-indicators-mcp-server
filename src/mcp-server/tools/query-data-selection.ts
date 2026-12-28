/**
 * @fileoverview What an `sdg_query_data` call reads, and which of the rows that arrive answer it. Pure.
 *
 * Module contract:
 * - `planSeries` settles the `series` input before anything is read.
 * - `answerPairs` gives one answer per series and place: the lines that were asked for, or why there are
 *   none. No pair is left out, so whatever is counted from the answers adds up.
 * - `rowsOf` lists every selected row. Alternative categories are computed only for gaps on the page.
 *
 * @module mcp-server/tools/query-data-selection
 */

import { lookUpSeries } from '@/services/sdg/catalog.js';
import { byLabel } from '@/services/sdg/english.js';
import { breakdownOf, categoryLabel, hasValue, sourceNoteOf } from '@/services/sdg/figures.js';
import {
  categoriesInUse,
  categoryOf,
  groupLines,
  type Line,
  reachOf,
  selectRows,
} from '@/services/sdg/headline.js';
import type { RowsByKey } from '@/services/sdg/observations.js';
import type { Breakdown, Reach, Where } from '@/services/sdg/shapes.js';
import {
  type Area,
  type Catalog,
  type Decision,
  DIMENSION_IDS,
  DIMENSION_NAMES,
  type DimensionId,
  type Labels,
  type Observation,
  type SeriesInfo,
  TOTAL,
} from '@/services/sdg/types.js';
import { type PinResult, resolvePins, type UnmatchedCategory } from '@/services/sdg/where.js';

/** The most published series one indicator number stands for before the caller has to choose. */
export const MAX_SERIES_PER_NUMBER = 8;
/** An expanded list of deferred codes must fit back into the input. */
export const MAX_SERIES_INPUTS = 1_000;
/** The most series one call reads. */
export const MAX_SERIES = 20;
/** The most combinations of series and place one call reads. */
export const MAX_PAIRS = 1_000;

/** A series the call is about. */
export interface AskedSeries {
  /** The number it was asked for by, or else its first one. Null when the source ties it to none. */
  readonly indicator: string | null;
  readonly info: SeriesInfo;
}

/** An indicator number with too many series to read them all. */
export interface SeriesChoice {
  readonly indicator: string;
  readonly series: readonly SeriesInfo[];
}

/** The `series` input, in the order asked, each series once. */
export interface SeriesPlan {
  /** When there are any, nothing is to be read. */
  readonly choices: readonly SeriesChoice[];
  /** Listed by the source, with no figure for any place. */
  readonly empty: readonly SeriesInfo[];
  /** Published, and past `MAX_PAIRS`. */
  readonly overPairs: readonly AskedSeries[];
  /** Published, and past `MAX_SERIES`. */
  readonly overSeries: readonly AskedSeries[];
  readonly read: readonly AskedSeries[];
  /** Inputs that name nothing in the source's list, as sent. */
  readonly unknown: readonly string[];
}

/** Blank entries are skipped. */
export function planSeries(
  inputs: readonly string[],
  catalog: Catalog,
  placeCount: number,
): SeriesPlan {
  const choices = new Map<string, SeriesChoice>();
  const empty = new Set<SeriesInfo>();
  const published = new Map<string, AskedSeries>();
  const unknown = new Set<string>();

  const ask = (info: SeriesInfo, indicator: string | null): void => {
    if (info.state !== 'published') empty.add(info);
    else if (!published.has(info.code)) published.set(info.code, { indicator, info });
  };
  for (const input of inputs) {
    if (input.trim() === '') continue;
    const found = lookUpSeries(catalog, input);
    if (found.kind === 'series') {
      ask(found.series, found.series.indicators[0] ?? null);
    } else if (found.kind === 'unknown' || found.series.length === 0) {
      unknown.add(input);
    } else {
      const { indicator, series } = found;
      const withFigures = series.filter(({ state }) => state === 'published');
      if (withFigures.length > MAX_SERIES_PER_NUMBER) {
        choices.set(indicator, { indicator, series: withFigures });
      } else {
        for (const info of withFigures.length > 0 ? withFigures : series) ask(info, indicator);
      }
    }
  }

  const asked = [...published.values()];
  const inCount = asked.slice(0, MAX_SERIES);
  const readable = Math.floor(MAX_PAIRS / placeCount);
  return {
    choices: [...choices.values()],
    empty: [...empty],
    overPairs: inCount.slice(readable),
    overSeries: asked.slice(MAX_SERIES),
    read: inCount.slice(0, readable),
    unknown: [...unknown],
  };
}

/** The years a call asks for. */
export type YearChoice =
  | {
      readonly kind: 'span';
      /** Undefined for an open end, like `start`. */
      readonly end: number | undefined;
      readonly latestOnly: boolean;
      readonly start: number | undefined;
    }
  /** Each once, in order, at least one. */
  | { readonly kind: 'exact'; readonly years: readonly number[] };

/** What is asked of the rows, once `where` is settled per series. */
export interface RowRequest {
  readonly labels: Labels;
  /** Dimensions to split by. */
  readonly open: ReadonlySet<DimensionId>;
  readonly where?: Where;
  readonly years: YearChoice;
}

/** The figures of one series, place and combination of categories. */
export interface AnswerLine {
  readonly area: Area;
  readonly breakdown: Breakdown;
  readonly categories: Line['categories'];
  /** The rows to return, by year. Only the newest one when that is all that was asked for. */
  readonly figures: readonly Observation[];
  readonly first: Observation;
  /** It would be here without a dimension to split by: the overall figure, or a category of a dimension without a total. */
  readonly isHeadline: boolean;
  readonly last: Observation;
  readonly series: AskedSeries;
  /** Every row from `first` to `last`, by year: placeholders and years between that were not asked for too. */
  readonly span: readonly Observation[];
}

/** Why a series has no figure for a place. */
export const MISSING_REASONS = [
  'no_data',
  'no_value_in_years',
  'no_headline_row',
  'no_such_category',
] as const;

/** The rows and dimensions from which to list alternatives for a visible gap. */
interface Alternatives {
  readonly dimensions: readonly DimensionId[];
  readonly rows: readonly Observation[];
}

/** What is known where there is nothing to return. */
export interface Gap {
  readonly available?: Alternatives;
  /** Present for one line beside others with figures, empty for the overall line. */
  readonly breakdown?: Breakdown;
  readonly reason: (typeof MISSING_REASONS)[number];
  readonly sourceNote?: string;
  readonly years?: Reach;
}

/** One series in one place. */
export type PairAnswer = { readonly area: Area; readonly series: AskedSeries } & (
  | {
      readonly kind: 'figures';
      readonly decision: Decision;
      readonly gaps: readonly Gap[];
      /** The overall one first. At least one, each with at least one figure. */
      readonly lines: readonly AnswerLine[];
    }
  | { readonly kind: 'gap'; readonly gap: Gap }
);

/** Every answer of a call. */
export interface PairAnswers {
  /** One per series read and place, by series, then place, both in the order asked. */
  readonly answers: readonly PairAnswer[];
  readonly unknownCategories: readonly UnmatchedCategory[];
}

/** `read` holds the rows by series, then place, as `readPairs` returns them. */
export function answerPairs(
  asked: { readonly areas: readonly Area[]; readonly series: readonly AskedSeries[] },
  read: ReadonlyMap<string, RowsByKey>,
  request: RowRequest,
): PairAnswers {
  const { labels, where } = request;
  const pinResults: PinResult[] = [];
  const answers = asked.series.flatMap((series) => {
    const rowsByArea = read.get(series.info.code);
    if (!rowsByArea) return [];
    return asked.areas.map((area) => {
      const rows = rowsByArea.get(area.m49) ?? [];
      // For each place by itself: "Granada" is a label in Nicaragua, and the city of two in Colombia.
      const pins = resolvePins(where, categoriesInUse(rows), labels);
      // Without a single figure here it says nothing about whether the category exists.
      if (rows.some(hasValue)) pinResults.push(pins);
      return answerPair({ area, series }, rows, pins, request);
    });
  });
  return { answers, unknownCategories: unknownCategoriesOf(pinResults) };
}

function unknownCategoriesOf(results: readonly PinResult[]): UnmatchedCategory[] {
  return DIMENSION_IDS.flatMap((dimension) => {
    const name = DIMENSION_NAMES[dimension];
    const misses = results.flatMap(({ unmatched }) => unmatched.filter((one) => one.name === name));
    const [miss] = misses;
    if (!miss || misses.length < results.length) return [];
    const available = new Set(misses.flatMap((one) => one.available));
    const hasTotal = misses.some((one) => one.hasTotal);
    return [{ available: [...available], hasTotal, name, value: miss.value }];
  });
}

const EVERY_DIMENSION: ReadonlySet<DimensionId> = new Set(DIMENSION_IDS);

/** The headline rule sees every year of the pair. The years asked for are cut out afterwards. */
function answerPair(
  pair: { readonly area: Area; readonly series: AskedSeries },
  rows: readonly Observation[],
  { pins, unmatched }: PinResult,
  request: RowRequest,
): PairAnswer {
  const { labels, open, where, years } = request;
  const gap = (known: Gap): PairAnswer => ({ ...pair, gap: known, kind: 'gap' });
  const isAskedFor = ({ year }: Observation): boolean =>
    years.kind === 'exact'
      ? years.years.includes(year)
      : year >= (years.start ?? -Infinity) && year <= (years.end ?? Infinity);

  const published = rows.filter(hasValue);
  if (published.length === 0) return gap({ reason: 'no_data', ...sourceNoteOf(rows) });

  const pinned =
    unmatched.length > 0 ? [] : selectRows(published, { open: EVERY_DIMENSION, pins }).rows;
  if (pinned.length === 0) {
    const named = DIMENSION_IDS.filter((id) => where?.[DIMENSION_NAMES[id]]?.trim());
    return gap({
      available: { rows: published, dimensions: named },
      reason: 'no_such_category',
    });
  }

  const { rows: selected, ...decision } = selectRows(rows, { open, pins });
  if (!selected.some(hasValue)) {
    return gap({
      available: { rows: pinned, dimensions: DIMENSION_IDS },
      reason: 'no_headline_row',
    });
  }

  const headline = [...(open.size === 0 ? decision : selectRows(rows, { pins })).used];
  const gaps: Gap[] = [];
  const lines = groupLines(selected)
    .toSorted((a, b) => compareCategories(a.categories, b.categories, labels))
    .flatMap(({ categories, rows: line }): AnswerLine[] => {
      const values = line.filter((row) => hasValue(row) && isAskedFor(row));
      const figures = years.kind === 'span' && years.latestOnly ? values.slice(-1) : values;
      const [first] = figures;
      const last = figures.at(-1);
      if (!first || !last) {
        // Only the source can establish an unpublished cell. No row means no such claim.
        const placeholders = line.filter(isAskedFor);
        if (placeholders.length > 0) {
          const reach = reachOf(line);
          gaps.push({
            breakdown: breakdownOf(categories, labels),
            ...(reach ? { reason: 'no_value_in_years', years: reach } : { reason: 'no_data' }),
            ...sourceNoteOf(placeholders),
          });
        }
        return [];
      }
      const breakdown = breakdownOf(categories, labels);
      const isHeadline = headline.every(([id, category]) => categories.get(id) === category);
      const span = line.slice(line.indexOf(first), line.indexOf(last) + 1);
      return [{ ...pair, breakdown, categories, figures, first, isHeadline, last, span }];
    });
  if (lines.length > 0) return { ...pair, decision, gaps, kind: 'figures', lines };

  const reach = reachOf(selected);
  return gap({
    reason: 'no_value_in_years',
    ...(reach && { years: reach }),
    ...sourceNoteOf(selected.filter(isAskedFor)),
  });
}

/** Count the distinct combinations before taking the first ones in category order. */
export function availableBreakdowns(
  { rows, dimensions }: Alternatives,
  labels: Labels,
  limit: number,
) {
  const found = new Map<string, { categories: Line['categories']; lastYear: number }>();
  for (const row of rows) {
    const categories = dimensions.map((id) => [id, categoryOf(row, id)] as const);
    const key = JSON.stringify(categories);
    const known = found.get(key);
    if (known) known.lastYear = Math.max(known.lastYear, row.year);
    else found.set(key, { categories: new Map(categories), lastYear: row.year });
  }
  const available_breakdowns = [...found.values()]
    .sort((a, b) => compareCategories(a.categories, b.categories, labels))
    .slice(0, limit)
    .map(({ categories, lastYear }) => ({
      breakdown: breakdownOf(categories, labels),
      last_year: lastYear,
    }));
  return { available_breakdowns, available_breakdowns_total: found.size };
}

/** The same order for every place, which the order of the source's rows is not. A total comes before its parts. */
function compareCategories(a: Line['categories'], b: Line['categories'], labels: Labels): number {
  for (const [dimension, one] of a) {
    const other = b.get(dimension);
    if (other === undefined || one === other) continue;
    if (one === TOTAL) return -1;
    if (other === TOTAL) return 1;
    return byLabel(categoryLabel(dimension, one, labels), categoryLabel(dimension, other, labels));
  }
  return 0;
}

/** One row of the answer. */
export interface SelectedRow {
  readonly line: AnswerLine;
  readonly observation: Observation;
}

/** Every selected row, by series, place, breakdown and year. */
export function rowsOf(answers: readonly PairAnswer[]): readonly SelectedRow[] {
  return answers.flatMap((answer) =>
    answer.kind === 'gap'
      ? []
      : answer.lines.flatMap((line) => line.figures.map((observation) => ({ line, observation }))),
  );
}
