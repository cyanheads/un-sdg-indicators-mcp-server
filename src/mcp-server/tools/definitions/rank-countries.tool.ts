/**
 * @fileoverview `sdg_rank_countries`: countries in order of one series, beside the published World and
 * regional figures, with the reason for every country that has no rank.
 * @module mcp-server/tools/definitions/rank-countries.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { escapeMarkdownInline } from '@cyanheads/mcp-ts-core/utils';
import { createCallBudget } from '@/services/call-budget.js';
import { WORLD_M49 } from '@/services/sdg/areas.js';
import { describeEmptySeries, getCatalogService } from '@/services/sdg/catalog.js';
import { breakdownOf, hasValue, unitFields } from '@/services/sdg/figures.js';
import { describeTargets, findIndicator } from '@/services/sdg/framework.js';
import { getObservationService } from '@/services/sdg/observations.js';
import {
  type AreaRef,
  areaRefShape,
  type Breakdown,
  breakdownShape,
  resolvedAreaShape,
  textShape,
  unresolvedAreaShape,
  whereInput,
} from '@/services/sdg/shapes.js';
import {
  BREAKDOWN_NAMES,
  type Labels,
  type Observation,
  SERIES_STATES,
  type SeriesInfo,
} from '@/services/sdg/types.js';
import { areaListInput, resolveAreaSelection, resolveSingleArea } from '../area-inputs.js';
import { expiredNotice, missingLinksNotice } from '../catalog-notices.js';
import { membershipOfFigures } from '../group-membership.js';
import { type CountSpec, countInput, serveCount } from '../limit-clamp.js';
import {
  namedSchema,
  notRankedSchema,
  referenceSchema,
  renderNotRanked,
  renderPlaces,
  rowSchema,
  toEntries,
  toNotRanked,
} from '../rank-countries-entries.js';
import {
  aloneNotice,
  boundNotice,
  CHANGE_IN_IGNORED,
  categoryNotice,
  comparabilityNotice,
  natureNotice,
  noCountryNotice,
  notComparableNotice,
  nothingRankedNotice,
  outsidersNotice,
  seriesChoiceNotice,
  startsNotice,
  unknownCategoryText,
  unpublishedNotice,
  yearsNotice,
} from '../rank-countries-notices.js';
import {
  CHANGE_MEASURES,
  type ChangeOrder,
  type PlaceFigure,
  pickSeries,
  planPlaces,
  RANK_ORDERS,
  type RankedFigure,
  rankPlaces,
  type YearWindow,
} from '../rank-countries-selection.js';
import {
  buildCitation,
  joinNotices,
  renderAreaRef,
  renderAreaResolution,
  renderBreakdown,
  renderPdfLinks,
  renderTexts,
  renderTitle,
  renderUnitFacts,
} from '../render.js';

const LIMIT: CountSpec = {
  cap: 250,
  defaultValue: 20,
  description: 'Countries to return.',
  name: 'limit',
};

const seriesSchema = z.object({
  code: z.string().describe('Series code.'),
  title: z.string().nullable().describe('Series title. Null when the source publishes none.'),
  indicator: z
    .string()
    .nullable()
    .describe('Official indicator number. Null when the source ties the series to none.'),
  state: z
    .enum(SERIES_STATES)
    .describe(
      'published, no_data (listed, with no figure for any place) or retired (withdrawn by the source).',
    ),
  unit: z
    .string()
    .optional()
    .describe('Unit of value, lower and upper. Absent when no figure was read.'),
  base_period: z
    .string()
    .optional()
    .describe(
      'Year or years an index or a constant price is relative to. Absent when there is none or no figure was read.',
    ),
  metadata_urls: z
    .array(z.string())
    .describe(
      'Official definitions of the indicator, as PDF. Empty when the source ties the series to none.',
    ),
});
type SeriesEntry = z.infer<typeof seriesSchema>;

const optionSchema = z
  .object({
    code: z
      .string()
      .optional()
      .describe('Series code to send in series. Absent on a category option.'),
    title: z
      .string()
      .nullable()
      .optional()
      .describe(
        'Series title, null when the source publishes none. Beside a category, its name, when only its code tells it from another category of that name.',
      ),
    dimension: z
      .enum(BREAKDOWN_NAMES)
      .optional()
      .describe('Key of where to send category under. Absent on a series option.'),
    category: z
      .string()
      .optional()
      .describe('Category, as where takes it. Absent on a series option.'),
    countries: z
      .number()
      .int()
      .optional()
      .describe('Countries asked for that this category would rank. Absent when not counted.'),
  })
  .describe('One series, or one category of a dimension.');
type OptionEntry = z.infer<typeof optionSchema>;

/** Unit and base period as these rows have them, or neither. */
function toSeries(
  info: SeriesInfo,
  indicator: string | null,
  rows: readonly Observation[],
  labels: Labels,
): SeriesEntry {
  return {
    code: info.code,
    title: info.title,
    indicator,
    state: info.state,
    ...unitFields(rows, labels),
    metadata_urls: indicator === null ? [] : [...(findIndicator(indicator)?.metadataUrls ?? [])],
  };
}

