/**
 * @fileoverview One series of an `sdg_get_area_profile` answer: its output shape, how it is read from the
 * rows of the place, and its markdown. Pure.
 *
 * Module contract:
 * - `readSeries` takes every row that the place has for the series, placeholders included, because the
 *   headline rule is decided over all years. At least one of them must have a value.
 * - A series without an overall figure has no `latest` of its own. Its figures are in `rows`, each with
 *   its categories, so that a category is never taken for the place as a whole.
 *
 * @module mcp-server/tools/area-profile-series
 */

import { z } from '@cyanheads/mcp-ts-core';
import { escapeMarkdownInline } from '@cyanheads/mcp-ts-core/utils';
import { byLabel } from '@/services/sdg/english.js';
import { breakdownOf, hasValue, notesOf, toFigure, unitOf } from '@/services/sdg/figures.js';
import { areCodes, changeSince, groupLines, reachOf, selectRows } from '@/services/sdg/headline.js';
import {
  type Breakdown,
  breakdownShape,
  type Change,
  type Comparability,
  changeShape,
  comparabilityShape,
  figureShape,
  type Reach,
  reachShape,
} from '@/services/sdg/shapes.js';
import {
  BREAKDOWN_NAMES,
  DIMENSION_NAMES,
  type Labels,
  type Observation,
  type SeriesInfo,
} from '@/services/sdg/types.js';
import {
  breakdownText,
  type FigureRow,
  renderBreakdown,
  renderChange,
  renderComparability,
  renderFigureTable,
  renderTitle,
  renderUnitFacts,
} from './render.js';

/** Largest category list the profile can show without a separate query. */
export const MAX_PROFILE_ROWS = 200;

const breakdownSchema = z.object(breakdownShape);
const figureSchema = z.object(figureShape);
const reachSchema = z.object(reachShape);

/** What the overall figure and a category have in common. */
const lineShape = {
  baseline: figureSchema
    .optional()
    .describe(
      'First figure in or after baseline_year. Absent when there is none before the latest one.',
    ),
  change: z
    .object(changeShape)
    .optional()
    .describe(
      'From baseline to latest. Absent without a baseline, when the two are not plain numbers in one unit and base period, and when they are codes that the title or a note explains, such as 1 for yes.',
    ),
};

const categorySchema = z
  .object({
    breakdown: breakdownSchema.describe('The categories these figures are for.'),
    latest: figureSchema.describe('Newest figure.'),
    ...lineShape,
    // Text, not objects: one level deeper, `lint:mcp` could no longer check that `format()` shows it.
    comparability: z
      .array(z.string())
      .describe(
        'What differs between baseline and latest, or breaks between them, each as "kind: detail" with the kinds of comparability on a series. Empty when nothing does.',
      ),
    source: z
      .string()
      .optional()
      .describe('Where the latest figure comes from, when the rows do not share one source.'),
    notes: z
      .array(z.string())
      .optional()
      .describe('Comments on the latest figure, when the rows do not share the same ones.'),
  })
  .describe('The figures of one category.');

