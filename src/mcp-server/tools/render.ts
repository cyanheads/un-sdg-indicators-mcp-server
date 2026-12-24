/**
 * @fileoverview Markdown shared by the tools' `format()`, and the texts a page shares between rows. Pure.
 *
 * Module contract:
 * - Every `render…` function takes raw values and escapes them itself, so never pass it text that is
 *   already escaped. The other functions return raw text.
 * - An absent field renders as nothing, never as "undefined" or a guess, and an empty list as the
 *   empty string, its heading included.
 *
 * @module mcp-server/tools/render
 */

import { escapeMarkdownInline, markdownLink } from '@cyanheads/mcp-ts-core/utils';
import type {
  AreaRef,
  Breakdown,
  Change,
  Comparability,
  EmptySeries,
  Figure,
  ResolvedArea,
  Text,
  UnresolvedArea,
} from '@/services/sdg/shapes.js';
import { BREAKDOWN_NAMES } from '@/services/sdg/types.js';

/** One table row: the tool's own cells, by column heading, then the figure's fields. */
export interface FigureRow {
  /** A field that is absent leaves its cell blank. */
  readonly figure: { readonly [Field in keyof Figure]?: Figure[Field] | undefined };
  /** Raw values in column order. Every row of a table has the same headings. */
  readonly lead: ReadonlyMap<string, string>;
}

/** Numbers each distinct text once, from 1, in order of first use. One per list per page. */
export interface TextList {
  /** The number of a text, new or known. */
  idOf(text: string): number;
  /** Every text numbered so far, by number. */
  list(): Text[];
}

export function createTextList(): TextList {
  const ids = new Map<string, number>();
  return {
    idOf(text) {
      const id = ids.get(text) ?? ids.size + 1;
      ids.set(text, id);
      return id;
    },
    list: () => Array.from(ids, ([text, id]) => ({ id, text })),
  };
}

/** Names UNdata, the series and the source organisations, as its terms ask. Raw text for the `citation` field. */
export function buildCitation(cited: {
  readonly series: readonly { readonly code: string; readonly title: string | null }[];
  readonly sources: readonly string[];
}): string {
  const series = cited.series.map(({ code, title }) =>
    title === null ? code : `${title} (${code})`,
  );
  return [
    'UNdata (https://data.un.org), Global SDG Indicators Database, United Nations Statistics Division.',
    ...citedList('Series', series),
    ...citedList('Sources', cited.sources),
  ].join(' ');
}

function citedList(name: string, entries: readonly string[]): string[] {
  // Source texts carry line breaks and indents of their own.
  const distinct = new Set(entries.map((entry) => entry.trim().replace(/\s+/g, ' ')));
  distinct.delete('');
  if (distinct.size === 0) return [];
  const list = [...distinct].join('; ');
  return [`${name}: ${list}${list.endsWith('.') ? '' : '.'}`];
}

/**
 * One string for the single `ctx.enrich.notice` call a tool makes. Undefined when nothing applies. The
 * notice is shown as markdown, so a fragment escapes the names it quotes.
 */
export function joinNotices(fragments: readonly (string | undefined)[]): string | undefined {
  return fragments.filter((fragment) => fragment?.trim()).join(' ') || undefined;
}

const FIGURE_HEADINGS = {
  year: 'Year',
  period_covered: 'Period covered',
  value: 'Value',
  value_text: 'Published bound or range',
  value_scaled: 'Value in base unit',
  lower: 'Lower bound',
  upper: 'Upper bound',
  nature: 'Nature',
  status: 'Status',
} as const satisfies Record<keyof Figure, string>;

const FIGURE_FIELDS = Object.keys(FIGURE_HEADINGS) as readonly (keyof Figure)[];

/** One column per figure field that some row has. A bound or a range leaves `value` blank. */
export function renderFigureTable(rows: readonly FigureRow[]): string {
  const [first] = rows;
  if (!first) return '';
  const fields = FIGURE_FIELDS.filter((field) => rows.some(({ figure }) => figure[field] != null));
  return renderTable(
    [...first.lead.keys(), ...fields.map((field) => FIGURE_HEADINGS[field])],
    rows.map(({ figure, lead }) => [
      ...lead.values(),
      ...fields.map((field) => String(figure[field] ?? '')),
    ]),
  );
}

/**
 * Raw cells in the order of the headings. A null is written as an emphasised NULL, which stays apart
 * from an empty text and from the text "NULL". Without rows the headings still stand.
 */
export function renderTable(
  headings: readonly string[],
  rows: readonly (readonly (string | null)[])[],
): string {
  return [
    headings.map(renderCell),
    headings.map(() => '---'),
    ...rows.map((cells) => cells.map(renderCell)),
  ]
    .map((cells) => `| ${cells.join(' | ')} |`)
    .join('\n');
}

/** A row ends at a line break, so one inside a cell is written as the character reference that reads back as it. */
const renderCell = (text: string | null): string =>
  text === null
    ? '*NULL*'
    : text
        .split(/\r\n|\r|\n/)
        .map(escapeMarkdownInline)
        .join('&#10;');

