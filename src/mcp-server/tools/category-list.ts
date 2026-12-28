/**
 * @fileoverview The categories to use in place of one that fits none, as a list in a sentence. Pure.
 * @module mcp-server/tools/category-list
 */

import { inFigures } from '@/services/sdg/english.js';
import { TOTAL_WORD } from '@/services/sdg/headline.js';
import { nearestCategories, type UnmatchedCategory } from '@/services/sdg/where.js';

/** `"Female"; "Male"`, the nearest first, or the first of many and `and 4,270 more`. */
export function listNearest(miss: UnmatchedCategory): string {
  const { labels, left } = nearestCategories(miss);
  return [
    ...labels.map((label) => `"${label}"`),
    ...(miss.hasTotal ? [`"${TOTAL_WORD}"`] : []),
    ...(left > 0 ? [`and ${inFigures(left)} more`] : []),
  ].join('; ');
}
