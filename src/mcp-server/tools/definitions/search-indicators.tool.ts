/**
 * @fileoverview `sdg_search_indicators`: from a subject, a number or a goal to indicators and their
 * series.
 * @module mcp-server/tools/definitions/search-indicators.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { escapeMarkdownInline } from '@cyanheads/mcp-ts-core/utils';
import { INDICATORS, TARGETS } from '@/data/framework.generated.js';
import type { IndicatorRow } from '@/data/types.js';
import { createCallBudget } from '@/services/call-budget.js';
import {
  describeEmptySeries,
  getCatalogService,
  seriesOfIndicator,
} from '@/services/sdg/catalog.js';
import { listOf } from '@/services/sdg/english.js';
import { bundledIndicator, findIndicator, findTarget } from '@/services/sdg/framework.js';
import {
  getSearchIndex,
  MATCH_FIELDS,
  type MatchField,
  type QueryForm,
  type SearchResult,
} from '@/services/sdg/search-index.js';
import { type Catalog, SERIES_STATES, type SeriesInfo } from '@/services/sdg/types.js';
import { expiredNotice, missingLinksNotice } from '../catalog-notices.js';
import { type CountSpec, countInput, serveCount } from '../limit-clamp.js';
import { joinNotices, renderPdfLinks, renderSeriesName } from '../render.js';
import { cutNotice, lacksSubject, SEARCH_LIMITS } from '../search-input.js';

const LIMIT: CountSpec = {
  cap: 251,
  defaultValue: 10,
  description: 'Indicators to return.',
  name: 'limit',
};

const seriesSchema = z
  .object({
    code: z.string().describe('Series code, for the series input of the other tools.'),
    title: z.string().nullable().describe('Series title. Null when the source publishes none.'),
    matched: z.boolean().describe('Whether the query matched this series itself.'),
    state: z
      .enum(SERIES_STATES)
      .describe(
        'published: has figures. no_data: listed by the source, with no figure for any place. retired: withdrawn by the source.',
      ),
  })
  .describe('One series.');

const indicatorSchema = z
  .object({
    indicator: z.string().describe('Official indicator number.'),
    title: z.string().describe('Official title.'),
    goal: z.number().int().describe('Goal number.'),
    target: z.string().describe('Target number.'),
    also_listed_as: z
      .array(z.string())
      .describe('Numbers the same measure has under other targets. Empty when there are none.'),
    matched_on: z
      .array(z.enum(MATCH_FIELDS))
      .describe(
        'Where the query met this indicator: the title of a series, of the indicator, of its target or its goal, or another wording of the query. Empty without a query.',
      ),
    series: z
      .array(seriesSchema)
      .describe(
        'Published series of the indicator, and any unpublished one that the query names or describes.',
      ),
    metadata_urls: z.array(z.string()).describe('Official definitions, as PDF.'),
  })
  .describe('One indicator.');
type IndicatorEntry = z.infer<typeof indicatorSchema>;

export const searchIndicatorsTool = tool('sdg_search_indicators', {
  description:
    'Find the official Sustainable Development Goal indicators and data series for a subject, in plain words ("domestic violence", "clean water"), by number ("6.1.1") or by goal. Returns indicator numbers and series codes to use in the other sdg_ tools. Use it when you do not yet know which measure covers a subject; to see one country\'s figures on a subject, sdg_get_area_profile takes the same words directly.',
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: true },
  input: z.object({
    query: z
      .string()
      .optional()
      .describe(
        `A subject in plain English words such as clean water, an indicator, target or goal number, or a series code. ${SEARCH_LIMITS} Leave it out to list indicators in order.`,
      ),
    goal: z
      .number()
      .int()
      .min(1)
      .max(17)
      .optional()
      .describe('Only indicators of this goal, such as 6. Leave it out for every goal.'),
    target: z
      .string()
      .optional()
      .describe(
        'Only indicators of this target, such as 6.1 or 6.a. Leave it out for every target.',
      ),
    limit: countInput(LIMIT),
    offset: z
      .number()
      .int()
      .min(0)
      .default(0)
      .describe('Indicators to skip. Send next_offset here.'),
  }),
  inputAliases: { topic: 'query' },
  output: z.object({
    indicators: z
      .array(indicatorSchema)
      .describe('Best match first. In numeric order without a query, or for a goal or target.'),
    unmatched_words: z
      .array(z.string())
      .describe('Words of the query that none of the indicators found is about.'),
    total: z.number().int().describe('Indicators that match, on all pages.'),
    next_offset: z.number().int().optional().describe('Present while more indicators remain.'),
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
      reason: 'empty_query',
      code: JsonRpcErrorCode.ValidationError,
      when: 'query contains no word or code',
      recovery: 'Supply a word or code, or omit query to browse indicators.',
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
    const { goal, offset } = input;
    const query = input.query?.trim() ?? '';
    if (lacksSubject(query)) throw ctx.fail('empty_query');
    const wantedTarget = input.target?.trim() ?? '';
    const target = findTarget(wantedTarget);
    if (wantedTarget !== '' && !target) {
      const indicator = findIndicator(wantedTarget);
      throw ctx.fail(
        'unknown_target',
        indicator
          ? `"${wantedTarget}" is an indicator of target ${indicator.target}. Send it in query, or ${indicator.target} in target.`
          : `There is no target "${wantedTarget}". Targets have two parts, such as 6.1 or 6.a.`,
      );
    }
    const limit = serveCount(input.limit, LIMIT);
    if (limit.notice) ctx.enrich({ applied_limit: limit.value });
    const notify = (fragments: readonly (string | undefined)[]): void => {
      const notice = joinNotices([...fragments, limit.notice]);
      if (notice) ctx.enrich.notice(notice);
    };

    if (goal !== undefined && target && target.goal !== goal) {
      notify([
        `Target ${target.target} belongs to goal ${target.goal}, not to goal ${goal}, so nothing matches both. Send one of them.`,
      ]);
      return { indicators: [], total: 0, unmatched_words: [] };
    }

    const catalog = await getCatalogService().get(createCallBudget(ctx, ctx.signal));
    const search = query === '' ? undefined : getSearchIndex(catalog).search(query);
    const isMisspelt = search?.form.kind === 'words' && search.unpublished.length === 0;
    const respelled = isMisspelt ? getSearchIndex(catalog).respell(query) : undefined;
    const hits = search ? hitsOf(search) : INDICATORS.map((row): Hit => ({ row }));
    const inScope = hits.filter(
      ({ row }) =>
        (goal === undefined || row.goal === goal) && (!target || row.target === target.target),
    );
    const page = inScope.slice(offset, offset + limit.value);
    const unpublished = search?.unpublished ?? [];
    const expired = expiredNotice(catalog);
    const missing = missingLinksNotice(
      catalog,
      page.map(({ row }) => row.indicator),
    );

    notify([
      cutNotice(search?.cut),
      expired && escapeMarkdownInline(expired),
      missing && escapeMarkdownInline(missing),
      search && missNotice(search.form),
      search?.form.kind === 'series' && hits.length === 0 && unpublished.length === 0
        ? `The source publishes figures for ${escapeMarkdownInline(search.form.value)}, but it could not be read which indicator the series belongs to. sdg_query_data takes the code as it is.`
        : undefined,
      search?.form.kind === 'words' && hits.length === 0 && unpublished.length === 0
        ? search.words.length === 0
          ? 'The query has no word to search for. Name a subject, such as clean water, or call sdg_list_reference with topic goals.'
          : `The source does not use these words. ${respelled === undefined ? 'Try a broader term, or call' : `Did you mean "${escapeMarkdownInline(respelled)}"? Otherwise call`} sdg_list_reference with topic goals.`
        : respelled && `Did you mean "${escapeMarkdownInline(respelled)}"?`,
      hits.length > 0 && inScope.length === 0
        ? `No indicator of ${target ? `target ${target.target}` : `goal ${goal}`} matches. Without that filter there are matches in ${goalsOf(hits)}.`
        : undefined,
      unpublishedNotice(unpublished, page, catalog),
      inScope.length > 0 && page.length === 0
        ? `offset ${offset} is past the last of the ${inScope.length} indicators.`
        : undefined,
    ]);

    const end = offset + page.length;
    return {
      indicators: page.map((hit) => toEntry(hit, unpublished, catalog)),
      total: inScope.length,
      // A series without data comes up only when its title holds every word.
      unmatched_words: unpublished.length > 0 ? [] : [...(search?.unmatchedWords ?? [])],
      ...(page.length > 0 && end < inScope.length && { next_offset: end }),
    };
  },

  format({ indicators, next_offset, total, unmatched_words }) {
    const more = next_offset === undefined ? '' : ` Next page: offset ${next_offset}.`;
    const blocks = indicators.map((entry) => {
      const facts = [
        `Goal ${entry.goal}, target ${entry.target}`,
        ...(entry.also_listed_as.length > 0
          ? [`also listed as ${entry.also_listed_as.join(', ')}`]
          : []),
        ...(entry.matched_on.length > 0 ? [`matched on ${entry.matched_on.join(', ')}`] : []),
      ];
      return [
        `### ${escapeMarkdownInline(`${entry.indicator} ${entry.title}`)}`,
        escapeMarkdownInline(facts.join(' · ')),
        entry.series
          .map(
            (series) =>
              `- ${renderSeriesName(series)} · ${series.state}${series.matched ? ' · matched' : ''}`,
          )
          .join('\n'),
        `Official definition: ${renderPdfLinks(entry.metadata_urls)}`,
      ]
        .filter((part) => part !== '')
        .join('\n\n');
    });
    const text = [
      `${indicators.length} of ${total} indicators.${more}`,
      ...(unmatched_words.length > 0
        ? [`Words nothing here is about: ${escapeMarkdownInline(unmatched_words.join(', '))}`]
        : []),
      ...blocks,
    ];
    return [{ type: 'text', text: text.join('\n\n') }];
  },
});

/** An indicator of the answer. Without a query it has only its row. */
interface Hit {
  readonly matchedOn?: readonly MatchField[];
  readonly matchedSeries?: ReadonlySet<string>;
  readonly row: IndicatorRow;
}

