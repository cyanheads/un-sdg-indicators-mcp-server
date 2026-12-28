/**
 * @fileoverview `sdg_query_data`: figures for chosen series, places and years, with the gaps between
 * them and the reason for everything that is not there.
 * @module mcp-server/tools/definitions/query-data.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { CanvasIdSchema } from '@cyanheads/mcp-ts-core/canvas';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { escapeMarkdownInline } from '@cyanheads/mcp-ts-core/utils';
import { readRegistrationConfig } from '@/config/server-config.js';
import { createCallBudget } from '@/services/call-budget.js';
import { getCanvasStore } from '@/services/canvas/canvas-store.js';
import { findArea } from '@/services/sdg/areas.js';
import { describeEmptySeries, getCatalogService } from '@/services/sdg/catalog.js';
import { listOf } from '@/services/sdg/english.js';
import { notesOf, toFigure, unitFields } from '@/services/sdg/figures.js';
import { describeTargets, findIndicator, findTarget } from '@/services/sdg/framework.js';
import { changeBetween, comparabilityOf } from '@/services/sdg/headline.js';
import { getObservationService } from '@/services/sdg/observations.js';
import {
  breakdownShape,
  changeShape,
  comparabilityShape,
  emptySeriesShape,
  figureShape,
  reachShape,
  resolvedAreaShape,
  type Text,
  textShape,
  unresolvedAreaShape,
  whereInput,
} from '@/services/sdg/shapes.js';
import {
  BREAKDOWN_NAMES,
  type Catalog,
  DIMENSION_IDS,
  DIMENSION_NAMES,
  type Labels,
  type SeriesInfo,
} from '@/services/sdg/types.js';
import { areaListInput, resolveAreaSelection } from '../area-inputs.js';
import { expiredNotice, missingLinksNotice } from '../catalog-notices.js';
import { membershipOfFigures } from '../group-membership.js';
import { type CountSpec, countInput, serveCount } from '../limit-clamp.js';
import {
  choiceNotice,
  comparisonNotice,
  deferralNotice,
  emptySeriesNotice,
  gapCoverageNotice,
  gapNotice,
  nothingFoundNotice,
  stagingNotice,
  unknownCategoryText,
  unsplitNotice,
} from '../query-data-notices.js';
import {
  type AnswerLine,
  type AskedSeries,
  answerPairs,
  availableBreakdowns,
  type Gap,
  MAX_PAIRS,
  MAX_SERIES,
  MAX_SERIES_INPUTS,
  MAX_SERIES_PER_NUMBER,
  MISSING_REASONS,
  type PairAnswer,
  planSeries,
  rowsOf,
  type SelectedRow,
  type YearChoice,
} from '../query-data-selection.js';
import { toStagedRows } from '../query-data-staging.js';
import {
  breakdownText,
  buildCitation,
  createTextList,
  type FigureRow,
  joinNotices,
  renderAreaResolution,
  renderBreakdown,
  renderChange,
  renderComparability,
  renderEmptySeries,
  renderFigureTable,
  renderPdfLinks,
  renderSeriesName,
  renderTexts,
  renderTitle,
  renderUnitFacts,
} from '../render.js';

/** The most exact years one call names. */
const MAX_YEARS = 200;

const LIMIT: CountSpec = {
  cap: 5000,
  defaultValue: 100,
  description: 'Rows to return. Also limits the entries of missing and the alternatives per entry.',
  name: 'limit',
};

const seriesSchema = z
  .object({
    code: z.string().describe('Series code.'),
    title: z.string().nullable().describe('Series title. Null when the source publishes none.'),
    indicator: z
      .string()
      .nullable()
      .describe('Official indicator number. Null when the source ties the series to none.'),
    unit: z
      .string()
      .optional()
      .describe('Unit of value, lower and upper. Absent when no page has a row of the series.'),
    base_period: z
      .string()
      .optional()
      .describe(
        'Year or years an index or a constant price is relative to. Absent when the series has none or no row.',
      ),
    no_total_for: z
      .array(z.enum(BREAKDOWN_NAMES))
      .describe(
        'Dimensions without an overall figure in some place, so that every category is a row.',
      ),
    updated: z
      .string()
      .optional()
      .describe(
        'Latest date the source updated any figure of the series in this answer, as YYYY-MM-DD. Absent when no page has a row of the series.',
      ),
    metadata_urls: z
      .array(z.string())
      .describe(
        'Official definitions of the indicator, as PDF. Empty when the source ties the series to none.',
      ),
  })
  .describe('One series.');
type SeriesEntry = z.infer<typeof seriesSchema>;

const breakdownSchema = z.object(breakdownShape);

