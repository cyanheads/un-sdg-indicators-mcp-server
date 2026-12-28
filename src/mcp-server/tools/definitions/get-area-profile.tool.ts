/**
 * @fileoverview `sdg_get_area_profile`: how one country, region or group stands on a topic, goal, target
 * or indicator, and which of the matching measures have no figure for it.
 * @module mcp-server/tools/definitions/get-area-profile.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { escapeMarkdownInline } from '@cyanheads/mcp-ts-core/utils';
import { createCallBudget } from '@/services/call-budget.js';
import { getCatalogService } from '@/services/sdg/catalog.js';
import { hasValue, sourceNoteOf } from '@/services/sdg/figures.js';
import { describeTargets, findIndicator, findTarget } from '@/services/sdg/framework.js';
import { getObservationService, type RowsByKey } from '@/services/sdg/observations.js';
import { getSearchIndex, MATCH_FIELDS } from '@/services/sdg/search-index.js';
import { areaRefShape } from '@/services/sdg/shapes.js';
import {
  type Catalog,
  type Observation,
  SERIES_STATES,
  type SeriesInfo,
  type SeriesState,
} from '@/services/sdg/types.js';
import { resolveSingleArea } from '../area-inputs.js';
import {
  blankNotice,
  namedNotice,
  narrowedNotice,
  noMatchNotice,
  partialMatchNotice,
} from '../area-profile-notices.js';
import {
  type PlacedSeries,
  type ProfileSelection,
  selectByFramework,
  selectByName,
  selectByTopic,
} from '../area-profile-selection.js';
import {
  MAX_PROFILE_ROWS,
  profileSeriesSchema,
  type ReadOptions,
  readSeries,
  renderProfileSeries,
} from '../area-profile-series.js';
import { expiredNotice, missingLinksNotice } from '../catalog-notices.js';
import { type CountSpec, countInput, serveCount } from '../limit-clamp.js';
import {
  buildCitation,
  joinNotices,
  renderAreaRef,
  renderPdfLinks,
  renderSeriesName,
} from '../render.js';
import { cutNotice, lacksSubject, SEARCH_LIMITS } from '../search-input.js';

const LIMIT: CountSpec = {
  cap: 200,
  defaultValue: 20,
  description:
    'Series to return with figures, and as many without. One indicator has 1 to 24 series.',
  name: 'limit',
};

const ROWS_PER_SERIES: CountSpec = {
  cap: MAX_PROFILE_ROWS,
  defaultValue: 6,
  description: 'Categories to show for a series that has no overall figure.',
  name: 'rows_per_series',
};

const MAX_INDICATORS = 300;

/** Numbers named per entry of `indicators` when none is known. */
const MAX_NEAREST = 3;

const MAX_SIMILAR = 3;

const indicatorSchema = z
  .object({
    indicator: z.string().describe('Official indicator number.'),
    title: z.string().describe('Official title.'),
    goal: z.number().int().describe('Goal number.'),
    target: z.string().describe('Target number.'),
    also_listed_as: z
      .array(z.string())
      .describe(
        'Numbers the same measure has under other targets. Its series are not repeated there. Empty when there are none.',
      ),
    matched_on: z
      .array(z.enum(MATCH_FIELDS))
      .describe(
        'Where the topic met this indicator: the title of a series, of the indicator, of its target or its goal, or another wording of the topic. A match on target or goal alone can be loose. Empty without a topic.',
      ),
    metadata_urls: z.array(z.string()).describe('Official definitions, as PDF.'),
    series: z
      .array(profileSeriesSchema)
      .describe('Its series on this page, in the order of the source.'),
  })
  .describe('One indicator.');
type IndicatorEntry = z.infer<typeof indicatorSchema>;