export const profileSeriesSchema = z
  .object({
    code: z.string().describe('Series code, for the series input of the other tools.'),
    title: z.string().nullable().describe('Series title. Null when the source publishes none.'),
    status: z
      .enum(['ok', 'no_total', 'no_headline_row'])
      .describe(
        'ok: latest is the figure. no_total: there are only categories, in rows, and none of them stands for the whole place. no_headline_row: figures exist only for the combinations in available_breakdowns.',
      ),
    unit: z.string().describe('Unit of value, lower and upper.'),
    base_period: z
      .string()
      .optional()
      .describe('Year or years an index or a constant price is relative to.'),
    breakdown_used: breakdownSchema.describe(
      'Categories the figures are for where the source has a single one and no total, such as one age group. Empty for the overall figure.',
    ),
    latest: figureSchema.optional().describe('Newest figure. Present only when status is ok.'),
    ...lineShape,
    comparability: z
      .array(z.object(comparabilityShape).describe('One difference or break.'))
      .describe(
        'What differs between baseline and latest, or breaks between them. Read it before quoting change. Empty when nothing does.',
      ),
    no_total_for: z
      .array(z.enum(BREAKDOWN_NAMES))
      .describe(
        'Dimensions with categories and no overall figure. place means cities, sites or partner countries.',
      ),
    rows: z
      .array(categorySchema)
      .describe(
        'For no_total, one entry per category, newest first, up to rows_per_series. Otherwise empty.',
      ),
    rows_total: z
      .number()
      .int()
      .optional()
      .describe(
        `How many entries rows or available_breakdowns has in all. For a partial list, raise rows_per_series if this total is at most ${MAX_PROFILE_ROWS}. For larger totals, follow notice to page through sdg_query_data. Absent when status is ok.`,
      ),
    available_breakdowns: z
      .array(
        z
          .object({
            breakdown: breakdownSchema.describe('Categories.'),
            last_year: z.number().int().describe('Last year with a figure.'),
          })
          .describe('One combination of categories that has figures.'),
      )
      .describe('For no_headline_row, newest first, up to rows_per_series. Otherwise empty.'),
    years_available: reachSchema.describe(
      'First and last year with a value, for the figures shown here, or for any category when none are.',
    ),
    other_breakdowns_reach: reachSchema
      .optional()
      .describe('Years of the other categories, when they start earlier or end later.'),
    source: z
      .string()
      .optional()
      .describe(
        'Where the latest figure comes from. Absent when the source names nobody, or when each entry of rows names its own.',
      ),
    notes: z
      .array(z.string())
      .describe(
        'Comments the source attaches to the latest figure. Empty when there are none, or when each entry of rows has its own.',
      ),
    updated: z.string().describe('Date the source last updated the newest figure, as YYYY-MM-DD.'),
  })
  .describe('One series.');
export type ProfileSeries = z.infer<typeof profileSeriesSchema>;
type CategoryEntry = z.infer<typeof categorySchema>;

/** What the reading of every series in a call has in common. */
export interface ReadOptions {
  readonly baselineYear: number;
  readonly labels: Labels;
  /** Bound on `rows` and on `available_breakdowns`. */
  readonly rowsPerSeries: number;
}

/** A series as the answer has it. */
export interface SeriesReading {
  readonly entry: ProfileSeries;
  /** Of every figure in the entry, for the citation. Raw, with repeats. */
  readonly sources: readonly string[];
}

/** Two figures of one line, and what lies between them. */
interface LineReading {
  readonly baseline?: Observation;
  readonly breakdown: Breakdown;
  readonly change?: Change;
  readonly comparability: readonly Comparability[];
  readonly latest: Observation;
}

export function readSeries(
  { code, title }: SeriesInfo,
  rows: readonly Observation[],
  { baselineYear, labels, rowsPerSeries }: ReadOptions,
): SeriesReading {
  const { noTotalFor, rows: selected, used } = selectRows(rows);
  const hasHeadline = selected.some(hasValue);
  const readable = hasHeadline ? selected : rows;
  const lines = readLines(readable, { baselineYear, labels, title });
  const years = reachOf(readable);
  const [newest] = lines;
  if (!newest || !years) throw new Error(`Series ${code} has no figure to read.`);

  const status = !hasHeadline ? 'no_headline_row' : noTotalFor.length > 0 ? 'no_total' : 'ok';
  const listed = lines.slice(0, rowsPerSeries);
  const shown = hasHeadline ? listed : [];
  const figures = shown.flatMap(({ baseline, latest }) => (baseline ? [latest, baseline] : latest));
  const measured = hasHeadline ? figures : [newest.latest];
  const basePeriods = distinct(measured.flatMap(({ basePeriod }) => basePeriod ?? []));
  const sharesSource = distinct(shown.map(({ latest }) => latest.source)).length === 1;
  const sharesNotes = distinct(shown.map(({ latest }) => notesOf(latest).join('\n'))).length === 1;
  const { source, updated } = newest.latest;

  const entry: ProfileSeries = {
    code,
    title,
    status,
    unit: distinct(measured.map((row) => unitOf(row, labels))).join('; '),
    ...(basePeriods.length > 0 && { base_period: basePeriods.join('; ') }),
    breakdown_used: hasHeadline ? breakdownOf(used, labels) : {},
    ...(status === 'ok'
      ? { latest: toFigure(newest.latest, labels), ...toLineFields(newest, labels) }
      : {}),
    comparability: status === 'ok' ? [...newest.comparability] : [],
    no_total_for: noTotalFor.map((dimension) => DIMENSION_NAMES[dimension]),
    rows:
      status === 'no_total'
        ? shown.map((line): CategoryEntry => {
            const { latest } = line;
            return {
              breakdown: line.breakdown,
              latest: toFigure(latest, labels),
              ...toLineFields(line, labels),
              comparability: line.comparability.map(({ detail, kind }) => `${kind}: ${detail}`),
              ...(!sharesSource && latest.source !== undefined && { source: latest.source }),
              ...(!sharesNotes && { notes: [...notesOf(latest)] }),
            };
          })
        : [],
    ...(status !== 'ok' && { rows_total: lines.length }),
    available_breakdowns: hasHeadline
      ? []
      : listed.map(({ breakdown, latest }) => ({ breakdown, last_year: latest.year })),
    years_available: years,
    ...toOtherReach(rows, readable, years),
    ...(sharesSource && source !== undefined && { source }),
    notes: sharesNotes ? [...notesOf(newest.latest)] : [],
    updated,
  };
  return { entry, sources: figures.flatMap((row) => row.source ?? []) };
}