/** The matches, then the indicators that only a series without data leads to. */
function hitsOf({ matches, unpublished }: SearchResult): readonly Hit[] {
  const found = matches.map(
    ({ indicator, matchedOn, matchedSeries }): Hit => ({
      matchedOn,
      matchedSeries,
      row: bundledIndicator(indicator),
    }),
  );
  const known = new Set(matches.map(({ indicator }) => indicator));
  const others = new Set(unpublished.flatMap(({ indicators }) => indicators)).difference(known);
  return [
    ...found,
    ...Array.from(
      others,
      (indicator): Hit => ({ matchedOn: ['series'], row: bundledIndicator(indicator) }),
    ),
  ];
}

function toEntry(
  { matchedOn = [], matchedSeries, row }: Hit,
  unpublished: readonly SeriesInfo[],
  catalog: Catalog,
): IndicatorEntry {
  const { alsoListedAs, goal, indicator, metadataUrls, target, title } = row;
  const listed = seriesOfIndicator(catalog, indicator);
  const series = [
    ...listed.filter((entry) => entry.state === 'published'),
    ...listed.filter((entry) => unpublished.includes(entry)),
  ];
  return {
    indicator,
    title,
    goal,
    target,
    also_listed_as: [...alsoListedAs],
    matched_on: MATCH_FIELDS.filter((field) => matchedOn.includes(field)),
    series: series.map(({ code, state, title }) => ({
      code,
      title,
      matched: state !== 'published' || matchedSeries?.has(code) === true,
      state,
    })),
    metadata_urls: [...metadataUrls],
  };
}

