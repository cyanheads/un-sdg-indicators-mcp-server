/**
 * @fileoverview More published series for the catalogue of `startTools`, for the tools that look for
 * one or describe one.
 * @module tests/helpers/listed-series
 */

import type { FakeSources } from './fake-sources.js';
import { readFixture } from './fixtures.js';

const SERIES_CODE = / *<structure:Code id="(\w+)">[\s\S]*?<\/structure:Code>\r?\n/g;
const SERIES_VALUE = / *<common:Value>(\w+)<\/common:Value>\r?\n/g;

/**
 * Adds the series of `fixtures/describe` and `fixtures/search` to the code list and the coverage. Call
 * it before the first tool does, which is when the catalogue loads. Those of `describe` come first in
 * the list, then the ones already there. A series in two excerpts is listed once.
 */
export function listMoreSeries(sources: FakeSources): void {
  sources.structure = merge(
    sources.structure,
    /<structure:Codelist id="CL_SERIES"[\s\S]*?<\/structure:Codelist>/,
    SERIES_CODE,
    'series-codes.xml',
  );
  sources.coverage = merge(
    sources.coverage,
    /<common:KeyValue id="SERIES">[\s\S]*?<\/common:KeyValue>/,
    SERIES_VALUE,
    'coverage-series.xml',
  );
}

function merge(document: string, list: RegExp, entry: RegExp, file: string): string {
  const [present] = list.exec(document) ?? [];
  if (present === undefined) throw new Error(`Nothing in the document matches ${list}.`);
  const [first, last] = [readFixture(`describe/${file}`), readFixture(`search/${file}`)];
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