const blankSeriesSchema = z
  .object({
    code: z.string().describe('Series code.'),
    title: z.string().nullable().describe('Series title. Null when the source publishes none.'),
    indicator: z
      .string()
      .nullable()
      .describe('Official indicator number. Null when the source ties the series to none.'),
    state: z
      .enum(SERIES_STATES)
      .describe(
        'published: other places have figures. no_data: listed by the source, with no figure for any place. retired: withdrawn by the source.',
      ),
    source_note: z
      .string()
      .optional()
      .describe("The source's own words on why there is no figure, when it gives any."),
    similar_with_data: z
      .array(
        z
          .object({
            code: z.string().describe('Series code.'),
            title: z
              .string()
              .nullable()
              .describe('Series title. Null when the source publishes none.'),
            indicator: z
              .string()
              .nullable()
              .describe('Official indicator number. Null when the source ties the series to none.'),
          })
          .describe('One series that has figures here.'),
      )
      .describe(
        'Series with a similar title that do have figures for this place, closest first. Similar wording, not a substitute: they measure something else. Filled only for a topic or named indicators.',
      ),
  })
  .describe('One series without a figure for this place.');
type BlankSeries = z.infer<typeof blankSeriesSchema>;

/** Consecutive series of a page under the indicator they share. */
function toIndicators(
  page: readonly PlacedSeries[],
  rows: RowsByKey,
  options: ReadOptions,
): { indicators: IndicatorEntry[]; sources: string[] } {
  const sources: string[] = [];
  const indicators = Array.from(
    Map.groupBy(page, ({ indicator }) => indicator),
    ([row, group]): IndicatorEntry => ({
      indicator: row.indicator,
      title: row.title,
      goal: row.goal,
      target: row.target,
      also_listed_as: [...row.alsoListedAs],
      matched_on: MATCH_FIELDS.filter((field) =>
        group.some(({ matchedOn }) => matchedOn.includes(field)),
      ),
      metadata_urls: [...row.metadataUrls],
      series: group.map(({ info }) => {
        const reading = readSeries(info, rows.get(info.code) ?? [], options);
        sources.push(...reading.sources);
        return reading.entry;
      }),
    }),
  );
  return { indicators, sources };
}

/** A series with nothing to show, under the indicator it was asked for by. */
interface Blank {
  readonly indicator: string | null;
  readonly info: SeriesInfo;
}

function toBlankSeries(
  { indicator, info }: Blank,
  rows: readonly Observation[],
  similar: readonly SeriesInfo[],
): BlankSeries {
  const note = info.sourceNote ?? sourceNoteOf(rows).sourceNote;
  return {
    code: info.code,
    title: info.title,
    indicator,
    state: info.state,
    ...(note !== undefined && { source_note: note }),
    similar_with_data: similar.map(({ code, indicators, title }) => ({
      code,
      title,
      indicator: indicators[0] ?? null,
    })),
  };
}

/** The one thing a call chooses its measures by. All of them unset means every goal. */
interface Selector {
  readonly goal: number | undefined;
  readonly names: readonly string[];
  readonly target: string | undefined;
  readonly topic: string;
}

function selectSeries(
  catalog: Catalog,
  { goal, names, target, topic }: Selector,
): ProfileSelection {
  if (topic !== '') return selectByTopic(catalog, topic);
  if (names.length > 0) return selectByName(catalog, names);
  if (target !== undefined) return selectByFramework(catalog, (row) => row.target === target);
  if (goal !== undefined) return selectByFramework(catalog, (row) => row.goal === goal);
  return selectByFramework(catalog);
}

