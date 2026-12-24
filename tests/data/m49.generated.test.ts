/**
 * @fileoverview Tests for the bundled countries and areas: their number, and rows as
 * https://unstats.un.org/unsd/methodology/m49/overview/ and the area code list of UNdata have them.
 * @module tests/data/m49.generated.test
 */

import { describe, expect, it } from 'vitest';
import { COUNTRIES, SOURCE_AREAS } from '@/data/m49.generated.js';
import { foldText } from '@/services/sdg/fold.js';

const country = (code: string) => COUNTRIES.find(({ m49 }) => m49 === code);
const label = (code: string) => SOURCE_AREAS.find(({ m49 }) => m49 === code)?.name;

describe('the countries of M49', () => {
  it('are 248, each code once', () => {
    expect(COUNTRIES).toHaveLength(248);
    for (const key of ['m49', 'iso2', 'iso3'] as const) {
      expect(new Set(COUNTRIES.map((row) => row[key])).size).toBe(248);
    }
  });

  it('have ISO codes of two and three capitals, and numbers without leading zeros', () => {
    for (const { intermediateRegion, iso2, iso3, m49, region, subRegion } of COUNTRIES) {
      expect(iso2).toMatch(/^[A-Z]{2}$/);
      expect(iso3).toMatch(/^[A-Z]{3}$/);
      for (const code of [m49, region, subRegion, intermediateRegion]) {
        if (code !== undefined) expect(code).toMatch(/^[1-9]\d{0,2}$/);
      }
    }
  });

  it.each([
    ['ldc', 44],
    ['lldc', 32],
    ['sids', 53],
  ] as const)('are flagged %s %d times', (flag, count) => {
    expect(COUNTRIES.filter((row) => row[flag])).toHaveLength(count);
  });

  it.each([
    ['2', 60],
    ['9', 29],
    ['19', 57],
    ['142', 50],
    ['150', 51],
  ])('are in region %s %d times', (code, count) => {
    expect(COUNTRIES.filter(({ region }) => region === code)).toHaveLength(count);
  });

  it('are as the page has them', () => {
    expect(country('404')).toStrictEqual({
      m49: '404',
      iso2: 'KE',
      iso3: 'KEN',
      region: '2',
      subRegion: '202',
      intermediateRegion: '14',
      ldc: false,
      lldc: false,
      sids: false,
      names: {
        ar: 'كينيا',
        en: 'Kenya',
        es: 'Kenya',
        fr: 'Kenya',
        ru: 'Кения',
        zh: '肯尼亚',
      },
    });
    expect(country('854')).toMatchObject({ iso3: 'BFA', ldc: true, lldc: true, sids: false });
    expect(country('174')).toMatchObject({ iso3: 'COM', ldc: true, lldc: false, sids: true });
    expect(country('4')).toMatchObject({ iso3: 'AFG', region: '142', subRegion: '34' });
  });

  it('leave out what the table leaves blank', () => {
    expect(country('4')).not.toHaveProperty('intermediateRegion');
    expect(COUNTRIES.filter(({ region }) => region === undefined)).toStrictEqual([country('10')]);
    expect(country('10')).toMatchObject({ iso3: 'ATA', names: { en: 'Antarctica' } });
    expect(country('10')).not.toHaveProperty('subRegion');
  });

  it('have a name in each of six languages', () => {
    for (const { names } of COUNTRIES) {
      expect(Object.keys(names).toSorted()).toStrictEqual(['ar', 'en', 'es', 'fr', 'ru', 'zh']);
      for (const name of Object.values(names)) {
        expect(name).not.toBe('');
        expect(name).toBe(name.trim());
        expect(name).not.toMatch(/[<>]|&#?\w+;/);
      }
    }
  });
});

describe('the areas that hold data', () => {
  it('are 406, each code once, without leading zeros', () => {
    expect(SOURCE_AREAS).toHaveLength(406);
    expect(new Set(SOURCE_AREAS.map(({ m49 }) => m49)).size).toBe(406);
    expect(SOURCE_AREAS.filter(({ m49 }) => !/^[1-9]\d*$/.test(m49))).toStrictEqual([]);
  });

  it('include every country of M49', () => {
    const codes = new Set(SOURCE_AREAS.map(({ m49 }) => m49));
    expect(COUNTRIES.filter(({ m49 }) => !codes.has(m49))).toStrictEqual([]);
  });

  it.each([
    ['1', 'World'],
    ['158', 'Other non-specified areas in Eastern Asia'],
    ['178', 'Congo'],
    ['180', 'Democratic Republic of the Congo'],
    ['384', "Côte d'Ivoire"],
    ['412', 'Kosovo'],
    ['520', 'Naoero'],
    ['736', 'Sudan [former]'],
    ['826', 'United Kingdom of Great Britain and Northern Ireland'],
  ])('carry the label of the source: %s, "%s"', (code, name) => {
    expect(label(code)).toBe(name);
  });
});

describe('the names together', () => {
  it('are 1,278 distinct M49 ones, none of which means two places', () => {
    const codesByName = new Map<string, Set<string>>();
    const add = (name: string, m49: string) => {
      const folded = foldText(name);
      codesByName.set(folded, (codesByName.get(folded) ?? new Set()).add(m49));
    };
    for (const { m49, names } of COUNTRIES) {
      for (const name of Object.values(names)) add(name, m49);
    }
    expect(codesByName.size).toBe(1278);
    for (const { m49, name } of SOURCE_AREAS) add(name, m49);
    expect([...codesByName].filter(([, codes]) => codes.size > 1)).toStrictEqual([]);
  });

  it('are never short enough to be read as an ISO code', () => {
    const names = [
      ...SOURCE_AREAS.map(({ name }) => name),
      ...COUNTRIES.flatMap((row) => Object.values(row.names)),
    ];
    expect(names.filter((name) => /^[a-z]{1,3}$/i.test(name))).toStrictEqual([]);
  });
});
