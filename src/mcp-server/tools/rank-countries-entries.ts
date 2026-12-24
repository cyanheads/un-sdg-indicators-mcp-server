/**
 * @fileoverview The places of an `sdg_rank_countries` answer: the output shape of an entry in each of
 * its lists, how it is built from the ranking, and the markdown. Pure.
 *
 * Module contract:
 * - The numbers of sources and notes run through `rows`, then `reference`, then `named`, so that naming
 *   a country changes none of the others.
 * - Every `render…` function takes raw values and escapes them itself.
 *
 * @module mcp-server/tools/rank-countries-entries
 */

import { z } from '@cyanheads/mcp-ts-core';
import { escapeMarkdownInline } from '@cyanheads/mcp-ts-core/utils';
import { notesOf, toFigure } from '@/services/sdg/figures.js';
import { changeShape, comparabilityShape, figureShape, type Text } from '@/services/sdg/shapes.js';
import type { Labels, Observation } from '@/services/sdg/types.js';
import {
  type PlaceFigure,
  type RankedFigure,
  type Ranking,
  UNRANKED_REASONS,
  type UnrankedPlace,
} from './rank-countries-selection.js';
import { createTextList, renderComparability, renderFigureTable, signed } from './render.js';

const placeShape = {
  area: z.string().describe('Name of the place as the source writes it.'),
  m49: z.string().describe('M49 code of the place.'),
};

const iso3Schema = z
  .string()
  .optional()
  .describe('ISO 3166-1 alpha-3 code. Absent for a place that has none.');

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
type CitedFigure = z.infer<z.ZodObject<typeof citedFigureShape>>;

/** The fields of a shape whose meaning the schema of `rows` gives in full: every client is sent every copy. */
function asInRows<Shape extends Readonly<Record<string, z.ZodType>>>(shape: Shape): Shape {
  const fields = Object.entries(shape).map(([name, field]) => [
    name,
    field.describe('As in rows.'),
  ]);
  return Object.fromEntries(fields) as Shape;
}

/** Beside a figure in an order by change. */
const changeFields = {
  baseline: z
    .object(asInRows(citedFigureShape))
    .optional()
    .describe(
      'With baseline_year: the first figure in or after it, where the change starts. Absent when there is none before this one.',
    ),
  change: z
    .object(changeShape)
    .optional()
    .describe(
      'With baseline_year: from baseline to this figure. Absent when one is not subtracted from the other.',
    ),
  comparability: z
    .array(z.object(comparabilityShape).describe('One difference or break.'))
    .optional()
    .describe(
      'With a baseline: what differs between the two figures, or breaks between them. Read it before quoting change. Empty when nothing does.',
    ),
};

/** `changeFields` in the lists after `rows`. */
const sameChangeFields = asInRows({
  baseline: changeFields.baseline,
  change: z.object(asInRows(changeShape)).optional(),
  comparability: z.array(z.object(asInRows(comparabilityShape)).describe('As in rows.')).optional(),
});

export const rowSchema = z
  .object({
    rank: z
      .number()
      .int()
      .describe(
        'Place in the order of the figures or, with baseline_year, of their changes. Equal ones share a rank and the next one is skipped. A published bound such as "<2.5" ranks as the number it names.',
      ),
    ...placeShape,
    iso3: iso3Schema,
    ...citedFigureShape,
    ...changeFields,
  })
  .describe('One country.');
type RowEntry = z.infer<typeof rowSchema>;

export const referenceSchema = z
  .object({ ...placeShape, ...citedFigureShape, ...sameChangeFields })
  .describe('One place that is not ranked.');
type ReferenceEntry = z.infer<typeof referenceSchema>;

const reasonSchema = z
  .enum(UNRANKED_REASONS)
  .describe(
    'range_only: its latest figure in the years of the ranking is a range, which has no one place in an order. Four occur only with baseline_year. no_baseline: it has no figure from that year on before the one that would be ranked. bound: one of its two figures is only a bound, or the first is a range. unit_differs: the two are in another multiplier or base period. baseline_not_positive: change_in is percent, and the first figure is 0 or below. outside_window: it has figures, but none in the years of the ranking. only_other_categories: the source lists it for this series, but not in the category ranked. no_data: the source does not list it, or lists it without any figure.',
  );