const rowSchema = z
  .object({
    series: z.string().describe('Series code.'),
    area: z.string().describe('Name of the place as the source writes it.'),
    m49: z.string().describe('M49 code of the place.'),
    breakdown: breakdownSchema.describe('Categories of this figure. Empty for the overall figure.'),
    ...figureShape,
    source_id: z
      .number()
      .int()
      .optional()
      .describe('Entry of sources this figure comes from. Absent when the source names none.'),
    note_ids: z
      .array(z.number().int())
      .describe('Entries of notes published with this figure. Empty when there are none.'),
  })
  .describe('One figure.');
type RowEntry = z.infer<typeof rowSchema>;

const lineSchema = z
  .object({
    series: z.string().describe('Series code.'),
    m49: z.string().describe('M49 code of the place.'),
    breakdown: breakdownSchema.describe('Categories of the line. Empty for the overall figure.'),
    years_covered: z
      .object(reachShape)
      .describe('First and last year with a value, within the years asked for.'),
    years_without_value: z
      .array(z.number().int())
      .describe(
        'Years with no published value. Not zero, only unpublished. With years, every requested year without a figure. Otherwise only within the catalogue, from start_year or the first value to end_year or the last value. The notice names any excluded years.',
      ),
    change: z
      .object(changeShape)
      .optional()
      .describe(
        'From the first to the last value. Absent for a single value, when either is a published bound or range, when the two differ in unit or base period, and when they are codes that the title or a note explains, such as 1 for yes.',
      ),
    comparability: z
      .array(z.object(comparabilityShape).describe('One difference or break.'))
      .describe(
        'What differs between the first and the last value, or breaks between them. Empty when nothing does.',
      ),
  })
  .describe('One line of figures over time: a series, a place and a breakdown.');
type LineEntry = z.infer<typeof lineSchema>;

const missingSchema = z
  .object({
    series: z.string().describe('Series code.'),
    area: z.string().describe('Name of the place as the source writes it.'),
    m49: z.string().describe('M49 code of the place.'),
    breakdown: breakdownSchema
      .optional()
      .describe(
        'The line without a figure when others have one. Empty for the overall line. Absent when the whole series and place lack a figure.',
      ),
    reason: z
      .enum(MISSING_REASONS)
      .describe(
        'no_data: nothing is published for this place or the indicated line. no_value_in_years: nothing in the years asked for. no_headline_row: only categories, with no overall figure. no_such_category: nothing for the categories in where.',
      ),
    years_available: z
      .object(reachShape)
      .optional()
      .describe('First and last year with a value. Present when reason is no_value_in_years.'),
    available_breakdowns: z
      .array(
        z
          .object({
            breakdown: breakdownSchema.describe('Categories. Empty for the overall figure.'),
            last_year: z.number().int().describe('Last year with a value.'),
          })
          .describe('One combination that has figures.'),
      )
      .optional()
      .describe(
        'First combinations with figures for this place, up to limit. For no_headline_row, all dimensions. For no_such_category, only the dimensions named in where.',
      ),
    available_breakdowns_total: z
      .number()
      .int()
      .optional()
      .describe(
        'Distinct combinations before applying limit. Present with available_breakdowns. For a shortened list, follow notice to look up full combinations.',
      ),
    source_note: z
      .string()
      .optional()
      .describe("The source's own words on the missing figure, when it gives any."),
  })
  .describe('One series or line without a figure for one place.');
type MissingEntry = z.infer<typeof missingSchema>;

/** Unit, base period and dates as the rows of the whole answer have them, not only those of the page. */
function toSeries(
  { indicator, info }: AskedSeries,
  answers: readonly PairAnswer[],
  labels: Labels,
): SeriesEntry {
  const own = answers.flatMap((answer) =>
    answer.kind === 'figures' && answer.series.info.code === info.code ? [answer] : [],
  );
  const rows = own.flatMap(({ lines }) => lines.flatMap(({ figures }) => figures));
  const noTotalFor = new Set(own.flatMap(({ decision }) => decision.noTotalFor));
  const updated = rows
    .map((row) => row.updated)
    .sort()
    .at(-1);
  return {
    code: info.code,
    title: info.title,
    indicator,
    ...unitFields(rows, labels),
    no_total_for: DIMENSION_IDS.filter((id) => noTotalFor.has(id)).map((id) => DIMENSION_NAMES[id]),
    ...(updated ? { updated } : {}),
    metadata_urls: indicator === null ? [] : [...(findIndicator(indicator)?.metadataUrls ?? [])],
  };
}

