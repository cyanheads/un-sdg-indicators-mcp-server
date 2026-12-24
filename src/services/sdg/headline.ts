/**
 * @fileoverview The headline rule, and what lies between two figures of one line. Pure.
 *
 * Module contract:
 * - The rule looks at the rows of one series over every year it is given, placeholders included. Give
 *   it the rows of one place, or of all places for one decision that holds for all. Cut years after.
 * - Categories are compared by `categoryOf`, never by `dims` alone.
 * - `decideCategories` is the only place the rule is written. `selectRows` feeds it from rows, and the
 *   caller feeds it from a coverage.
 *
 * @module services/sdg/headline
 */

import { hasValue, natureOf, notesOf, statusOf, unitOf } from './figures.js';
import type { Change, Comparability, Reach } from './shapes.js';
import {
  type CategoriesInUse,
  type CategoryKey,
  type Coverage,
  type Decision,
  DIMENSION_IDS,
  type DimensionId,
  type Labels,
  type Observation,
  type Pins,
  type Selection,
  TOTAL,
} from './types.js';

/** What is settled before the rule runs. */
export interface HeadlineOptions {
  /** Dimensions to split by. Left out of `used` and `noTotalFor`; every category is returned, the total too. */
  readonly open?: ReadonlySet<DimensionId>;
  /** Applied first. A pin that leaves several categories counts as a dimension without a total. */
  readonly pins?: Pins;
}

/** Rows of one series and place that share every category. */
export interface Line {
  /** All 11 dimensions, `_T` included. */
  readonly categories: ReadonlyMap<DimensionId, CategoryKey>;
  /** By year, placeholders included. */
  readonly rows: readonly Observation[];
}

/** The tools' own word for `_T` in every dimension, whose labels run from "Total" to "No breakdown". */
export const TOTAL_WORD = 'Total';

/** Unit code of a percentage. */
const PERCENT = 'PT';

/** Status code of a break against the year before. */
const SERIES_BREAK = 'B';

export function categoryOf(row: Observation, dimension: DimensionId): CategoryKey {
  const code = row.dims[dimension];
  return dimension === 'CUST_BREAKDOWN' && code !== TOTAL ? (row.placeLabel ?? code) : code;
}

export function categoriesInUse(rows: readonly Observation[]): CategoriesInUse {
  return new Map(
    DIMENSION_IDS.map((dimension) => [
      dimension,
      new Set(rows.map((row) => categoryOf(row, dimension))),
    ]),
  );
}

/** The codes of a coverage as categories. Those of `CUST_BREAKDOWN` stay codes, having no rows to label them. */
export function coveredCategories({ codes }: Coverage): CategoriesInUse {
  return new Map(Array.from(codes, ([dimension, list]) => [dimension, new Set(list)]));
}

/**
 * The rule on categories alone, for a coverage. A lone `CUST_BREAKDOWN` category is never settled on
 * unless it is pinned. A dimension with nothing left in use is in neither list.
 */
export function decideCategories(inUse: CategoriesInUse, options: HeadlineOptions = {}): Decision {
  const { open, pins } = options;
  const used = new Map<DimensionId, CategoryKey>();
  const noTotalFor: DimensionId[] = [];
  for (const dimension of DIMENSION_IDS) {
    if (open?.has(dimension)) continue;
    const pinned = pins?.get(dimension);
    const all = [...(inUse.get(dimension) ?? [])];
    const categories = pinned ? all.filter((category) => pinned.has(category)) : all;
    const [first, ...others] = categories;
    if (first === undefined) continue;
    if (!pinned && categories.includes(TOTAL)) {
      used.set(dimension, TOTAL);
    } else if (others.length === 0 && (pinned || dimension !== 'CUST_BREAKDOWN')) {
      used.set(dimension, first);
    } else {
      noTotalFor.push(dimension);
    }
  }
  return { noTotalFor, used };
}

/**
 * The rule on rows: pins, decision, then the rows that match it, in their given order. Without rows,
 * an empty `used` and `noTotalFor` mean that the pins left nothing to decide on.
 */
export function selectRows(rows: readonly Observation[], options: HeadlineOptions = {}): Selection {
  const pins = [...(options.pins ?? [])];
  const left =
    pins.length === 0
      ? rows
      : rows.filter((row) => pins.every(([dimension, set]) => set.has(categoryOf(row, dimension))));
  const decision = decideCategories(categoriesInUse(left), options);
  const used = [...decision.used];
  return {
    ...decision,
    rows: left.filter((row) =>
      used.every(([dimension, category]) => categoryOf(row, dimension) === category),
    ),
  };
}

