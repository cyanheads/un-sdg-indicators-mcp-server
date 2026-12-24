/**
 * @fileoverview Tests for the sentence on group membership: one list or several, read on one day or on
 * several, and what stands in its place for World.
 * @module tests/mcp-server/tools/group-membership.test
 */

import { describe, expect, it } from 'vitest';
import { GROUP_SOURCES } from '@/data/area-groups.js';
import { M49_RETRIEVED } from '@/data/m49.generated.js';
import {
  membershipOf,
  membershipOfFigures,
  membershipText,
} from '@/mcp-server/tools/group-membership.js';
import { findArea, groupsOf } from '@/services/sdg/areas.js';

const source = (name: string, retrieved: string) => ({
  name,
  retrieved,
  url: 'https://example.org/',
});
const TABLE = source('the table', '2026-12-23');
const PAGE = source('the page', '2026-12-23');
const LETTER = source('the letter', '2027-02-01');
const LIST = source('the list', '2027-02-01');

const area = (m49: string) => {
  const found = findArea(m49);
  if (!found) throw new Error(`There is no area ${m49}.`);
  return found;
};

const WORLD_TEXT = `World is every country and area of the UNSD M49 table as read on ${M49_RETRIEVED}, and Kosovo and Other non-specified areas in Eastern Asia, which only UNdata lists.`;

describe('the membership text', () => {
  it.each([
    [
      'one source',
      [TABLE],
      'Membership follows the table as read on 2026-12-23. A recent change may not be in it.',
    ],
    [
      'one source several times',
      [TABLE, TABLE, TABLE],
      'Membership follows the table as read on 2026-12-23. A recent change may not be in it.',
    ],
    [
      'two of one day',
      [TABLE, PAGE],
      'Membership follows the table and the page as read on 2026-12-23. A recent change may not be in them.',
    ],
    [
      'two of different days',
      [TABLE, LETTER],
      'Membership follows the table as read on 2026-12-23 and the letter as read on 2027-02-01. A recent change may not be in them.',
    ],
    [
      'several of two days, in the order they come',
      [LETTER, TABLE, LIST, PAGE],
      'Membership follows the letter and the list as read on 2027-02-01 and the table and the page as read on 2026-12-23. A recent change may not be in them.',
    ],
  ])('names %s', (_, sources, text) => {
    expect(membershipText(sources)).toBe(text);
  });

  it('names the group where the answer is about more than that', () => {
    expect(membershipText([LETTER], 'Small States (SS)')).toBe(
      'Membership of Small States (SS) follows the letter as read on 2027-02-01. A recent change may not be in it.',
    );
  });
});

describe('for a list of groups or of the countries of one', () => {
  it('names each source once, the M49 table first', () => {
    expect(membershipOf(groupsOf('276'))).toMatch(
      /^Membership follows the UNSD M49 table\b.+\bthe SDG regional groupings\b.+\bthe EU's list of its countries as read on [\d-]+\. A recent change may not be in them\.$/,
    );
    expect(membershipOf(groupsOf('404'))).toBe(
      `Membership follows the UNSD M49 table as read on ${M49_RETRIEVED}. A recent change may not be in it.`,
    );
    expect(membershipOf([area('62')])).toBe(
      `Membership follows the SDG regional groupings as read on ${GROUP_SOURCES.sdg.retrieved}. A recent change may not be in it.`,
    );
  });

  it('says what World is, where there is no other group', () => {
    expect(membershipOf([area('1')])).toBe(WORLD_TEXT);
    // In no M49 region, and Kosovo in no M49 row either.
    expect(membershipOf(groupsOf('412'))).toBe(WORLD_TEXT);
  });
});

describe('for figures', () => {
  it('names the group whose countries they are of', () => {
    expect(membershipOfFigures(area('97'))).toBe(
      `Membership of European Union follows the EU's list of its countries as read on ${GROUP_SOURCES.eu.retrieved}. A recent change may not be in it.`,
    );
  });

  it('is left out for every country of the world, and for places named one by one', () => {
    expect(membershipOfFigures(area('1'))).toBeUndefined();
    expect(membershipOfFigures(undefined)).toBeUndefined();
  });
});
