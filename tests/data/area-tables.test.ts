/**
 * @fileoverview Tests for the hand-written place tables: aliases, ambiguous names, extra ISO codes
 * and groups. A wrong or shadowed row here sends a caller to another country without a word.
 * @module tests/data/area-tables.test
 */

import { describe, expect, it } from 'vitest';
import { AMBIGUOUS_NAMES, AREA_ALIASES, EXTRA_COUNTRIES } from '@/data/area-aliases.js';
import { AREA_GROUPS, GROUP_SOURCES } from '@/data/area-groups.js';
import { COUNTRIES, SOURCE_AREAS } from '@/data/m49.generated.js';
import { foldText } from '@/services/sdg/fold.js';

const codesWithData = new Set(SOURCE_AREAS.map(({ m49 }) => m49));
const isoCodes = new Map(
  [...COUNTRIES, ...EXTRA_COUNTRIES].flatMap(({ iso2, iso3, m49 }) => [
    [iso2, m49] as const,
    [iso3, m49] as const,
  ]),
);

describe('every code of the tables', () => {
  it('holds data', () => {
    const codes = [
      ...AREA_ALIASES.map(({ m49 }) => m49),
      ...AMBIGUOUS_NAMES.flatMap(({ candidates }) => candidates),
      ...EXTRA_COUNTRIES.map(({ m49 }) => m49),
      ...AREA_GROUPS.flatMap(({ m49, members }) => [
        m49,
        ...(members?.of ?? []),
        ...(members?.except ?? []),
      ]),
    ];
    expect(codes.filter((code) => !codesWithData.has(code))).toStrictEqual([]);
  });
});

describe('an alias', () => {
  it('means one place', () => {
    const codesByAlias = new Map<string, Set<string>>();
    for (const { alias, m49 } of AREA_ALIASES) {
      const folded = foldText(alias);
      expect(folded).not.toBe('');
      codesByAlias.set(folded, (codesByAlias.get(folded) ?? new Set()).add(m49));
    }
    expect([...codesByAlias].filter(([, codes]) => codes.size > 1)).toStrictEqual([]);
  });

  it('is not the ISO code of another place, which would be read first', () => {
    expect(
      AREA_ALIASES.filter(({ alias, m49 }) => (isoCodes.get(alias.toUpperCase()) ?? m49) !== m49),
    ).toStrictEqual([]);
  });

  it('is not an ambiguous name, which would be read first', () => {
    const ambiguous = new Set(AMBIGUOUS_NAMES.map(({ name }) => foldText(name)));
    expect(AREA_ALIASES.filter(({ alias }) => ambiguous.has(foldText(alias)))).toStrictEqual([]);
  });

  it('does not take the name of another place', () => {
    const codeByName = new Map([
      ...COUNTRIES.flatMap(({ m49, names }) =>
        Object.values(names).map((name) => [foldText(name), m49] as const),
      ),
      ...SOURCE_AREAS.map(({ m49, name }) => [foldText(name), m49] as const),
    ]);
    expect(
      AREA_ALIASES.filter(({ alias, m49 }) => (codeByName.get(foldText(alias)) ?? m49) !== m49),
    ).toStrictEqual([]);
  });
});

describe('an ambiguous name', () => {
  it('has at least two candidates, each once', () => {
    for (const { candidates } of AMBIGUOUS_NAMES) {
      expect(candidates.length).toBeGreaterThan(1);
      expect(new Set(candidates).size).toBe(candidates.length);
    }
  });

  it('in English is one of seven', () => {
    expect(
      AMBIGUOUS_NAMES.map(({ name }) => name)
        .filter((name) => /^[a-z ]+$/i.test(name))
        .toSorted(),
    ).toStrictEqual([
      'America',
      'Congo',
      'Korea',
      'Micronesia',
      'North America',
      'Saint Martin',
      'Virgin Islands',
    ]);
  });
});

describe('the countries M49 leaves out', () => {
  it('are Kosovo and area 158, under codes no other country has', () => {
    expect(EXTRA_COUNTRIES.map(({ iso2, iso3, m49 }) => [m49, iso2, iso3])).toStrictEqual([
      ['412', 'XK', 'XKX'],
      ['158', 'TW', 'TWN'],
    ]);
    const known = COUNTRIES.flatMap(({ iso2, iso3, m49 }) => [m49, iso2, iso3]);
    expect(
      EXTRA_COUNTRIES.flatMap(({ iso2, iso3, m49 }) => [m49, iso2, iso3]).filter((code) =>
        known.includes(code),
      ),
    ).toStrictEqual([]);
  });
});

describe('the groups', () => {
  it('are listed once each', () => {
    const codes = AREA_GROUPS.map(({ m49 }) => m49);
    expect(new Set(codes).size).toBe(codes.length);
  });

  it('without a published member list are 135, 514 and 515', () => {
    expect(
      AREA_GROUPS.filter(({ members }) => members === null)
        .map(({ m49 }) => m49)
        .toSorted(),
    ).toStrictEqual(['135', '514', '515']);
  });

  it('with a member list name where it comes from', () => {
    const sources = AREA_GROUPS.flatMap((row) =>
      row.members === null ? [] : [`${row.source} ${row.m49}`],
    );
    expect(sources.toSorted()).toStrictEqual([
      'eu 97',
      'm49 127',
      'm49 223',
      'm49 485',
      'm49 518',
      'm49 738',
      'm49 746',
      // The five that https://unstats.un.org/sdgs/indicators/regional-groups/ has.
      'sdg 513',
      'sdg 543',
      'sdg 62',
      'sdg 747',
      'sdg 753',
    ]);
  });

  it('have sources with a link and the day they were read', () => {
    for (const { retrieved, url } of Object.values(GROUP_SOURCES)) {
      expect(new URL(url).protocol).toBe('https:');
      expect(new Date(retrieved).toISOString().slice(0, 10)).toBe(retrieved);
    }
  });

  it('of the European Union name 27 countries, each once', () => {
    const { members } = AREA_GROUPS.find(({ m49 }) => m49 === '97') ?? {};
    const countries = new Set(COUNTRIES.map(({ m49 }) => m49));
    expect(members?.of.filter((code) => countries.has(code))).toHaveLength(27);
    expect(new Set(members?.of).size).toBe(27);
    // The United Kingdom left in 2020.
    expect(members?.of).not.toContain('826');
  });

  it('leave out only countries that they would hold otherwise', () => {
    for (const { m49, members } of AREA_GROUPS) {
      for (const code of members?.except ?? []) {
        const row = COUNTRIES.find((country) => country.m49 === code);
        const regions = [row?.region, row?.subRegion, row?.intermediateRegion];
        expect(
          members?.of.some((part) => regions.includes(part)),
          `${code} in ${m49}`,
        ).toBe(true);
      }
    }
  });
});
