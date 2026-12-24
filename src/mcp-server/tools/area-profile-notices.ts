/**
 * @fileoverview What an `sdg_get_area_profile` answer says about itself: one function per thing worth
 * telling, each a sentence or two or `undefined`. Pure.
 *
 * Module contract: every text is markdown, ready for `joinNotices`. What it quotes is escaped here.
 *
 * @module mcp-server/tools/area-profile-notices
 */

import { escapeMarkdownInline } from '@cyanheads/mcp-ts-core/utils';
import { describeEmptySeries } from '@/services/sdg/catalog.js';
import { listOf } from '@/services/sdg/english.js';
import { describeTargets, findTarget } from '@/services/sdg/framework.js';
import type { SearchIndex } from '@/services/sdg/search-index.js';
import type { Catalog } from '@/services/sdg/types.js';
import type { PlacedSeries, ProfileSelection } from './area-profile-selection.js';
import { joinNotices } from './render.js';

/** Titles named when nothing matches. */
const MAX_NEAREST = 3;

const escapedList = (names: readonly string[]): string => escapeMarkdownInline(listOf(names));
const quotedList = (words: readonly string[]): string =>
  escapedList(words.map((word) => `"${word}"`));

/** For a topic that no indicator matches, not even in part. */
export function noMatchNotice(topic: string, index: SearchIndex): string {
  const nearest = index.nearest(topic, MAX_NEAREST);
  return [
    `No indicator matches ${quotedList([topic])}.`,
    ...(nearest.length > 0
      ? [
          `The nearest are ${escapedList(nearest.map(({ code, title }) => `${code} ${title ?? ''}`))}.`,
        ]
      : []),
    'Call sdg_search_indicators with other words for the subject, or sdg_list_reference with topic goals.',
  ].join(' ');
}

/** Which words of the topic the answer leaves out. */
export function partialMatchNotice({ partialMatch }: ProfileSelection): string | undefined {
  if (!partialMatch) return;
  const { count, matched, matchedElsewhere, respelled, unmatched } = partialMatch;
  const words = matched.length + matchedElsewhere.length + unmatched.length;
  // Different indicators can match different words, so `matched` can hold more than `count`.
  const whichWords = matched.length > count ? ' each, from' : ':';
  return [
    `No indicator matches every word of the topic. The indicators listed match the most words, ${count} of ${words}${whichWords} ${quotedList(matched)}.`,
    ...(matchedElsewhere.length > 0
      ? [
          `Other indicators match ${quotedList(matchedElsewhere)}; send a shorter topic to see them.`,
        ]
      : []),
    ...(unmatched.length > 0 ? [`None of them is about ${quotedList(unmatched)}.`] : []),
    ...(respelled === undefined ? [] : [`Did you mean ${quotedList([respelled])}?`]),
  ].join(' ');
}

/** Series that a topic leaves out under an indicator it shows. */
export function narrowedNotice({ narrowed = [] }: ProfileSelection): string | undefined {
  if (narrowed.length === 0) return;
  const [number, whose] = narrowed.length === 1 ? ['number', 'its'] : ['numbers', 'their'];
  return `Of ${escapedList(narrowed)}, only the series with the topic in their own titles are here. Send the ${number} in indicators for all of ${whose} series.`;
}

/** What was asked for by name and is not under `indicators`. */
export function namedNotice(
  { unknown, unplaced, unpublished }: ProfileSelection,
  catalog: Catalog,
): string | undefined {
  const others = unknown.filter((entry) => !findTarget(entry));
  return joinNotices([
    ...describeTargets(unknown).map((text) => escapeMarkdownInline(text)),
    others.length > 0
      ? `Not an indicator number or series code of the source: ${quotedList(others)}. Call sdg_search_indicators with plain words to find the right one.`
      : undefined,
    unplaced.length > 0
      ? `Left out of this answer: ${escapedList(unplaced.map(({ code }) => code))}, because it could not be read which indicator each belongs to. Call sdg_query_data with this place and these codes.`
      : undefined,
    ...unpublished.map((info) => {
      const { code, indicator, same_indicator } = describeEmptySeries(catalog, info);
      const siblings =
        same_indicator.length === 0
          ? ''
          : ` Published for ${indicator}: ${escapedList(same_indicator.map((other) => other.code))}.`;
      return `The source lists ${escapeMarkdownInline(code)} and publishes no observation for any place.${siblings}`;
    }),
  ]);
}

/** The series that match, and what became of them in this place. */
export interface PlaceOutcome {
  /** Whether an entry of `without_data` on this page names similar series. */
  readonly hasSimilar: boolean;
  readonly matching: readonly PlacedSeries[];
  /** The place, by name. */
  readonly place: string;
  readonly withFigures: readonly PlacedSeries[];
}

/**
 * For matching series that are all blank here, and for a topic whose closest indicators are. The page
 * starts with the first indicator that has a figure, which would otherwise pass for the best match.
 */
export function blankNotice(
  { hasSimilar, matching, place, withFigures }: PlaceOutcome,
  isRanked: boolean,
): string | undefined {
  if (matching.length === 0) return;
  const next = `See without_data.${hasSimilar ? ' Its similar_with_data names series with similar wording that do have figures here; they measure something else.' : ''}`;
  const [first] = withFigures;
  const here = escapeMarkdownInline(place);
  if (!first) return `None of the matching series has a figure for ${here}. ${next}`;
  if (!isRanked) return;
  const start = matching.findIndex(({ indicator }) => indicator === first.indicator);
  const leaders = new Set(matching.slice(0, start).map(({ indicator }) => indicator));
  if (leaders.size === 0) return;
  const names = Array.from(leaders, ({ indicator, title }) => `${indicator} ${title}`);
  return `The closest ${leaders.size === 1 ? 'match has' : 'matches have'} no figure for ${here}: ${escapedList(names)}. ${next}`;
}