const distinct = <T>(values: readonly T[]): T[] => [...new Set(values)];

/** What every line of a series is read with. */
interface LineOptions extends Pick<ReadOptions, 'baselineYear' | 'labels'> {
  readonly title: string | null;
}

/** The lines that have a value, newest first, then in the order of their labels. */
function readLines(rows: readonly Observation[], options: LineOptions): readonly LineReading[] {
  return groupLines(rows)
    .flatMap(({ categories, rows: line }) => {
      const reading = readLine(line, options);
      return reading ? [{ ...reading, breakdown: breakdownOf(categories, options.labels) }] : [];
    })
    .sort((a, b) => b.latest.year - a.latest.year || compareBreakdowns(a.breakdown, b.breakdown));
}

/** `rows` by year. A bound or a range can be either figure, a placeholder never. */
function readLine(
  rows: readonly Observation[],
  { baselineYear, labels, title }: LineOptions,
): Omit<LineReading, 'breakdown'> | undefined {
  const latest = rows.findLast(hasValue);
  if (!latest) return;
  return {
    comparability: [],
    ...changeSince(baselineYear, latest, rows, labels, title),
    latest,
  };
}

/** A total comes before its categories. */
function compareBreakdowns(a: Breakdown, b: Breakdown): number {
  for (const name of BREAKDOWN_NAMES) {
    const order = byLabel(a[name] ?? '', b[name] ?? '');
    if (order !== 0) return order;
  }
  return 0;
}

const toLineFields = (
  { baseline, change }: LineReading,
  labels: Labels,
): Pick<ProfileSeries, 'baseline' | 'change'> => ({
  ...(baseline && { baseline: toFigure(baseline, labels) }),
  ...(change && { change }),
});

/** The overall figure can stop years before its parts, or begin years after them. */
function toOtherReach(
  rows: readonly Observation[],
  selected: readonly Observation[],
  years: Reach,
): Pick<ProfileSeries, 'other_breakdowns_reach'> {
  const others = reachOf([...new Set(rows).difference(new Set(selected))]);
  return others && (others.first_year < years.first_year || others.last_year > years.last_year)
    ? { other_breakdowns_reach: others }
    : {};
}

/** Under a heading of its own, one level below the indicator's. */
export function renderProfileSeries(series: ProfileSeries, baselineYear: number): string {
  const { available_breakdowns, latest, rows } = series;
  const used = renderBreakdown(series.breakdown_used);
  const facts = [
    `Status: ${series.status}`,
    ...(latest ? [`figure for: ${used || 'overall'}`] : used === '' ? [] : [`all for: ${used}`]),
    ...renderUnitFacts(series),
    `years with a value: ${renderReach(series.years_available)}`,
    ...(series.other_breakdowns_reach
      ? [`other categories: ${renderReach(series.other_breakdowns_reach)}`]
      : []),
    `updated: ${escapeMarkdownInline(series.updated)}`,
  ];
  return [
    `#### ${escapeMarkdownInline(series.code)} ${renderTitle(series.title)}`,
    facts.join(' · '),
    ...renderScope(series),
    ...(latest
      ? [
          renderFigureTable(toTable(latest, series.baseline)),
          renderDifference({ ...series, latest }, baselineYear, series),
          ...(series.comparability.length > 0 ? [renderComparability(series.comparability)] : []),
        ]
      : []),
    ...(rows.length > 0
      ? [
          renderFigureTable(
            rows.flatMap((row) =>
              toTable(row.latest, row.baseline, ['Category', breakdownText(row.breakdown)]),
            ),
          ),
          ...renderCategories(series, baselineYear),
        ]
      : []),
    ...(available_breakdowns.length > 0
      ? [
          available_breakdowns
            .map(
              ({ breakdown, last_year }) =>
                `- ${renderBreakdown(breakdown) || 'overall'}, last in ${last_year}`,
            )
            .join('\n'),
        ]
      : []),
    ...renderOrigin(series),
  ].join('\n\n');
}