const lastYearSchema = z
  .number()
  .int()
  .optional()
  .describe(
    'Year of its figure in the years of the ranking, or for outside_window the newest year with one. Absent for only_other_categories and no_data.',
  );

const sourceNoteSchema = z
  .string()
  .optional()
  .describe("The source's own words on the missing figure, when it gives any.");

export const notRankedSchema = z
  .object({
    ...placeShape,
    reason: reasonSchema,
    last_year: lastYearSchema,
    value_text: z
      .string()
      .optional()
      .describe(
        'The published range, such as "1100 to 2100", in the unit of the series. Present when reason is range_only.',
      ),
    source_note: sourceNoteSchema,
  })
  .describe('One place without a rank, or without a figure to compare.');
type NotRankedEntry = z.infer<typeof notRankedSchema>;

export const namedSchema = z
  .object({
    ...placeShape,
    iso3: asInRows({ iso3: iso3Schema }).iso3,
    rank: rowSchema.shape.rank.optional().describe('As in rows. Absent without a rank.'),
    reason: reasonSchema.optional().describe('As in not_ranked. Absent with a rank.'),
    last_year: lastYearSchema.describe('As in not_ranked.'),
    source_note: sourceNoteSchema.describe('As in not_ranked.'),
    ...z.object(asInRows(citedFigureShape)).partial().shape,
    ...sameChangeFields,
  })
  .describe('One country, with the fields of its row, or its reason and any figure it has.');
type NamedEntry = z.infer<typeof namedSchema>;

/** The entries of an answer that carry figures, with the sources and notes they point at. */
export interface PlaceEntries {
  readonly named: NamedEntry[];
  readonly notes: Text[];
  readonly reference: ReferenceEntry[];
  readonly rows: RowEntry[];
  readonly sources: Text[];
}

export function toEntries(
  page: readonly RankedFigure[],
  { named, reference }: Pick<Ranking, 'named' | 'reference'>,
  labels: Labels,
): PlaceEntries {
  const notes = createTextList();
  const sources = createTextList();
  const toCited = (observation: Observation): CitedFigure => ({
    ...toFigure(observation, labels),
    ...(observation.source !== undefined && { source_id: sources.idOf(observation.source) }),
    note_ids: notesOf(observation).map((note) => notes.idOf(note)),
  });
  const toReference = ({ area, observation, since }: PlaceFigure): ReferenceEntry => ({
    area: area.name,
    m49: area.m49,
    ...toCited(observation),
    ...(since && {
      baseline: toCited(since.baseline),
      ...(since.change && { change: since.change }),
      comparability: [...since.comparability],
    }),
  });
  const toRow = (figure: RankedFigure): RowEntry => ({
    rank: figure.rank,
    ...toIso3(figure),
    ...toReference(figure),
  });
  const toNamed = (place: RankedFigure | UnrankedPlace): NamedEntry =>
    'rank' in place
      ? toRow(place)
      : { ...toIso3(place), ...toNotRanked(place), ...(place.figure && toReference(place.figure)) };
  const rows = page.map(toRow);
  const entries = { reference: reference.map(toReference), named: named.map(toNamed) };
  return { ...entries, notes: notes.list(), rows, sources: sources.list() };
}

const toIso3 = ({ area }: Pick<PlaceFigure, 'area'>): { readonly iso3?: string } =>
  area.iso3 === undefined ? {} : { iso3: area.iso3 };

export function toNotRanked(place: UnrankedPlace): NotRankedEntry {
  const { area, lastYear, reason, sourceNote, valueText } = place;
  return {
    area: area.name,
    m49: area.m49,
    reason,
    ...(lastYear !== undefined && { last_year: lastYear }),
    ...(valueText !== undefined && { value_text: valueText }),
    ...(sourceNote !== undefined && { source_note: sourceNote }),
  };
}

/* Markdown */

