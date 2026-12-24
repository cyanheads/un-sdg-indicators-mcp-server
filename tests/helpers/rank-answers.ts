/**
 * @fileoverview Calls `sdg_rank_countries` and reads its answer, which has to say the same on both
 * surfaces: every value of the structured content is in the markdown, and each table has the figures of
 * its list, each beside its own place.
 * @module tests/helpers/rank-answers
 */

import { expect } from 'vitest';
import { rankCountriesTool } from '@/mcp-server/tools/definitions/rank-countries.tool.js';
import { figureCells, missingFrom, readMarkdown, tablesOf } from './surfaces.js';
import { answerOf, type CallOptions, refusalOf } from './tool-services.js';

export type RankInput = Parameters<typeof answerOf<typeof rankCountriesTool>>[1];
export type RankAnswer = Awaited<ReturnType<typeof answerOf<typeof rankCountriesTool>>>;
export type RankData = RankAnswer['data'];

/** An entry of `rows`, `named` or `reference`. */
type Entry = NonNullable<RankData['named']>[number];

const signed = (value: number): string => (value > 0 ? `+${value}` : String(value));

/** The cells of a place, by column heading: one row, or two when it has a baseline. */
function cellsOf(entry: Entry, hasBaselines: boolean, end: string): Record<string, string>[] {
  const { baseline, change } = entry;
  const place = {
    ...(entry.rank !== undefined && { Rank: String(entry.rank) }),
    Place: entry.area,
    M49: entry.m49,
    ...(entry.iso3 !== undefined && { ISO3: entry.iso3 }),
    ...(entry.reason !== undefined && { 'No rank because': entry.reason }),
  };
  const cited = (figure: Omit<Entry, 'area' | 'm49'>, name: string) => ({
    ...(hasBaselines && { Figure: name }),
    ...(figure.source_id !== undefined && { 'Source id': String(figure.source_id) }),
    ...(figure.note_ids?.length && { 'Note ids': figure.note_ids.join(', ') }),
    ...figureCells(figure),
  });
  const own = {
    ...place,
    ...(entry.last_year !== undefined && { 'Last year': String(entry.last_year) }),
    ...(entry.source_note !== undefined && { 'Reason the source gives': entry.source_note }),
    ...(change && {
      Change: signed(change.absolute),
      Percent: change.percent === null ? 'none' : signed(change.percent),
      'Unit of change': change.unit,
      'Years compared': `${change.first_year} to ${change.last_year}`,
    }),
    ...(entry.year !== undefined && cited(entry, end)),
  };
  return [own, ...(baseline ? [{ ...place, ...cited(baseline, 'baseline') }] : [])];
}

/**
 * Checks both surfaces of the answer as it comes in. An empty list has no section of its own in the
 * markdown, which is how a total of 0 reads there. The notice is returned as a reader of the markdown
 * sees it.
 */
export async function rank(input: RankInput, options?: CallOptions): Promise<RankAnswer> {
  const { data, notice, text } = await answerOf(rankCountriesTool, input, options);
  const shown = { ...data, notice: readMarkdown(notice) };
  expect(missingFrom(text, shown).filter((entry) => !/^\w*total\w* = 0$/.test(entry))).toEqual([]);
  expect({
    named: text.includes('### Countries named in areas'),
    options: text.includes('### Options'),
    ranked: !text.includes('No country is ranked.'),
    unranked: text.includes('### No rank'),
  }).toEqual({
    named: data.named !== undefined,
    options: data.options_total > 0,
    ranked: data.total_ranked > 0,
    unranked: data.not_ranked_total > 0,
  });
  const end = data.window.year === undefined ? 'latest' : 'end';
  const lists: (readonly Entry[])[] = [data.rows, data.named ?? [], data.reference];
  expect(tablesOf(text)).toEqual(
    lists
      .filter((list) => list.length > 0)
      .map((list) => {
        const hasBaselines = list.some(({ baseline }) => baseline);
        return list.flatMap((entry) => cellsOf(entry, hasBaselines, end));
      }),
  );
  return { data, notice: shown.notice, text };
}

export const refuse = (input: RankInput, options?: CallOptions) =>
  refusalOf(rankCountriesTool, input, options);

/** Every page of a call, from the first to the one without a `next_offset`. */
export async function walk(input: RankInput): Promise<readonly RankData[]> {
  const pages: RankData[] = [];
  let offset: number | undefined = 0;
  while (offset !== undefined) {
    const { data }: RankAnswer = await rank({ ...input, offset });
    pages.push(data);
    offset = data.next_offset;
  }
  return pages;
}

/** Rank, place and figure of each row. */
export const orderOf = ({ data }: RankAnswer) =>
  data.rows.map(({ area, rank, value, value_text }) => [rank, area, value ?? value_text]);

export const reasonsOf = ({ data }: RankAnswer) =>
  data.not_ranked.map(({ area, last_year, reason }) => [
    area,
    reason,
    ...(last_year === undefined ? [] : [last_year]),
  ]);

/** The `where` that a notice proposes. */
export function exampleIn({ notice }: RankAnswer): Record<string, string> {
  const [example] = /\{.*\}/.exec(notice) ?? [];
  if (example === undefined) throw new Error(`There is no example in: ${notice}`);
  return JSON.parse(example) as Record<string, string>;
}
