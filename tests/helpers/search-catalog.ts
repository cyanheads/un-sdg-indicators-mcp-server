/**
 * @fileoverview A catalogue with enough of the published series to search in, loaded by the real
 * services from excerpts of the real answers.
 * @module tests/helpers/search-catalog
 */

import { vi } from 'vitest';
import type { Catalog, SeriesInfo } from '@/services/sdg/types.js';
import { createCaller } from './fake-host.js';
import { endOf, startServices } from './fake-sources.js';
import { readFixture } from './fixtures.js';

/** Runs on fake timers of its own, so call it from `beforeAll`. */
export async function loadSearchCatalog(): Promise<Catalog> {
  vi.useFakeTimers({ now: new Date('2026-12-23T12:00:00Z') });
  const { catalog, sources, stop } = startServices();
  try {
    sources.structure = exchange(
      sources.structure,
      / *<structure:Codelist id="CL_SERIES"[\s\S]*?<\/structure:Codelist>\r?\n/,
      readFixture('search/series-codes.xml'),
    );
    sources.coverage = exchange(
      sources.coverage,
      / *<common:KeyValue id="SERIES">[\s\S]*?<\/common:KeyValue>\r?\n/,
      readFixture('search/coverage-series.xml'),
    );
    const { error, value } = await endOf(catalog.get(createCaller().call), 1_000);
    if (!value) throw error ?? new Error('The catalogue did not load.');
    return value;
  } finally {
    stop();
    vi.useRealTimers();
  }
}

function exchange(document: string, element: RegExp, replacement: string): string {
  if (!element.test(document)) throw new Error(`Nothing in the document matches ${element}.`);
  return document.replace(element, () => replacement);
}

/** The same catalogue with other series. */
export const withSeries = (catalog: Catalog, series: Iterable<SeriesInfo>): Catalog => ({
  ...catalog,
  series: new Map(Array.from(series, (one) => [one.code.toUpperCase(), one])),
});
