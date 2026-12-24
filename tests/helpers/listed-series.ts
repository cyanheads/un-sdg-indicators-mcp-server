/**
 * @fileoverview More published series for the catalogue of `startTools`, for the tools that look for
 * one or describe one.
 * @module tests/helpers/listed-series
 */

import type { FakeSources } from './fake-sources.js';
import { readFixture } from './fixtures.js';

const SERIES_CODE = / *<structure:Code id="(\w+)">[\s\S]*?<\/structure:Code>\r?\n/g;
const SERIES_VALUE = / *<common:Value>(\w+)<\/common:Value>\r?\n/g;
const SERIES_LIST = /<structure:Codelist id="CL_SERIES"[\s\S]*?<\/structure:Codelist>/;
const CATEGORY_LIST = /<structure:Codelist id="CL_COMP_BREAKDOWN"[\s\S]*?<\/structure:Codelist>/;
const COVERED_SERIES = /<common:KeyValue id="SERIES">[\s\S]*?<\/common:KeyValue>/;

/**
 * Adds the series of `fixtures/describe` and `fixtures/search` to the code list and the coverage. Call
 * it before the first tool does, which is when the catalogue loads. Those of `describe` come first in
 * the list, then the ones already there. A series in two excerpts is listed once.
 */
export function listMoreSeries(sources: FakeSources): void {
  const around = (file: string) => [`describe/${file}`, `search/${file}`] as const;
  sources.structure = merge(
    sources.structure,
    SERIES_LIST,
    SERIES_CODE,
    ...around('series-codes.xml'),
  );
  sources.coverage = merge(
    sources.coverage,
    COVERED_SERIES,
    SERIES_VALUE,
    ...around('coverage-series.xml'),
  );
}

/**
 * Adds the two series of `fixtures/figures`, after the ones already there: `DI_ILL_IN`, which has ranges
 * in place of numbers, and `SL_CPA_YEMP`, whose comments explain its scores. Call it as early as
 * `listMoreSeries`. The rows are in `figures/figures.csv`.
 */
export function listRangesAndScores(sources: FakeSources): void {
  sources.structure = merge(
    merge(sources.structure, SERIES_LIST, SERIES_CODE, undefined, 'figures/series-codes.xml'),
    CATEGORY_LIST,
    SERIES_CODE,
    undefined,
    'figures/category-codes.xml',
  );
  sources.coverage = merge(
    sources.coverage,
    COVERED_SERIES,
    SERIES_VALUE,
    undefined,
    'figures/coverage-series.xml',
  );
}

/** The entries of the two files before and after those that the list has. */
function merge(
  document: string,
  list: RegExp,
  entry: RegExp,
  before: string | undefined,
  after: string,
): string {
  const [present] = list.exec(document) ?? [];
  if (present === undefined) throw new Error(`Nothing in the document matches ${list}.`);
  const [first, last] = [before === undefined ? '' : readFixture(before), readFixture(after)];
  const entries = new Map<string, string>();
  for (const [text, code = ''] of [first, present, last].flatMap((from) => [
    ...from.matchAll(entry),
  ])) {
    if (!entries.has(code)) entries.set(code, text);
  }
  const start = present.search(entry);
  const end = present.lastIndexOf('\n') + 1;
  const merged = `${present.slice(0, start)}${[...entries.values()].join('')}${present.slice(end)}`;
  return document.replace(list, () => merged);
}
