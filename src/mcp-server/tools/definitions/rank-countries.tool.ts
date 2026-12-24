/**
 * @fileoverview `sdg_rank_countries`: countries in order of one series, beside the published World and
 * regional figures, with the reason for every country that has no rank.
 * @module mcp-server/tools/definitions/rank-countries.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { escapeMarkdownInline, markdownLink } from '@cyanheads/mcp-ts-core/utils';
import { createCallBudget } from '@/services/call-budget.js';
import { describeEmptySeries, getCatalogService } from '@/services/sdg/catalog.js';
import { breakdownOf, hasValue, notesOf, toFigure, unitOf } from '@/services/sdg/figures.js';
import { findIndicator } from '@/services/sdg/framework.js';
import { getObservationService } from '@/services/sdg/observations.js';
import {
  type AreaRef,
  areaRefShape,
  type Breakdown,
  breakdownShape,
  figureShape,
  resolvedAreaShape,
  type Text,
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
import { type CountSpec, countInput, serveCount } from '../limit-clamp.js';
import {
  categoryNotice,
  natureNotice,
  noCountryNotice,
  notComparableNotice,
  nothingRankedNotice,
  seriesChoiceNotice,
  unknownCategoryText,
  unpublishedNotice,
  yearsNotice,
} from '../rank-countries-notices.js';
import {
  type PlaceFigure,
  pickSeries,
  planPlaces,
  RANK_ORDERS,
  type RankedFigure,
  rankPlaces,
  UNRANKED_REASONS,
  type UnrankedPlace,
} from '../rank-countries-selection.js';
import {
  buildCitation,
  createTextList,
  joinNotices,
  renderAreaRef,
  renderAreaResolution,
  renderBreakdown,
  renderFigureTable,
  renderTexts,
} from '../render.js';

const WORLD_M49 = '1';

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

const placeShape = {
  area: z.string().describe('Name of the place as the source writes it.'),
  m49: z.string().describe('M49 code of the place.'),
};

/** A figure and what the source publishes with it. */
const citedFigureShape = {
  ...figureShape,
  source_id: z
    .number()
    .int()
    .optional()
    .describe('Entry of sources this figure comes from. Absent when the source names none.'),
  note_ids: z
    .array(z.number().int())
    .describe('Entries of notes published with this figure. Empty when there are none.'),
};

const rowSchema = z
  .object({
    rank: z
      .number()
      .int()
      .describe(
        'Place in the order. Equal figures share a rank and the next one is skipped. A published bound such as "<2.5" ranks as the number it names.',
      ),
    ...placeShape,
    iso3: z
      .string()
      .optional()
      .describe('ISO 3166-1 alpha-3 code. Absent for a place that has none.'),
    ...citedFigureShape,
  })
  .describe('One country.');
type RowEntry = z.infer<typeof rowSchema>;

const referenceSchema = z
  .object({ ...placeShape, ...citedFigureShape })
  .describe('One place that is not ranked.');
type ReferenceEntry = z.infer<typeof referenceSchema>;

const notRankedSchema = z
  .object({
    ...placeShape,
    reason: z
      .enum(UNRANKED_REASONS)
      .describe(
        'outside_window: it has figures, but none in the years of the ranking. only_other_categories: the source lists it for this series, but not in the category ranked. no_data: the source does not list it, or lists it without any figure.',
      ),
    last_year: z
      .number()
      .int()
      .optional()
      .describe('Newest year with a figure. Present when reason is outside_window.'),
    source_note: z
      .string()
      .optional()
      .describe("The source's own words on the missing figure, when it gives any."),
  })
  .describe('One place without a figure to rank or compare.');
type NotRankedEntry = z.infer<typeof notRankedSchema>;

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
      .describe('Countries asked for with a figure in this category. Absent when not counted.'),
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
  const units = new Set(rows.map((row) => unitOf(row, labels)));
  const basePeriods = new Set(rows.flatMap(({ basePeriod }) => basePeriod ?? []));
  return {
    code: info.code,
    title: info.title,
    indicator,
    state: info.state,
    ...(units.size > 0 && { unit: [...units].join('; ') }),
    ...(basePeriods.size > 0 && { base_period: [...basePeriods].join('; ') }),
    metadata_urls: indicator === null ? [] : [...(findIndicator(indicator)?.metadataUrls ?? [])],
  };
}