/** One line per combination of categories, in order of first appearance. For rows of one series and place. */
export function groupLines(rows: readonly Observation[]): readonly Line[] {
  const lines = new Map<string, { categories: Line['categories']; rows: Observation[] }>();
  for (const row of rows) {
    const categories = DIMENSION_IDS.map((id) => [id, categoryOf(row, id)] as const);
    const key = JSON.stringify(categories);
    const line = lines.get(key);
    if (line) line.rows.push(row);
    else lines.set(key, { categories: new Map(categories), rows: [row] });
  }
  return Array.from(lines.values(), (line) => ({
    categories: line.categories,
    rows: line.rows.toSorted((a, b) => a.year - b.year),
  }));
}

/** First and last year with a published value, bounds and ranges included. Undefined when there is none. */
export function reachOf(rows: readonly Observation[]): Reach | undefined {
  let reach: Reach | undefined;
  for (const row of rows) {
    if (!hasValue(row)) continue;
    reach = {
      first_year: Math.min(row.year, reach?.first_year ?? row.year),
      last_year: Math.max(row.year, reach?.last_year ?? row.year),
    };
  }
  return reach;
}

/** A number that a title gives a meaning to: "(1 = YES; 0 = NO)", "(level of implementation: 1 lowest to 5 highest)". */
const EXPLAINED_NUMBER = /(\d+)\s*(?:=|(?:lowest|highest)\b)/gi;

/** "Legend: 0 - No strategy; 1 - In development", up to the first entry. */
const LEGEND_START = /^\s*legend\s*:/i;

/** One entry of a legend. In "0 - 10 low" the number starts a class of amounts and is no code, so a word has to follow the dash. */
const LEGEND_ENTRY = /^\s*(\d+)\s*[-\u2010-\u2015\u2212]\s*\p{L}/u;

/**
 * The codes that a note explains. Only a note that is a legend from its first word on, with two entries
 * or more, says for certain that the numbers are codes: other notes hold "DEG_URBA = 1" or
 * "0.5=<IFPA< 1" beside percentages and prices.
 */
function legendCodes(note: string): readonly number[] {
  const [start] = LEGEND_START.exec(note) ?? [];
  if (start === undefined) return [];
  const [first, ...others] = note
    .slice(start.length)
    .trim()
    .split(/[;,|\n]/)
    .map((entry) => LEGEND_ENTRY.exec(entry)?.[1]);
  const codes = others.filter((code) => code !== undefined);
  return first === undefined || codes.length === 0 ? [] : [first, ...codes].map(Number);
}

/**
 * Whether every number is a code that the title or one of the notes explains, such as 1 for yes. No
 * difference between codes is an amount. A region can hold a count of countries under the same title,
 * which lies beyond the codes, or an average, which is not whole.
 */
export function areCodes(
  title: string | null,
  notes: readonly string[],
  values: readonly number[],
): boolean {
  const inTitle = Array.from((title ?? '').matchAll(EXPLAINED_NUMBER), ([, code]) => Number(code));
  return [inTitle, ...notes.map(legendCodes)].some((codes) => {
    // A title may name the ends only, as in "1=No evidence to 6=Highest", so all between them are codes.
    const [low, high] = [Math.min(...codes), Math.max(...codes)];
    return values.every((value) => Number.isInteger(value) && value >= low && value <= high);
  });
}

/**
 * Undefined unless both are plain numbers of different years in one unit, multiplier and base period,
 * and for codes that the title or a note on the last one explains. `absolute` has the decimals of the
 * published values. `percent` is relative to the size of the first value, so its sign is that of
 * `absolute`, and is rounded to 2 decimals, below 1 to 3 digits.
 */
export function changeBetween(
  first: Observation,
  last: Observation,
  labels: Labels,
  title: string | null,
): Change | undefined {
  if (
    first.value.kind !== 'number' ||
    last.value.kind !== 'number' ||
    first.year === last.year ||
    first.unitCode !== last.unitCode ||
    first.unitMult !== last.unitMult ||
    first.basePeriod !== last.basePeriod ||
    areCodes(title, notesOf(last), [first.value.value, last.value.value])
  ) {
    return;
  }
  const from = first.value.value;
  const absolute = subtract(last.value.value, from);
  return {
    absolute,
    first_year: first.year,
    last_year: last.year,
    percent: from === 0 ? null : roundPercent((absolute / Math.abs(from)) * 100),
    unit: last.unitCode === PERCENT ? 'percentage points' : unitOf(last, labels),
  };
}

