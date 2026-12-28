/**
 * @fileoverview `sdg_list_reference`: the names and codes the other tools take and return, and the
 * terms of use.
 * @module mcp-server/tools/definitions/list-reference.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { escapeMarkdownInline, markdown } from '@cyanheads/mcp-ts-core/utils';
import { GOALS, TARGETS } from '@/data/framework.generated.js';
import { createCallBudget } from '@/services/call-budget.js';
import { areasCalled, groupsOf, listAreas, membersOf, resolveArea } from '@/services/sdg/areas.js';
import { getCatalogService } from '@/services/sdg/catalog.js';
import { inFigures, listOf } from '@/services/sdg/english.js';
import { NATURE_TEXTS } from '@/services/sdg/figures.js';
import { foldText, hasSearchText, withoutEdgeMarks } from '@/services/sdg/fold.js';
import { breakdownShape } from '@/services/sdg/shapes.js';
import {
  AREA_KINDS,
  type Area,
  type AreaResolution,
  type Catalog,
  DIMENSION_IDS,
  DIMENSION_NAMES,
  type DimensionId,
  NATIONAL_CURRENCY,
  type SeriesState,
  TOTAL,
} from '@/services/sdg/types.js';
import { describeMiss } from '../area-inputs.js';
import { expiredNotice } from '../catalog-notices.js';
import { membershipOf, membershipSourcesText } from '../group-membership.js';
import { type CountSpec, countInput, serveCount } from '../limit-clamp.js';
import { buildCitation, joinNotices } from '../render.js';

const LIMIT: CountSpec = {
  cap: 1000,
  defaultValue: 100,
  description: 'Rows to return.',
  name: 'limit',
};

const TOPICS = [
  'goals',
  'targets',
  'areas',
  'area_groups',
  'breakdowns',
  'codes',
  'about',
] as const;
type Topic = (typeof TOPICS)[number];

const rowSchema = z
  .object({
    code: z
      .string()
      .describe(
        'Goal or target number, M49 code, breakdown name, category code, code of a nature, status or unit, or name of a fact.',
      ),
    label: z.string().describe('Name of the entry, or the fact itself with topic about.'),
    kind: z
      .enum([...AREA_KINDS, 'dimension', 'category', 'nature', 'status', 'unit'])
      .optional()
      .describe('What the entry is, where a topic holds more than one kind.'),
    parent: z
      .string()
      .optional()
      .describe('Code one level up: goal of a target, group of a member, breakdown of a category.'),
    notes: z
      .string()
      .optional()
      .describe(
        'ISO codes of a country, size of a group, or what the entry means and how it is used.',
      ),
  })
  .describe('One entry.');
type ReferenceRow = z.infer<typeof rowSchema>;

export const listReferenceTool = tool('sdg_list_reference', {
  description:
    'Look up the vocabulary of the Sustainable Development Goal data: the 17 goals and their targets, countries and regions with their codes, which countries belong to a group, the categories figures are split by, what the data labels mean, and the terms of use and how to cite. Use it to find a valid name or code for another sdg_ tool; indicator numbers and series codes come from sdg_search_indicators.',
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: true },
  input: z.object({
    topic: z
      .enum(TOPICS)
      .describe(
        'goals; targets; areas (countries, regions, groups); area_groups (regions and groups with their member countries); breakdowns (sex, age, location and the other splits with their categories); codes (nature, status and unit of a figure); about (coverage, terms of use, how to cite).',
      ),
    filter: z
      .string()
      .optional()
      .describe(
        'Supply a word or code. All words must appear in an entry: "water", "goal 6", "age 15 to 24". Case and accents are ignored, and the start of a word is enough. With areas or area_groups, any name or ISO code of a place works; with area_groups, a country lists the regions and groups it belongs to. Left out: every entry of the topic.',
      ),
    group: z
      .string()
      .optional()
      .describe(
        'With area_groups: a region or group by name or M49 code, such as "Sub-Saharan Africa", to list its countries. Left out: the groups themselves.',
      ),
    limit: countInput(LIMIT),
    offset: z.number().int().min(0).default(0).describe('Rows to skip. Send next_offset here.'),
  }),
  inputAliases: { query: 'filter' },
  output: z.object({
    topic: z.enum(TOPICS).describe('The topic listed.'),
    rows: z.array(rowSchema).describe('Entries on this page.'),
    total: z.number().int().describe('Entries that match, on all pages.'),
    next_offset: z.number().int().optional().describe('Present while more entries remain.'),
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
      reason: 'empty_filter',
      code: JsonRpcErrorCode.ValidationError,
      when: 'filter contains no word or code',
      recovery: 'Supply a word or code, or omit filter to browse the topic.',
    },
    {
      reason: 'unknown_group',
      code: JsonRpcErrorCode.NotFound,
      when: 'group names no region or group with a member list',
      recovery: 'Call sdg_list_reference with topic area_groups and no group to see the groups.',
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
    const { offset, topic } = input;
    const wantedGroup = input.group?.trim() ? input.group : undefined;
    const filter = input.filter?.trim() ?? '';
    if (filter && !hasSearchText(filter)) {
      const codePrefix =
        (topic === 'codes' || topic === 'breakdowns') &&
        filter.split(/\s+/).some((word) => withoutEdgeMarks(word) === '_');
      // Place lookup folds symbols. Keep alphabetic ones even on a miss, and others like & on a hit.
      const place =
        (topic === 'areas' || topic === 'area_groups') &&
        (/[\p{Alphabetic}&&\p{S}]/v.test(filter) || areasCalled(filter).length > 0);
      if (!codePrefix && !place) throw ctx.fail('empty_filter');
    }
    const limit = serveCount(input.limit, LIMIT);

    let group: Group | undefined;
    if (topic === 'area_groups' && wantedGroup !== undefined) {
      const place = resolveArea(wantedGroup);
      if (place.kind !== 'resolved') {
        const { candidates, kind: reason } = place;
        throw ctx.fail('unknown_group', describeMiss({ candidates, input: wantedGroup, reason }));
      }
      const { area } = place;
      const members = membersOf(area.m49);
      if (!members) {
        const next =
          area.kind === 'country'
            ? ' Send it in filter to list the regions and groups it belongs to.'
            : '';
        throw ctx.fail(
          'unknown_group',
          `"${wantedGroup}" is ${area.name} (M49 ${area.m49}), which has no list of member countries.${next}`,
        );
      }
      group = { area, members };
    }

    const needsCatalog = topic === 'breakdowns' || topic === 'codes' || topic === 'about';
    let expired: string | undefined;
    let all: readonly ReferenceRow[];
    if (needsCatalog) {
      const catalog = await getCatalogService().get(createCallBudget(ctx, ctx.signal));
      expired = expiredNotice(catalog);
      all = catalogRows(topic, catalog);
    } else {
      all = bundledRows(topic, group);
    }
    const { groups, notices, rows: found } = findRows(all, { filter, group, topic });
    const rows = found.slice(offset, offset + limit.value);

    const notice = joinNotices([
      expired && escapeMarkdownInline(expired),
      group && group.area.name !== wantedGroup
        ? `These are the countries of ${nameOf(group.area)}.`
        : undefined,
      wantedGroup !== undefined && topic !== 'area_groups'
        ? 'group applies only to topic area_groups and was ignored.'
        : undefined,
      ...notices,
      groups.length > 0 ? escapeMarkdownInline(membershipOf(groups)) : undefined,
      found.length > 0 && rows.length === 0
        ? `offset ${offset} is past the last of the ${found.length} entries.`
        : undefined,
      limit.notice,
    ]);
    if (notice) ctx.enrich.notice(notice);
    if (limit.notice) ctx.enrich({ applied_limit: limit.value });

    const end = offset + rows.length;
    return {
      topic,
      rows,
      total: found.length,
      ...(rows.length > 0 && end < found.length && { next_offset: end }),
    };
  },

  format({ next_offset, rows, topic, total }) {
    const lines = rows.map(({ code, kind, label, notes, parent }) => {
      const facts = [label, kind, parent === undefined ? undefined : `parent ${parent}`, notes]
        .filter((fact) => fact !== undefined)
        .map(escapeMarkdownInline);
      // A code span, because a caller sends the code back and `_T` would be escaped otherwise.
      return `- ${markdown().inlineCode(code).build()} ${facts.join(' · ')}`;
    });
    const more = next_offset === undefined ? '' : ` Next page: offset ${next_offset}.`;
    const text = [`**${topic}**: ${rows.length} of ${total} entries.${more}`, lines.join('\n')];
    return [{ type: 'text', text: text.filter((part) => part !== '').join('\n\n') }];
  },
});

type CatalogTopic = Extract<Topic, 'about' | 'breakdowns' | 'codes'>;

/** The region or group whose countries are asked for. */
interface Group {
  readonly area: Area;
  readonly members: readonly Area[];
}