/** The figure of a place, and the one that its change starts from. */
const figuresOf = ({ observation, since }: PlaceFigure): Observation[] =>
  since ? [observation, since.baseline] : [observation];

/** First and last year among the ranked figures of every page. */
function yearsOf(ranked: readonly RankedFigure[]): { newest: number; oldest: number } | undefined {
  if (ranked.length === 0) return;
  const years = ranked.map(({ observation }) => observation.year);
  return { newest: Math.max(...years), oldest: Math.min(...years) };
}

export const rankCountriesTool = tool('sdg_rank_countries', {
  description:
    'Order countries by one official SDG measure, highest or lowest first, or by how much it changed since a year: the whole world, a region or group such as Sub-Saharan Africa or the least developed countries, or a list of countries you name. Shows each country\'s figure, its year and its source, the published World or regional figure for comparison, and the countries left out, with the reason and the last year each has. Use it for questions such as "Where is under-5 mortality highest?", "Who has cut it most since 2015?" or "Where does Kenya rank in the world?" Use sdg_query_data for one country\'s trend or breakdowns.',
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: true },
  input: z.object({
    series: z
      .string()
      .describe(
        'A series code such as SH_DYN_MORT, or the number of an indicator such as 2.1.1, as sdg_search_indicators returns them. For an indicator with several published series the answer is the list to pick from.',
      ),
    areas: areaListInput(
      'Countries to rank. Alone, only these. Beside members_of they are ranked with the group, and named shows where each stands. A region or group named here is shown for comparison, never ranked: send it in members_of to rank its countries.',
    ),
    members_of: z
      .string()
      .optional()
      .describe(
        'Rank the countries of this region or group, such as Sub-Saharan Africa. Adds to areas. With neither, every country of the world is ranked. sdg_list_reference with topic area_groups lists the groups, and with a country in filter those it belongs to.',
      ),
    year: z
      .number()
      .int()
      .optional()
      .describe(
        "Only figures for this year, such as 2022. Send this or since_year, not both. Left out: each country's latest figure, as since_year describes.",
      ),
    since_year: z
      .number()
      .int()
      .optional()
      .describe(
        "Each country's latest figure in or after this year, such as 2020. Without year and since_year, it starts 5 years before the newest figure that can be ranked among the countries asked for.",
      ),
    where: whereInput,
    baseline_year: z
      .number()
      .int()
      .min(1960)
      .optional()
      .describe(
        "Order countries by how much the figure changed since then: from each country's first figure in or after this year, such as 2015, to the figure the ranking uses otherwise. Must be before year.",
      ),
    // No default, so that a call that sends it without baseline_year can be told that it did nothing.
    change_in: z
      .enum(CHANGE_MEASURES)
      .optional()
      .describe(
        'With baseline_year, what the order goes by. absolute (used when left out): the difference, in percentage points for a percentage. percent: the difference relative to the baseline, so from 2% to 3% is 50, and a small baseline gives a large one.',
      ),
    order: z
      .enum(RANK_ORDERS)
      .default('highest')
      .describe(
        'Which figure has rank 1. High is not always good: it depends on the measure. With baseline_year, highest puts the largest rise first and lowest the largest fall.',
      ),
    limit: countInput(LIMIT),
    offset: z
      .number()
      .int()
      .min(0)
      .default(0)
      .describe(
        'Countries, and entries of not_ranked and options, to skip. Send next_offset here.',
      ),
  }),
  // Not `country` or `area`: one country has rank 1 of 1, and a region named in `areas` is not ranked.
  inputAliases: {
    indicator: 'series',
    countries: 'areas',
    group: 'members_of',
    region: 'members_of',
  },
  output: z.object({
    outcome: z
      .enum(['ok', 'category_needed', 'choose_series', 'not_comparable', 'no_data'])
      .describe(
        'ok: countries are ranked. category_needed: pick one category per required dimension from options and send where. If options_total is zero, follow notice to look up categories with sdg_query_data. choose_series: the indicator has several series, so pick from options. not_comparable: the figures, or with baseline_year the differences between them, cannot be put in order. no_data: no country asked for has a figure that can be ranked, and not_ranked or notice says why.',
      ),
    series: seriesSchema.optional().describe('The series ranked. Absent for choose_series.'),
    members_of: z
      .object(areaRefShape)
      .optional()
      .describe('The region or group whose countries are ranked. Absent when only areas was sent.'),
    order: z
      .enum(RANK_ORDERS)
      .describe('Which figure has rank 1 or, with baseline_year, which change.'),
    change_in: z
      .enum(CHANGE_MEASURES)
      .optional()
      .describe(
        'What the changes are ordered by, amount or percentage. Present with baseline_year.',
      ),
    window: z
      .object({
        year: z.number().int().optional().describe('The one year figures are taken from.'),
        since_year: z
          .number()
          .int()
          .optional()
          .describe("First year figures are taken from. Each country's latest one counts."),
        baseline_year: z
          .number()
          .int()
          .optional()
          .describe('Year from which the first figure of each country is its baseline.'),
      })
      .describe('Years of the ranking. Empty when none were sent and the answer shows no figure.'),
    breakdown_used: z
      .object(breakdownShape)
      .describe(
        'Categories the figures stand for, sent in where or the only ones there are. Empty for the overall figure.',
      ),
    rows: z.array(rowSchema).describe('Ranked countries. Ties are listed by name.'),
    reference: z
      .array(referenceSchema)
      .describe(
        'Published figures to compare with, on every page: World, the region or group ranked, and other places in areas that are not countries. Each is the latest one up to the newest ranked year, or a later one where there is no other. World and the group are left out when they have none in the years of the ranking.',
      ),
    named: z
      .array(namedSchema)
      .optional()
      .describe(
        'The countries of areas beside members_of, in the order asked, on every page: where each stands in the ranking, or why it has no rank. Absent when only one of the two inputs was sent, and when outcome is choose_series, category_needed or not_comparable.',
      ),
    not_ranked: z
      .array(notRankedSchema)
      .describe(
        'Countries asked for without a rank, and other places in areas without a figure, each once. Paged by the same limit and offset. Filled only when outcome is ok or no_data, and left empty for a series without any figure.',
      ),
    not_ranked_total: z.number().int().describe('Entries of not_ranked, on all pages.'),
    years_in_ranking: z
      .object({
        oldest: z.number().int().describe('Oldest year of a ranked figure.'),
        newest: z.number().int().describe('Newest year of a ranked figure.'),
      })
      .optional()
      .describe(
        'Years of the ranked figures, not of baselines, on all pages. Absent when nothing is ranked.',
      ),
    options: z
      .array(optionSchema)
      .describe(
        'What to send next. For choose_series, series of the indicator. For category_needed, categories by dimension, those with the most countries first when counted. Some labels depend on the country, so options_total can be zero. For no_data on a series without any figure, published series of the same indicator. Paged by the same limit and offset.',
      ),
    options_total: z.number().int().describe('Entries of options, on all pages.'),
    sources: z
      .array(z.object(textShape).describe('One source.'))
      .describe('Where the figures on this page come from. Numbered afresh on each page.'),
    notes: z
      .array(z.object(textShape).describe('One comment.'))
      .describe(
        'Comments the source attaches to figures on this page. Numbered afresh on each page.',
      ),
    resolved_areas: z
      .array(z.object(resolvedAreaShape).describe('One place.'))
      .describe('Places sent as a code or under another name, with the name the source uses.'),
    unresolved_areas: z
      .array(z.object(unresolvedAreaShape).describe('One input.'))
      .describe('Places that could not be settled. They are not in the ranking.'),
    total_ranked: z.number().int().describe('Ranked countries, on all pages.'),
    next_offset: z
      .number()
      .int()
      .optional()
      .describe('Present while rows, not_ranked or options have more entries.'),
    citation: z.string().describe('How to cite the figures on this page.'),
  }),
  enrichment: {
    notice: z.string().optional().describe('What to know about this answer, or what to try next.'),
    applied_limit: z
      .number()
      .int()
      .optional()
      .describe('The limit served. Present only when the one sent was lowered.'),
  },
  errors: [
    {
      reason: 'year_conflict',
      code: JsonRpcErrorCode.ValidationError,
      when: 'Both year and since_year are sent',
      recovery: "Send year for one exact year, or since_year for each country's latest figure.",
    },
    {
      reason: 'baseline_conflict',
      code: JsonRpcErrorCode.ValidationError,
      when: 'baseline_year is not before year',
      recovery:
        "Send a baseline_year earlier than year, or leave year out for each country's latest figure.",
    },
    {
      reason: 'ambiguous_area',
      code: JsonRpcErrorCode.ValidationError,
      when: 'No place could be settled and a name fits more than one',
      recovery: 'Send the M49 code of the place you mean, as listed in the message.',
      thrownBy: 'service',
    },
    {
      reason: 'unknown_area',
      code: JsonRpcErrorCode.NotFound,
      when: 'No place matches',
      recovery: 'Call sdg_list_reference with topic areas and a filter to find the name or code.',
      thrownBy: 'service',
    },
    {
      reason: 'no_member_list',
      code: JsonRpcErrorCode.ValidationError,
      when: 'members_of names a place without a member list',
      recovery:
        'Call sdg_list_reference with topic area_groups to see the groups that can be expanded.',
      thrownBy: 'service',
    },
    {
      reason: 'unknown_series',
      code: JsonRpcErrorCode.NotFound,
      when: "series is not in the source's list",
      recovery: 'Call sdg_search_indicators with plain words to find the code.',
    },
    {
      reason: 'unknown_breakdown',
      code: JsonRpcErrorCode.ValidationError,
      when: 'A category in where that the series does not have',
      recovery:
        'Use one of the categories listed in the message, or call sdg_describe_indicator with include all_categories for all of them. For place, name the country in its areas too.',
    },
    {
      reason: 'upstream_unavailable',
      code: JsonRpcErrorCode.ServiceUnavailable,
      when: 'UNdata could not be reached or answered with a server fault after retries',
      retryable: true,
      recovery:
        'UNdata is not answering right now. Wait a minute and send the same call again; sdg_list_reference with topic goals or areas still works.',
      thrownBy: 'service',
    },
    {
      reason: 'upstream_timeout',
      code: JsonRpcErrorCode.Timeout,
      when: 'The answer did not arrive within the time limit',
      retryable: true,
      recovery: 'Wait a few seconds and send the same call again.',
      thrownBy: 'service',
    },
    {
      reason: 'upstream_rate_limited',
      code: JsonRpcErrorCode.RateLimited,
      when: 'UNdata asked for a pause and the retries ran out',
      retryable: true,
      recovery:
        'UNdata is limiting requests. Wait the number of seconds given in retryAfter, or one minute, then send the same call again.',
      thrownBy: 'service',
    },
  ],

  async handler(input, ctx) {
    const { baseline_year, change_in, offset, order, since_year, year } = input;
    if (year !== undefined && since_year !== undefined) {
      throw ctx.fail(
        'year_conflict',
        `year ${year} and since_year ${since_year} ask for two different rankings.`,
      );
    }
    if (baseline_year !== undefined && year !== undefined && baseline_year >= year) {
      throw ctx.fail(
        'baseline_conflict',
        `baseline_year ${baseline_year} is not before year ${year}.`,
      );
    }
    const change =
      baseline_year === undefined
        ? undefined
        : { baselineYear: baseline_year, measure: change_in ?? 'absolute' };
    if (input.series.trim() === '') throw ctx.fail('unknown_series', 'series is blank.');
    const { area: world } = resolveSingleArea(WORLD_M49, ctx);
    const selection = resolveAreaSelection(input, ctx);
    const places = planPlaces(world, selection);
    const group = selection ? selection.group : world;

    const limit = serveCount(input.limit, LIMIT);
    if (limit.notice) ctx.enrich({ applied_limit: limit.value });
    const nextOffset = offset + limit.value;
    const pageOf = <Entry>(entries: readonly Entry[]): Entry[] => entries.slice(offset, nextOffset);
    /** `count` is the length of the longest list. */
    const more = (count: number) => nextOffset < count && { next_offset: nextOffset };
    const notify = (count: number, texts: readonly (string | undefined)[]): void => {
      const pastEnd =
        count > 0 && offset >= count
          ? `offset ${offset} is past the end: the longest list here has ${count} ${count === 1 ? 'entry' : 'entries'}.`
          : undefined;
      const notice = joinNotices(
        [
          noCountryNotice(places),
          expiredNotice(catalog),
          ...texts,
          change_in && !change ? CHANGE_IN_IGNORED : undefined,
          pastEnd,
          limit.notice,
        ].map((text) => text && escapeMarkdownInline(text)),
      );
      if (notice) ctx.enrich.notice(notice);
    };
    const asked: YearWindow = {
      ...(year !== undefined && { year }),
      ...(since_year !== undefined && { since_year }),
    };
    const toWindow = (window: YearWindow) => ({
      ...window,
      ...(change && { baseline_year: change.baselineYear }),
    });
    const withoutRanking = {
      ...(group && { members_of: group }),
      ...(change && { change_in: change.measure }),
      breakdown_used: {},
      not_ranked: [],
      not_ranked_total: 0,
      notes: [],
      order,
      reference: [],
      resolved_areas: selection?.resolved_areas ?? [],
      rows: [],
      sources: [],
      total_ranked: 0,
      unresolved_areas: selection?.unresolved_areas ?? [],
      window: toWindow(asked),
    };

    const call = createCallBudget(ctx, ctx.signal);
    const catalog = await getCatalogService().get(call);
    const { labels } = catalog;
    const pick = pickSeries(catalog, input.series);
    if (pick.kind === 'unknown') {
      const [target] = describeTargets([input.series]);
      throw ctx.fail(
        'unknown_series',
        target ?? `The source lists no series or indicator "${input.series}".`,
      );
    }
    if (pick.kind === 'several') {
      const { series } = pick;
      notify(series.length, [seriesChoiceNotice(pick)]);
      return {
        ...withoutRanking,
        ...more(series.length),
        outcome: 'choose_series' as const,
        citation: buildCitation({ series: [], sources: [] }),
        options: pageOf(series).map(({ code, title }) => ({ code, title })),
        options_total: series.length,
      };
    }

    const { indicator, info } = pick;
    const citation = buildCitation({ series: [info], sources: [] });
    if (info.state !== 'published') {
      const { same_indicator } = describeEmptySeries(catalog, info);
      notify(same_indicator.length, [
        unpublishedNotice(info, same_indicator.length > 0),
        missingLinksNotice(catalog, info.indicators),
      ]);
      return {
        ...withoutRanking,
        ...more(same_indicator.length),
        outcome: 'no_data' as const,
        citation,
        options: pageOf(same_indicator),
        options_total: same_indicator.length,
        series: toSeries(info, indicator, [], labels),
      };
    }

    const read = await getObservationService().readDecided(info.code, input.where, call);
    if (read.unmatched.length > 0) {
      const misses = read.unmatched;
      throw ctx.fail(
        'unknown_breakdown',
        misses.map((miss) => unknownCategoryText(info.code, miss)).join(' '),
        misses.some(({ available }) => available.length > 0)
          ? undefined
          : {
              recovery: {
                hint: 'Leave out of where what the series is not split by. sdg_describe_indicator with the series shows the dimensions and categories it has.',
              },
            },
      );
    }
    const { where } = input;
    const outcome = rankPlaces(places, read, {
      change,
      labels,
      order,
      title: info.title,
      where,
      window: asked,
    });
    const decided = {
      ...withoutRanking,
      breakdown_used: breakdownOf(read.decision.used, labels),
    };
    const published = [...read.rows.values()].flat().filter(hasValue);

    if (outcome.kind === 'category_needed') {
      const { choice } = outcome;
      const { options } = choice;
      notify(options.length, [
        categoryNotice(info.code, choice, places, read.coverage, { change, where }),
      ]);
      return {
        ...decided,
        ...more(options.length),
        outcome: 'category_needed' as const,
        citation,
        options: pageOf(options),
        options_total: options.length,
        series: toSeries(info, indicator, published, labels),
      };
    }
    if (outcome.kind === 'not_comparable') {
      notify(0, [notComparableNotice(info.code, outcome.cause)]);
      return {
        ...decided,
        outcome: 'not_comparable' as const,
        citation,
        options: [],
        options_total: 0,
        series: toSeries(info, indicator, published, labels),
      };
    }

    const { named, ranked, reference, unranked, window } = outcome.ranking;
    const page = pageOf(ranked);
    const years = yearsOf(ranked);
    const count = Math.max(ranked.length, unranked.length);
    const others = [
      ...reference,
      ...named.flatMap((place) => ('rank' in place ? place : (place.figure ?? []))),
    ];
    const shown = [...ranked, ...others].flatMap(figuresOf);
    const entries = toEntries(page, outcome.ranking, labels);
    notify(count, [
      nothingRankedNotice(info.code, outcome.ranking, places, read.coverage),
      aloneNotice(outcome.ranking, places, group),
      outsidersNotice(outcome.ranking, places, group),
      boundNotice(outcome.ranking, page),
      startsNotice(outcome.ranking),
      yearsNotice(outcome.ranking, years),
      comparabilityNotice(outcome.ranking),
      natureNotice(outcome.ranking, labels),
      membershipOfFigures(group),
    ]);
    return {
      ...decided,
      notes: entries.notes,
      reference: entries.reference,
      rows: entries.rows,
      sources: entries.sources,
      ...(named.length > 0 && { named: entries.named }),
      ...more(count),
      outcome: ranked.length > 0 ? ('ok' as const) : ('no_data' as const),
      citation: buildCitation({
        series: [info],
        sources: [...page, ...others].flatMap(figuresOf).flatMap(({ source }) => source ?? []),
      }),
      not_ranked: pageOf(unranked).map(toNotRanked),
      not_ranked_total: unranked.length,
      options: [],
      options_total: 0,
      series: toSeries(info, indicator, shown.length > 0 ? shown : published, labels),
      total_ranked: ranked.length,
      window: toWindow(window),
      ...(years && { years_in_ranking: years }),
    };
  },

  format(result) {
    const { not_ranked, options, reference, rows, series, total_ranked } = result;
    // With `year` sent, the figure that a change ends in need not be the latest there is.
    const end = result.window.year === undefined ? 'latest' : 'end';
    const more =
      result.next_offset === undefined ? '' : ` Next page: offset ${result.next_offset}.`;
    const parts = [
      `Outcome: ${result.outcome}. ${total_ranked === 0 ? 'No country is ranked.' : `${rows.length} of ${total_ranked} ranked countries on this page.`}${more}`,
      ...(series ? [renderSeries(series)] : []),
      renderScope(result),
      ...renderPlaces('Ranking', rows, end),
      ...renderPlaces('Countries named in areas', result.named ?? [], end),
      ...renderPlaces('To compare with, not ranked', reference, end),
      ...(result.not_ranked_total > 0
        ? [
            `### No rank (${not_ranked.length} of ${result.not_ranked_total} on this page)`,
            Array.from(
              Map.groupBy(not_ranked, ({ reason }) => reason).values(),
              renderNotRanked,
            ).join('\n'),
          ]
        : []),
      ...(result.options_total > 0
        ? [
            `### Options (${options.length} of ${result.options_total} on this page)`,
            options.map(renderOption).join('\n'),
          ]
        : []),
      renderAreaResolution(result.resolved_areas, result.unresolved_areas),
      renderTexts('Sources', result.sources),
      renderTexts('Notes', result.notes),
      `Cite as: ${escapeMarkdownInline(result.citation)}`,
    ];
    return [{ type: 'text', text: parts.filter((part) => part !== '').join('\n\n') }];
  },
});