export const getAreaProfileTool = tool('sdg_get_area_profile', {
  description:
    'Show how one country, region or group stands on the Sustainable Development Goals. Give a place and, if you like, a plain-word topic ("clean water"), a goal, a target or an indicator. Returns the latest official figure for each matching measure, the change since a baseline year, who produced it, and which measures have no data for that place. Start here for questions such as "How is Kenya doing on clean water?" Use sdg_query_data for every year or for several places, and sdg_rank_countries for who is highest or lowest.',
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: true },
  input: z.object({
    area: z
      .string()
      .describe(
        'One place: a country by name, ISO code or M49 code (Kenya, KEN or 404), or a region or group such as Sub-Saharan Africa. sdg_list_reference with topic areas lists them.',
      ),
    topic: z
      .string()
      .optional()
      .describe(
        `A subject in plain English words, such as clean water. ${SEARCH_LIMITS} Send at most one of topic, goal, target and indicators; with none, every goal is covered.`,
      ),
    goal: z
      .number()
      .int()
      .min(1)
      .max(17)
      .optional()
      .describe('Every indicator of this goal, such as 6. Not with topic, target or indicators.'),
    target: z
      .string()
      .optional()
      .describe(
        'Every indicator of this target, such as 6.1 or 6.a. Not with topic, goal or indicators.',
      ),
    indicators: z
      .array(z.string())
      .max(MAX_INDICATORS)
      .optional()
      .describe(
        `Indicator numbers such as 6.1.1, or series codes such as SH_STA_MORT, at most ${MAX_INDICATORS}, as sdg_search_indicators returns them. Not with topic, goal or target.`,
      ),
    baseline_year: z
      .number()
      .int()
      .min(1960)
      .default(2015)
      .describe('Change is counted from the first figure in or after this year, such as 2010.'),
    rows_per_series: countInput(ROWS_PER_SERIES),
    limit: countInput(LIMIT),
    offset: z
      .number()
      .int()
      .min(0)
      .default(0)
      .describe('Series, and entries of without_data, to skip. Send next_offset here.'),
  }),
  inputAliases: {
    country: 'area',
    place: 'area',
    region: 'area',
    query: 'topic',
    indicator: 'indicators',
    series: 'indicators',
  },
  output: z.object({
    area: z.object(areaRefShape).describe('The place.'),
    resolved_from: z
      .string()
      .optional()
      .describe('The place as sent, when it was a code or not the name the source uses.'),
    baseline_year: z.number().int().describe('The baseline year applied.'),
    indicators: z
      .array(indicatorSchema)
      .describe(
        'Indicators with figures here, best match first for a topic, else in numeric order. One that is split between two pages is on both, each with its own series.',
      ),
    without_data: z
      .array(blankSeriesSchema)
      .describe(
        'Matching series with no published figure for this place, which is not zero. Paged by the same limit and offset.',
      ),
    without_data_total: z.number().int().describe('Entries of without_data, on all pages.'),
    unmatched_words: z
      .array(z.string())
      .describe(
        'Words of the topic that no indicator listed matches, so the answer is not about them. Empty without a topic.',
      ),
    total: z.number().int().describe('Series with figures, on all pages.'),
    next_offset: z
      .number()
      .int()
      .optional()
      .describe('Present while indicators or without_data have more series.'),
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
      reason: 'empty_topic',
      code: JsonRpcErrorCode.ValidationError,
      when: 'topic contains no word or code',
      recovery: 'Supply a word or code, or omit topic to browse all goals.',
    },
    {
      reason: 'ambiguous_area',
      code: JsonRpcErrorCode.ValidationError,
      when: 'The name fits more than one place',
      recovery: 'Send the M49 code of the place you mean, as listed in the message.',
      thrownBy: 'service',
    },
    {
      reason: 'unknown_area',
      code: JsonRpcErrorCode.NotFound,
      when: 'No place matches',
      recovery:
        'Call sdg_list_reference with topic areas and a filter to find the name or code. For a city, call sdg_query_data with its country in areas and the city as place in where.',
      thrownBy: 'service',
    },
    {
      reason: 'too_many_selectors',
      code: JsonRpcErrorCode.ValidationError,
      when: 'More than one of topic, goal, target and indicators was sent',
      recovery: 'Send only one of topic, goal, target or indicators.',
    },
    {
      reason: 'unknown_indicator',
      code: JsonRpcErrorCode.NotFound,
      when: 'No entry in indicators is known',
      recovery:
        'Call sdg_search_indicators with plain words to find an indicator number or series code.',
    },
    {
      reason: 'unknown_target',
      code: JsonRpcErrorCode.NotFound,
      when: 'target is not the number of a target',
      recovery: 'Call sdg_list_reference with topic targets to see the valid target numbers.',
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
      recovery:
        'Send the same call again, or call sdg_query_data with this place and one indicator number.',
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
    const { baseline_year: baselineYear, goal, offset } = input;
    const topic = input.topic?.trim() ?? '';
    const wantedTarget = input.target?.trim() ?? '';
    const names = (input.indicators ?? []).filter((entry) => entry.trim() !== '');
    const sent = [
      ...(topic === '' ? [] : ['topic']),
      ...(goal === undefined ? [] : ['goal']),
      ...(wantedTarget === '' ? [] : ['target']),
      ...(names.length === 0 ? [] : ['indicators']),
    ];
    if (sent.length > 1) {
      throw ctx.fail(
        'too_many_selectors',
        `The call has ${sent.join(' and ')}, and each of them chooses the measures by itself.`,
      );
    }
    if (lacksSubject(topic)) throw ctx.fail('empty_topic');
    const target = findTarget(wantedTarget);
    if (wantedTarget !== '' && !target) {
      const indicator = findIndicator(wantedTarget);
      throw ctx.fail(
        'unknown_target',
        indicator
          ? `"${wantedTarget}" is an indicator of target ${indicator.target}. Send it in indicators, or ${indicator.target} in target.`
          : `There is no target "${wantedTarget}". Targets have two parts, such as 6.1 or 6.a.`,
      );
    }
    const place = resolveSingleArea(input.area, ctx);
    const { area } = place;
    const limit = serveCount(input.limit, LIMIT);
    const rowsPerSeries = serveCount(input.rows_per_series, ROWS_PER_SERIES);
    if (limit.notice) ctx.enrich({ applied_limit: limit.value });

    const call = createCallBudget(ctx, ctx.signal);
    const catalog = await getCatalogService().get(call);
    const index = getSearchIndex(catalog);
    const selection = selectSeries(catalog, { goal, names, target: target?.target, topic });
    const { series, unknown, unplaced, unpublished } = selection;
    const isEmpty = series.length + unplaced.length + unpublished.length === 0;
    if (isEmpty && names.length > 0) {
      const targets = describeTargets(unknown);
      const others = unknown.filter((entry) => !findTarget(entry));
      const nearest = others.flatMap((entry) => index.nearest(entry, MAX_NEAREST));
      const numbers = [...new Set(nearest.map(({ code }) => code))];
      throw ctx.fail(
        'unknown_indicator',
        [
          ...(targets.length > 0 ? [...targets, 'Send the target alone in target instead.'] : []),
          ...(others.length > 0
            ? [
                `The source lists no indicator or series ${others.map((entry) => `"${entry}"`).join(', ')}.`,
              ]
            : []),
          ...(numbers.length > 0 ? [`The nearest are ${numbers.join(', ')}.`] : []),
        ].join(' '),
      );
    }

    const rows: RowsByKey = isEmpty
      ? new Map()
      : await getObservationService().readPlace(area.m49, call);
    const withData = new Set(
      [...rows].flatMap(([code, list]) => (list.some(hasValue) ? [code] : [])),
    );
    const shown = series.filter(({ info }) => withData.has(info.code));
    const blank: readonly Blank[] = [
      ...series
        .filter(({ info }) => !withData.has(info.code))
        .map(({ indicator, info }) => ({ indicator: indicator.indicator, info })),
      ...unpublished.map((info) => ({ indicator: info.indicators[0] ?? null, info })),
    ];
    const nextOffset = offset + limit.value;
    const count = Math.max(shown.length, blank.length);
    const page = shown.slice(offset, nextOffset);
    const { indicators, sources } = toIndicators(page, rows, {
      baselineYear,
      labels: catalog.labels,
      rowsPerSeries: rowsPerSeries.value,
    });
    const isNarrow = topic !== '' || names.length > 0;
    const without_data = blank
      .slice(offset, nextOffset)
      .map((one) =>
        toBlankSeries(
          one,
          rows.get(one.info.code) ?? [],
          isNarrow ? index.similarTo(one.info.code, withData, MAX_SIMILAR) : [],
        ),
      );

    const oversized = indicators.flatMap(({ series }) =>
      series.flatMap(({ code, rows_total }) =>
        rows_total !== undefined && rows_total > MAX_PROFILE_ROWS ? [code] : [],
      ),
    );
    const expired = expiredNotice(catalog);
    const missing = missingLinksNotice(catalog, selection.selectedIndicators ?? []);
    const notice = joinNotices([
      cutNotice(selection.cut),
      expired && escapeMarkdownInline(expired),
      missing && escapeMarkdownInline(missing),
      oversized.length > 0
        ? `For every breakdown of ${escapeMarkdownInline(oversized.join(', '))}, call sdg_query_data for each series with areas: ["${area.m49}"], breakdown: ["all"] and latest_only: true. Start at offset 0 because the order differs, then follow next_offset.`
        : undefined,
      isEmpty && !missing ? noMatchNotice(selection.cut?.text ?? topic, index) : undefined,
      partialMatchNotice(selection),
      namedNotice(selection, catalog),
      blankNotice(
        {
          hasSimilar: without_data.some((entry) => entry.similar_with_data.length > 0),
          matching: series,
          place: area.name,
          withFigures: shown,
        },
        topic !== '' && offset === 0,
      ),
      narrowedNotice(selection),
      count > 0 && offset >= count
        ? `offset ${offset} is past the end: there are ${shown.length} series with figures and ${blank.length} without.`
        : undefined,
      limit.notice,
      rowsPerSeries.notice,
    ]);
    if (notice) ctx.enrich.notice(notice);
    return {
      ...place,
      baseline_year: baselineYear,
      citation: buildCitation({ series: page.map(({ info }) => info), sources }),
      indicators,
      total: shown.length,
      unmatched_words: [...(selection.unmatchedWords ?? [])],
      without_data,
      without_data_total: blank.length,
      ...(nextOffset < count && { next_offset: nextOffset }),
    };
  },

  format(result) {
    const { area, baseline_year, indicators, resolved_from, unmatched_words, without_data } =
      result;
    const shown = indicators.reduce((sum, { series }) => sum + series.length, 0);
    const more =
      result.next_offset === undefined ? '' : ` Next page: offset ${result.next_offset}.`;
    const parts = [
      `## ${renderAreaRef(area)}`,
      ...(resolved_from === undefined ? [] : [`Sent as: ${escapeMarkdownInline(resolved_from)}`]),
      ...(unmatched_words.length > 0
        ? [
            `Words of the topic that nothing below is about: ${escapeMarkdownInline(unmatched_words.join(', '))}`,
          ]
        : []),
      `On this page: ${shown} of ${result.total} series with figures, and ${without_data.length} of ${result.without_data_total} without. Baseline: the first figure in or after ${baseline_year}.${more}`,
      ...indicators.flatMap((entry) => [
        renderIndicator(entry),
        ...entry.series.map((series) => renderProfileSeries(series, baseline_year)),
      ]),
      ...(without_data.length > 0
        ? [
            '### No figure for this place',
            [
              'Not zero, only unpublished.',
              ...SERIES_STATES.filter((state) =>
                without_data.some((one) => one.state === state),
              ).map((state) => `State ${state}: ${STATE_TEXTS[state]}.`),
            ].join(' '),
            without_data.map(renderBlankSeries).join('\n'),
          ]
        : []),
      `Cite as: ${escapeMarkdownInline(result.citation)}`,
    ];
    return [{ type: 'text', text: parts.join('\n\n') }];
  },
});

