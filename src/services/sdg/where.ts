/**
 * @fileoverview How `where` is read: from what a caller types to the categories in use, or to the
 * nearest of them where it fits none. Pure.
 *
 * Module contract:
 * - A name is accepted only where its meaning is fixed, and nothing is chosen for the caller: a name
 *   that fits several categories keeps them all.
 * - What the source writes comes first. A code or a label is never read as another name of something else.
 *
 * @module services/sdg/where
 */

import { closest, editsAllowed } from './closest.js';
import { categoryLabel } from './figures.js';
import { foldText } from './fold.js';
import { TOTAL_WORD } from './headline.js';
import type { Where } from './shapes.js';
import {
  type BreakdownName,
  type CategoriesInUse,
  type CategoryKey,
  DIMENSION_IDS,
  DIMENSION_NAMES,
  type DimensionId,
  type Labels,
  type Pins,
  TOTAL,
} from './types.js';

/** An entry of `where` that names nothing in use. */
export interface UnmatchedCategory {
  /** Labels of the parts, separate from the total so an unsplit dimension stays identifiable. */
  readonly available: readonly string[];
  readonly hasTotal: boolean;
  readonly name: BreakdownName;
  readonly value: string;
}

/** `where` turned into categories. */
export interface PinResult {
  readonly pins: Pins;
  readonly unmatched: readonly UnmatchedCategory[];
}

/**
 * Matches each entry with the categories in use, as `matchesOf` says. A blank entry is unset. `inUse`
 * may span several series. For a coverage leave `place` out of `where`: a coverage has codes there, and
 * a place is only ever matched by the label on its rows.
 */
export function resolvePins(
  where: Where | undefined,
  inUse: CategoriesInUse,
  labels: Labels,
): PinResult {
  const pins = new Map<DimensionId, ReadonlySet<CategoryKey>>();
  const unmatched: UnmatchedCategory[] = [];
  for (const dimension of DIMENSION_IDS) {
    const name = DIMENSION_NAMES[dimension];
    const value = where?.[name];
    if (value === undefined || value.trim() === '') continue;
    const categories = Array.from(inUse.get(dimension) ?? [], (key) => ({
      key,
      label: categoryLabel(dimension, key, labels),
    }));
    const matches = matchesOf(name, value, categories);
    if (matches.length > 0) {
      pins.set(dimension, new Set(matches.map(({ key }) => key)));
    } else {
      unmatched.push({
        available: categories.flatMap(({ key, label }) => (key === TOTAL ? [] : [label])),
        hasTotal: inUse.get(dimension)?.has(TOTAL) === true,
        name,
        value,
      });
    }
  }
  return { pins, unmatched };
}

interface Category {
  readonly key: CategoryKey;
  readonly label: string;
}

/** The categories that `value` names: those the source writes so, else those with another name like it. */
function matchesOf(
  name: BreakdownName,
  value: string,
  categories: readonly Category[],
): readonly Category[] {
  const wanted = foldCategory(name, value);
  if (wanted === '') return [];
  const called = (namesOf: (category: Category) => readonly string[]): readonly Category[] =>
    categories.filter((category) =>
      namesOf(category).some((text) => foldCategory(name, text) === wanted),
    );

  const asWritten = called((category) => namesAtSource(name, category));
  if (asWritten.length > 0) return asWritten;
  if (TOTAL_NAMES[name]?.includes(foldText(value))) {
    return categories.filter(({ key }) => key === TOTAL);
  }
  const others = called((category) => otherNames(name, category));
  return name === 'place' ? inOwnRegion(wanted, others, categories) : others;
}

/** The code, the label with and without its code, "Total" for the total, and each name of a place. */
function namesAtSource(name: BreakdownName, { key, label }: Category): readonly string[] {
  return [
    key,
    label,
    label.replace(` (${key})`, ''),
    ...(key === TOTAL ? [TOTAL_WORD] : []),
    ...(name === 'place' ? namesIn(label) : []),
  ];
}