/** Topics answered without waiting for the catalogue. */
function bundledRows(
  topic: Exclude<Topic, CatalogTopic>,
  group: Group | undefined,
): readonly ReferenceRow[] {
  switch (topic) {
    case 'goals':
      return GOALS.map(({ goal, title }) => ({ code: String(goal), label: title }));
    case 'targets':
      return TARGETS.map(({ goal, target, title }) => ({
        code: target,
        label: title,
        parent: String(goal),
      }));
    case 'areas':
      return listAreas().map(areaRow);
    case 'area_groups':
      return group
        ? group.members.map((area) => ({ ...areaRow(area), parent: group.area.m49 }))
        : listAreas().flatMap((area) => {
            const members = membersOf(area.m49);
            return members ? [{ ...areaRow(area), notes: `${members.length} countries` }] : [];
          });
  }
}

const areaRow = ({ iso2, iso3, kind, m49, name }: Area): ReferenceRow => ({
  code: m49,
  label: name,
  kind,
  ...(iso2 && iso3 && { notes: `ISO ${iso2}, ${iso3}` }),
});

function catalogRows(topic: CatalogTopic, catalog: Catalog): readonly ReferenceRow[] {
  switch (topic) {
    case 'breakdowns':
      return DIMENSION_IDS.flatMap((id) => dimensionRows(id, catalog));
    case 'codes':
      return codeRows(catalog);
    case 'about':
      return aboutRows(catalog);
  }
}

