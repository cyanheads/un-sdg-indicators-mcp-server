/**
 * @fileoverview How names, labels and counts are written, listed and put in order in English. Pure.
 * @module services/sdg/english
 */

const listFormat = new Intl.ListFormat('en');

/** "a", "a and b", "a, b, and c". */
export const listOf = (names: Iterable<string>): string => listFormat.format(names);

/** A count in figures: "4,270". */
export const inFigures = new Intl.NumberFormat('en').format;

/** Compares two names or labels. Case comes last, and "5 to 9" is before "10 to 14". */
export const byLabel = new Intl.Collator('en', { numeric: true }).compare;
