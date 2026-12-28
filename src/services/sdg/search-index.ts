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
 *   title must hold the words together, or the first wording of the phrase's row, which is what the
 *   source calls it. The latter goes for phrases of several words: a title with "mortality" comes
 *   before one with "deaths". Target and goal texts do not count: they name subjects the indicator does not
 *   measure, such as "organized crime" above financial flows.
 * - Among those, the indicators of a goal whose title has every word come first, in the order of the
 *   framework, which starts a goal with its main measures: for "education" school completion, before
 *   the teaching of sustainable development. The score would only compare the lengths of titles.
 * - Before all of them comes an indicator with a title that the query holds whole.
 *
 * An amount of dollars per day is one word, which stands for the phrase "dollar a day":
 * - As a limit, "less than $2.15 a day" says who is poor. The indicator on the poverty line then comes
 *   before all others, whoever the query is about.
 * - Without a limit it can be the price of what the query is about, "pension of $2 a day", so it counts
 *   like any other word. The same goes for every amount beside a word for a wage.
 *
 * @module services/sdg/search-index
 */

import { stemmer } from 'stemmer';
import { GOALS, INDICATORS, TARGETS } from '@/data/framework.generated.js';
import { SYNONYMS } from '@/data/search-synonyms.js';
import type { IndicatorRow, SynonymRow } from '@/data/types.js';
import { closest, editsAllowed } from './closest.js';
import { findDailyAmounts } from './daily-amount.js';
import { foldText } from './fold.js';
import { findGoal, findIndicator, findTarget } from './framework.js';
import type { Catalog, SeriesInfo } from './types.js';

/** Every `MatchField`, in the order the tools list them. */
export const MATCH_FIELDS = ['series', 'indicator', 'target', 'goal', 'synonym'] as const;

/** Where a query met an indicator. `synonym`: a title there has the source's wording for a word, not the word. */
export type MatchField = (typeof MATCH_FIELDS)[number];

/** One indicator that matches. */
export interface IndicatorMatch {
  readonly indicator: string;
  readonly matchedOn: readonly MatchField[];
  /** Published series whose own title matched: of this indicator's, those with the most of the words. Empty for a goal, target or indicator number. */
  readonly matchedSeries: ReadonlySet<string>;
  /** The caller's words it matches, as typed, synonyms counted. All of them for an exact form. */
  readonly matchedWords: readonly string[];
  /** The query is about `matchedSeries` and not about the indicator's other series: no title of the indicator, its target or its goal holds as many of the words. */
  readonly seriesOnly: boolean;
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
  /** Only on a bounded search. The retained text is also the scope for spelling suggestions. */
  readonly cut?: SearchCut;
  readonly form: QueryForm;
  /** Best first; in numeric order for a goal or a target. */
  readonly matches: readonly IndicatorMatch[];
  /** The words of `words` that no match has, as typed. */
  readonly unmatchedWords: readonly string[];
  /** Series without data whose code is the query or whose title holds every word of it. They take no part in the order. */
  readonly unpublished: readonly SeriesInfo[];
  /** The words searched for, as typed, filler words left out. An exact form is one word. The words of `BASE_WORDS` are here also where they were not searched for. */
  readonly words: readonly string[];
}

/** Used for the profile's `topic`, by `sdg_search_indicators`, and for suggestions in messages. */
export interface SearchIndex {
  /** Closest indicator numbers, series codes or titles, for a message about an input that matched nothing. */
  nearest(
    input: string,
    limit: number,
  ): readonly { readonly code: string; readonly title: string | null }[];
  /** The query with each word that finds nothing replaced by the closest one that does, filler words left out. Undefined when no word has one. */
  respell(query: string): string | undefined;
  search(query: string): SearchResult;
  /** Series among `candidates` with the most similar title, words weighted by rarity. Never the series itself. */
  similarTo(series: string, candidates: ReadonlySet<string>, limit: number): readonly SeriesInfo[];
}

/** Unicode code points of trimmed input to consider, including exact codes. */
export const MAX_QUERY_LENGTH = 500;
/** Distinct stemmed terms of a word search. */
export const MAX_WORDS = 40;