/** The figure that a later one is compared with, and what lies between the two. */
export interface ChangeReading {
  readonly baseline: Observation;
  /** Absent where `changeBetween` gives none. */
  readonly change?: Change;
  readonly comparability: readonly Comparability[];
}

/**
 * From the first figure in or after a year to `last`, one of `rows`, which are those of one line by
 * year. A bound or a range can be the first figure, a placeholder never. Undefined when there is none
 * before the year of `last`.
 */
export function changeSince(
  baselineYear: number,
  last: Observation,
  rows: readonly Observation[],
  labels: Labels,
  title: string | null,
): ChangeReading | undefined {
  const baseline = rows.find(
    (row) => hasValue(row) && row.year >= baselineYear && row.year < last.year,
  );
  if (!baseline) return;
  const change = changeBetween(baseline, last, labels, title);
  const between = rows.filter(({ year }) => year >= baseline.year && year <= last.year);
  return {
    baseline,
    ...(change && { change }),
    comparability: comparabilityOf(between, labels),
  };
}

/** Exact in decimals: 23.4 - 21.1 is 2.299999999999997 in binary arithmetic. */
function subtract(a: number, b: number): number {
  return Number((a - b).toFixed(Math.min(100, Math.max(decimalsOf(a), decimalsOf(b)))));
}

function decimalsOf(value: number): number {
  const [digits = '', exponent = '0'] = String(value).split('e');
  return Math.max(0, (digits.split('.')[1]?.length ?? 0) - Number(exponent));
}

const roundPercent = (percent: number): number =>
  Number(Math.abs(percent) < 1 ? percent.toPrecision(3) : percent.toFixed(2));

/**
 * Compares the first row that has a value with the last one, and reads every row after the first, up
 * to the last, for a stated break. For rows of one line, by year. Empty for a single value.
 */
export function comparabilityOf(
  rows: readonly Observation[],
  labels: Labels,
): readonly Comparability[] {
  const start = rows.findIndex(hasValue);
  const end = rows.findLastIndex(hasValue);
  const first = rows[start];
  const last = rows[end];
  if (!first || !last || first === last) return [];

  const difference = (
    kind: Comparability['kind'],
    read: (row: Observation) => string | undefined,
    /** What counts of the text. */
    compared = read,
  ): Comparability[] => {
    if (compared(first) === compared(last)) return [];
    const side = (row: Observation) => `${row.year}: ${read(row) ?? 'none stated'}`;
    return [{ detail: `${side(first)}\n${side(last)}`, kind }];
  };

  return [
    ...difference('source', (row) => row.source),
    ...difference('nature', (row) => natureOf(row, labels)),
    // A break is listed as one below, and one on the first row lies before both figures.
    ...difference('status', (row) =>
      row.status === SERIES_BREAK ? undefined : statusOf(row, labels),
    ),
    ...difference('note', (row) => notesOf(row).join('\n') || undefined, methodIn),
    ...statedBreaks(rows.slice(start + 1, end + 1), labels),
  ];
}

/**
 * What the notes of a row say about how it was measured. Left out are the row's own period, as in
 * "3-year average of the period 2014-2016", a statement that the series breaks there, and white space.
 */
function methodIn(row: Observation): string {
  const withoutSpaces = (text: string): string => text.replace(/\s+/g, '');
  const statements = notesOf(row)
    .flatMap((note) => note.split(/[|;]/))
    .map(withoutSpaces)
    .filter((statement) => !/^breakinseries/i.test(statement))
    .join('|');
  return row.periodCovered === undefined
    ? statements
    : statements.replaceAll(withoutSpaces(row.periodCovered), '');
}

/** One entry per statement with every year that carries it: some series repeat theirs on each row. */
function statedBreaks(rows: readonly Observation[], labels: Labels): Comparability[] {
  const yearsByText = new Map<string, number[]>();
  for (const row of rows) {
    const text = breakStatement(row, labels);
    if (text === undefined) continue;
    const years = yearsByText.get(text);
    if (years) years.push(row.year);
    else yearsByText.set(text, [row.year]);
  }
  return Array.from(yearsByText, ([text, years]) => ({
    detail: `${years.join(', ')}: ${text}`,
    kind: 'series_break',
  }));
}

/** A comment is a list of statements between pipes, and only the one on the break is wanted. */
function breakStatement(row: Observation, labels: Labels): string | undefined {
  const stated = (row.comment ?? '').split('|').filter((part) => /break in series/i.test(part));
  if (stated.length > 0) return stated.map((part) => part.trim()).join(' | ');
  return row.status === SERIES_BREAK
    ? [statusOf(row, labels), ...notesOf(row)].join(': ')
    : undefined;
}