/** "sex: Female; age: 15 to 24 years old", raw, for a table cell. The empty string for a breakdown at its totals. */
export function breakdownText(breakdown: Breakdown): string {
  return BREAKDOWN_NAMES.flatMap((name) =>
    breakdown[name] === undefined ? [] : [`${name}: ${breakdown[name]}`],
  ).join('; ');
}

/** `breakdownText`, escaped. */
export function renderBreakdown(breakdown: Breakdown): string {
  return escapeMarkdownInline(breakdownText(breakdown));
}

/** A series title, or the words that stand where the source publishes none. */
export function renderTitle(title: string | null): string {
  return title === null ? '(no title published)' : escapeMarkdownInline(title);
}

/** The unit and base period as entries of a line of facts, each only where there is one. */
export function renderUnitFacts({
  base_period,
  unit,
}: {
  readonly base_period?: string | undefined;
  readonly unit?: string | undefined;
}): string[] {
  return [
    ...(unit === undefined ? [] : [`unit: ${escapeMarkdownInline(unit)}`]),
    ...(base_period === undefined ? [] : [`base period: ${escapeMarkdownInline(base_period)}`]),
  ];
}

/** Links to the official PDFs, each named by its file. */
export function renderPdfLinks(urls: readonly string[]): string {
  return urls.map((url) => markdownLink(url.slice(url.lastIndexOf('/') + 1), url)).join(', ');
}

/** "Kenya (country, M49 404, ISO KE, KEN)". */
export function renderAreaRef(area: AreaRef): string {
  const iso = [area.iso2, area.iso3].filter((code) => code !== undefined).join(', ');
  const facts = [area.kind, `M49 ${area.m49}`, ...(iso === '' ? [] : [`ISO ${iso}`])];
  return escapeMarkdownInline(`${area.name} (${facts.join(', ')})`);
}

/** "-3.2 percentage points (-18.5%) from 2015 to 2022". */
export function renderChange(change: Change): string {
  const { absolute, first_year, last_year, percent, unit } = change;
  const relative = percent === null ? 'no percentage, the first value is 0' : `${signed(percent)}%`;
  return escapeMarkdownInline(
    `${signed(absolute)} ${unit} (${relative}) from ${first_year} to ${last_year}`,
  );
}

/** With a plus before a rise. */
export const signed = (value: number): string => (value > 0 ? `+${value}` : String(value));

/** A bullet per item. */
export function renderComparability(items: readonly Comparability[]): string {
  return items
    .map(({ detail, kind }) => `- **${kind}** ${escapeMarkdownInline(detail)}`)
    .join('\n');
}

/** A numbered list under a heading, whose numbers are the ids. They must run on from the first, as a `TextList` gives them. */
export function renderTexts(heading: string, texts: readonly Text[]): string {
  return renderSection(
    heading,
    texts.map(({ id, text }) => `${id}. ${escapeMarkdownInline(text)}`),
  );
}

const renderSection = (heading: string, lines: readonly string[]): string =>
  lines.length === 0 ? '' : `### ${escapeMarkdownInline(heading)}\n\n${lines.join('\n')}`;

/** Under a heading of its own. */
export function renderEmptySeries(series: readonly EmptySeries[]): string {
  return renderSection(
    'Listed by the source, no figure published for any place',
    series.flatMap((entry) => [
      `- ${renderSeriesName(entry)}`,
      `  - State: ${entry.state}`,
      `  - Indicator: ${entry.indicator === null ? 'none' : escapeMarkdownInline(entry.indicator)}`,
      ...(entry.source_note === undefined
        ? []
        : [`  - Reason given by the source: ${escapeMarkdownInline(entry.source_note)}`]),
      `  - Published series of the same indicator:${entry.same_indicator.length === 0 ? ' none' : ''}`,
      ...entry.same_indicator.map((other) => `    - ${renderSeriesName(other)}`),
    ]),
  );
}

/** "**code** title", as a list of series names them. */
export const renderSeriesName = ({ code, title }: Pick<EmptySeries, 'code' | 'title'>): string =>
  `**${escapeMarkdownInline(code)}** ${renderTitle(title)}`;

const REASONS = {
  ambiguous: 'ambiguous, it fits several places',
  unknown: 'unknown, it fits no place',
} as const satisfies Record<UnresolvedArea['reason'], string>;

/** Places sent as a code or under another name, and places not found with their candidates. Under headings of its own. */
export function renderAreaResolution(
  resolved: readonly ResolvedArea[],
  unresolved: readonly UnresolvedArea[],
): string {
  return [
    renderSection(
      'Places sent as a code or under another name',
      resolved.map(
        ({ input, m49, name }) => `- ${escapeMarkdownInline(`"${input}" is ${name} (M49 ${m49})`)}`,
      ),
    ),
    renderSection(
      'Places not settled',
      unresolved.flatMap(({ candidates, input, reason }) => [
        `- ${escapeMarkdownInline(`"${input}": ${REASONS[reason]}`)}${candidates.length === 0 ? '' : '. If you mean one of these, send its M49 code:'}`,
        ...candidates.map((area) => `  - ${renderAreaRef(area)}`),
      ]),
    ),
  ]
    .filter((section) => section !== '')
    .join('\n\n');
}
