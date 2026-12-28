/**
 * @fileoverview What an `sdg_rank_countries` answer says about itself: one function per thing worth
 * telling, each a sentence or two or `undefined`. Pure.
 *
 * Module contract:
 * - Every text is raw. The caller escapes it, except where it becomes an error message.
 * - Counts are of all pages.
 *
 * @module mcp-server/tools/rank-countries-notices
 */

import { findArea, membersOf } from '@/services/sdg/areas.js';
import { listOf } from '@/services/sdg/english.js';
import { natureOf } from '@/services/sdg/figures.js';
import {
  type Area,
  type Coverage,
  type Labels,
  type SeriesInfo,
  TOTAL,
} from '@/services/sdg/types.js';
import type { UnmatchedCategory } from '@/services/sdg/where.js';
import { listNearest } from './category-list.js';
import type {
  CategoryChoice,
  ChangeOrder,
  IncomparableCause,
  RankedFigure,
  Ranking,
  RankPlaces,
  RankRequest,
  SeriesPick,
  UnrankedPlace,
} from './rank-countries-selection.js';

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
export function unknownCategoryText(code: string, miss: UnmatchedCategory): string {
  const { available, name, value } = miss;
  return available.length === 0
    ? `${name} "${value}" fits nothing, because ${code} is not split by ${name}.${miss.hasTotal ? ' Only "Total" applies.' : ''}`
    : `${name} "${value}" fits no category of ${code}. It has: ${listNearest(miss)}.`;
}

/** For a call that names places, but only ones that are never ranked. */
export function noCountryNotice({ countries, others }: RankPlaces): string | undefined {
  if (countries.length > 0) return;
  const groups = others.filter(({ m49 }) => membersOf(m49));
  const names = listOf(groups.map(({ name }) => name));
  return [
    'areas names no country, and only countries are ranked.',
    ...(groups.length === 1 ? [`To rank the countries of ${names}, send it in members_of.`] : []),
    ...(groups.length > 1
      ? [`To rank the countries of one of these, send it in members_of: ${names}.`]
      : []),
  ].join(' ');
}

/** For a country named by itself, which is always first. */
export function aloneNotice(
  { ranked }: Ranking,
  { countries }: RankPlaces,
  group: Area | undefined,
): string | undefined {
  const [only] = ranked;
  if (group || countries.length > 1 || !only) return;
  return `Only ${only.area.name} is ranked, so its rank says nothing. Send members_of as well, such as World, and named shows where it stands.`;
}

/** The most countries that a sentence names. */
const MAX_NAMES = 5;

/** For ranked countries that the group has not. */
export function outsidersNotice(
  { ranked }: Ranking,
  { outsiders }: RankPlaces,
  group: Area | undefined,
): string | undefined {
  const isRanked = new Set(ranked.map(({ area }) => area));
  const names = outsiders.filter((area) => isRanked.has(area)).map(({ name }) => name);
  if (!group || names.length === 0) return;
  const more = names.length - MAX_NAMES;
  const list = listOf([...names.slice(0, MAX_NAMES), ...(more > 0 ? [`${more} more`] : [])]);
  return names.length === 1
    ? `${list} is not in ${group.name} and is ranked with its countries, which moves the ranks after it.`
    : `${list} are not in ${group.name} and are ranked with its countries, which moves the ranks after them.`;
}