/** The figures of a page, with the sources and notes they point at. */
function toFigures(
  page: readonly RankedFigure[],
  compared: readonly PlaceFigure[],
  labels: Labels,
): { notes: Text[]; reference: ReferenceEntry[]; rows: RowEntry[]; sources: Text[] } {
  const notes = createTextList();
  const sources = createTextList();
  const toEntry = ({ area, observation }: PlaceFigure): ReferenceEntry => ({
    area: area.name,
    m49: area.m49,
    ...toFigure(observation, labels),
    ...(observation.source !== undefined && { source_id: sources.idOf(observation.source) }),
    note_ids: notesOf(observation).map((note) => notes.idOf(note)),
  });
  const rows = page.map(({ rank, ...figure }) => ({
    rank,
    ...(figure.area.iso3 !== undefined && { iso3: figure.area.iso3 }),
    ...toEntry(figure),
  }));
  const reference = compared.map(toEntry);
  return { notes: notes.list(), reference, rows, sources: sources.list() };
}

function toNotRanked({ area, lastYear, reason, sourceNote }: UnrankedPlace): NotRankedEntry {
  return {
    area: area.name,
    m49: area.m49,
    reason,
    ...(lastYear !== undefined && { last_year: lastYear }),
    ...(sourceNote !== undefined && { source_note: sourceNote }),
  };
}

/** First and last year among the ranked figures of every page. */
function yearsOf(ranked: readonly RankedFigure[]): { newest: number; oldest: number } | undefined {
  if (ranked.length === 0) return;
  const years = ranked.map(({ observation }) => observation.year);
  return { newest: Math.max(...years), oldest: Math.min(...years) };
}