/** A breakdown, then its categories. */
function dimensionRows(id: DimensionId, catalog: Catalog): ReferenceRow[] {
  const name = DIMENSION_NAMES[id];
  const dimension = {
    code: name,
    label: `${breakdownShape[name].description} The source calls it ${id}.`,
    kind: 'dimension',
  } as const;
  if (id === 'CUST_BREAKDOWN') {
    return [
      {
        ...dimension,
        notes:
          'Its categories are not listed, because the source uses one code for different places. To see the names a series has for a country, call sdg_query_data with place in breakdown, then send one of them in where.',
      },
    ];
  }
  const categories = [...(catalog.labels.get(id) ?? [])].map(([code, label]): ReferenceRow => {
    const notes =
      code === TOTAL
        ? 'The overall figure. "Total" is accepted too.'
        : catalog.descriptions.get(id)?.get(code);
    return { code, label, kind: 'category', parent: name, ...(notes !== undefined && { notes }) };
  });
  return [
    {
      ...dimension,
      notes: `${categories.length} categories in the source's list. sdg_describe_indicator shows the ones a series uses.`,
    },
    ...categories,
  ];
}

/** The first two are what the SDMX guidelines of the source say. They explain no other label, so none is explained here. */
const NATURE_NOTES: ReadonlyMap<string, string> = new Map([
  ['C', 'Produced and disseminated by the country.'],
  ['E', 'Estimated by international agencies.'],
  ['N', 'Seen on the figures of regions and groups.'],
  ['_X', 'The source does not say. Left out of results.'],
]);

const STATUS_NOTES: ReadonlyMap<string, string> = new Map([
  ['A', 'Left out of results, being the normal case.'],
  ['B', 'Also given as series_break in comparability.'],
  ['X', 'Left out of results.'],
]);

function codeRows(catalog: Catalog): ReferenceRow[] {
  const natures = [...(catalog.labels.get('NATURE') ?? [])].map(([code, label]): ReferenceRow => {
    const notes = NATURE_NOTES.get(code);
    return {
      code,
      label: NATURE_TEXTS.get(code) ?? label,
      kind: 'nature',
      ...(notes !== undefined && { notes }),
    };
  });
  const statuses = [...(catalog.labels.get('OBS_STATUS') ?? [])].map(
    ([code, label]): ReferenceRow => {
      const notes = [catalog.descriptions.get('OBS_STATUS')?.get(code), STATUS_NOTES.get(code)]
        .filter((note) => note !== undefined)
        .join(' ');
      return { code, label, kind: 'status', ...(notes !== '' && { notes }) };
    },
  );
  const units = [...(catalog.labels.get('UNIT_MEASURE') ?? [])].map(
    ([code, label]): ReferenceRow => ({
      code,
      label,
      kind: 'unit',
      ...(code === NATIONAL_CURRENCY && {
        notes: "Each country's own currency, so figures of different countries are never ranked.",
      }),
    }),
  );
  return [...natures, ...statuses, ...units];
}

