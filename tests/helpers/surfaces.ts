/**
 * @fileoverview Reads the markdown of an answer back, to compare it with the structured content.
 * @module tests/helpers/surfaces
 */

import type { Figure } from '@/services/sdg/shapes.js';

const ENTITIES: Readonly<Record<string, string>> = { amp: '&', gt: '>', lt: '<', quot: '"' };

/** The text that a reader of the markdown sees. A line break that was written into a cell comes back as one. */
export function readMarkdown(markdown: string): string {
  return markdown.replace(
    /\\(\r?\n)|\\([!-/:-@[-`{-~])|&#(\d+);|&(amp|gt|lt|quot);/g,
    (_, lineBreak?: string, character?: string, code?: string, entity?: string) =>
      lineBreak ??
      character ??
      (code === undefined ? (ENTITIES[entity ?? ''] ?? '') : String.fromCodePoint(Number(code))),
  );
}

/** The rows of every table, in order, by column heading. A blank cell is left out. */
export function tablesOf(markdown: string): readonly (readonly Record<string, string>[])[] {
  const tables: Record<string, string>[][] = [];
  let headings: readonly string[] | undefined;
  for (const line of markdown.split('\n')) {
    if (!line.startsWith('| ')) {
      headings = undefined;
      continue;
    }
    const cells = line
      .slice(2, -2)
      .split(/ \| /)
      .map((cell) => readMarkdown(cell.trim()));
    if (!headings) {
      headings = cells;
      tables.push([]);
    } else if (!cells.every((cell) => cell === '---')) {
      const named = cells.map((cell, index) => [headings?.[index] ?? '', cell] as const);
      tables.at(-1)?.push(Object.fromEntries(named.filter(([, cell]) => cell !== '')));
    }
  }
  return tables;
}

const FIGURE_COLUMNS = {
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

/** The cells that a figure fills, by column heading. */
export function figureCells(
  figure: {
    readonly [Field in keyof Figure]?: Figure[Field] | undefined;
  },
): Record<string, string> {
  const fields = Object.entries(FIGURE_COLUMNS) as [keyof Figure, string][];
  return Object.fromEntries(
    fields.flatMap(([field, heading]) => {
      const value = figure[field];
      return value === undefined || value === null ? [] : [[heading, String(value)]];
    }),
  );
}

/** Paths of the values that the markdown does not show, each with its value. */
export function missingFrom(markdown: string, structured: unknown): readonly string[] {
  const text = flatten(readMarkdown(markdown));
  // "2003 to 2007" stands for the years between, too.
  const years = Array.from(text.matchAll(/\b(\d{4}) to (\d{4})\b/g), ([, first, last]) =>
    Array.from({ length: Number(last) - Number(first) + 1 }, (_, index) => Number(first) + index),
  ).flat();
  return leavesOf(structured).flatMap(([path, value]) => {
    const isShown =
      typeof value === 'number'
        ? new RegExp(`(?<![\\d.])${RegExp.escape(String(value))}(?!\\d|\\.\\d)`).test(text) ||
          (path.includes('years_without_value') && years.includes(value))
        : text.includes(flatten(String(value)));
    return isShown ? [] : [`${path} = ${value}`];
  });
}

const flatten = (text: string): string => text.replace(/\s+/g, ' ').trim();

function leavesOf(value: unknown, path = ''): [path: string, value: unknown][] {
  if (value === null || value === undefined) return [];
  if (typeof value !== 'object') return [[path, value]];
  return Object.entries(value).flatMap(([key, child]) =>
    leavesOf(child, path === '' ? key : `${path}.${key}`),
  );
}