/** For `category_needed`. */
export function categoryNotice(
  code: string,
  choice: CategoryChoice,
  { countries }: RankPlaces,
  coverage: Coverage,
  { change, where = {} }: Pick<RankRequest, 'change' | 'where'>,
): string {
  if (choice.options.length === 0) {
    return `No category can be offered for this ranking. To check which figures are published, call sdg_query_data with series: ["${code}"], the same areas, members_of or both (members_of: "World" if neither was sent), breakdown: ["all"], latest_only: true and offset 0. Omit where and year filters. Follow next_offset. If a row has a place label, send that label in where.place to rank by it.`;
  }
  const pinned = Object.entries(where).filter(([, value]) => value?.trim());
  switch (choice.cause) {
    case 'no_total':
      return noTotalText(code, choice, countries.length, pinned, change);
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
  {
    best,
    hasEarlierChanges,
    hasFigures,
    hasOnlyRanges,
    options,
  }: Extract<CategoryChoice, { cause: 'no_total' }>,
  countriesAsked: number,
  pinned: readonly (readonly [string, string | undefined])[],
  change: ChangeOrder | undefined,
): string {
  const dimensions = listOf(new Set(options.map(({ dimension }) => dimension)));
  const start = `${code} has no overall figure by ${dimensions}.`;
  const ranked = change && `a change to rank from ${change.baselineYear} on`;
  if (best.countries === 0) {
    if (hasOnlyRanges) {
      return `${start} For every country asked for that has a figure, the latest one is only a range in every category, so there is nothing to rank. sdg_query_data with breakdown all shows the ranges.`;
    }
    // By level and without a year sent, nothing but ranges can leave every category empty.
    const next = hasEarlierChanges
      ? ': send an earlier baseline_year, or leave it out'
      : ', and no earlier baseline_year gives one: leave it out';
    return ranked && hasFigures
      ? `${start} No country asked for has ${ranked} in any category${next} to rank by the figures themselves.`
      : `${start} No country asked for has a figure that can be ranked in any category in the years sent: leave out year and since_year for the latest ones.`;
  }
  if (best.countries === 1 && countriesAsked > 1) {
    const none = ranked
      ? `No category has ${ranked} for more than one of the countries asked for`
      : 'No category would rank more than one of the countries asked for';
    return `${start} ${none}, so none puts them in order. Call sdg_query_data with breakdown all to see what each of them has.`;
  }
  const example = JSON.stringify({ ...Object.fromEntries(pinned), ...best.where });
  const count = ranked
    ? `have ${ranked} for ${example}`
    : best.rangeOnly === 0
      ? `have a figure for ${example}`
      : `can be ranked for ${example}, and for ${best.rangeOnly} more the latest figure is only a range`;
  return `${start} Send where with one category for each dimension in options. The most countries, ${best.countries}, ${count}.`;
}

/** For `not_comparable`. */
export function notComparableNotice(code: string, cause: IncomparableCause): string {
  switch (cause) {
    case 'national_currency':
      return `${code} is in each country's own currency, so the order would follow the size of the currency unit. Nothing is ranked: call sdg_query_data for each country's own figures.`;
    case 'units':
      return `The figures of ${code} are in units that differ between places. Nothing is ranked: call sdg_query_data for each country's own figures.`;
    case 'codes':
      return `The numbers of ${code} are codes that its title or a note explains, so the difference between two of them is no amount. Nothing is ranked by change: leave out baseline_year to rank by the codes, or call sdg_query_data with years to see them side by side.`;
  }
}

/** Reasons that only an order by change has. */
const CHANGE_REASONS: ReadonlySet<string> = new Set<UnrankedPlace['reason']>([
  'no_baseline',
  'bound',
  'unit_differs',
  'baseline_not_positive',
]);

/** For a ranking of countries of which none has a figure that can be ranked. */
export function nothingRankedNotice(
  code: string,
  { change, hasEarlierFigures, ranked, unranked, window }: Ranking,
  { countries }: RankPlaces,
  coverage: Coverage,
): string | undefined {
  if (ranked.length > 0 || countries.length === 0) return;
  if (change && unranked.some(({ reason }) => CHANGE_REASONS.has(reason))) {
    const earlier = ` An earlier baseline_year can give ${countries.length === 1 ? 'it' : 'some of them'} a first figure.`;
    return `No country asked for has a change to rank from ${change.baselineYear} on, and not_ranked gives the reason for each.${hasEarlierFigures ? earlier : ''}`;
  }
  const span = window.year === undefined ? `since ${window.since_year}` : `for ${window.year}`;
  if (unranked.some(({ reason }) => reason === 'range_only')) {
    const figure = window.year === undefined ? 'the latest one' : 'it';
    return `For every country asked for that has a figure ${span}, ${figure} is only a range, so none is ranked. value_text in not_ranked holds each range.`;
  }
  const lastYears = unranked.flatMap(({ lastYear }) => lastYear ?? []);
  if (lastYears.length > 0) {
    return `No country asked for has a figure ${span}. The newest is from ${Math.max(...lastYears)}, and last_year in not_ranked gives each country's. Leave out year and since_year for the latest figures.`;
  }
  if (![...coverage.areas].some((m49) => findArea(m49)?.kind === 'country')) {
    return `The source publishes ${code} for no country, only for the world or for regions and groups. sdg_query_data with breakdown all shows those figures.`;
  }
  return `The source has no figure of ${code} for any country asked for. sdg_get_area_profile with a country and the topic shows related measures that do have data.`;
}

/** When the ranks stand on figures of several years. */
export function yearsNotice(
  { change, fullestYear, ranked }: Ranking,
  years: { readonly newest: number; readonly oldest: number } | undefined,
): string | undefined {
  if (!years || years.newest === years.oldest) return;
  const fullest =
    fullestYear &&
    ` ${fullestYear.year} has a figure for the most of them, ${fullestYear.countries} of ${ranked.length}.`;
  return change
    ? `The changes end between ${years.oldest} and ${years.newest}, each at the country's latest figure. Send year to end all of them in one year.${fullest ?? ''}`
    : `The figures are from ${years.oldest} to ${years.newest}, each the country's latest. Send year to rank one exact year.${fullest ?? ''}`;
}

/** When a ranked change starts later than the year asked for, which leaves the changes of unequal length. */
export function startsNotice({ change, ranked }: Ranking): string | undefined {
  if (!change) return;
  const { baselineYear } = change;
  const spans = ranked.flatMap(({ observation, since }) =>
    since ? { end: observation.year, start: since.baseline.year } : [],
  );
  const late = spans.map(({ start }) => start).filter((start) => start !== baselineYear);
  if (late.length === 0) return;
  const [first, last] = [Math.min(...late), Math.max(...late)];
  if (spans.length === 1) {
    return `The change starts in ${first}, at the country's first figure from ${baselineYear} on.`;
  }
  const onTime = spans.length - late.length;
  const others = late.length === 1 ? 'the other' : 'the others';
  const starts =
    onTime > 0
      ? `${onTime} of ${spans.length} ${onTime === 1 ? 'starts' : 'start'} in ${baselineYear}, ${others} ${first === last ? 'in' : 'up to'} ${last}`
      : first === last
        ? `all start in ${first}`
        : `none starts in ${baselineYear}, and the first figures are from ${first} to ${last}`;
  const lengths = spans.map(({ end, start }) => end - start);
  const [shortest, longest] = [Math.min(...lengths), Math.max(...lengths)];
  const apart =
    shortest === longest
      ? `${shortest} ${shortest === 1 ? 'year' : 'years'} apart for every country.`
      : `${shortest} to ${longest} years apart, and no change is scaled to one length.`;
  return `Each change starts at the country's first figure from ${baselineYear} on: ${starts}. The two figures are ${apart}`;
}

/** When a ranked change can come from how the figures were made. */
export function comparabilityNotice({ ranked }: Ranking): string | undefined {
  const { length } = ranked.filter(({ since }) => since && since.comparability.length > 0);
  if (length === 0) return;
  const which =
    ranked.length === 1
      ? 'the one ranked country'
      : `${length} of ${ranked.length} ranked countries`;
  return `For ${which} the source, its method or its notes differ between the two figures, or the series breaks: read comparability before calling the change real.`;
}

/** For `change_in` in a call that has nothing to measure by it. */
export const CHANGE_IN_IGNORED =
  'change_in applies only with baseline_year, so it was ignored and nothing here is ordered by change.';

/** For a page with countries that stand on one published bound, which tells none of them apart. */
export function boundNotice(
  { ranked }: Ranking,
  page: readonly RankedFigure[],
): string | undefined {
  const boundsIn = (figures: readonly RankedFigure[]): readonly string[] =>
    figures.flatMap(({ observation: { value } }) => (value.kind === 'bound' ? value.text : []));
  const all = boundsIn(ranked);
  const sentences = [...new Set(boundsIn(page))].flatMap((bound) => {
    const { length } = all.filter((text) => text === bound);
    return length < 2
      ? []
      : `${length} countries share the published bound ${bound}, so they tie. They are listed by name, and the source does not say which of them is higher or lower.`;
  });
  return sentences.join(' ') || undefined;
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
  return `The ranking mixes figures of different nature: ${listOf(parts)}.`;
}
