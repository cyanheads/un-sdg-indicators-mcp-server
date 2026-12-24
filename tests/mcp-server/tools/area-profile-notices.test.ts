/**
 * @fileoverview The sentence that says which words of a topic an area profile leaves out.
 * @module tests/mcp-server/tools/area-profile-notices.test
 */

import { describe, expect, it } from 'vitest';
import { partialMatchNotice } from '@/mcp-server/tools/area-profile-notices.js';
import type { PartialMatch } from '@/mcp-server/tools/area-profile-selection.js';
import { readMarkdown } from '../../helpers/surfaces.js';

const noticeOf = (partialMatch: PartialMatch): string =>
  readMarkdown(
    partialMatchNotice({
      partialMatch,
      series: [],
      unknown: [],
      unplaced: [],
      unpublished: [],
    }) ?? '',
  );

describe('a topic that no indicator meets whole', () => {
  it('names the words met when every indicator meets the same ones', () => {
    expect(
      noticeOf({
        count: 2,
        matched: ['deaths', 'children'],
        matchedElsewhere: ['malaria'],
        unmatched: [],
      }),
    ).toBe(
      'No indicator matches every word of the topic. The indicators listed match the most words, 2 of 3: "deaths" and "children". Other indicators match "malaria"; send a shorter topic to see them.',
    );
  });

  it('does not count the words of different indicators as one match', () => {
    expect(
      noticeOf({
        count: 2,
        matched: ['women', 'share', 'judges'],
        matchedElsewhere: [],
        unmatched: ['zebra'],
      }),
    ).toBe(
      'No indicator matches every word of the topic. The indicators listed match the most words, 2 of 4 each, from "women", "share", and "judges". None of them is about "zebra".',
    );
  });
});