function aboutRows(catalog: Catalog): ReferenceRow[] {
  const { areasWithData, loadedAt, observations, series, version, years } = catalog;
  const countOf = (state: SeriesState): number =>
    [...series.values()].filter((entry) => entry.state === state).length;
  return [
    {
      code: 'observations',
      label: `${inFigures(observations)} observations, counting those the source lists without a figure.`,
    },
    {
      code: 'series',
      label: `${countOf('published')} series have figures. ${countOf('no_data') + countOf('retired')} more are listed with none for any place: ${countOf('no_data')} in state no_data and ${countOf('retired')} retired.`,
    },
    {
      code: 'places',
      label: `${areasWithData.size} countries, regions, groups and other areas have figures. Topic areas lists them.`,
    },
    { code: 'group_membership', label: membershipSourcesText() },
    {
      code: 'years',
      label: `${years.first} to ${years.last}. Each series and place covers its own part of that.`,
    },
    {
      code: 'release',
      label: `${getCatalogService().isExpired(catalog) ? 'Cached release.' : 'Only the current release.'} Its structure is version ${version}, read from UNdata on ${new Date(loadedAt).toISOString().slice(0, 16).replaceAll('T', ' at ')} UTC.`,
    },
    {
      code: 'update_dates',
      label:
        'The source gives no update date for the database as a whole. The field updated in sdg_get_area_profile, sdg_query_data and sdg_describe_indicator is the date of the figures shown.',
    },
    {
      code: 'terms',
      label:
        'UNdata lets its data and metadata be copied freely, duplicated and further distributed, provided that UNdata is cited as the reference: https://data.un.org/Host.aspx?Content=UNdataUse',
    },
    {
      code: 'citation',
      label: `${buildCitation({ series: [], sources: [] })} Add the series and its source organisation. The citation field of every result with figures has them.`,
    },
    {
      code: 'definitions',
      label:
        'Definitions come from the metadata of the United Nations Statistics Division, written by the agencies responsible for each indicator. The official PDFs are linked in metadata_urls.',
    },
    {
      code: 'not_covered',
      label:
        'Past releases, on-track verdicts, forecasts, national SDG portals, and metadata submitted by countries.',
    },
    {
      code: 'independence',
      label: 'This server is independent of the United Nations and not endorsed by it.',
    },
  ];
}

/** Words that name the topic itself, so that "goal 6" finds the targets of goal 6. */
const TOPIC_WORDS: Partial<Record<Topic, string>> = {
  goals: 'sdg goals goal',
  targets: 'sdg goals goal targets target',
};

/** "Kenya (M49 404)", as markdown. */
const nameOf = ({ m49, name }: Pick<Area, 'm49' | 'name'>): string =>
  `${escapeMarkdownInline(name)} (M49 ${m49})`;

/** What to look for, and where. */
interface Search {
  readonly filter: string;
  readonly group: Group | undefined;
  readonly topic: Topic;
}

/** What a filter finds. */
interface Found {
  /** The regions and groups whose members the rows go by. */
  readonly groups: readonly Area[];
  readonly notices: readonly (string | undefined)[];
  readonly rows: readonly ReferenceRow[];
}

function findRows(all: readonly ReferenceRow[], search: Search): Found {
  const { filter, group, topic } = search;
  const rows = filter === '' ? all : filterRows(all, filter, topic);
  const place = topic === 'area_groups' && !group ? placeCalled(filter) : undefined;
  if (place?.kind === 'resolved' && place.area.kind === 'country') {
    return findGroupsOf(place.area, all, rows, filter);
  }
  const several =
    place?.kind === 'ambiguous' ? severalPlacesNotice(filter, place.candidates) : undefined;
  const noMatch = rows.length === 0 ? noMatchNotice(all, search) : undefined;
  return { groups: group ? [group.area] : [], notices: [several ?? noMatch], rows };
}

/** The marks around a code are dropped, as they are around a word. */
function placeCalled(filter: string): AreaResolution {
  const place = resolveArea(filter);
  return place.kind === 'unknown' ? resolveArea(withoutEdgeMarks(filter)) : place;
}

/** A country is listed by the groups it belongs to. `matches` are those that the filter finds as words. */
function findGroupsOf(
  { m49, name }: Area,
  all: readonly ReferenceRow[],
  matches: readonly ReferenceRow[],
  filter: string,
): Found {
  const groups = groupsOf(m49);
  const country = escapeMarkdownInline(name);
  return {
    groups,
    notices: [
      `These are the regions and groups that ${country} belongs to.`,
      matches.length > 0 ? alsoFitsNotice(matches, filter) : undefined,
      groups.length === 1 ? `M49 has no region for ${country}.` : undefined,
    ],
    rows: groups.flatMap((group) => all.filter(({ code }) => code === group.m49)),
  };
}