/** The names in a place label that has some in brackets, as in "Balqash (Balchaš, Balkhash)". */
function namesIn(label: string): readonly string[] {
  const [, name, others] = /^([^(]+)\(([^()]+)\)/.exec(label) ?? [];
  if (name === undefined || others === undefined) return [];
  return [name, ...others.split(/[,/]/)].filter((text) => text.trim() !== '');
}

/** What the total is called, folded. Matched whole: "all" alone could also ask for every age group. */
const TOTAL_NAMES: Partial<Record<BreakdownName, readonly string[]>> = {
  age: ['all ages'],
  sex: ['both sexes', 'both'],
};

/**
 * What else a category is called, from its label or its code. None for an occupation, an activity or a
 * category of the series, whose short names would fit sets of different extent.
 */
function otherNames(name: BreakdownName, { key, label }: Category): readonly string[] {
  const withoutBracket = label.replace(/ \([^()]*\)$/, '');
  switch (name) {
    case 'age': {
      const [, last] = /^Y0T(\d+)$/.exec(key) ?? [];
      return last === undefined ? [] : [`0 to ${last}`];
    }
    case 'wealth': {
      const [, quintile, word] = /^(Quintile \d) \((\w+)\)$/.exec(label) ?? [];
      return quintile === undefined || word === undefined
        ? []
        : [quintile, word, `${word} quintile`, `${word} 20%`];
    }
    case 'education':
      return [withoutBracket, ...withoutBracket.split(' / ')];
    case 'product':
      return [withoutBracket];
    case 'place': {
      const { city } = regionAndCity(label) ?? {};
      return city === undefined ? [] : [city];
    }
    default:
      return [];
  }
}

/** "Antioquia_Medellín". Stations are written "HL_01" and "COASTAL_SEA_58.0_22.0", and a link has a slash. */
const REGION_AND_CITY = /^([^_\d/]+)_([^_\d/]+)$/;

function regionAndCity(
  label: string,
): { readonly city: string; readonly region: string } | undefined {
  const [, region, city] = REGION_AND_CITY.exec(label) ?? [];
  return region === undefined || city === undefined ? undefined : { city, region };
}

/**
 * Where the name of a city is that of a region too, only the city of that region is meant. For "mexico"
 * this leaves out "Huixquilucan_Mexico", which has the two the other way round.
 */
function inOwnRegion(
  wanted: string,
  cities: readonly Category[],
  places: readonly Category[],
): readonly Category[] {
  const isIn = ({ label }: Category): boolean => {
    const { region } = regionAndCity(label) ?? {};
    return region !== undefined && foldText(region) === wanted;
  };
  return places.some(isIn) ? cities.filter(isIn) : cities;
}

/** How many categories stand in for a value that fits none. */
const MAX_NEAREST = 25;

/** Categories to offer in place of a value that fits none. */
export interface NearestCategories {
  /** The nearest first. */
  readonly labels: readonly string[];
  /** How many more there are. */
  readonly left: number;
}

/**
 * The categories that have all the words of the value come first, then those with a name a letter or two
 * away from it, then the others in the order given. More than 25 only where more have all the words.
 */
export function nearestCategories({
  available,
  name,
  value,
}: UnmatchedCategory): NearestCategories {
  const wanted = foldCategory(name, value);
  const words = new Set(wanted.split(' '));
  const withAllWords = available.filter((label) =>
    words.isSubsetOf(new Set(foldCategory(name, label).split(' '))),
  );
  const names = available.flatMap((label) => {
    // The label stands in for the code, which is not known here.
    const category = { key: label, label };
    return [...namesAtSource(name, category), ...otherNames(name, category)].map((text) => ({
      label,
      text: foldCategory(name, text),
    }));
  });
  const near = closest(wanted, names, ({ text }) => text, editsAllowed(wanted));
  const all = [...new Set([...withAllWords, ...near.map(({ label }) => label), ...available])];
  const labels = all.slice(0, Math.max(MAX_NEAREST, withAllWords.length));
  return { labels, left: all.length - labels.length };
}

/** By dimension, the words that say the same, under the one they are read as. Those under '' say nothing there. */
const SAME_WORDS: Partial<Record<BreakdownName, ReadonlyMap<string, string>>> = {
  age: readAs({
    '': ['age', 'aged', 'ages', 'of', 'old', 'olds', 'the', 'to', 'year', 'years', 'yr', 'yrs'],
  }),
  disability: readAs({ '': ['a', 'people', 'person', 'persons'], disability: ['disabilities'] }),
  education: readAs({ '': ['education'] }),
  location: readAs({ '': ['area', 'areas'], city: ['cities'], town: ['towns'] }),
  sex: readAs({
    female: ['females', 'girl', 'girls', 'woman', 'women'],
    male: ['boy', 'boys', 'males', 'man', 'men'],
  }),
  wealth: readAs({ '': ['cent', 'per', 'percent'] }),
};

function readAs(words: Readonly<Record<string, readonly string[]>>): ReadonlyMap<string, string> {
  return new Map(
    Object.entries(words).flatMap(([meaning, all]) => all.map((word) => [word, meaning])),
  );
}

/**
 * Folds the text of a caller and the names of a category alike, so that other spellings meet: "aged
 * 15-24" and "15 to 24 years old", "15+" and "15 years old and over". Empty when no word says anything.
 */
function foldCategory(name: BreakdownName, text: string): string {
  // A plus sign is no word, and would be lost.
  const folded = foldText(name === 'age' ? text.replaceAll('+', ' and over ') : text);
  const meanings = SAME_WORDS[name];
  if (!meanings) return folded;
  const words = folded
    .split(' ')
    .map((word) => meanings.get(word) ?? word)
    .filter((word) => word !== '')
    .join(' ');
  return name === 'age'
    ? words
        .replace(/ (?:(?:and|or) (?:above|more|older|over|up)|plus)$/, ' and over')
        .replace(/^(?:below|less than|younger than) /, 'under ')
    : words;
}
