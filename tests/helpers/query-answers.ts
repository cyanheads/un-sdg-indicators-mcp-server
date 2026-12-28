/**
 * @fileoverview Calls `sdg_query_data` and reads its answer on both surfaces, entry by entry: what the
 * markdown shows of a row, a line, a gap or a text, in the form that the structured content gives it.
 * @module tests/helpers/query-answers
 */

import { expect } from 'vitest';
import { queryDataTool } from '@/mcp-server/tools/definitions/query-data.tool.js';
import { BREAKDOWN_NAMES } from '@/services/sdg/types.js';
import { readLines } from './fake-sources.js';
import { figureCells, missingFrom, readMarkdown, tablesOf } from './surfaces.js';
import { answerOf, type CallOptions, linesOf, type Refusal, refusalOf } from './tool-services.js';

export type QueryInput = Parameters<typeof answerOf<typeof queryDataTool>>[1];
export type QueryAnswer = Awaited<ReturnType<typeof answerOf<typeof queryDataTool>>>;

type Data = QueryAnswer['data'];
type Breakdown = Data['rows'][number]['breakdown'];

/** Saved rows of the series that the tests of this tool ask for. */
export const PUBLISHED = [
  ...readLines('tools/figures.csv'),
  ...linesOf('kenya.csv', 'SG_DMK_JDC', 'SI_POV_NAHC', 'SP_TRN_PUBL'),
  ...linesOf('fifty-places.csv', 'SI_POV_NAHC', 'SL_EMP_EARN'),
  ...linesOf('mexico.csv', 'SH_IHR_CAPS'),
  ...linesOf('catalogue/cells.csv', 'SP_TRN_PUBL'),
];

/** An answer whose surfaces say the same. */
export async function ask(input: QueryInput, options?: CallOptions): Promise<QueryAnswer> {
  const answer = await answerOf(queryDataTool, input, options);
  const surfaces = surfacesOf(answer);
  expect(surfaces.text).toEqual(surfaces.data);
  return answer;
}

export const refuse = (input: QueryInput, options?: CallOptions): Promise<Refusal> =>
  refusalOf(queryDataTool, input, options);

/** The one entry of a list. */
export function only<T>(list: readonly T[]): T {
  const [first, ...others] = list;
  if (first === undefined || others.length > 0) throw new Error(`The list has ${list.length}.`);
  return first;
}

/** Year and value of each row. */
export const valuesOf = ({ data }: QueryAnswer): [year: number, value: number | null][] =>
  data.rows.map(({ value, year }) => [year, value]);

/** "sex: Female; age: 15 to 24 years old", in the order of the dimensions, or "overall". */
export const labelOf = (breakdown: Breakdown): string =>
  BREAKDOWN_NAMES.flatMap((name) =>
    breakdown[name] === undefined ? [] : [`${name}: ${breakdown[name]}`],
  ).join('; ') || 'overall';

/** Every combination of series and place on a page, as "SERIES.M49", once per row or gap. */
export const pairsOf = ({ data }: QueryAnswer): string[] =>
  [...data.rows, ...data.missing].map(({ m49, series }) => `${series}.${m49}`);

/* Surfaces */

/** What one surface says. Two that agree are equal. */
interface Surface {
  /** Rows and gaps on all pages, and where the next page starts. */
  readonly counts: readonly (number | undefined)[];
  /** Values of the structured content that are nowhere in the markdown. */
  readonly leftOut: readonly string[];
  readonly lines: readonly Record<string, unknown>[];
  readonly missing: readonly Record<string, unknown>[];
  readonly notes: readonly string[];
  /** By series, one record of filled cells per row. */
  readonly rows: Readonly<Record<string, readonly Record<string, string>[]>>;
  readonly sources: readonly string[];
}