/** The rows of a page, with the sources and notes they point at. */
function toRows(
  page: readonly SelectedRow[],
  labels: Labels,
): { notes: Text[]; rows: RowEntry[]; sources: Text[] } {
  const notes = createTextList();
  const sources = createTextList();
  const rows = page.map(({ line, observation }) => ({
    series: line.series.info.code,
    area: line.area.name,
    m49: line.area.m49,
    breakdown: line.breakdown,
    ...toFigure(observation, labels),
    ...(observation.source !== undefined && { source_id: sources.idOf(observation.source) }),
    note_ids: notesOf(observation).map((note) => notes.idOf(note)),
  }));
  return { notes: notes.list(), rows, sources: sources.list() };
}

function toLine(line: AnswerLine, years: YearChoice, catalog: Catalog): LineEntry {
  const { area, breakdown, figures, first, last, series, span } = line;
  const change = changeBetween(first, last, catalog.labels, series.info.title);
  const published = new Set(figures.map(({ year }) => year));
  return {
    series: series.info.code,
    m49: area.m49,
    breakdown,
    years_covered: { first_year: first.year, last_year: last.year },
    years_without_value: yearsToCheck(line, years, catalog).filter((year) => !published.has(year)),
    ...(change && { change }),
    comparability: [...comparabilityOf(span, catalog.labels)],
  };
}

/** The years a line answers for, with a value or without. */
function yearsToCheck(
  { first, last }: AnswerLine,
  years: YearChoice,
  catalog: Catalog,
): readonly number[] {
  if (years.kind === 'exact') return years.years;
  // No year outside the source's own span can have a value, and the ends asked for may be any number.
  const from = Math.max(years.start ?? first.year, catalog.years.first);
  const to = Math.min(years.end ?? last.year, catalog.years.last);
  return Array.from({ length: Math.max(0, to - from + 1) }, (_, index) => from + index);
}

function toMissing(
  { area, series, gap }: Pick<PairAnswer, 'area' | 'series'> & { gap: Gap },
  labels: Labels,
  limit: number,
): MissingEntry {
  const { available, breakdown, reason, sourceNote, years } = gap;
  return {
    series: series.info.code,
    area: area.name,
    m49: area.m49,
    reason,
    ...(breakdown && { breakdown }),
    ...(years && { years_available: years }),
    ...(available && availableBreakdowns(available, labels, limit)),
    ...(sourceNote !== undefined && { source_note: sourceNote }),
  };
}

/** Names the series of the page, or on a page without rows every one the answer speaks of. */
function citationOf(page: readonly SelectedRow[], spokenOf: readonly SeriesInfo[]): string {
  const shown = new Set(page.map(({ line }) => line.series.info));
  return buildCitation({
    series: shown.size > 0 ? [...shown] : spokenOf,
    sources: page.flatMap(({ observation }) => observation.source ?? []),
  });
}

const inputSchema = z.object({
  series: z
    .array(z.string())
    .min(1)
    .max(MAX_SERIES_INPUTS)
    .describe(
      `Up to ${MAX_SERIES_INPUTS} series codes such as SH_STA_MORT or indicator numbers such as 3.1.1, as sdg_search_indicators returns them. A number stands for all its published series; with more than ${MAX_SERIES_PER_NUMBER} of them the answer is the list to pick from. One call reads at most ${MAX_SERIES} series and ${MAX_PAIRS} combinations of series and place, and lists the rest in deferred_series.`,
    ),
  areas: areaListInput(
    'Countries, regions or groups, each for its own published figure. Send this, members_of or both.',
  ),
  members_of: z
    .string()
    .optional()
    .describe(
      'A region or group, such as Sub-Saharan Africa or World, for the countries in it. Adds to areas. Left out: only the places in areas. sdg_list_reference with topic area_groups lists the groups, and with a country in filter those it belongs to.',
    ),
  start_year: z
    .number()
    .int()
    .optional()
    .describe(
      'First year wanted, such as 2015. Left out: from the first figure there is. Gap checks start no earlier than the catalogue.',
    ),
  end_year: z
    .number()
    .int()
    .optional()
    .describe(
      'Last year wanted, such as 2023. Left out: up to the newest figure there is. Gap checks stop at the end of the catalogue.',
    ),
  years: z
    .array(z.number().int())
    .max(MAX_YEARS)
    .optional()
    .describe(
      `Exact years, such as [2000, 2023], to compare points in time without the years between, at most ${MAX_YEARS}. Send it in place of start_year, end_year and latest_only. Each is matched with the year of a figure, not with its period_covered. No other year stands in for one without a figure: to find the nearest that has one, send start_year and end_year.`,
    ),
  latest_only: z
    .boolean()
    .default(false)
    .describe('Only the newest value per series, place and breakdown, within the years wanted.'),
  breakdown: z
    .array(z.enum([...BREAKDOWN_NAMES, 'all']))
    .default([])
    .describe(
      'Dimensions to split by, such as ["sex", "age"], or ["all"] for every one. Empty gives the overall figure. A split also returns the total where one is published.',
    ),
  where: whereInput,
  stage: z
    .boolean()
    .default(false)
    .describe(
      'Also put every selected row, not only this page, in a SQL table for sdg_dataframe_query. Each call with it makes a new table, so leave it out to page on.',
    ),
  canvas_id: z
    .union([z.literal(''), CanvasIdSchema])
    .optional()
    .describe(
      'With stage: the canvas_id of an earlier call, to put the new table beside the ones staged there, so that SQL can join them. Left out: a new canvas.',
    ),
  limit: countInput(LIMIT),
  offset: z
    .number()
    .int()
    .min(0)
    .default(0)
    .describe('Rows, and entries of missing, to skip. Send next_offset here.'),
});

