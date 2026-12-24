/**
 * @fileoverview What an `sdg_rank_countries` answer says about itself: one function per thing worth
 * telling, each a sentence or two or `undefined`. Pure.
 *
 * Module contract: every text is raw. The caller escapes it, except where it becomes an error message.
 *
 * @module mcp-server/tools/rank-countries-notices
 */

import { findArea, membersOf } from '@/services/sdg/areas.js';
import { categoryLabel, natureOf } from '@/services/sdg/figures.js';
import type { UnmatchedCategory } from '@/services/sdg/headline.js';
import type { Where } from '@/services/sdg/shapes.js';
import {
  type Coverage,
  DIMENSION_IDS,
  DIMENSION_NAMES,
  type Labels,
  type SeriesInfo,
  TOTAL,
} from '@/services/sdg/types.js';
import type {
  CategoryChoice,
  Ranking,
  RankPlaces,
  SeriesPick,
} from './rank-countries-selection.js';

const listFormat = new Intl.ListFormat('en');

/** For `choose_series`. */
export function seriesChoiceNotice({
  indicator,
  series,
}: Extract<SeriesPick, { kind: 'several' }>): string {
  return `Indicator ${indicator} has ${series.length} published series, and a ranking takes one. Pick it from options and send its code in series.`;
}

/** For a series that nobody has figures for. */
export function unpublishedNotice({ code, sourceNote }: SeriesInfo, hasSiblings: boolean): string {
  return [
    `The source lists ${code} and publishes no observation for any place.`,
    ...(sourceNote === undefined ? [] : [`The reason it gives: ${sourceNote}`]),
    ...(hasSiblings ? ['options names the published series of the same indicator.'] : []),
  ].join(' ');
}

/** An entry of `where` that fits nothing, with what there is instead. The text of an error. */
export function unknownCategoryText(
  code: string,
  { available, name, value }: UnmatchedCategory,
  labels: Labels,
): string {
  const dimension = DIMENSION_IDS.find((id) => DIMENSION_NAMES[id] === name);
  const total = dimension && categoryLabel(dimension, TOTAL, labels);
  const categories = available.filter((label) => label !== total);
  return categories.length === 0
    ? `${name} "${value}" fits nothing, because ${code} is not split by ${name}.`
    : `${name} "${value}" fits no category of ${code}. It has: ${categories.map((label) => `"${label}"`).join('; ')}.`;
}

/** For a call that names places, but only ones that are never ranked. */
export function noCountryNotice({ countries, others }: RankPlaces): string | undefined {
  if (countries.length > 0) return;
  const groups = others.filter(({ m49 }) => membersOf(m49));
  const names = listFormat.format(groups.map(({ name }) => name));
  return [
    'areas names no country, and only countries are ranked.',
    ...(groups.length === 1 ? [`To rank the countries of ${names}, send it in members_of.`] : []),
    ...(groups.length > 1
      ? [`To rank the countries of one of these, send it in members_of: ${names}.`]
      : []),
  ].join(' ');
}

/** For `category_needed`. `where` is the one the caller sent. */
export function categoryNotice(
  code: string,
  choice: CategoryChoice,
  { countries }: RankPlaces,
  coverage: Coverage,
  where: Where = {},
): string {
  const pinned = Object.entries(where).filter(([, value]) => value?.trim());
  switch (choice.cause) {
    case 'no_total':
      return noTotalText(code, choice, countries.length, pinned);
    case 'no_combination':
      return pinned.length > 0
        ? `No place has a figure of ${code} for the categories in where with the overall figure in every other dimension. Change where, or add a category from options for one more dimension.`
        : `No place has a figure of ${code} that is the overall one in every dimension at once. Send where with a category from options for one dimension. If another then stays open, the next answer lists its categories.`;
    case 'only_elsewhere': {
      const codes = coverage.codes.get('CUST_BREAKDOWN') ?? [];
      const places = codes.some((one) => one !== TOTAL)
        ? ', which can be single cities, sites or partner countries'
        : '';
      return `The figure of ${code} ${pinned.length > 0 ? 'for the categories in where' : 'without a breakdown'} is published for other places, and for none of those asked for: the source lists them with other categories only${places}. Call sdg_query_data with breakdown all to see which. options has the categories of the whole series, not all of which these places have.`;
    }
  }
}

