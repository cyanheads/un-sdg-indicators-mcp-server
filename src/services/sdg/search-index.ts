/**
 * @fileoverview Word search over indicators and series titles, and similar titles. Pure.
 *
 * Module contract:
 * - Built from a catalogue and the bundled framework, once per `Catalog` object.
 * - Knows nothing of goals or targets as filters: a match carries its indicator, whose row in
 *   `framework.ts` has both, and the tool filters.
 * - A query is read up to `MAX_QUERY_LENGTH` characters and `MAX_WORDS` different words. `words`
 *   holds the ones searched for.
 *
 * How a word search ranks:
 * - A word scores field weight × rarity, less in a longer title: the best field in full, a fifth of
 *   the others. The sum is multiplied by the share of the words that match.
 * - An indicator that has every word in its own title or its series' titles comes before all that do
 *   not, so a synonym never outranks it. A phrase of the synonym table counts as one word here: one
 *   title must hold all of it. Target and goal texts do not count: they name subjects the indicator
 *   does not measure, such as "organized crime" above financial flows.
 *
 * @module services/sdg/search-index
 */

import { stemmer } from 'stemmer';
import { GOALS, INDICATORS, TARGETS } from '@/data/framework.generated.js';
import { SYNONYMS } from '@/data/search-synonyms.js';
import type { IndicatorRow } from '@/data/types.js';
import { foldText } from './fold.js';
import { findGoal, findIndicator, findTarget } from './framework.js';
import type { Catalog, SeriesInfo } from './types.js';

/** Where a query met an indicator. `synonym`: a title there has the source's wording for a word, not the word. */
export type MatchField = 'goal' | 'indicator' | 'series' | 'synonym' | 'target';

/** One indicator that matches. */
export interface IndicatorMatch {
  readonly indicator: string;
  readonly matchedOn: readonly MatchField[];
  /** Published series whose own title matched: of this indicator's, those with the most of the words. Empty for a goal, target or indicator number. */
  readonly matchedSeries: ReadonlySet<string>;
  /** The caller's words it matches, as typed, synonyms counted. All of them for an exact form. */
  readonly matchedWords: readonly string[];
}

/** What the query was taken for. `found` is false for a number that does not exist. */
export type QueryForm =
  | { readonly kind: 'words' }
  | {
      readonly kind: 'goal' | 'indicator' | 'series' | 'target';
      readonly found: boolean;
      readonly value: string;
    };

/** Outcome of a search. No match is a result. */
export interface SearchResult {
  readonly form: QueryForm;
  /** Best first; in numeric order for a goal or a target. */
  readonly matches: readonly IndicatorMatch[];
  /** Words no indicator matches, as typed. */
  readonly unmatchedWords: readonly string[];
  /** Series without data whose code is the query or whose title holds every word of it. They take no part in the order. */
  readonly unpublished: readonly SeriesInfo[];
  /** The words searched for, as typed, filler words left out. An exact form is one word. */
  readonly words: readonly string[];
}

/** Used for the profile's `topic`, by `sdg_search_indicators`, and for suggestions in messages. */
export interface SearchIndex {
  /** Closest indicator numbers, series codes or titles, for a message about an input that matched nothing. */
  nearest(
    input: string,
    limit: number,
  ): readonly { readonly code: string; readonly title: string | null }[];
  search(query: string): SearchResult;
  /** Series among `candidates` with the most similar title, words weighted by rarity. Never the series itself. */
  similarTo(series: string, candidates: ReadonlySet<string>, limit: number): readonly SeriesInfo[];
}

const MAX_QUERY_LENGTH = 500;
const MAX_WORDS = 40;

const WEIGHTS = { series: 4, indicator: 3, target: 1.5, goal: 1 } as const;
type Field = keyof typeof WEIGHTS;

/** Loss of score per word of a title. Series titles are short and often differ by a single word. */
const LENGTH_COSTS = { series: 0.04, indicator: 0.02, target: 0.02, goal: 0.02 } as const;

/** What a word earns for each further field that has it. It puts the indicator a subject belongs to before one that mentions it. */
const FURTHER_PLACE_CREDIT = 0.2;

/** Share of the two titles' weight that must be common to both for a series to be offered as similar. */
const MIN_SIMILARITY = 0.2;

const wordSet = (words: string): ReadonlySet<string> => new Set(words.split(' '));

