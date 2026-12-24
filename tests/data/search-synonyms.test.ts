/**
 * @fileoverview Tests for the table of everyday phrases: each row is well formed, says something that
 * its phrase does not, and leads to a title that exists.
 * @module tests/data/search-synonyms.test
 */

import { beforeAll, describe, expect, it } from 'vitest';
import { GOALS, INDICATORS, TARGETS } from '@/data/framework.generated.js';
import { SYNONYMS } from '@/data/search-synonyms.js';
import { getSearchIndex, type SearchIndex } from '@/services/sdg/search-index.js';
import { loadSearchCatalog } from '../helpers/search-catalog.js';

let index: SearchIndex;
let titles: readonly ReadonlySet<string>[];

/** The words of a text in lower case. No title or wording has an accent. */
const wordsOf = (text: string): ReadonlySet<string> =>
  new Set(
    text
      .toLowerCase()
      .replace(/['\u{2019}]/gu, '')
      .match(/[\p{L}\p{N}]+/gu),
  );

beforeAll(async () => {
  const catalog = await loadSearchCatalog();
  index = getSearchIndex(catalog);
  const published = [...catalog.series.values()].filter(({ state }) => state === 'published');
  titles = [...GOALS, ...TARGETS, ...INDICATORS, ...published].map(({ title }) =>
    wordsOf(title ?? ''),
  );
});

describe('the table of phrases', () => {
  it('has 1,936 phrases, none of them twice', () => {
    expect(SYNONYMS).toHaveLength(1_936);
    const phrases = SYNONYMS.map(({ phrase }) => [...wordsOf(phrase)].join(' '));
    expect(phrases.filter((phrase, i) => phrases.indexOf(phrase) !== i)).toEqual([]);
  });

  it('has clean text on both sides', () => {
    for (const text of SYNONYMS.flatMap(({ means, phrase }) => [phrase, ...means])) {
      expect(text).toMatch(/^[a-z\d]+(?:[- ][a-z\d]+)*$/);
    }
  });

  it('gives every phrase a wording other than itself', () => {
    const idle = SYNONYMS.filter(
      ({ means, phrase }) => means.length === 0 || means.every((wording) => wording === phrase),
    );
    expect(idle).toEqual([]);
  });

  it('uses only wordings whose words stand together in one published title', () => {
    const wordings = new Set(SYNONYMS.flatMap(({ means }) => means));
    const unknown = [...wordings].filter((wording) => {
      const words = wordsOf(wording);
      return !titles.some((title) => words.isSubsetOf(title));
    });
    expect(unknown).toEqual([]);
  });

  // In parts, so that none runs long on a busy machine.
  it.each(Array.from({ length: Math.ceil(SYNONYMS.length / 150) }, (_, part) => part * 150))(
    'leads from every phrase to an indicator, from number %i on',
    (from) => {
      const lost = SYNONYMS.slice(from, from + 150).filter(({ phrase }) => {
        const { matches, unmatchedWords } = index.search(phrase);
        return matches.length === 0 || unmatchedWords.length > 0;
      });
      expect(lost).toEqual([]);
    },
  );

  it('makes one word of a phrase: none of its words is reported as missing from the titles', () => {
    // "Dollar a day" stands for the international poverty line, whose titles have no "day".
    const { matches, unmatchedWords } = index.search('a dollar a day');
    expect(matches[0]).toMatchObject({ indicator: '1.1.1' });
    expect(matches[0]?.matchedOn).toContain('synonym');
    expect(unmatchedWords).toEqual([]);
  });
});
