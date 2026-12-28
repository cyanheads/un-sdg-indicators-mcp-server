/**
 * @fileoverview What an `sdg_query_data` answer says about itself: one function per thing worth
 * telling, each a sentence or two or `undefined`. Pure.
 *
 * Module contract: every text is raw. The caller escapes it, except where it becomes an error message.
 *
 * @module mcp-server/tools/query-data-notices
 */

import { listOf } from '@/services/sdg/english.js';
import { categoryLabel } from '@/services/sdg/figures.js';
import type { DeferredSeries } from '@/services/sdg/observations.js';
import type { EmptySeries, Where } from '@/services/sdg/shapes.js';
import {
  type BreakdownName,
  type Catalog,
  DIMENSION_IDS,
  DIMENSION_NAMES,
  type DimensionId,
  type Labels,
  NATIONAL_CURRENCY,
  TOTAL,
} from '@/services/sdg/types.js';
import type { UnmatchedCategory } from '@/services/sdg/where.js';
import type { UpstreamReason } from '@/services/upstream-error.js';
import { listNearest } from './category-list.js';
import {
  type AskedSeries,
  MAX_PAIRS,
  MAX_SERIES,
  MAX_SERIES_INPUTS,
  MAX_SERIES_PER_NUMBER,
  type PairAnswer,
  type SeriesPlan,
  type YearChoice,
} from './query-data-selection.js';
import { joinNotices } from './render.js';

const codesOf = (series: readonly AskedSeries[]): string =>
  listOf(series.map(({ info }) => info.code));

/** For `choose_series`. */
export function choiceNotice({ choices, overPairs, overSeries, read }: SeriesPlan): string {
  const numbers = listOf(
    choices.map(({ indicator, series }) => `${indicator} has ${series.length}`),
  );
  const others = [...read, ...overPairs, ...overSeries];
  return [
    `Nothing was read, because one number stands for at most ${MAX_SERIES_PER_NUMBER} series here and ${numbers}.`,
    `Pick from options and send up to ${MAX_SERIES_INPUTS} codes in series. One call reads at most ${MAX_SERIES} series and lists the rest in deferred_series.`,
    ...(others.length > 0 ? [`Send ${codesOf(others)} again with them.`] : []),
  ].join(' ');
}

const FAILURES = {
  upstream_rate_limited: 'UNdata asked for a pause before it had sent',
  upstream_timeout: 'The time limit came before the end of',
  upstream_unavailable: 'UNdata did not answer for',
} as const satisfies Record<UpstreamReason, string>;

/** Which series were left for the next call, by reason. */
export function deferralNotice(
  { overPairs, overSeries }: SeriesPlan,
  deferred: readonly DeferredSeries[],
  placeCount: number,
): string | undefined {
  const failures = Array.from(
    Map.groupBy(deferred, ({ reason }) => reason),
    ([reason, group]) => `${FAILURES[reason]} ${listOf(group.map(({ series }) => series))}.`,
  );
  const sentences = [
    ...(failures.length > 0 ? [...failures, 'What did arrive is kept.'] : []),
    ...(overPairs.length > 0
      ? [
          `One call reads at most ${MAX_PAIRS} combinations of series and place, which for ${placeCount} places left out ${codesOf(overPairs)}.`,
        ]
      : []),
    ...(overSeries.length > 0
      ? [`One call reads at most ${MAX_SERIES} series, which left out ${codesOf(overSeries)}.`]
      : []),
  ];
  if (sentences.length === 0) return;
  return `${sentences.join(' ')} Send the codes in deferred_series in the next call.`;
}

