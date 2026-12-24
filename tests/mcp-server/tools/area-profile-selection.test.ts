/**
 * @fileoverview Which series a topic brings into an area profile, and which it leaves out.
 * @module tests/mcp-server/tools/area-profile-selection.test
 */

import { beforeAll, describe, expect, it } from 'vitest';
import { selectByTopic } from '@/mcp-server/tools/area-profile-selection.js';
import type { Catalog, SeriesInfo } from '@/services/sdg/types.js';
import { loadSearchCatalog, withSeries } from '../../helpers/search-catalog.js';

let catalog: Catalog;
beforeAll(async () => {
  catalog = await loadSearchCatalog();
});

const published = (code: string, title: string, ...indicators: string[]): SeriesInfo => ({
  code,
  indicators,
  state: 'published',
  title,
});

/** What a topic comes to among the series given: the codes by indicator, and the indicators cut short. */
function select(topic: string, ...series: SeriesInfo[]) {
  const { narrowed, series: placed } = selectByTopic(withSeries(catalog, series), topic);
  return {
    narrowed,
    placed: placed.map(({ indicator, info }) => [indicator.indicator, info.code]),
  };
}

describe('a topic', () => {
  const COMPUTERS = published('ZZ_COMPUTERS', 'Proportion of schools with computers', '4.a.1');
  const TAPS = published('ZZ_TAPS', 'Proportion of schools with taps', '4.a.1');

  it('met by one series alone leaves the others of its indicator out', () => {
    expect(select('taps', COMPUTERS, TAPS)).toEqual({
      narrowed: ['4.a.1'],
      placed: [['4.a.1', 'ZZ_TAPS']],
    });
  });

  it('met by the title of the indicator keeps them all', () => {
    // Indicator 4.a.1: "Proportion of schools offering basic services, by type of service".
    expect(select('schools', COMPUTERS, TAPS)).toEqual({
      narrowed: [],
      placed: [
        ['4.a.1', 'ZZ_COMPUTERS'],
        ['4.a.1', 'ZZ_TAPS'],
      ],
    });
  });

  it('says so only of indicators that are in the answer', () => {
    // The one series that meets the topic is listed under two indicators and shown under the first.
    const shared = published('ZZ_ZEBRAS', 'Zebras', '4.a.1', '9.1.1');
    const other = published('ZZ_GNUS', 'Gnus', '9.1.1');
    expect(select('zebras', COMPUTERS, shared, other)).toEqual({
      narrowed: ['4.a.1'],
      placed: [['4.a.1', 'ZZ_ZEBRAS']],
    });
  });
});