/** Both surfaces of an answer. `text` is held against `data` for every single entry. */
function surfacesOf({ data, text }: QueryAnswer): { data: Surface; text: Surface } {
  const sections = text.split(/^(?=### )/m);
  const headed = (heading: string): string =>
    sections.find((section) => section.startsWith(`### ${heading}`)) ?? '';
  const sectionOf = (code: string): string =>
    sections.find((section) => /^### (\S+)/.exec(readMarkdown(section))?.[1] === code) ?? '';
  const codes = [
    ...new Set([...data.series.map(({ code }) => code), ...data.rows.map(({ series }) => series)]),
  ];
  return {
    data: {
      counts: [data.total, data.missing_total, data.next_offset],
      leftOut: [],
      lines: data.lines.map((line) => ({
        breakdown: labelOf(line.breakdown),
        covered: [line.years_covered.first_year, line.years_covered.last_year],
        leftOut: [],
        m49: line.m49,
        series: line.series,
        years: line.years_without_value,
      })),
      missing: inOrder(data.missing.map(readGap)),
      notes: data.notes.map(({ id, text }) => `${id}. ${oneLine(text)}`),
      rows: Object.fromEntries(
        codes.map((code) => [code, data.rows.filter(({ series }) => series === code).map(cellsOf)]),
      ),
      sources: data.sources.map(({ id, text }) => `${id}. ${oneLine(text)}`),
    },
    text: {
      counts: shownCounts(text),
      leftOut: [
        // The lists are compared entry by entry, which finds more and takes less time.
        ...missingFrom(text, {
          ...data,
          notice: data.notice && readMarkdown(data.notice),
          lines: [],
          missing: [],
          missing_total: null,
          notes: [],
          rows: [],
          sources: [],
          total: null,
        }),
        ...data.series.flatMap((one) => missingFrom(sectionOf(one.code), one)),
      ],
      lines: data.series.flatMap(({ code }) =>
        shownLines(sectionOf(code)).map(({ bullet, ...line }, index) => {
          const held = data.lines.filter(({ series }) => series === code)[index];
          const { change, comparability } = held ?? {};
          return { ...line, leftOut: missingFrom(bullet, { change, comparability }), series: code };
        }),
      ),
      missing: inOrder(shownGaps(headed('No figure'))),
      notes: shownTexts(headed('Notes')),
      rows: Object.fromEntries(codes.map((code) => [code, shownRows(sectionOf(code))])),
      sources: shownTexts(headed('Sources')),
    },
  };
}

const cellsOf = (row: Data['rows'][number]): Record<string, string> => ({
  Breakdown: labelOf(row.breakdown),
  M49: row.m49,
  ...(row.note_ids.length > 0 && { 'Note ids': row.note_ids.join(', ') }),
  Place: row.area,
  ...(row.source_id !== undefined && { 'Source id': String(row.source_id) }),
  ...figureCells(row),
});

/** A count of none is said in words, or by the absence of the list. */
function shownCounts(text: string): (number | undefined)[] {
  const read = (pattern: RegExp): number | undefined => {
    const [, digits] = pattern.exec(text) ?? [];
    return digits === undefined ? undefined : Number(digits);
  };
  return [
    /^Outcome: \w+\. No figures\./.test(text)
      ? 0
      : read(/^Outcome: \w+\. \d+ of (\d+) figures on this page\./),
    read(/^### No figure \(\d+ of (\d+) on this page\)$/m) ?? 0,
    read(/ Next page: offset (\d+)\.$/m),
  ];
}

/** The table of a series, with what is said once for every row put back into each. */
function shownRows(section: string): Record<string, string>[] {
  const [, shared = ''] = /^Every row: (.*)$/m.exec(section) ?? [];
  const cells = readMarkdown(shared)
    .split(' · ')
    .filter((fact) => fact !== '')
    .map((fact) => [fact.slice(0, fact.indexOf(': ')), fact.slice(fact.indexOf(': ') + 2)]);
  return tablesOf(section)
    .flat()
    .map((row) => ({ ...Object.fromEntries(cells), ...row }));
}

function shownLines(section: string) {
  const [list = ''] = section.split('\n\n').filter((part) => part.startsWith('- **'));
  return list
    .split(/^(?=- \*\*)/m)
    .filter((bullet) => bullet !== '')
    .map((bullet) => {
      const [head = ''] = bullet.split('\n');
      const [, m49 = '', breakdown = ''] =
        /\(M49 (\d+)\)\*\*, (.*?) · /.exec(readMarkdown(head)) ?? [];
      const [, first, last = first] = /values from (\d+) (?:to (\d+)|only)/.exec(head) ?? [];
      const [, years = ''] =
        /years without a value: (.*?)(?:\. What changed behind the figures:)?$/.exec(head) ?? [];
      return {
        breakdown,
        bullet,
        covered: [Number(first), Number(last)],
        m49,
        years: readYears(years),
      };
    });
}

/** "2001, 2003 to 2005" as four years. */
const readYears = (text: string): number[] =>
  text === 'none'
    ? []
    : text.split(', ').flatMap((run) => {
        const [first = Number.NaN, last = first] = run.split(' to ').map(Number);
        return Array.from({ length: last - first + 1 }, (_, index) => first + index);
      });

/** A numbered list. A number inside a text is escaped, so only the numbers of the list start an entry. */
const shownTexts = (section: string): string[] =>
  section
    .split(/^(?=\d+\. )/m)
    .slice(1)
    .map((entry) => oneLine(readMarkdown(entry.split(/\n\n(?=Cite as: )/)[0] ?? '')));

const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim();

const readGap = (gap: Data['missing'][number]): Record<string, unknown> => ({
  breakdowns: (gap.available_breakdowns ?? []).map(
    ({ breakdown, last_year }) => `${labelOf(breakdown)}, last in ${last_year}`,
  ),
  place: `${gap.area} (M49 ${gap.m49})`,
  reason: gap.reason,
  series: gap.series,
  ...(gap.available_breakdowns && {
    counts: `breakdowns: ${gap.available_breakdowns.length} of ${gap.available_breakdowns_total}`,
  }),
  ...(gap.breakdown && { line: labelOf(gap.breakdown) }),
  ...(gap.source_note !== undefined && { note: oneLine(gap.source_note) }),
  ...(gap.years_available && {
    years: `first value ${gap.years_available.first_year}, last value ${gap.years_available.last_year}`,
  }),
});

/** The markdown lists the gaps by series and reason, so their order says nothing. */
const inOrder = (gaps: readonly Record<string, unknown>[]) =>
  gaps.toSorted((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1));

function shownGaps(section: string): Record<string, unknown>[] {
  const gaps: { breakdowns: string[]; [fact: string]: unknown }[] = [];
  let group = { reason: '', series: '' };
  // A line break inside a text of the source belongs to the bullet that it stands in.
  for (const line of readMarkdown(section.replaceAll('\\\n', ' ')).split('\n')) {
    const [, series, reason, places] = /^- (\w+), (\w+):(.*)$/.exec(line) ?? [];
    if (series && reason) {
      group = { reason, series };
      for (const place of places?.split('; ') ?? []) {
        if (place !== '') gaps.push({ breakdowns: [], place: place.trim(), ...group });
      }
    } else if (line.startsWith('    - ')) {
      const [place = '', ...facts] = line.slice(6).split(' · ');
      const note = facts.find((fact) => fact.startsWith('source: '));
      const split = facts.find((fact) => fact.startsWith('line: '));
      const counts = facts.find((fact) => fact.startsWith('breakdowns: '));
      const years = facts.find((fact) => fact.startsWith('first value '));
      gaps.push({
        breakdowns: [],
        place,
        ...group,
        ...(counts !== undefined && { counts }),
        ...(split !== undefined && { line: split.slice('line: '.length) }),
        ...(note !== undefined && { note: oneLine(note.slice('source: '.length)) }),
        ...(years !== undefined && { years }),
      });
    } else if (line.startsWith('        - ')) {
      gaps.at(-1)?.breakdowns.push(line.slice(10));
    }
  }
  return gaps;
}