const STATE_TEXTS = {
  published: 'other places have figures',
  no_data: 'listed by the source, with no figure for any place',
  retired: 'withdrawn by the source',
} as const satisfies Record<SeriesState, string>;

function renderIndicator(entry: Omit<IndicatorEntry, 'series'>): string {
  const facts = [
    `Goal ${entry.goal}, target ${escapeMarkdownInline(entry.target)}`,
    ...(entry.also_listed_as.length > 0
      ? [`also listed as ${escapeMarkdownInline(entry.also_listed_as.join(', '))}`]
      : []),
    ...(entry.matched_on.length > 0 ? [`matched on ${entry.matched_on.join(', ')}`] : []),
    `definition: ${renderPdfLinks(entry.metadata_urls)}`,
  ];
  return `### ${escapeMarkdownInline(`${entry.indicator} ${entry.title}`)}\n\n${facts.join(' · ')}`;
}

function renderBlankSeries(entry: BlankSeries): string {
  const number = (indicator: string | null): string =>
    `indicator ${indicator === null ? 'none' : escapeMarkdownInline(indicator)}`;
  return [
    `- ${renderSeriesName(entry)} · ${number(entry.indicator)} · state ${entry.state}`,
    ...(entry.source_note === undefined
      ? []
      : [`    - The source says: ${escapeMarkdownInline(entry.source_note)}`]),
    ...(entry.similar_with_data.length > 0
      ? [
          '    - Similar wording, with figures here:',
          ...entry.similar_with_data.map(
            (other) => `        - ${renderSeriesName(other)} · ${number(other.indicator)}`,
          ),
        ]
      : []),
  ].join('\n');
}
