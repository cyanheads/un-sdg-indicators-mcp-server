/**
 * @fileoverview Shared limits and notices for a subject in search or a profile.
 * @module mcp-server/tools/search-input
 */

import { escapeMarkdownInline } from '@cyanheads/mcp-ts-core/utils';
import { hasSearchText } from '@/services/sdg/fold.js';
import {
  MAX_QUERY_LENGTH,
  MAX_WORDS,
  type SearchCut,
  searchWindow,
} from '@/services/sdg/search-index.js';
import { joinNotices } from './render.js';

/** Validate before dropping a split word, without reading any terms beyond the bound. */
export function lacksSubject(text: string): boolean {
  const asked =
    text.length <= MAX_QUERY_LENGTH ? text : searchWindow(text).slice(0, MAX_QUERY_LENGTH).join('');
  return text !== '' && !hasSearchText(asked);
}

/** Shared by the two inputs that search the same index. */
export const SEARCH_LIMITS = `Supply a word or code. The first ${MAX_QUERY_LENGTH} characters are read, up to ${MAX_WORDS} distinct terms for a word search.`;

/** A cut is independent of both a miss and the result page. */
export function cutNotice(cut: SearchCut | undefined): string | undefined {
  if (!cut) return;
  return joinNotices([
    cut.tooLong
      ? `Only complete words within the first ${MAX_QUERY_LENGTH} characters were read, or the start of a single longer word. The rest was not read.`
      : undefined,
    cut.omitted.length
      ? `Only the first ${MAX_WORDS} distinct terms were searched. Left out: ${escapeMarkdownInline(cut.omitted.join(', '))}.`
      : undefined,
  ]);
}