/** Never searched for. */
const FILLER_WORDS = wordSet(
  'a about after all also am among an and any are arent as at be because been before being between both but by can cannot cant could couldnt d did didnt do does doesnt doing done dont down during each either else every find for from get gets getting give given go goes going gone got had has hasnt have havent having he her here hers him his how i if in into is isnt it its just less like ll many me more most much my neither no nor not of off often on only or other our out over per please re s same she should show since so some still such t tell than that the their them then there these they this those through to too under until up us use used uses using ve very via was wasnt we were werent what when where whether which while who whom whose why will with within without wont would yet you your',
);

/** Words that go with any subject here. Searched for as part of a synonym's phrase, or when nothing else is left. */
const CARRIER_WORDS = wordSet(
  'anybody anyone countries country data everybody everyone figure figures goal goals indicator indicators nation nations people person persons sdg sdgs somebody someone statistic statistics stats target targets world worldwide',
);

/**
 * Stems that the Porter rules get wrong: irregular plurals, American spellings that the source mixes
 * with British ones, and words that would share a stem with an unrelated one ("AIDS" and "aid",
 * "wasted" children and "waste", "mobile" and "mobilized").
 */
const KNOWN_STEMS = new Map(
  Object.entries({
    aids: 'aids',
    anaemia: 'anemia',
    bus: 'bus buses',
    censu: 'censuses',
    child: 'children childrens',
    community: 'community communities',
    fertility: 'fertility',
    gas: 'gas gases',
    general: 'general generally',
    important: 'important',
    informal: 'informal informally',
    information: 'information',
    labour: 'labor labors',
    man: 'men mens',
    mobile: 'mobile mobiles',
    organic: 'organic',
    organs: 'organ organs',
    person: 'people peoples',
    programm: 'program programs',
    seniors: 'seniors',
    trains: 'train trains',
    university: 'university universities',
    wasting: 'wasted wasting',
    woman: 'women womens',
  }).flatMap(([stem, words]) => words.split(' ').map((word) => [word, stem] as const)),
);

/** British `-ise` spellings are read as `-ize`. */
const stemOf = (word: string): string =>
  KNOWN_STEMS.get(word) ?? stemmer(word.replace(/is(ations?|e[ds]?|ing)$/, 'iz$1'));

/** One word of a title or a query. */
interface Word {
  readonly folded: string;
  readonly stem: string;
  readonly typed: string;
}