/** A number that does not exist, with the ones near it. */
function missNotice(form: QueryForm): string | undefined {
  if (form.kind === 'words' || form.found) return;
  const { kind, value } = form;
  const missing = `There is no ${kind} ${escapeMarkdownInline(value)}.`;
  const [goal, part] = value.split('.');
  const target = kind === 'indicator' ? findTarget(`${goal}.${part}`) : undefined;
  if (target) {
    const numbers = INDICATORS.filter((row) => row.target === target.target);
    return `${missing} Target ${target.target} has ${listOf(numbers.map((row) => row.indicator))}.`;
  }
  const targets = TARGETS.filter((row) => String(row.goal) === goal);
  return targets.length > 0
    ? `${missing} Goal ${goal} has the targets ${listOf(targets.map((row) => row.target))}.`
    : `${missing} The goals run from 1 to 17.`;
}

const goalsOf = (hits: readonly Hit[]): string => {
  const goals = [...new Set(hits.map(({ row }) => String(row.goal)))];
  return `${goals.length === 1 ? 'goal' : 'goals'} ${listOf(goals)}`;
};

/** Names the series on this page that have no data, the reason of a retired one, and the published ones beside them. */
function unpublishedNotice(
  unpublished: readonly SeriesInfo[],
  page: readonly Hit[],
  catalog: Catalog,
): string | undefined {
  const shown = new Set(page.map(({ row }) => row.indicator));
  const entries = unpublished
    .filter(({ indicators }) => indicators.length === 0 || indicators.some((i) => shown.has(i)))
    .map((series) => describeEmptySeries(catalog, series));
  return joinNotices(
    [...Map.groupBy(entries, ({ indicator }) => indicator)].map(([indicator, group]) => {
      const names = group.map(({ code, source_note, state }) => {
        const reason = source_note === undefined ? '' : `: "${escapeMarkdownInline(source_note)}"`;
        return `${escapeMarkdownInline(code)}${state === 'retired' ? ` (retired${reason})` : ''}`;
      });
      const beside = group[0]?.same_indicator.map(({ code }) => escapeMarkdownInline(code)) ?? [];
      const siblings =
        indicator === null
          ? 'The source ties no indicator to it.'
          : beside.length === 0
            ? catalog.unreadReports.length
              ? `No published series could be linked to ${indicator}.`
              : `Indicator ${indicator} has no published series.`
            : `Published for ${indicator}: ${listOf(beside)}.`;
      return `The source lists ${listOf(names)} with no figure for any place. ${siblings}`;
    }),
  );
}