/** Groups named one by one up to this many, and counted above it. */
const MAX_NAMED_GROUPS = 5;

function alsoFitsNotice(groups: readonly ReferenceRow[], filter: string): string {
  // "GR" and "RE" start the words group and region, which are the kind of an entry and in no name.
  const names = groups.map(({ code, label }) => ({ code, label }));
  const isInNames = filterRows(names, filter, 'area_groups').length === groups.length;
  const [one, several] = isInNames ? ['name', 'names'] : ['entry', 'entries'];
  if (groups.length > MAX_NAMED_GROUPS) {
    return `The filter also starts a word in the ${several} of ${groups.length} groups. Send a longer word to find those.`;
  }
  const list = listOf(groups.map(({ code, label }) => nameOf({ m49: code, name: label })));
  return `The filter also fits the ${groups.length === 1 ? one : several} of ${list}.`;
}

/** Undefined when none of the places is a country, which alone belongs to groups. */
function severalPlacesNotice(filter: string, places: readonly Area[]): string | undefined {
  const countries = places.filter(({ kind }) => kind === 'country');
  if (countries.length === 0) return;
  const next =
    countries.length === places.length
      ? 'Send a code to list the groups of one.'
      : 'Send the code of a country to list its groups.';
  return `"${escapeMarkdownInline(filter)}" can be ${places.map(nameOf).join(' or ')}. ${next}`;
}

/** For a filter that finds nothing: the places it may be a misspelling of, or what to try. */
function noMatchNotice(rows: readonly ReferenceRow[], { filter, group, topic }: Search): string {
  const place = topic === 'areas' || topic === 'area_groups' ? resolveArea(filter) : undefined;
  const near = place?.kind === 'unknown' ? place.candidates : [];
  // A country is not in the list of groups, and finds its own there.
  const listed = near.filter(
    ({ kind, m49 }) => (!group && kind === 'country') || rows.some(({ code }) => code === m49),
  );
  if (listed.length === 0) {
    return 'No match for the filter. Try one word, or drop the filter to see the whole list.';
  }
  return `No match for the filter. Places with a similar name: ${listed.map(nameOf).join('; ')}.`;
}

/** Entries the filter names exactly come first, then every other match, each in the order of the list. */
function filterRows(
  rows: readonly ReferenceRow[],
  filter: string,
  topic: Topic,
): readonly ReferenceRow[] {
  const asked = filter.toLowerCase();
  // Folded here, once, because the list has hundreds of entries.
  const words = [...new Set(asked.split(/\s+/).map(withoutEdgeMarks))]
    .filter((word) => word !== '')
    .map((word) => ({
      hasUnderscore: word.includes('_'),
      parts: [...new Set(foldText(word).split(' '))],
      word,
    }));
  // Under any of their names, as the other tools read a place.
  const named =
    topic === 'areas' || topic === 'area_groups' ? areasCalled(filter).map(({ m49 }) => m49) : [];
  const isExact = ({ code }: ReferenceRow) => named.includes(code) || code.toLowerCase() === asked;
  const matches = ({ code, kind, label, parent = '' }: ReferenceRow) => {
    const text = foldText([label, kind, TOPIC_WORDS[topic]].join(' ')).split(' ');
    return (
      words.length > 0 &&
      words.every(
        ({ hasUnderscore, parts, word }) =>
          startsCode(code, word) ||
          startsCode(parent, word) ||
          parts.every((part) =>
            // A code such as _T folds to a lone letter, which would start words all over the list.
            hasUnderscore ? text.includes(part) : text.some((entry) => startsWord(entry, part)),
          ),
      )
    );
  };
  return [...rows.filter(isExact), ...rows.filter((row) => !isExact(row) && matches(row))];
}

/** "6" starts 6.1 and 6.a but not 60, and "6.1" does not start 6.10. `word` is in lower case. */
function startsCode(code: string, word: string): boolean {
  if (!code.toLowerCase().startsWith(word)) return false;
  return !(/\d$/.test(word) && /^\d/.test(code.slice(word.length)));
}

/** A number must be the whole word: "15" is not the start of "150". */
const startsWord = (entry: string, part: string): boolean =>
  /^\d+$/.test(part) ? entry === part : entry.startsWith(part);