/** What stands in for the overall figure where there is none, and how much of it is listed. */
function renderScope({
  available_breakdowns,
  no_total_for,
  rows,
  rows_total,
}: ProfileSeries): string[] {
  if (rows_total === undefined) return [];
  const dimensions = no_total_for.join(' and ');
  const kinds =
    rows.length > 0
      ? `by ${dimensions}`
      : `for combinations of categories${dimensions === '' ? '' : `, with no total by ${dimensions}`}`;
  const listed = rows.length + available_breakdowns.length;
  const more =
    rows_total > MAX_PROFILE_ROWS
      ? ', newest first. See the notice for how to page through sdg_query_data'
      : listed < rows_total
        ? ', newest first. Raise rows_per_series for more'
        : '';
  return [`No overall figure, only figures ${kinds}: ${listed} of ${rows_total} listed${more}.`];
}

const renderReach = ({ first_year, last_year }: Reach): string =>
  first_year === last_year ? String(first_year) : `${first_year} to ${last_year}`;

function toTable(
  latest: FigureRow['figure'],
  baseline: FigureRow['figure'] | undefined,
  ...lead: readonly (readonly [string, string])[]
): FigureRow[] {
  const row = (name: string, figure: FigureRow['figure']): FigureRow => ({
    figure,
    lead: new Map([...lead, ['Figure', name]]),
  });
  return [row('latest', latest), ...(baseline ? [row('baseline', baseline)] : [])];
}

/**
 * Says why there is no change, or that nothing was found to stand in its way. `explained` has the title
 * and the notes on the latest figure, which are what `changeBetween` reads codes from.
 */
function renderDifference(
  {
    baseline,
    change,
    comparability,
    latest,
  }: Pick<CategoryEntry, 'baseline' | 'change' | 'latest'> &
    Pick<CategoryEntry | ProfileSeries, 'comparability'>,
  baselineYear: number,
  explained: Pick<ProfileSeries, 'notes' | 'title'>,
): string {
  if (!baseline) {
    return `Change: none, there is no figure from ${baselineYear} on before the latest.`;
  }
  const hasCodes =
    baseline.value !== null &&
    latest.value !== null &&
    areCodes(explained.title, explained.notes, [baseline.value, latest.value]);
  const difference = change
    ? renderChange(change)
    : `none, because the ${hasCodes ? 'numbers are codes that the title or a note explains' : 'two are not plain numbers in one unit and base period'}`;
  return `Change: ${difference}. ${comparability.length === 0 ? 'Same source, nature and status, and no other difference stated.' : 'What changed behind the figures:'}`;
}

/** What the table of categories leaves unsaid. The absence of a baseline is said once for all. */
function renderCategories(
  { notes: sharedNotes, rows, title }: ProfileSeries,
  baselineYear: number,
): string[] {
  const items = rows.flatMap((row) => {
    const details = [
      ...row.comparability.map((text) => escapeMarkdownInline(text)),
      ...renderOrigin(row),
    ];
    if (!row.baseline && details.length === 0) return [];
    const explained = { notes: row.notes ?? sharedNotes, title };
    return [
      `- **${renderBreakdown(row.breakdown)}**${row.baseline ? ` ${renderDifference(row, baselineYear, explained)}` : ''}`,
      ...details.map((text) => `- ${text}`.replace(/^/gm, '    ')),
    ];
  });
  return [
    ...(rows.some(({ baseline }) => !baseline)
      ? [
          `Change: none without a baseline row, where no figure from ${baselineYear} on comes before the latest.`,
        ]
      : []),
    ...(items.length > 0 ? [items.join('\n')] : []),
  ];
}

const renderOrigin = ({
  notes = [],
  source,
}: {
  readonly notes?: readonly string[] | undefined;
  readonly source?: string | undefined;
}): string[] => [
  ...(source === undefined ? [] : [`Source: ${escapeMarkdownInline(source)}`]),
  ...notes.map((note) => `Note: ${escapeMarkdownInline(note)}`),
];
