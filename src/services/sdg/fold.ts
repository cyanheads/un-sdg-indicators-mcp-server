/**
 * @fileoverview The one way names, labels and search words are normalised before they are compared.
 * @module services/sdg/fold
 */

/** Every character people type or paste for an apostrophe, accents and primes included. */
const APOSTROPHES = /['`\u{B4}\u{2B9}\u{2BB}\u{2BC}\u{2018}\u{2019}\u{201B}\u{2032}\u{FF07}]/gu;

/** The marks pasted around a number, a code or a name: "(6.1)", "6.1:" and "“6.1”" are all 6.1. */
export const withoutEdgeMarks = (text: string): string =>
  text.replace(/^[^\p{L}\p{N}_]+|[^\p{L}\p{N}_]+$/gu, '');

/**
 * Lower case without accents, apostrophes or other punctuation, single-spaced: "Côte d'Ivoire" is
 * `cote divoire`. `&` reads as "and", "St" and "St." as "saint", and a leading "the" is dropped.
 */
export function foldText(text: string): string {
  const words = text
    // Before the normalisation, which would turn an acute accent typed as an apostrophe into a space.
    .replace(APOSTROPHES, '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replaceAll('&', ' and ')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word !== '')
    .map((word) => (word === 'st' ? 'saint' : word));
  return (words[0] === 'the' && words.length > 1 ? words.slice(1) : words).join(' ');
}