const outputSchema = z.object({
  outcome: z
    .enum(['ok', 'choose_series', 'no_data'])
    .describe(
      'ok: there are figures. choose_series: a number stands for too many series, so pick from options. no_data: there is no figure, and missing or series_without_data says why.',
    ),
  series: z.array(seriesSchema).describe('The series read, on every page.'),
  rows: z
    .array(rowSchema)
    .describe('Figures by series, place, breakdown and year, in the order asked.'),
  lines: z
    .array(lineSchema)
    .describe(
      'For each line of figures over time, its change, comparability and years without a value, on the page where its first row is. Empty with latest_only.',
    ),
  sources: z
    .array(z.object(textShape).describe('One source.'))
    .describe('Where the rows on this page come from. Numbered afresh on each page.'),
  notes: z
    .array(z.object(textShape).describe('One comment.'))
    .describe('Comments the source attaches to rows on this page. Numbered afresh on each page.'),
  missing: z
    .array(missingSchema)
    .describe(
      'Series and places without a figure, or individual lines with only placeholders beside lines with figures. Paged by the same limit and offset.',
    ),
  missing_total: z.number().int().describe('Entries of missing, on all pages.'),
  series_without_data: z
    .array(z.object(emptySeriesShape).describe('One series.'))
    .describe(
      'Series asked for that the source lists with no figure for any place. Not repeated in missing.',
    ),
  resolved_areas: z
    .array(z.object(resolvedAreaShape).describe('One place.'))
    .describe('Places sent as a code or under another name, with the name the source uses.'),
  unresolved_areas: z
    .array(z.object(unresolvedAreaShape).describe('One input.'))
    .describe('Places that could not be settled. Nothing was read for them.'),
  unknown_series: z
    .array(z.string())
    .describe("Entries of series that are not in the source's list."),
  deferred_series: z
    .array(z.string())
    .describe('Series not read, or not in full, in this call. Send them in the next one.'),
  options: z
    .array(
      z
        .object({
          indicator: z.string().describe('The indicator number sent.'),
          code: z.string().describe('Series code to send in series.'),
          title: z
            .string()
            .nullable()
            .describe('Series title. Null when the source publishes none.'),
        })
        .describe('One series.'),
    )
    .describe('For choose_series: every series to pick from. Otherwise empty.'),
  total: z.number().int().describe('Rows on all pages.'),
  next_offset: z
    .number()
    .int()
    .optional()
    .describe('Present while rows or missing have more entries.'),
  staged: z
    .object({
      canvas_id: z
        .string()
        .describe(
          'Canvas that holds the table, for the sdg_dataframe tools and for canvas_id here. Keep it: nothing lists canvases.',
        ),
      table: z.string().describe('Name of the table in SQL.'),
      row_count: z.number().int().describe('Rows in the table: every selected row, on all pages.'),
      expires_at: z
        .string()
        .describe(
          'Scheduled expiry in ISO 8601. Using the canvas can extend it up to its lifetime limit. An unauthenticated HTTP server at capacity can reclaim an idle canvas sooner.',
        ),
    })
    .optional()
    .describe('The SQL table. Only with stage, and absent when there is no figure to stage.'),
  citation: z.string().describe('How to cite the figures on this page.'),
});

const { stagingEnabled } = readRegistrationConfig();

/** Typed as either schema, because a plain conditional would keep only the fields that both have. */
const whetherStaging = <On, Off>(on: On, off: Off): On | Off => (stagingEnabled ? on : off);