function renderSeries(series: SeriesEntry): string {
  const { indicator, metadata_urls, state } = series;
  const facts = [
    `Indicator: ${indicator === null ? 'none' : escapeMarkdownInline(indicator)}`,
    `state: ${state}`,
    ...renderUnitFacts(series),
    ...(metadata_urls.length > 0 ? [`definition: ${renderPdfLinks(metadata_urls)}`] : []),
  ];
  return `### ${escapeMarkdownInline(series.code)} ${renderTitle(series.title)}\n\n${facts.join(' · ')}`;
}

/** What the ranking is of: order, places, years and category. */
function renderScope({
  breakdown_used,
  change_in,
  members_of,
  order,
  window,
  years_in_ranking,
}: {
  readonly breakdown_used: Breakdown;
  readonly change_in?: ChangeOrder['measure'] | undefined;
  readonly members_of?: AreaRef | undefined;
  readonly order: string;
  readonly window: {
    readonly baseline_year?: number | undefined;
    readonly since_year?: number | undefined;
    readonly year?: number | undefined;
  };
  readonly years_in_ranking?: { readonly newest: number; readonly oldest: number } | undefined;
}): string {
  const category = renderBreakdown(breakdown_used);
  return [
    `Order: ${order} first`,
    ...(members_of ? [`countries of: ${renderAreaRef(members_of)}`] : []),
    ...(window.year === undefined ? [] : [`year: ${window.year}`]),
    ...(window.since_year === undefined ? [] : [`latest figure since: ${window.since_year}`]),
    ...(window.baseline_year === undefined
      ? []
      : [
          `change since: ${window.baseline_year}, ${change_in === 'percent' ? 'in percent' : 'absolute'}`,
        ]),
    ...(years_in_ranking
      ? [`oldest figure: ${years_in_ranking.oldest}`, `newest figure: ${years_in_ranking.newest}`]
      : []),
    ...(category === '' ? [] : [`category used: ${category}`]),
  ].join(' · ');
}

function renderOption({ category, code, countries, dimension, title }: OptionEntry): string {
  const name = [
    ...(code === undefined ? [] : [`**${escapeMarkdownInline(code)}**`]),
    ...(dimension === undefined ? [] : [`${dimension}:`]),
    ...(category === undefined ? [] : [`**${escapeMarkdownInline(category)}**`]),
    ...(title === undefined ? [] : [renderTitle(title)]),
  ].join(' ');
  return `- ${name}${countries === undefined ? '' : `, countries: ${countries}`}`;
}