/** Unicode code points in the search window and its one boundary lookahead. */
export function searchWindow(text: string): string[] {
  const chars: string[] = [];
  for (const char of text) {
    chars.push(char);
    if (chars.length > MAX_QUERY_LENGTH) break;
  }
  return chars;
}

/** Omitted terms are known only inside the character limit. */
export interface SearchCut {
  readonly omitted: readonly string[];
  readonly text: string;
  readonly tooLong: boolean;
}

/** Look one character ahead to avoid reading a fragment as a word, number or series code. */
function prefix(query: string): { text: string; tooLong: boolean } {
  const trimmed = query.trim();
  if (trimmed.length <= MAX_QUERY_LENGTH) return { text: trimmed, tooLong: false };
  const chars = searchWindow(trimmed);
  const next = chars[MAX_QUERY_LENGTH];
  if (!next) return { text: trimmed, tooLong: false };
  const token = /[\p{L}\p{M}\p{N}._'’‘ʼ]/u;
  let end = MAX_QUERY_LENGTH;
  if (token.test(next)) {
    while (end > 0 && token.test(chars[end - 1] ?? '')) end--;
  }
  return {
    text: chars
      .slice(0, end || MAX_QUERY_LENGTH)
      .join('')
      .trimEnd(),
    tooLong: true,
  };
}

const WEIGHTS = { series: 4, indicator: 3, target: 1.5, goal: 1 } as const;
type Field = keyof typeof WEIGHTS;

/** Loss of score per word of a title. Series titles are short and often differ by a single word. */
const LENGTH_COSTS = { series: 0.04, indicator: 0.02, target: 0.02, goal: 0.02 } as const;

/** How a match stands to the words of the query. The lower one comes first, whatever the scores. */
const TIERS = { named: 0, namedByGoal: 1, inOwnTitles: 2, partly: 3 } as const;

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
  'amount amounts anybody anyone average averages countries country current data everybody everyone figure figures goal goals indicator indicators latest level levels nation nations number numbers people percent percentage percentages person persons proportion proportions recent sdg sdgs share shares somebody someone statistic statistics stats target targets total totals trend trends world worldwide',
);

/**
 * Words for how a subject is measured. Searched for only where one title has the word beside the whole
 * subject, as "Unemployment rate" does. Elsewhere "poverty rate" would find every mortality rate.
 */
const MEASURE_WORDS = wordSet(
  'annual case cases coverage incidence index indices prevalence progress rate rates ratio ratios',
);

/**
 * Words for what a figure is relative to. Searched for like the words for a measure, and reported where
 * they were not: a total is no figure per person, and health worker density is not population density.
 */
const BASE_WORDS = wordSet('capita population populations');

/** Beside one of these an amount per day is a price. "Spend" is none, because the poor are told by what they spend. */
const PRICE_WORDS = wordSet(
  'charge charges cost costing costs fee fees price priced prices tariff tariffs tax taxes',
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
    health: 'health healthy',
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
  readonly start: number;
  readonly stem: string;
  readonly typed: string;
}