/** For a call with `stage`: what the table holds, how to read it, and what is not in it. */
export function stagingNotice({
  hasMorePages,
  isPartial,
  isStaged,
}: {
  readonly hasMorePages: boolean;
  /** Some series were left for the next call. */
  readonly isPartial: boolean;
  readonly isStaged: boolean;
}): string {
  if (!isStaged) return 'No table was staged, because there is no figure to put in one.';
  return [
    'The table in staged holds every selected row, not only this page. Call sdg_dataframe_describe with this canvas_id, then sdg_dataframe_query.',
    ...(hasMorePages ? ['To read the next page here instead, leave stage out.'] : []),
    ...(isPartial
      ? [
          'Nothing of the series in deferred_series is in the table: send them with stage and this canvas_id, and they become a second table with the same columns.',
        ]
      : []),
  ].join(' ');
}

/** For an answer without rows. The reasons themselves are in `missing`. */
export function nothingFoundNotice(
  answers: readonly PairAnswer[],
  years: YearChoice,
): string | undefined {
  if (answers.length === 0) return;
  const isOnlyTheYears = answers.every(
    (answer) => answer.kind === 'gap' && answer.gap.reason === 'no_value_in_years',
  );
  if (!isOnlyTheYears) {
    return 'No figure was found. missing gives the reason for each series and place.';
  }
  const reach = 'years_available in missing gives the first and the last year that have one';
  if (years.kind === 'exact') {
    return `No value is published for ${listOf(years.years.map(String))}. ${reach}. To see those between, send start_year and end_year in place of years.`;
  }
  const { end, start } = years;
  const span =
    start === undefined
      ? `up to ${end}`
      : `from ${start} ${end === undefined ? 'on' : `to ${end}`}`;
  return `No value is published ${span}. ${reach}.`;
}

/** Describe excluded years without walking a caller-supplied span. Only for answers with figures. */
export function gapCoverageNotice(
  years: YearChoice,
  { first, last }: Catalog['years'],
): string | undefined {
  if (years.kind === 'exact' || years.latestOnly) return;
  const interval = (a: number, b: number) => (a === b ? String(a) : `${a} to ${b}`);
  const excluded = [];
  if (years.start !== undefined && years.start < first)
    excluded.push(interval(years.start, first - 1));
  if (years.end !== undefined && years.end > last) excluded.push(interval(last + 1, years.end));
  if (excluded.length === 0) return;
  return `The catalogue covers ${interval(first, last)}. years_without_value excludes ${listOf(excluded)}.`;
}

/** What to do about the places without a figure. */
export function gapNotice(answers: readonly PairAnswer[], shortened: boolean): string | undefined {
  const reasons = new Set(answers.flatMap((one) => (one.kind === 'gap' ? [one.gap.reason] : [])));
  return joinNotices([
    answers.some((one) => one.kind === 'figures' && one.gaps.length > 0)
      ? 'A breakdown in missing means the source gave no value for that line in the years asked for. Other lines have figures.'
      : undefined,
    reasons.has('no_data')
      ? 'For a place missing with no_data, call sdg_get_area_profile with that place and the topic to see related measures that do have data.'
      : undefined,
    shortened
      ? 'For each shortened list of available_breakdowns, call sdg_query_data with that series, its M49 code in areas, breakdown: ["all"], latest_only: true and offset 0. Leave out where and year filters, then follow next_offset. This shows full combinations, which may include other categories.'
      : reasons.has('no_headline_row')
        ? 'For a place missing with no_headline_row there are figures for categories only: send breakdown with all, or where with one of its available_breakdowns.'
        : undefined,
  ]);
}

/** For series named by the caller that nobody has figures for. */
export function emptySeriesNotice(series: readonly EmptySeries[]): string | undefined {
  if (series.length === 0) return;
  const hasSiblings = series.some(({ same_indicator }) => same_indicator.length > 0);
  return `The source lists ${listOf(series.map(({ code }) => code))} and publishes no observation for any place.${hasSiblings ? ' series_without_data names the published series of the same indicator.' : ''}`;
}

/** An entry of `where` that fits nothing, with what there is instead. Also the text of the error. */
export function unknownCategoryText(miss: UnmatchedCategory): string {
  const { available, name, value } = miss;
  return available.length === 0
    ? `${name} "${value}" fits nothing, because none of the figures read for these places is split by ${name}.${miss.hasTotal ? ' Only "Total" applies.' : ''}`
    : `${name} "${value}" fits no category of the figures read for these places. They have: ${listNearest(miss)}.`;
}