function readWords(text: string): readonly Word[] {
  return (text.match(/&|[\p{L}\p{M}\p{N}'\u{2018}\u{2019}\u{2BC}]+/gu) ?? []).flatMap((part) => {
    const typed = part.replace(/^['\u{2018}\u{2019}]+|['\u{2018}\u{2019}]+$/gu, '');
    // Before folding, which drops the apostrophe and would leave "womens".
    return foldText(typed.replace(/['\u{2018}\u{2019}\u{2BC}]s$/iu, ''))
      .split(' ')
      .filter((folded) => folded !== '')
      .map((folded) => ({ folded, stem: stemOf(folded), typed }));
  });
}

/** Stems without those of filler words. */
const contentStems = (text: string): ReadonlySet<string> =>
  new Set(readWords(text).flatMap(({ folded, stem }) => (FILLER_WORDS.has(folded) ? [] : [stem])));

/** A title as the search sees it. */
interface Title {
  /** In words. */
  readonly length: number;
  readonly stems: ReadonlySet<string>;
}

function readTitle(text: string | null): Title {
  const words = readWords(text ?? '');
  return { length: words.length, stems: new Set(words.map(({ stem }) => stem)) };
}

/** A row of the synonym table, stemmed. */
interface Phrase {
  /** Each is a wording of the source, found where one title holds all its stems. */
  readonly means: readonly ReadonlySet<string>[];
  readonly stems: readonly string[];
}

const phrasesByFirstStem = Map.groupBy(
  SYNONYMS.map(
    ({ means, phrase }): Phrase => ({
      means: means.map(contentStems),
      stems: readWords(phrase).map(({ stem }) => stem),
    }),
  ),
  ({ stems }) => stems[0],
);

/** Positions of the phrase's words when it starts at `start`. Filler words of the query may stand between them. */
function locatePhrase(
  words: readonly Word[],
  start: number,
  { stems }: Phrase,
): readonly number[] | undefined {
  const positions = [start];
  let next = start + 1;
  for (const stem of stems.slice(1)) {
    let word = words[next];
    while (word && word.stem !== stem && FILLER_WORDS.has(word.folded)) word = words[++next];
    if (word?.stem !== stem) return;
    positions.push(next);
    next += 1;
  }
  return positions;
}

/** A word searched for. */
interface Term {
  /** Wordings of the source that stand for it. */
  readonly means: Phrase['means'];
  readonly stem: string;
  readonly typed: string;
  /** The phrase it was typed in, or the word alone: "work" of "out of work" is not the word "work". */
  readonly wording: ReadonlySet<string>;
}

/** The longest phrases take their words first. A word belongs to one phrase at most. */
function readTerms(query: string): readonly Term[] {
  const words = readWords(query);
  const located = words
    .flatMap((word, start) =>
      (phrasesByFirstStem.get(word.stem) ?? []).flatMap((phrase) => {
        const positions = locatePhrase(words, start, phrase);
        return positions ? [{ phrase, positions }] : [];
      }),
    )
    .sort((a, b) => b.positions.length - a.positions.length);
  const phraseAt = new Map<number, Phrase>();
  for (const { phrase, positions } of located) {
    if (positions.some((position) => phraseAt.has(position))) continue;
    for (const position of positions) phraseAt.set(position, phrase);
  }

  const candidates = words
    .map((word, position) => ({ ...word, phrase: phraseAt.get(position) }))
    .filter(({ folded }) => !FILLER_WORDS.has(folded));
  const isNumber = ({ folded }: Word): boolean => /^\d+$/.test(folded);
  const subjects = candidates.filter(
    (word) => word.phrase !== undefined || !(CARRIER_WORDS.has(word.folded) || isNumber(word)),
  );
  const chosen = subjects.length > 0 ? subjects : candidates.filter((word) => !isNumber(word));
  const terms = new Map<string, Term>();
  for (const { phrase, stem, typed } of chosen) {
    if (terms.has(stem)) continue;
    terms.set(stem, {
      means: phrase?.means ?? [],
      stem,
      typed,
      wording: new Set(phrase?.stems ?? [stem]),
    });
  }
  return [...terms.values()].slice(0, MAX_WORDS);
}

/** One title that belongs to an indicator. */
interface Place {
  readonly field: Field;
  /** Code of the series whose title it is. */
  readonly series?: string;
  readonly title: Title;
}

interface Entry {
  readonly places: readonly Place[];
  readonly row: IndicatorRow;
}

const goalTitles = new Map(GOALS.map((row) => [row.goal, readTitle(row.title)]));
const targetTitles = new Map(TARGETS.map((row) => [row.target, readTitle(row.title)]));

const frameworkEntries = INDICATORS.map((row): Entry => {
  const goal = goalTitles.get(row.goal);
  const target = targetTitles.get(row.target);
  if (!goal || !target) throw new Error(`Indicator ${row.indicator} has no goal or target.`);
  return {
    row,
    places: [
      { field: 'indicator', title: readTitle(row.title) },
      { field: 'target', title: target },
      { field: 'goal', title: goal },
    ],
  };
});

/** How rare a stem is among `sets`: ln(1 + sets / sets that hold it), and 0 for a stem in none. */
function rarityIn(sets: readonly ReadonlySet<string>[]): (stem: string) => number {
  const counts = new Map<string, number>();
  for (const stem of sets.flatMap((stems) => [...stems])) {
    counts.set(stem, (counts.get(stem) ?? 0) + 1);
  }
  return (stem) => {
    const count = counts.get(stem);
    return count === undefined ? 0 : Math.log(1 + sets.length / count);
  };
}

const indexes = new WeakMap<Catalog, SearchIndex>();

/** The index of this catalogue, built on first use. */
export function getSearchIndex(catalog: Catalog): SearchIndex {
  const known = indexes.get(catalog);
  if (known) return known;
  const index = buildSearchIndex(catalog);
  indexes.set(catalog, index);
  return index;
}

function buildSearchIndex(catalog: Catalog): SearchIndex {
  const allSeries = [...catalog.series.values()];
  const published = allSeries.filter(({ state }) => state === 'published');
  const unpublished = allSeries
    .filter(({ state }) => state !== 'published')
    .map((info) => ({ info, title: readTitle(info.title) }));

  const seriesPlaces = Map.groupBy(
    published.flatMap(({ code, indicators, title: text }) => {
      const title = readTitle(text);
      return indicators.map((indicator) => ({
        field: 'series' as const,
        indicator,
        series: code,
        title,
      }));
    }),
    ({ indicator }) => indicator,
  );
  const entries = frameworkEntries.map(
    ({ places, row }): Entry => ({
      row,
      places: [...(seriesPlaces.get(row.indicator) ?? []), ...places],
    }),
  );
  const rarity = rarityIn(
    entries.map(({ places }) => new Set(places.flatMap(({ title }) => [...title.stems]))),
  );
  const meanRarity = (stems: ReadonlySet<string>): number =>
    stems.values().reduce((sum, stem) => sum + rarity(stem), 0) / stems.size;

  /** Undefined when none of the words is there. */
  function matchEntry({ places, row }: Entry, terms: readonly Term[]) {
    const fields = new Set<MatchField>();
    const wordsPerSeries = new Map<string, number>();
    const matched: Term[] = [];
    let bySynonym = false;
    let inOwnTitles = 0;
    let score = 0;
    for (const term of terms) {
      /** Best score per field, so that an indicator with 24 series gains nothing from their count. */
      const scores = new Map<Field, number>();
      let inOwnTitle = false;
      for (const { field, series, title } of places) {
        const literal = title.stems.has(term.stem);
        const wordings = term.means.filter((stems) => stems.isSubsetOf(title.stems));
        if (!literal && wordings.length === 0) continue;
        fields.add(field);
        if (!literal) bySynonym = true;
        if (field === 'series' || field === 'indicator') {
          inOwnTitle ||= term.wording.isSubsetOf(title.stems);
        }
        if (series !== undefined) wordsPerSeries.set(series, (wordsPerSeries.get(series) ?? 0) + 1);
        const value = Math.max(literal ? rarity(term.stem) : 0, ...wordings.map(meanRarity));
        const placed = (WEIGHTS[field] * value) / (1 + LENGTH_COSTS[field] * title.length);
        scores.set(field, Math.max(scores.get(field) ?? 0, placed));
      }
      if (scores.size === 0) continue;
      const best = Math.max(...scores.values());
      const total = scores.values().reduce((sum, value) => sum + value, 0);
      score += best + FURTHER_PLACE_CREDIT * (total - best);
      matched.push(term);
      if (inOwnTitle) inOwnTitles += 1;
    }
    if (matched.length === 0) return;
    const mostWords = Math.max(0, ...wordsPerSeries.values());
    const match: IndicatorMatch = {
      indicator: row.indicator,
      matchedOn: [...fields, ...(bySynonym ? (['synonym'] as const) : [])],
      matchedSeries: new Set(
        [...wordsPerSeries].flatMap(([code, count]) => (count === mostWords ? [code] : [])),
      ),
      matchedWords: matched.map(({ typed }) => typed),
    };
    return { inOwnTitles, match, matched, score: (score * matched.length) / terms.length };
  }

  function searchWords(query: string): SearchResult {
    const terms = readTerms(query);
    const found = entries.flatMap((entry) => matchEntry(entry, terms) ?? []);
    const findable = new Set(found.flatMap(({ matched }) => matched));
    const isLiteral = ({ inOwnTitles }: { readonly inOwnTitles: number }): boolean =>
      inOwnTitles === findable.size;
    // The sort is stable, so ties stay in the numeric order of the framework.
    found.sort((a, b) => Number(isLiteral(b)) - Number(isLiteral(a)) || b.score - a.score);
    return {
      form: { kind: 'words' },
      matches: found.map(({ match }) => match),
      unmatchedWords: terms.filter((term) => !findable.has(term)).map(({ typed }) => typed),
      unpublished: unpublished
        .filter(({ title }) => terms.length > 0 && terms.every(({ stem }) => title.stems.has(stem)))
        .map(({ info }) => info),
      words: terms.map(({ typed }) => typed),
    };
  }

  /** For "6.1.1 and 6.2.1". Undefined unless every piece is the number of a target or an indicator. */
  function searchNumbers(pieces: readonly string[], asked: string): SearchResult | undefined {
    const numbers = pieces.flatMap((piece) => {
      const number = readNumber(piece, asked);
      return number && number.kind !== 'goal' ? [{ ...number, piece }] : [];
    });
    if (numbers.length === 0 || numbers.length < pieces.length) return;
    const rows = new Set(numbers.flatMap((number) => number.rows));
    return {
      form: { kind: 'words' },
      matches: Array.from(rows, (row) => {
        const by = numbers.filter((number) => number.rows.includes(row));
        return {
          indicator: row.indicator,
          matchedOn: [...new Set(by.map(({ kind }) => kind))],
          matchedSeries: new Set(),
          matchedWords: by.map(({ piece }) => piece),
        };
      }),
      unmatchedWords: numbers.flatMap((number) => (number.rows.length === 0 ? number.piece : [])),
      unpublished: [],
      words: pieces,
    };
  }

  function search(query: string): SearchResult {
    const asked = query.trim().slice(0, MAX_QUERY_LENGTH);
    const subjects = subjectsOf(asked);
    const [subject] = subjects;
    if (subject === undefined || subjects.length > 1) {
      return searchNumbers(subjects, asked) ?? searchWords(asked);
    }

    const series = catalog.series.get(subject.toUpperCase());
    if (series) {
      const isPublished = series.state === 'published';
      const matchedSeries = new Set(isPublished ? [series.code] : []);
      return {
        form: { kind: 'series', found: true, value: series.code },
        matches: series.indicators.map((indicator) => ({
          indicator,
          matchedOn: ['series'],
          matchedSeries,
          matchedWords: [subject],
        })),
        unmatchedWords: [],
        unpublished: isPublished ? [] : [series],
        words: [subject],
      };
    }
    // An unknown code is one word that matches nothing, not the pieces between its underscores.
    if (subject.includes('_')) {
      return {
        form: { kind: 'words' },
        matches: [],
        unmatchedWords: [subject],
        unpublished: [],
        words: [subject],
      };
    }

    const number = readNumber(subject, asked);
    if (!number) return searchWords(asked);
    const { kind, rows, value } = number;
    const found = rows.length > 0;
    return {
      form: { kind, found, value },
      matches: rows.map(({ indicator }) => ({
        indicator,
        matchedOn: [kind],
        matchedSeries: new Set(),
        matchedWords: [subject],
      })),
      unmatchedWords: found ? [] : [subject],
      unpublished: [],
      words: [subject],
    };
  }

  const titleRarity = rarityIn(published.map(({ title }) => contentStems(title ?? '')));
  const weigh = (stems: Iterable<string>): number => {
    let weight = 0;
    for (const stem of stems) weight += titleRarity(stem);
    return weight;
  };
  const weighted = new Map(
    allSeries.map((info) => {
      const stems = contentStems(info.title ?? '');
      return [info.code.toUpperCase(), { info, stems, weight: weigh(stems) }];
    }),
  );

  function similarTo(
    series: string,
    candidates: ReadonlySet<string>,
    limit: number,
  ): readonly SeriesInfo[] {
    const own = weighted.get(series.toUpperCase());
    if (!own) return [];
    return [...weighted.values()]
      .filter((other) => other !== own && candidates.has(other.info.code))
      .map(({ info, stems, weight }) => {
        const common = weigh(own.stems.intersection(stems));
        return { info, share: common === 0 ? 0 : common / (own.weight + weight - common) };
      })
      .filter(({ share }) => share >= MIN_SIMILARITY)
      .sort((a, b) => b.share - a.share)
      .slice(0, limit)
      .map(({ info }) => info);
  }

  /** Words a search can find. Shorter ones are too easily one letter from another word. */
  const vocabulary = [
    ...new Set(
      [
        ...[...INDICATORS, ...TARGETS, ...published].map(({ title }) => title ?? ''),
        ...SYNONYMS.map(({ phrase }) => phrase),
      ]
        .flatMap(readWords)
        .map(({ folded }) => folded)
        .filter((folded) => /^\p{L}{4,}$/u.test(folded) && !FILLER_WORDS.has(folded)),
    ),
  ];

  /** Each word that finds nothing gives way to the one closest to it, if one is close. */
  function respell(text: string): string {
    const unmatched = new Set(searchWords(text).unmatchedWords);
    return readTerms(text)
      .map(({ typed }) => {
        const word = foldText(typed);
        const [known = word] = unmatched.has(typed)
          ? closest(word, vocabulary, (item) => item, word.length / 4)
          : [];
        return known;
      })
      .join(' ');
  }

  function nearest(input: string, limit: number) {
    const asked = input.trim().slice(0, MAX_QUERY_LENGTH);
    const subjects = subjectsOf(asked);
    const subject = subjects.length === 1 ? (subjects[0] ?? '') : '';
    if (subject.includes('_')) {
      const code = subject.toUpperCase();
      return closest(code, allSeries, (info) => info.code.toUpperCase(), code.length / 2)
        .slice(0, limit)
        .map(({ code, title }) => ({ code, title }));
    }

    const [, goal, part] =
      /^[a-z]{0,9}\p{Pd}?(\d{1,2})\.([\da-z]{1,2})(?:\.[\da-z.]*)?$/iu.exec(subject) ?? [];
    let rows: readonly IndicatorRow[];
    if (goal === undefined) {
      const { matches } = searchWords(asked);
      const { matches: best } = matches.length > 0 ? { matches } : searchWords(respell(asked));
      rows = best.flatMap(({ indicator }) => findIndicator(indicator) ?? []);
    } else {
      const target = `${goal}.${part?.toLowerCase()}`;
      rows = INDICATORS.filter((row) => String(row.goal) === goal).sort(
        (a, b) => Number(b.target === target) - Number(a.target === target),
      );
    }
    const named = new Set<string>();
    return rows
      .filter(({ alsoListedAs, indicator }) => {
        named.add(indicator);
        return !alsoListedAs.some((other) => named.has(other));
      })
      .slice(0, limit)
      .map(({ indicator, title }) => ({ code: indicator, title }));
  }

  return { nearest, search, similarTo };
}

/** What is left of a query without filler and carrier words: `6.1.1` of "SDG indicator 6.1.1?". */
function subjectsOf(asked: string): readonly string[] {
  return (
    asked
      .split(/[\s,;]+/)
      // From the first letter or digit to the last.
      .flatMap((piece) => /[\p{L}\p{N}](?:.*[\p{L}\p{N}])?/u.exec(piece)?.[0] ?? [])
      .filter((piece) => {
        const folded = foldText(piece);
        return !(FILLER_WORDS.has(folded) || CARRIER_WORDS.has(folded));
      })
  );
}

/**
 * A goal, target or indicator number, and its indicators. A whole number is a goal only when the query
 * is that number or says "goal" or "SDG": the 5 of "under 5" is an age.
 */
function readNumber(
  subject: string,
  asked: string,
):
  | {
      readonly kind: 'goal' | 'indicator' | 'target';
      readonly rows: readonly IndicatorRow[];
      readonly value: string;
    }
  | undefined {
  const [, whole, part, last] =
    /^(?:(?:sdg|goal|target|indicator)\p{Pd}?)?(\d{1,2})(?:\.(\d{1,2}|[a-z])(?:\.(\d{1,2}))?)?$/iu.exec(
      subject,
    ) ?? [];
  if (whole === undefined) return;
  if (part === undefined) {
    const goal = findGoal(Number(whole))?.goal;
    const isNamed = /goal|sdg/i.test(asked);
    if (!isNamed && (goal === undefined || subject !== asked)) return;
    return { kind: 'goal', rows: INDICATORS.filter((row) => row.goal === goal), value: whole };
  }
  const number = `${whole}.${part.toLowerCase()}`;
  if (last === undefined) {
    const target = findTarget(number)?.target;
    return {
      kind: 'target',
      rows: INDICATORS.filter((row) => row.target === target),
      value: number,
    };
  }
  const row = findIndicator(`${number}.${last}`);
  return { kind: 'indicator', rows: row ? [row] : [], value: `${number}.${last}` };
}

/** The items whose text takes at most `maxEdits` to become `wanted`, closest first. */
function closest<T>(
  wanted: string,
  items: readonly T[],
  textOf: (item: T) => string,
  maxEdits: number,
): readonly T[] {
  return items
    .filter((item) => Math.abs(textOf(item).length - wanted.length) <= maxEdits)
    .map((item) => ({ edits: countEdits(wanted, textOf(item)), item }))
    .filter(({ edits }) => edits <= maxEdits)
    .sort((a, b) => a.edits - b.edits)
    .map(({ item }) => item);
}

/** Letters to add, drop, replace, or swap with their neighbour. */
function countEdits(from: string, to: string): number {
  let beforeLast: readonly number[] = [];
  let last: readonly number[] = Array.from({ length: to.length + 1 }, (_, column) => column);
  const at = (row: readonly number[], column: number): number =>
    row[column] ?? Number.POSITIVE_INFINITY;
  for (let i = 1; i <= from.length; i += 1) {
    const row = [i];
    for (let j = 1; j <= to.length; j += 1) {
      const isSwap = from[i - 1] === to[j - 2] && from[i - 2] === to[j - 1];
      row.push(
        Math.min(
          at(last, j) + 1,
          at(row, j - 1) + 1,
          at(last, j - 1) + (from[i - 1] === to[j - 1] ? 0 : 1),
          isSwap ? at(beforeLast, j - 2) + 1 : Number.POSITIVE_INFINITY,
        ),
      );
    }
    beforeLast = last;
    last = row;
  }
  return at(last, to.length);
}