function readWords(text: string, offset = 0): readonly Word[] {
  return text
    .matchAll(/&|[\p{L}\p{M}\p{N}'\u{2018}\u{2019}\u{2BC}]+/gu)
    .flatMap(({ 0: part, index }) => {
      const typed = part.replace(/^['\u{2018}\u{2019}]+|['\u{2018}\u{2019}]+$/gu, '');
      // Before folding, which drops the apostrophe and would leave "womens".
      return foldText(typed.replace(/['\u{2018}\u{2019}\u{2BC}]s$/iu, ''))
        .split(' ')
        .filter((folded) => folded !== '')
        .map((folded) => ({ folded, stem: stemOf(folded), typed, start: index + offset }));
    })
    .toArray();
}

/** Stems without those of filler words. */
const contentStems = (text: string): ReadonlySet<string> =>
  new Set(readWords(text).flatMap(({ folded, stem }) => (FILLER_WORDS.has(folded) ? [] : [stem])));

/** A title as the search sees it. */
interface Title {
  readonly stems: ReadonlySet<string>;
  readonly words: readonly Word[];
}

function readTitle(text: string | null): Title {
  const words = readWords(text ?? '');
  return { stems: new Set(words.map(({ stem }) => stem)), words };
}

/** A row of the synonym table, stemmed. */
interface Phrase {
  /** Each is a wording of the source, found where one title holds all its stems. What the source calls the phrase comes first. */
  readonly means: readonly ReadonlySet<string>[];
  readonly row: SynonymRow;
  readonly stems: readonly string[];
}

const PHRASES = SYNONYMS.map(
  (row): Phrase => ({
    means: row.means.map(contentStems),
    row,
    stems: readWords(row.phrase).map(({ stem }) => stem),
  }),
);
const phrasesByFirstStem = Map.groupBy(PHRASES, ({ stems }) => stems[0]);

function phraseOf(text: string): Phrase {
  const found = PHRASES.find(({ row }) => row.phrase === text);
  if (!found) throw new Error(`The table of synonyms has no "${text}".`);
  return found;
}

/** What every amount of dollars per day stands for. */
const DOLLAR_A_DAY = phraseOf('dollar a day');

/**
 * Whether it is a word for a wage, which is an amount per day of its own. "Earn" is none, because "earn
 * less than $2.15 a day" says who is poor.
 */
const isWage = ({ row }: Phrase): boolean =>
  row.means.includes('hourly earnings') && row.phrase !== 'earn';

/** Positions of the phrase's words when it starts at `start`. Filler words may stand between them. */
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

/** The phrase at each position that belongs to one. The longest take their words first, and a word belongs to one at most. */
function locatePhrases(words: readonly Word[]): ReadonlyMap<number, Phrase> {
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
  return phraseAt;
}

/** A word of a query. */
interface QueryWord extends Word {
  /** Set for an amount of dollars per day, which is one word: `$2.15 a day`. */
  readonly amount?: 'limit' | 'price';
}

/** The words the table has, with or without a figure before them. */
const PLAIN_DOLLAR_A_DAY = /^(?:\d[\d.,]*[\s\p{Pd}])?(?:us\s)?dollars?[\s\p{Pd}]a[\s\p{Pd}]day$/iu;

/** An amount that the table meets as it stands is left to it, except beside a word for a wage. */
function readQuery(query: string): readonly QueryWord[] {
  const text = query.replace(/\s+/gu, ' ');
  const plain = readWords(text);
  const amounts = findDailyAmounts(text);
  if (amounts.length === 0) return plain;
  const isAboutWage = locatePhrases(plain).values().some(isWage);
  const isPrice = isAboutWage || plain.some(({ folded }) => PRICE_WORDS.has(folded));
  const words: QueryWord[] = [];
  let from = 0;
  for (const { end, isLimit, limitStart, start } of amounts) {
    const typed = text.slice(start, end);
    if (!isAboutWage && PLAIN_DOLLAR_A_DAY.test(typed)) continue;
    const amount = isLimit && !isPrice ? 'limit' : 'price';
    // The "below" of "wage below $15 a day" is not the one in the title on the poverty line.
    words.push(...readWords(text.slice(from, isPrice ? limitStart : start), from), {
      amount,
      start,
      folded: typed,
      stem: typed,
      typed,
    });
    from = end;
  }
  return [...words, ...readWords(text.slice(from), from)];
}

/** A word searched for. */
interface Term {
  /** See `QueryWord`. */
  readonly amount: QueryWord['amount'];
  /** The phrase it was typed in: "work" of "out of work" is not the word "work". */
  readonly phrase: Phrase | undefined;
  /** What it says when it belongs to no phrase. Only a subject is always searched for. */
  readonly role: 'base' | 'measure' | 'subject';
  readonly start: number;
  readonly stem: string;
  readonly typed: string;
}

function readTerms(query: string): readonly Term[] {
  const words = readQuery(query);
  const phraseAt = locatePhrases(words);
  const candidates = words
    .map((word, position) => ({
      ...word,
      phrase: word.amount ? DOLLAR_A_DAY : phraseAt.get(position),
    }))
    .filter(({ folded }) => !FILLER_WORDS.has(folded));
  const isNumber = ({ folded }: Word): boolean => /^\d+$/.test(folded);
  const subjects = candidates.filter(
    (word) => word.phrase !== undefined || !(CARRIER_WORDS.has(word.folded) || isNumber(word)),
  );
  const chosen = subjects.length > 0 ? subjects : candidates.filter((word) => !isNumber(word));
  const terms = new Map<string, Term>();
  for (const { amount, folded, phrase, stem, typed, start } of chosen) {
    if (terms.has(stem)) continue;
    terms.set(stem, {
      amount,
      phrase,
      role: phrase ? 'subject' : roleOf(folded),
      stem,
      typed,
      start,
    });
  }
  return [...terms.values()];
}

const roleOf = (folded: string): Term['role'] =>
  BASE_WORDS.has(folded) ? 'base' : MEASURE_WORDS.has(folded) ? 'measure' : 'subject';

/** The wordings of the source for a word that this title holds. */
const wordingsIn = ({ phrase }: Term, { stems }: Title): Phrase['means'] =>
  phrase?.means.filter((wording) => wording.isSubsetOf(stems)) ?? [];

/** By the word itself or by a wording of the source for it. */
const isInTitle = (term: Term, title: Title): boolean =>
  title.stems.has(term.stem) || wordingsIn(term, title).length > 0;

/** Whether the title names what was asked for: the word, or its whole phrase, or what the source calls a phrase of several words. */
function isNamedIn({ phrase, stem }: Term, { stems, words }: Title): boolean {
  if (!phrase || phrase.stems.length === 1) return stems.has(stem);
  return (
    phrase.means[0]?.isSubsetOf(stems) === true ||
    words.some(
      (word, start) =>
        word.stem === phrase.stems[0] && locatePhrase(words, start, phrase) !== undefined,
    )
  );
}

/** One title that belongs to an indicator. */
interface Place {
  readonly field: Field;
  /** Code of the series whose title it is. */
  readonly series?: string;
  readonly title: Title;
}

/** The title of the indicator or of one of its series. Those of its target and goal are shared with others. */
const isOwn = ({ field }: Place): boolean => field === 'series' || field === 'indicator';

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
    const wordsPerPlace = new Map<Place, number>();
    const matched: Term[] = [];
    let bySynonym = false;
    let inOwnTitles = 0;
    let score = 0;
    for (const term of terms) {
      /** Best score per field, so that an indicator with 24 series gains nothing from their count. */
      const scores = new Map<Field, number>();
      let inOwnTitle = false;
      for (const place of places) {
        const { field, title } = place;
        const literal = title.stems.has(term.stem);
        const wordings = wordingsIn(term, title);
        if (!literal && wordings.length === 0) continue;
        fields.add(field);
        if (!literal) bySynonym = true;
        if (isOwn(place)) inOwnTitle ||= isNamedIn(term, title);
        wordsPerPlace.set(place, (wordsPerPlace.get(place) ?? 0) + 1);
        const value = Math.max(literal ? rarity(term.stem) : 0, ...wordings.map(meanRarity));
        const placed = (WEIGHTS[field] * value) / (1 + LENGTH_COSTS[field] * title.words.length);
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
    const mostWords = (isWanted: (field: Field) => boolean): number =>
      Math.max(0, ...[...wordsPerPlace].map(([{ field }, count]) => (isWanted(field) ? count : 0)));
    const inSeries = mostWords((field) => field === 'series');
    const match: IndicatorMatch = {
      indicator: row.indicator,
      matchedOn: [...fields, ...(bySynonym ? (['synonym'] as const) : [])],
      matchedSeries: new Set(
        [...wordsPerPlace].flatMap(([{ series }, count]) =>
          series !== undefined && count === inSeries ? [series] : [],
        ),
      ),
      matchedWords: matched.map(({ typed }) => typed),
      seriesOnly: inSeries > mostWords((field) => field !== 'series'),
    };
    return {
      inOwnTitles,
      match,
      matched,
      places,
      row,
      score: (score * matched.length) / terms.length,
    };
  }

  /** Whether one title has every one of the words. */
  const shareTitle = (terms: readonly Term[]): boolean =>
    entries.some(({ places }) =>
      places.some(({ title }) => terms.every((term) => isInTitle(term, title))),
    );

  function searchWords(query: string): SearchResult {
    const all = readTerms(query);
    const firstOmitted = all[MAX_WORDS];
    // Re-read the prefix alone: a late wage or synonym can change the meaning of earlier words.
    const text = firstOmitted
      ? query.replace(/\s+/gu, ' ').slice(0, firstOmitted.start).trimEnd()
      : query;
    const asked = firstOmitted ? readTerms(text).slice(0, MAX_WORDS) : all;
    const subject = asked.filter(({ role }) => role === 'subject');
    const terms = asked.filter(
      (term) => term.role === 'subject' || subject.length === 0 || shareTitle([...subject, term]),
    );
    const reported = asked.filter((term) => term.role === 'base' || terms.includes(term));
    const found = entries.flatMap((entry) => matchEntry(entry, terms) ?? []);
    const findable = new Set(found.flatMap(({ matched }) => matched));
    const hasEvery = ({ stems }: Title): boolean =>
      terms.length > 0 && terms.every(({ stem }) => stems.has(stem));

    const queryStems = new Set(readWords(text).map(({ stem }) => stem));
    const isHeldWhole = (place: Place): boolean =>
      isOwn(place) && place.title.stems.size > 0 && place.title.stems.isSubsetOf(queryStems);
    const limit = terms.find(({ amount }) => amount === 'limit');
    const isOnLimit = (place: Place): boolean =>
      limit !== undefined && isOwn(place) && isNamedIn(limit, place.title);
    const tierOf = ({ inOwnTitles, places, row }: (typeof found)[number]): number => {
      if (places.some((place) => isHeldWhole(place) || isOnLimit(place))) return TIERS.named;
      if (inOwnTitles < findable.size) return TIERS.partly;
      const goal = goalTitles.get(row.goal);
      return goal && hasEvery(goal) ? TIERS.namedByGoal : TIERS.inOwnTitles;
    };
    const ranked = found
      .map((one) => ({ ...one, tier: tierOf(one) }))
      // The sort is stable, so ties stay in the numeric order of the framework.
      .sort((a, b) => a.tier - b.tier || (a.tier === TIERS.namedByGoal ? 0 : b.score - a.score));
    return {
      ...(firstOmitted && {
        cut: { text, omitted: all.slice(MAX_WORDS).map((term) => term.typed), tooLong: false },
      }),
      form: { kind: 'words' },
      matches: ranked.map(({ match }) => match),
      unmatchedWords: reported.filter((term) => !findable.has(term)).map(({ typed }) => typed),
      unpublished: unpublished.filter(({ title }) => hasEvery(title)).map(({ info }) => info),
      words: reported.map(({ typed }) => typed),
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
          seriesOnly: false,
        };
      }),
      unmatchedWords: numbers.flatMap((number) => (number.rows.length === 0 ? number.piece : [])),
      unpublished: [],
      words: pieces,
    };
  }

  function search(query: string): SearchResult {
    const { text, tooLong } = prefix(query);
    const result = searchPrefix(text);
    if (!tooLong) return result;
    return { ...result, cut: { text, omitted: [], ...result.cut, tooLong } };
  }

  function searchPrefix(asked: string): SearchResult {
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
          seriesOnly: isPublished,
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
        seriesOnly: false,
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
        .flatMap((text) => readWords(text))
        .map(({ folded }) => folded)
        .filter((folded) => /^\p{L}{4,}$/u.test(folded) && !FILLER_WORDS.has(folded)),
    ),
  ];

  function respell(query: string): string | undefined {
    const { text } = prefix(query);
    const result = searchWords(text);
    const asked = result.cut?.text ?? text;
    const unmatched = new Set(result.unmatchedWords);
    let isChanged = false;
    const words = readTerms(asked).map(({ amount, typed }) => {
      if (amount) return typed;
      const word = foldText(typed);
      const [known] = unmatched.has(typed)
        ? closest(word, vocabulary, (item) => item, editsAllowed(word))
        : [];
      // A word that was not searched for can be a known one.
      isChanged ||= known !== undefined && known !== word;
      return known ?? word;
    });
    return isChanged ? words.join(' ') : undefined;
  }

  function nearest(input: string, limit: number) {
    const { text: asked } = prefix(input);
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
      const best = matches.length > 0 ? matches : searchWords(respell(asked) ?? '').matches;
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

  return { nearest, respell, search, similarTo };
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