export const rankCountriesTool = tool('sdg_rank_countries', {
  description:
    'Order countries by one official SDG measure, highest or lowest first: the whole world, a region or group such as Sub-Saharan Africa or the least developed countries, or a list of countries you name. Shows each country\'s figure, its year and its source, the published World or regional figure for comparison, and the countries left out, with the reason and the last year each has. Use it for questions such as "Where is under-5 mortality highest?" Use sdg_query_data for one country\'s trend or breakdowns.',
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: true },
  input: z.object({
    series: z
      .string()
      .describe(
        'A series code such as SH_DYN_MORT, or the number of an indicator such as 2.1.1, as sdg_search_indicators returns them. For an indicator with several published series the answer is the list to pick from.',
      ),
    areas: areaListInput(
      'Rank only these countries. A region or group named here is shown beside the ranking, never ranked: send it in members_of to rank its countries.',
    ),
    members_of: z
      .string()
      .optional()
      .describe(
        'Rank the countries of this region or group, such as Sub-Saharan Africa. Adds to areas. With neither, every country of the world is ranked.',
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
        "Each country's latest figure in or after this year, such as 2020. Without year and since_year, it starts 5 years before the newest figure among the countries asked for.",
      ),
    where: whereInput,
    order: z
      .enum(RANK_ORDERS)
      .default('highest')
      .describe('Which figure has rank 1. High is not always good: it depends on the measure.'),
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
  output: z.object({
    outcome: z
      .enum(['ok', 'category_needed', 'choose_series', 'not_comparable', 'no_data'])
      .describe(
        'ok: countries are ranked. category_needed: the measure is ranked by one category at a time, so pick from options and send where. choose_series: the indicator has several series, so pick from options. not_comparable: the figures cannot be put in order. no_data: no country asked for has a figure, and not_ranked or notice says why.',
      ),
    series: seriesSchema.optional().describe('The series ranked. Absent for choose_series.'),
    members_of: z
      .object(areaRefShape)
      .optional()
      .describe('The region or group whose countries are ranked. Absent when only areas was sent.'),
    order: z.enum(RANK_ORDERS).describe('Which figure has rank 1.'),
    window: z
      .object({
        year: z.number().int().optional().describe('The one year figures are taken from.'),
        since_year: z
          .number()
          .int()
          .optional()
          .describe("First year figures are taken from. Each country's latest one counts."),
      })
      .describe('Years of the ranking. Empty when none were sent and nothing was ranked.'),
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
      .describe('Years of the ranked figures, on all pages. Absent when nothing is ranked.'),
    options: z
      .array(optionSchema)
      .describe(
        'What to send next. For choose_series, series of the indicator. For category_needed, categories by dimension, those with the most countries first. For no_data on a series without any figure, published series of the same indicator. Paged by the same limit and offset.',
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
      .describe('Places listed under another name than the one sent.'),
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
        'Use one of the categories listed in the message, or call sdg_describe_indicator with include all_categories for all of them.',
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
    const { offset, order, since_year, year } = input;
    if (year !== undefined && since_year !== undefined) {
      throw ctx.fail(
        'year_conflict',
        `year ${year} and since_year ${since_year} ask for two different rankings.`,
      );
    }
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
          ? `offset ${offset} is past the end: the longest list here has ${count} entries.`
          : undefined;
      const notice = joinNotices(
        [noCountryNotice(places), ...texts, pastEnd, limit.notice].map(
          (text) => text && escapeMarkdownInline(text),
        ),
      );
      if (notice) ctx.enrich.notice(notice);
    };
    const withoutRanking = {
      ...(group && { members_of: group }),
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
      window: {
        ...(year !== undefined && { year }),
        ...(since_year !== undefined && { since_year }),
      },
    };

    const call = createCallBudget(ctx, ctx.signal);
    const catalog = await getCatalogService().get(call);
    const { labels } = catalog;
    const pick = pickSeries(catalog, input.series);
    if (pick.kind === 'unknown') {
      throw ctx.fail(
        'unknown_series',
        `The source lists no series or indicator "${input.series}".`,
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
      notify(same_indicator.length, [unpublishedNotice(info, same_indicator.length > 0)]);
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
      const texts = read.unmatched.map((miss) => unknownCategoryText(info.code, miss, labels));
      throw ctx.fail('unknown_breakdown', texts.join(' '));
    }
    const { where } = input;
    const outcome = rankPlaces(places, read, {
      labels,
      order,
      where,
      window: withoutRanking.window,
    });
    const decided = {
      ...withoutRanking,
      breakdown_used: breakdownOf(read.decision.used, labels),
    };
    const published = [...read.rows.values()].flat().filter(hasValue);

    if (outcome.kind === 'category_needed') {
      const { choice } = outcome;
      const { options } = choice;
      notify(options.length, [categoryNotice(info.code, choice, places, read.coverage, where)]);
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
      notify(0, [notComparableNotice(info.code, outcome.isNational)]);
      return {
        ...decided,
        outcome: 'not_comparable' as const,
        citation,
        options: [],
        options_total: 0,
        series: toSeries(info, indicator, published, labels),
      };
    }

    const { ranked, reference, unranked, window } = outcome.ranking;
    const page = pageOf(ranked);
    const years = yearsOf(ranked);
    const count = Math.max(ranked.length, unranked.length);
    const shown = [...ranked, ...reference].map(({ observation }) => observation);
    notify(count, [
      nothingRankedNotice(info.code, outcome.ranking, places, read.coverage),
      yearsNotice(outcome.ranking, years),
      natureNotice(outcome.ranking, labels),
    ]);
    return {
      ...decided,
      ...toFigures(page, reference, labels),
      ...more(count),
      outcome: ranked.length > 0 ? ('ok' as const) : ('no_data' as const),
      citation: buildCitation({
        series: [info],
        sources: [...page, ...reference].flatMap(({ observation }) => observation.source ?? []),
      }),
      not_ranked: pageOf(unranked).map(toNotRanked),
      not_ranked_total: unranked.length,
      options: [],
      options_total: 0,
      series: toSeries(info, indicator, shown.length > 0 ? shown : published, labels),
      total_ranked: ranked.length,
      window,
      ...(years && { years_in_ranking: years }),
    };
  },

  format(result) {
    const { not_ranked, options, reference, rows, series, total_ranked } = result;
    const more =
      result.next_offset === undefined ? '' : ` Next page: offset ${result.next_offset}.`;
    const parts = [
      `Outcome: ${result.outcome}. ${total_ranked === 0 ? 'No country is ranked.' : `${rows.length} of ${total_ranked} ranked countries on this page.`}${more}`,
      ...(series ? [renderSeries(series)] : []),
      renderScope(result),
      ...renderPlaceTable('Ranking', rows),
      ...renderPlaceTable('To compare with, not ranked', reference),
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

const renderTitle = (title: string | null): string =>
  title === null ? '(no title published)' : escapeMarkdownInline(title);

function renderSeries(series: SeriesEntry): string {
  const { base_period, indicator, metadata_urls, state, unit } = series;
  const facts = [
    `Indicator: ${indicator === null ? 'none' : escapeMarkdownInline(indicator)}`,
    `state: ${state}`,
    ...(unit === undefined ? [] : [`unit: ${escapeMarkdownInline(unit)}`]),
    ...(base_period === undefined ? [] : [`base period: ${escapeMarkdownInline(base_period)}`]),
    ...(metadata_urls.length > 0
      ? [
          `definition: ${metadata_urls.map((url) => markdownLink(url.slice(url.lastIndexOf('/') + 1), url)).join(', ')}`,
        ]
      : []),
  ];
  return `### ${escapeMarkdownInline(series.code)} ${renderTitle(series.title)}\n\n${facts.join(' · ')}`;
}

/** What the ranking is of: order, places, years and category. */
function renderScope({
  breakdown_used,
  members_of,
  order,
  window,
  years_in_ranking,
}: {
  readonly breakdown_used: Breakdown;
  readonly members_of?: AreaRef | undefined;
  readonly order: string;
  readonly window: { readonly since_year?: number | undefined; readonly year?: number | undefined };
  readonly years_in_ranking?: { readonly newest: number; readonly oldest: number } | undefined;
}): string {
  const category = renderBreakdown(breakdown_used);
  return [
    `Order: ${order} first`,
    ...(members_of ? [`countries of: ${renderAreaRef(members_of)}`] : []),
    ...(window.year === undefined ? [] : [`year: ${window.year}`]),
    ...(window.since_year === undefined ? [] : [`latest figure since: ${window.since_year}`]),
    ...(years_in_ranking
      ? [`oldest figure: ${years_in_ranking.oldest}`, `newest figure: ${years_in_ranking.newest}`]
      : []),
    ...(category === '' ? [] : [`category used: ${category}`]),
  ].join(' · ');
}

type PlaceEntry = ReferenceEntry & Partial<Pick<RowEntry, 'iso3' | 'rank'>>;

/** What an entry says besides the figure, by column heading. */
const LEAD_COLUMNS: readonly (readonly [heading: string, read: (entry: PlaceEntry) => string])[] = [
  ['Rank', ({ rank }) => String(rank ?? '')],
  ['Place', ({ area }) => area],
  ['M49', ({ m49 }) => m49],
  ['ISO3', ({ iso3 }) => iso3 ?? ''],
  ['Source id', ({ source_id }) => String(source_id ?? '')],
  ['Note ids', ({ note_ids }) => note_ids.join(', ')],
];

/** Heading and table, without the columns that are blank in every row. */
function renderPlaceTable(heading: string, entries: readonly PlaceEntry[]): string[] {
  if (entries.length === 0) return [];
  const columns = LEAD_COLUMNS.filter(([, read]) => entries.some((entry) => read(entry) !== ''));
  const table = entries.map((entry) => ({
    figure: entry,
    lead: new Map(columns.map(([name, read]) => [name, read(entry)])),
  }));
  return [`### ${heading}`, renderFigureTable(table)];
}

/** Entries of one reason: in a row when there is little to say, else one line each. */
function renderNotRanked(entries: readonly NotRankedEntry[]): string {
  const [first] = entries;
  if (!first) return '';
  const places = entries.map(({ area, last_year, m49, source_note }) =>
    [
      escapeMarkdownInline(`${area} (M49 ${m49})`),
      ...(last_year === undefined ? [] : [`last figure ${last_year}`]),
      ...(source_note === undefined ? [] : [`source: ${escapeMarkdownInline(source_note)}`]),
    ].join(', '),
  );
  return entries.some(({ source_note }) => source_note !== undefined)
    ? [`- ${first.reason}:`, ...places.map((place) => `    - ${place}`)].join('\n')
    : `- ${first.reason}: ${places.join('; ')}`;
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