/** Dimensions the caller asked to split by where only totals came back. */
export function unsplitNotice(
  answers: readonly PairAnswer[],
  breakdown: readonly (BreakdownName | 'all')[],
  where: Where | undefined,
): string | undefined {
  // A total requested in where says nothing about whether the source publishes its parts.
  if (breakdown.length === 0) return;
  const open = DIMENSION_IDS.filter((id) => !where?.[DIMENSION_NAMES[id]]?.trim());
  if (open.length === 0) return;
  const filtered = open.length !== DIMENSION_IDS.length;
  const scope = filtered ? 'With these filters' : 'For these places and years';
  const bySeries = [...figuresBySeries(answers)];
  const sentence = (dimensions: readonly DimensionId[], by: string): string | undefined => {
    const unsplit = bySeries.filter(([, group]) =>
      group.every(({ lines }) =>
        lines.every(({ categories }) => dimensions.every((id) => categories.get(id) === TOTAL)),
      ),
    );
    if (unsplit.length === 0) return;
    return `${scope} ${listOf(unsplit.map(([code]) => code))} has no figure split by ${by}.`;
  };
  if (breakdown.includes('all'))
    return sentence(open, filtered ? 'any dimension left out of where' : 'any category');
  const sentences = open
    .filter((id) => breakdown.includes(DIMENSION_NAMES[id]))
    .map((id) => sentence([id], `${DIMENSION_NAMES[id]} alone`));
  return joinNotices(sentences);
}

/** Series whose figures do not stand for the same category, or the same currency, in every place. */
export function comparisonNotice(
  answers: readonly PairAnswer[],
  labels: Labels,
): string | undefined {
  const sentences = Array.from(figuresBySeries(answers), ([code, group]) => {
    if (group.length < 2) return '';
    const differences = DIMENSION_IDS.flatMap((dimension) =>
      categoryDifference(group, dimension, labels),
    );
    const isNational = group.some(({ lines }) =>
      lines.some(({ last }) => last.unitCode === NATIONAL_CURRENCY),
    );
    return [
      ...(differences.length > 0
        ? [
            `${code} is on different categories in different places, which do not compare directly: ${differences.join('. ')}.`,
          ]
        : []),
      ...(isNational
        ? [
            `${code} is in each country's own currency, so its amounts cannot be compared between places.`,
          ]
        : []),
    ].join(' ');
  });
  return sentences.filter((sentence) => sentence !== '').join(' ') || undefined;
}

type FiguresAnswer = Extract<PairAnswer, { kind: 'figures' }>;

const figuresBySeries = (answers: readonly PairAnswer[]): Map<string, FiguresAnswer[]> =>
  Map.groupBy(
    answers.filter((answer) => answer.kind === 'figures'),
    ({ series }) => series.info.code,
  );

/** Places named one by one up to this many, and counted above it. */
const MAX_NAMED_PLACES = 5;

/**
 * `by location, "Urban" for Argentina and the total for 41 places`. Nothing where the caller split by the
 * dimension, and nothing where no place is settled on one category: each row then names its own.
 */
function categoryDifference(
  group: readonly FiguresAnswer[],
  dimension: DimensionId,
  labels: Labels,
): string[] {
  const settled = Map.groupBy(group, ({ decision }) => decision.used.get(dimension));
  if (settled.size < 2) return [];
  const parts = Array.from(settled, ([category, answers]) => {
    const places = answers.map(({ area }) => area.name);
    const label =
      category === undefined
        ? 'several categories without a total'
        : category === TOTAL
          ? 'the total'
          : `"${categoryLabel(dimension, category, labels)}"`;
    return `${label} for ${places.length > MAX_NAMED_PLACES ? `${places.length} places` : listOf(places)}`;
  });
  return [`by ${DIMENSION_NAMES[dimension]}, ${parts.join('; ')}`];
}