/** An entry of `rows`, `named` or `reference`. */
type PlaceEntry = Partial<NamedEntry> & Pick<NamedEntry, 'area' | 'm49'>;

type Cell = readonly [heading: string, text: string];

/** What tells a place from the others, on each of its lines. */
const placeCells = ({ area, iso3, m49, rank, reason }: PlaceEntry): Cell[] => [
  ['Rank', String(rank ?? '')],
  ['Place', area],
  ['M49', m49],
  ['ISO3', iso3 ?? ''],
  ['No rank because', reason ?? ''],
];

/** What is said of a place once. */
const factCells = ({ change, last_year, source_note }: Partial<PlaceEntry>): Cell[] => [
  ['Last year', String(last_year ?? '')],
  ['Reason the source gives', source_note ?? ''],
  ['Change', change ? signed(change.absolute) : ''],
  ['Percent', change ? (change.percent === null ? 'none' : signed(change.percent)) : ''],
  ['Unit of change', change?.unit ?? ''],
  ['Years compared', change ? `${change.first_year} to ${change.last_year}` : ''],
];

const citationCells = ({
  note_ids = [],
  source_id,
}: Pick<PlaceEntry, 'note_ids' | 'source_id'>): Cell[] => [
  ['Source id', String(source_id ?? '')],
  ['Note ids', note_ids.join(', ')],
];

/**
 * Heading and table, without the columns that are blank in every row, then what differs behind each
 * change. A place with a baseline takes two lines. `end` names the figure that a change ends in.
 */
export function renderPlaces(
  heading: string,
  entries: readonly PlaceEntry[],
  end: string,
): string[] {
  if (entries.length === 0) return [];
  const hasBaselines = entries.some(({ baseline }) => baseline);
  const lines = entries.flatMap((entry) => {
    const { baseline, year } = entry;
    const name = hasBaselines && year !== undefined ? end : '';
    const own: Cell[] = [...factCells(entry), ['Figure', name], ...citationCells(entry)];
    const start: Cell[] = [
      ...factCells({}),
      ['Figure', 'baseline'],
      ...citationCells(baseline ?? {}),
    ];
    return [
      { cells: [...placeCells(entry), ...own], figure: entry },
      ...(baseline ? [{ cells: [...placeCells(entry), ...start], figure: baseline }] : []),
    ];
  });
  const filled = new Set(
    lines.flatMap(({ cells }) => cells.flatMap(([name, text]) => (text === '' ? [] : name))),
  );
  const table = lines.map(({ cells, figure }) => ({
    figure,
    lead: new Map(cells.filter(([name]) => filled.has(name))),
  }));
  return [`### ${heading}`, renderFigureTable(table), ...renderDifferences(entries)];
}

/** One bullet per place that has any. */
function renderDifferences(entries: readonly PlaceEntry[]): string[] {
  const items = entries.flatMap(({ area, comparability = [] }) =>
    comparability.length === 0
      ? []
      : [
          `- **${escapeMarkdownInline(area)}**`,
          renderComparability(comparability).replace(/^/gm, '    '),
        ],
  );
  return items.length === 0
    ? []
    : ['What differs between the two figures, or breaks between them:', items.join('\n')];
}

/** Entries of one reason: in a row when there is little to say, else one line each. */
export function renderNotRanked(entries: readonly NotRankedEntry[]): string {
  const [first] = entries;
  if (!first) return '';
  const places = entries.map(({ area, last_year, m49, reason, source_note, value_text }) =>
    [
      escapeMarkdownInline(`${area} (M49 ${m49})`),
      ...(last_year === undefined
        ? []
        : value_text !== undefined
          ? [`${escapeMarkdownInline(value_text)} in ${last_year}`]
          : [`${reason === 'outside_window' ? 'last figure' : 'figure of'} ${last_year}`]),
      ...(source_note === undefined ? [] : [`source: ${escapeMarkdownInline(source_note)}`]),
    ].join(', '),
  );
  return entries.some(({ source_note }) => source_note !== undefined)
    ? [`- ${first.reason}:`, ...places.map((place) => `    - ${place}`)].join('\n')
    : `- ${first.reason}: ${places.join('; ')}`;
}