export const queryDataTool = tool('sdg_query_data', {
  description: `Get official SDG figures for the measures, places and years you choose. Use it to follow a trend, compare two years or a few places, or split a figure by sex, age, urban or rural, wealth or education. Takes series codes or indicator numbers from sdg_search_indicators or sdg_get_area_profile. Names the source of each figure, the years with no published value, and the places and series that have none. Use sdg_rank_countries to put countries in order.${stagingEnabled ? ' For a large set, send stage true and use sdg_dataframe_query instead of reading every row.' : ''}`,
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: true },
  input: whetherStaging(inputSchema, inputSchema.omit({ canvas_id: true, stage: true })),
  // Not `region` or `group`: either can mean its own figure, in `areas`, or its countries, in `members_of`.
  inputAliases: {
    indicator: 'series',
    indicators: 'series',
    area: 'areas',
    countries: 'areas',
    country: 'areas',
    since_year: 'start_year',
  },
  output: whetherStaging(outputSchema, outputSchema.omit({ staged: true })),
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
      reason: 'area_required',
      code: JsonRpcErrorCode.ValidationError,
      when: 'Neither areas nor members_of names a place',
      recovery: 'Add areas, or members_of with a region such as World.',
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
      recovery:
        'Call sdg_list_reference with topic areas and a filter to find the name or code. For a city, send its country in areas and the city as place in where.',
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
      when: "No entry in series is in the source's list",
      recovery: 'Call sdg_search_indicators with plain words to find the code.',
    },
    {
      reason: 'unknown_breakdown',
      code: JsonRpcErrorCode.ValidationError,
      when: 'A category in where that no requested series has',
      recovery:
        'Use one of the categories listed in the message, or call sdg_describe_indicator with include all_categories for all of them. For place, name the country in its areas too.',
    },
    {
      reason: 'invalid_years',
      code: JsonRpcErrorCode.ValidationError,
      when: 'start_year is after end_year',
      recovery: 'Swap start_year and end_year, or drop one.',
    },
    {
      reason: 'conflicting_years',
      code: JsonRpcErrorCode.ValidationError,
      when: 'years is sent with start_year, end_year or latest_only',
      recovery:
        'For exact years drop start_year, end_year and latest_only. For a range or the newest value drop years.',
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
      recovery: 'Send the call again with fewer series or places; what already arrived is kept.',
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
    ...(stagingEnabled
      ? ([
          {
            reason: 'canvas_unavailable',
            code: JsonRpcErrorCode.ServiceUnavailable,
            when: 'stage when the SQL engine failed to load',
            recovery: 'Send the call without stage and page through rows with offset.',
          },
          {
            reason: 'canvas_not_found',
            code: JsonRpcErrorCode.NotFound,
            when: 'canvas_id is unknown or has expired',
            recovery: 'Send the call without canvas_id to start a new canvas.',
            thrownBy: 'service',
          },
          {
            reason: 'canvas_capacity_exhausted',
            code: JsonRpcErrorCode.RateLimited,
            when: 'The server holds as many canvases or staged rows as it allows, or the canvas has no room for the table',
            retryable: true,
            recovery:
              'Pass a canvas_id you already hold, or send the call without stage and page through rows with offset.',
            thrownBy: 'service',
          },
        ] as const)
      : []),
  ],

  async handler(input, ctx) {
    const { breakdown, end_year: end, latest_only: latestOnly, offset, start_year: start } = input;
    if (start !== undefined && end !== undefined && start > end) {
      throw ctx.fail('invalid_years', `start_year ${start} is after end_year ${end}.`);
    }
    const exactYears = [...new Set(input.years)].sort((a, b) => a - b);
    const years: YearChoice =
      exactYears.length > 0
        ? { kind: 'exact', years: exactYears }
        : { end, kind: 'span', latestOnly, start };
    if (years.kind === 'exact') {
      const others = [
        ...(start === undefined ? [] : [`start_year ${start}`]),
        ...(end === undefined ? [] : [`end_year ${end}`]),
        ...(latestOnly ? ['latest_only'] : []),
      ];
      if (others.length > 0) {
        throw ctx.fail(
          'conflicting_years',
          `years asks for exact years, and ${listOf(others)} for others.`,
        );
      }
    }
    const places = resolveAreaSelection(input, ctx);
    if (!places) {
      throw ctx.fail(
        'area_required',
        'Figures are read by place, and neither areas nor members_of names one.',
      );
    }
    const { areas, resolved_areas, unresolved_areas } = places;
    const { canvas_id = '', stage = false } = 'stage' in input ? input : {};
    const limit = serveCount(input.limit, LIMIT);
    if (limit.notice) ctx.enrich({ applied_limit: limit.value });
    const notify = (texts: readonly (string | undefined)[]): void => {
      const ignored =
        canvas_id !== '' && !stage
          ? 'canvas_id was ignored, because it applies only with stage set to true.'
          : undefined;
      const notice = joinNotices(
        [
          ...texts,
          expiredNotice(catalog),
          missingLinksNotice(
            catalog,
            plan.empty.flatMap((info) => info.indicators),
          ),
          ignored,
          limit.notice,
        ].map((text) => text && escapeMarkdownInline(text)),
      );
      if (notice) ctx.enrich.notice(notice);
    };

    const call = createCallBudget(ctx, ctx.signal);
    const store = stage ? getCanvasStore() : undefined;
    if (stage && !store) throw ctx.fail('canvas_unavailable', 'The SQL engine is not available.');
    // Reading the figures can take most of a minute, which a wrong id would waste.
    if (store && canvas_id !== '') await store.assertCanvas(canvas_id, ctx, call);

    const catalog = await getCatalogService().get(call);
    const plan = planSeries(input.series, catalog, areas.length);
    const targets = describeTargets(plan.unknown);
    if (plan.read.length + plan.empty.length + plan.choices.length === 0) {
      const others = plan.unknown.filter((entry) => !findTarget(entry));
      throw ctx.fail(
        'unknown_series',
        plan.unknown.length === 0
          ? 'series has only blank entries.'
          : [
              ...targets,
              ...(others.length > 0
                ? [
                    `The source lists no series or indicator ${others.map((entry) => `"${entry}"`).join(', ')}.`,
                  ]
                : []),
            ].join(' '),
      );
    }
    const asked = {
      resolved_areas,
      series_without_data: plan.empty.map((series) => describeEmptySeries(catalog, series)),
      unknown_series: [...plan.unknown],
      unresolved_areas,
    };
    const left = [...plan.overPairs, ...plan.overSeries];

    if (plan.choices.length > 0) {
      notify([choiceNotice(plan), ...targets, emptySeriesNotice(asked.series_without_data)]);
      return {
        ...asked,
        outcome: 'choose_series' as const,
        citation: buildCitation({ series: [], sources: [] }),
        deferred_series: [...plan.read, ...left].map(({ info }) => info.code),
        lines: [],
        missing: [],
        missing_total: 0,
        notes: [],
        options: plan.choices.flatMap(({ indicator, series }) =>
          series.map(({ code, title }) => ({ code, indicator, title })),
        ),
        rows: [],
        series: [],
        sources: [],
        total: 0,
      };
    }

    const { deferred, read } = await getObservationService().readPairs(
      { areas: areas.map(({ m49 }) => m49), series: plan.read.map(({ info }) => info.code) },
      call,
    );
    const series = plan.read.filter(({ info }) => read.has(info.code));
    const { answers, unknownCategories } = answerPairs({ areas, series }, read, {
      labels: catalog.labels,
      open: new Set(
        DIMENSION_IDS.filter(
          (id) => breakdown.includes('all') || breakdown.includes(DIMENSION_NAMES[id]),
        ),
      ),
      years,
      ...(input.where && { where: input.where }),
    });
    const unknownTexts = unknownCategories.map(unknownCategoryText);
    // A series still to be read may have the category after all.
    if (unknownTexts.length > 0 && deferred.length + left.length === 0) {
      const hasCategories = unknownCategories.some(({ available }) => available.length > 0);
      throw ctx.fail(
        'unknown_breakdown',
        unknownTexts.join(' '),
        hasCategories
          ? undefined
          : {
              recovery: {
                hint: 'Leave out of where what the figures are not split by. sdg_describe_indicator with the series and areas shows the dimensions and categories each place has.',
              },
            },
      );
    }

    const rows = rowsOf(answers);
    const missing = answers.flatMap((answer) => {
      const gaps = answer.kind === 'figures' ? answer.gaps : [answer.gap];
      return gaps.map((gap) => ({ area: answer.area, series: answer.series, gap }));
    });
    const nextOffset = offset + limit.value;
    const missingPage = missing
      .slice(offset, nextOffset)
      .map((entry) => toMissing(entry, catalog.labels, limit.value));
    const shortened = missingPage.some(
      ({ available_breakdowns_total }) =>
        available_breakdowns_total !== undefined && available_breakdowns_total > limit.value,
    );
    const count = Math.max(rows.length, missing.length);
    const page = rows.slice(offset, nextOffset);
    const staged =
      store && rows.length > 0
        ? await store.stage(
            {
              rows: toStagedRows(rows, catalog.labels),
              ...(canvas_id !== '' && { canvasId: canvas_id }),
            },
            ctx,
            call,
          )
        : undefined;
    notify([
      store &&
        stagingNotice({
          hasMorePages: nextOffset < count,
          isPartial: deferred.length + left.length > 0,
          isStaged: staged !== undefined,
        }),
      deferralNotice(plan, deferred, areas.length),
      ...targets,
      ...unknownTexts,
      rows.length === 0
        ? nothingFoundNotice(answers, years)
        : gapCoverageNotice(years, catalog.years),
      comparisonNotice(answers, catalog.labels),
      unsplitNotice(answers, breakdown, input.where),
      gapNotice(answers, shortened),
      emptySeriesNotice(asked.series_without_data),
      series.length > 0 ? membershipOfFigures(places.group) : undefined,
      count > 0 && offset >= count
        ? `offset ${offset} is past the end: there are ${rows.length} rows and ${missing.length} entries in missing.`
        : undefined,
    ]);
    return {
      ...asked,
      ...toRows(page, catalog.labels),
      outcome: rows.length > 0 ? ('ok' as const) : ('no_data' as const),
      citation: citationOf(page, [...series.map(({ info }) => info), ...plan.empty]),
      deferred_series: [
        ...deferred.map((entry) => entry.series),
        ...left.map(({ info }) => info.code),
      ],
      lines: latestOnly
        ? []
        : page
            .filter(({ line, observation }) => observation === line.first)
            .map(({ line }) => toLine(line, years, catalog)),
      missing: missingPage,
      missing_total: missing.length,
      options: [],
      series: series.map((one) => toSeries(one, answers, catalog.labels)),
      total: rows.length,
      ...(nextOffset < count && { next_offset: nextOffset }),
      ...(staged && {
        staged: {
          canvas_id: staged.canvasId,
          table: staged.table,
          row_count: staged.rowCount,
          expires_at: staged.expiresAt,
        },
      }),
    };
  },

  format(result) {
    const { lines, missing, options, rows, series } = result;
    const staged = 'staged' in result ? result.staged : undefined;
    const more =
      result.next_offset === undefined ? '' : ` Next page: offset ${result.next_offset}.`;
    const codes = new Set(
      [...series, ...rows, ...lines].map((one) => ('code' in one ? one.code : one.series)),
    );
    const parts = [
      `Outcome: ${result.outcome}. ${result.total === 0 ? 'No figures.' : `${rows.length} of ${result.total} figures on this page.`}${more}`,
      // The caller sends both names back, so they stand as code, where nothing is escaped.
      ...(staged
        ? [
            `Staged for SQL: ${staged.row_count} rows in table \`${staged.table}\`, canvas_id \`${staged.canvas_id}\`, until ${staged.expires_at}.`,
          ]
        : []),
      ...Array.from(
        Map.groupBy(options, ({ indicator }) => indicator),
        ([indicator, group]) =>
          `### Series of indicator ${escapeMarkdownInline(indicator)} to pick from\n\n${group
            .map((option) => `- ${renderSeriesName(option)}`)
            .join('\n')}`,
      ),
      ...Array.from(codes, (code) =>
        renderSeries(
          code,
          series.find((one) => one.code === code),
          lines.filter((line) => line.series === code),
          rows.filter((row) => row.series === code),
        ),
      ),
      ...(result.missing_total > 0
        ? [
            `### No figure (${missing.length} of ${result.missing_total} on this page)`,
            Array.from(
              Map.groupBy(missing, ({ reason, series }) => `${series} ${reason}`).values(),
              renderMissing,
            ).join('\n'),
          ]
        : []),
      renderEmptySeries(result.series_without_data),
      ...(result.deferred_series.length > 0
        ? [
            `Not read in full, send again: ${escapeMarkdownInline(result.deferred_series.join(', '))}`,
          ]
        : []),
      ...(result.unknown_series.length > 0
        ? [
            `Not in the source's list of series: ${escapeMarkdownInline(result.unknown_series.join(', '))}`,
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

/** `entry` holds the facts on the series. The rows and lines name it by its code alone. */
function renderSeries(
  code: string,
  entry: SeriesEntry | undefined,
  lines: readonly LineEntry[],
  rows: readonly RowEntry[],
): string {
  const facts = entry && [
    `Indicator: ${entry.indicator === null ? 'none' : escapeMarkdownInline(entry.indicator)}`,
    ...renderUnitFacts(entry),
    ...(entry.no_total_for.length > 0 ? [`no total for: ${entry.no_total_for.join(', ')}`] : []),
    ...(entry.updated === undefined ? [] : [`updated: ${escapeMarkdownInline(entry.updated)}`]),
    ...(entry.metadata_urls.length > 0
      ? [`definition: ${renderPdfLinks(entry.metadata_urls)}`]
      : []),
  ];
  return [
    `### ${escapeMarkdownInline(code)}${entry ? ` ${renderTitle(entry.title)}` : ''}`,
    ...(facts ? [facts.join(' · ')] : []),
    ...(lines.length > 0 ? [lines.map(renderLine).join('\n')] : []),
    ...renderRows(rows),
  ].join('\n\n');
}

/** What a row says besides the figure, by column heading. */
const LEAD_COLUMNS: readonly (readonly [heading: string, read: (row: RowEntry) => string])[] = [
  ['Place', ({ area }) => area],
  ['M49', ({ m49 }) => m49],
  ['Breakdown', ({ breakdown }) => breakdownText(breakdown) || 'overall'],
  ['Source id', ({ source_id }) => String(source_id ?? '')],
  ['Note ids', ({ note_ids }) => note_ids.join(', ')],
];

/** A table, with what is the same in every row said once above it. */
function renderRows(rows: readonly RowEntry[]): string[] {
  const [first, ...others] = rows;
  if (!first) return [];
  const isShared = (read: (row: RowEntry) => string): boolean =>
    others.length > 0 && others.every((row) => read(row) === read(first));
  const columns = LEAD_COLUMNS.filter(([, read]) => !isShared(read));
  const shared = LEAD_COLUMNS.flatMap(([heading, read]) =>
    isShared(read) && read(first) !== ''
      ? [`${heading}: ${escapeMarkdownInline(read(first))}`]
      : [],
  );
  const table: FigureRow[] = rows.map((row) => ({
    figure: row,
    lead: new Map(columns.map(([heading, read]) => [heading, read(row)])),
  }));
  return [
    ...(shared.length > 0 ? [`Every row: ${shared.join(' · ')}`] : []),
    renderFigureTable(table),
  ];
}

function renderLine({
  breakdown,
  change,
  comparability,
  m49,
  years_covered: { first_year, last_year },
  years_without_value,
}: LineEntry): string {
  const place = escapeMarkdownInline(`${findArea(m49)?.name ?? 'Place'} (M49 ${m49})`);
  const facts = [
    `**${place}**, ${renderBreakdown(breakdown) || 'overall'}`,
    ...(change ? [`change: ${renderChange(change)}`] : []),
    `values from ${first_year === last_year ? `${first_year} only` : `${first_year} to ${last_year}`}`,
    `years without a value: ${renderYears(years_without_value)}`,
  ];
  const line = `- ${facts.join(' · ')}`;
  if (comparability.length === 0) return line;
  return `${line}. What changed behind the figures:\n${renderComparability(comparability).replace(/^/gm, '    ')}`;
}

/** "2001, 2003 to 2007": a run of three years or more by its ends. */
function renderYears(years: readonly number[]): string {
  const runs: { first: number; last: number }[] = [];
  for (const year of years) {
    const run = runs.at(-1);
    if (run && run.last === year - 1) run.last = year;
    else runs.push({ first: year, last: year });
  }
  const texts = runs.map(({ first, last }) => {
    if (first === last) return String(first);
    return `${first}${last - first === 1 ? ', ' : ' to '}${last}`;
  });
  return texts.join(', ') || 'none';
}

/** Entries of one series and reason: the places in a row when there is no more to say, else one line each. */
function renderMissing(entries: readonly MissingEntry[]): string {
  const [first] = entries;
  if (!first) return '';
  const heading = `- ${escapeMarkdownInline(first.series)}, ${first.reason}:`;
  const places = entries.map((entry) => {
    const { available_breakdowns, source_note, years_available } = entry;
    const details = [
      ...(entry.breakdown ? [`line: ${renderBreakdown(entry.breakdown) || 'overall'}`] : []),
      ...(years_available
        ? [`first value ${years_available.first_year}, last value ${years_available.last_year}`]
        : []),
      ...(source_note === undefined ? [] : [`source: ${escapeMarkdownInline(source_note)}`]),
      ...(available_breakdowns
        ? [`breakdowns: ${available_breakdowns.length} of ${entry.available_breakdowns_total}`]
        : []),
    ];
    const place = escapeMarkdownInline(`${entry.area} (M49 ${entry.m49})`);
    return { details, place, splits: available_breakdowns ?? [] };
  });
  if (places.every(({ details }) => details.length === 0)) {
    return `${heading} ${places.map(({ place }) => place).join('; ')}`;
  }
  return [
    heading,
    ...places.flatMap(({ details, place, splits }) => [
      `    - ${[place, ...details].join(' · ')}`,
      ...splits.map(
        ({ breakdown, last_year }) =>
          `        - ${renderBreakdown(breakdown) || 'overall'}, last in ${last_year}`,
      ),
    ]),
  ].join('\n');
}