function noTotalText(
  code: string,
  { best, options }: Extract<CategoryChoice, { cause: 'no_total' }>,
  countriesAsked: number,
  pinned: readonly (readonly [string, string | undefined])[],
): string {
  const dimensions = listFormat.format(new Set(options.map(({ dimension }) => dimension)));
  const start = `${code} has no overall figure by ${dimensions}.`;
  if (best.countries === 0) {
    return `${start} No country asked for has a figure in any category in the years sent: leave out year and since_year for the latest ones.`;
  }
  if (best.countries === 1 && countriesAsked > 1) {
    return `${start} No category is shared by two of the countries asked for, so none puts them in order. Call sdg_query_data with breakdown all to see what each of them has.`;
  }
  const example = JSON.stringify({ ...Object.fromEntries(pinned), ...best.where });
  return `${start} Send where with one category for each dimension in options. The most countries, ${best.countries}, have a figure for ${example}.`;
}

/** For `not_comparable`. */
export function notComparableNotice(code: string, isNational: boolean): string {
  return isNational
    ? `${code} is in each country's own currency, so the order would follow the size of the currency unit. Nothing is ranked: call sdg_query_data for each country's own figures.`
    : `The figures of ${code} are in units that differ between places. Nothing is ranked: call sdg_query_data for each country's own figures.`;
}

/** For a ranking of countries of which none has a figure. */
export function nothingRankedNotice(
  code: string,
  { ranked, unranked, window }: Ranking,
  { countries }: RankPlaces,
  coverage: Coverage,
): string | undefined {
  if (ranked.length > 0 || countries.length === 0) return;
  const lastYears = unranked.flatMap(({ lastYear }) => lastYear ?? []);
  if (lastYears.length > 0) {
    const span = window.year === undefined ? `since ${window.since_year}` : `for ${window.year}`;
    return `No country asked for has a figure ${span}. The newest is from ${Math.max(...lastYears)}, and last_year in not_ranked gives each country's. Leave out year and since_year for the latest figures.`;
  }
  if (![...coverage.areas].some((m49) => findArea(m49)?.kind === 'country')) {
    return `The source publishes ${code} for no country, only for the world or for regions and groups. sdg_query_data with breakdown all shows those figures.`;
  }
  return `The source has no figure of ${code} for any country asked for. sdg_get_area_profile with a country and the topic shows related measures that do have data.`;
}

/** When the ranks stand on figures of several years. */
export function yearsNotice(
  { fullestYear, ranked }: Ranking,
  years: { readonly newest: number; readonly oldest: number } | undefined,
): string | undefined {
  if (!years || years.newest === years.oldest) return;
  const fullest =
    fullestYear &&
    ` ${fullestYear.year} has a figure for the most of them, ${fullestYear.countries} of ${ranked.length}.`;
  return `The figures are from ${years.oldest} to ${years.newest}, each the country's latest. Send year to rank one exact year.${fullest ?? ''}`;
}

/** When the ranks mix, say, country data with modelled figures. */
export function natureNotice({ ranked }: Ranking, labels: Labels): string | undefined {
  const byNature = Map.groupBy(
    ranked,
    ({ observation }) => natureOf(observation, labels) ?? 'not stated',
  );
  if (byNature.size < 2) return;
  const parts = Array.from(byNature, ([nature, { length }]) => ({ length, nature }))
    .sort((a, b) => b.length - a.length)
    .map(({ length, nature }) => `${nature} (${length})`);
  return `The ranking mixes figures of different nature: ${listFormat.format(parts)}.`;
}
