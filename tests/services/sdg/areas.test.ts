/**
 * @fileoverview Tests for places: names, ISO and M49 codes to areas, what stays unsettled, and who
 * belongs to a region or group.
 * @module tests/services/sdg/areas.test
 */

import { describe, expect, it } from 'vitest';
import { AREA_ALIASES } from '@/data/area-aliases.js';
import { COUNTRIES } from '@/data/m49.generated.js';
import {
  areasCalled,
  findArea,
  groupsOf,
  listAreas,
  membersOf,
  resolveArea,
  resolveAreaList,
  sourceOf,
} from '@/services/sdg/areas.js';

const KENYA = { name: 'Kenya', m49: '404', iso2: 'KE', iso3: 'KEN', kind: 'country' };

const codesOf = (areas: readonly { readonly m49: string }[] = []): string[] =>
  areas.map(({ m49 }) => m49).toSorted();

/** `404` when the input settles on one area, `ambiguous` or `unknown` when it does not. */
function outcomeOf(input: string): string {
  const resolution = resolveArea(input);
  return resolution.kind === 'resolved' ? resolution.area.m49 : resolution.kind;
}

/** The inputs that do not lead to their area, with where they lead instead. */
const missesOf = (wanted: Iterable<readonly [input: string, m49: string]>): string[] =>
  [...wanted]
    .filter(([input, m49]) => outcomeOf(input) !== m49)
    .map(([input, m49]) => `${input} (${m49}): ${outcomeOf(input)}`);

describe('a place given as a number', () => {
  it('keeps strict, ambiguous, partial and misspelt names distinct in a filter', () => {
    expect(codesOf(areasCalled('Kenya (M49 404)'))).toEqual(['404']);
    expect(codesOf(areasCalled('Кения'))).toEqual(['404']);
    expect(codesOf(areasCalled('America'))).toEqual(['19', '840']);
    expect(areasCalled('&')).toHaveLength(38);
    expect(areasCalled('Keniaa')).toEqual([]);
  });
  it.each([
    ['404', '404'],
    ['004', '4'],
    ['4', '4'],
    ['00404', '404'],
    [' 404 ', '404'],
    ['001', '1'],
    ['99024', '99024'],
  ])('%j is area %s', (input, m49) => {
    expect(outcomeOf(input)).toBe(m49);
  });

  it.each(['0', '000', '999', '99999', '404404'])('%j is unknown, with no candidates', (input) => {
    expect(resolveArea(input)).toStrictEqual({ kind: 'unknown', candidates: [] });
  });
});

describe('a name that means several places', () => {
  it.each([
    ['America', ['19', '840']],
    ['Congo', ['178', '180']],
    ['Korea', ['408', '410']],
    ['Micronesia', ['57', '583']],
    ['North America', ['13', '21']],
    ['Saint Martin', ['534', '663']],
    ['Virgin Islands', ['850', '92']],
  ])('%s names each of them and picks none', (name, codes) => {
    const resolution = resolveArea(name);
    expect(resolution.kind).toBe('ambiguous');
    expect(resolution).not.toHaveProperty('area');
    expect('candidates' in resolution && codesOf(resolution.candidates)).toStrictEqual(codes);
  });

  it.each([
    'congo',
    'CONGO',
    ' Congo ',
    'The Congo',
    '\u{201C}Congo\u{201D}',
    'Конго',
    '刚果',
    'الكونغو',
    'St. Martin',
    'St Martin',
    'Saint-Martin',
    'the Virgin Islands',
    'north america',
    'KOREA',
  ])('is recognised as %j', (input) => {
    expect(outcomeOf(input)).toBe('ambiguous');
  });

  it('is settled by the longer names', () => {
    expect(
      missesOf([
        ['Republic of the Congo', '178'],
        ['The Republic of the Congo', '178'],
        ['Congo Republic', '178'],
        ['Congo-Brazzaville', '178'],
        ['Congo\u{2013}Brazzaville', '178'],
        ['Congo, Rep.', '178'],
        ['Democratic Republic of the Congo', '180'],
        ['Congo, Dem. Rep.', '180'],
        ['DR Congo', '180'],
        ['South Korea', '410'],
        ['Republic of Korea', '410'],
        ['North Korea', '408'],
        ['Federated States of Micronesia', '583'],
        ['Micronesia (Federated States of)', '583'],
        ['Micronesia, Federated States of', '583'],
        ['Northern America', '21'],
        ['The Americas', '19'],
        ['U.S. Virgin Islands', '850'],
        ['British Virgin Islands', '92'],
        ['Saint Martin (French part)', '663'],
        ['Sint Maarten', '534'],
      ]),
    ).toStrictEqual([]);
  });

  it('is settled by a code', () => {
    expect(
      missesOf([
        ['178', '178'],
        ['COG', '178'],
        ['cd', '180'],
        ['FSM', '583'],
        ['57', '57'],
      ]),
    ).toStrictEqual([]);
  });
});

describe('a place given as an ISO code', () => {
  it('is found for every country, in either length and any case', () => {
    const wanted = COUNTRIES.flatMap(({ iso2, iso3, m49 }) =>
      [iso2, iso3, iso2.toLowerCase(), iso3.toLowerCase(), ` ${iso3} `].map(
        (code) => [code, m49] as const,
      ),
    );
    expect(wanted).toHaveLength(248 * 5);
    expect(missesOf(wanted)).toStrictEqual([]);
  });

  it.each([
    ['XK', 'Kosovo', '412'],
    ['xkx', 'Kosovo', '412'],
    ['TW', 'Other non-specified areas in Eastern Asia', '158'],
    ['TWN', 'Other non-specified areas in Eastern Asia', '158'],
  ])('%s, which M49 leaves out, is "%s"', (code, name, m49) => {
    expect(resolveArea(code)).toMatchObject({ area: { kind: 'country', m49, name }, from: code });
  });

  it('is not read into a letter that upper-cases to a code', () => {
    expect('ß'.toUpperCase()).toBe('SS');
    expect(resolveArea('ß')).toStrictEqual({ kind: 'unknown', candidates: [] });
  });
});

describe('a place given as an everyday or former name', () => {
  it.each([
    ['UK', '826'],
    ['United Kingdom', '826'],
    ['UAE', '784'],
    ['DRC', '180'],
    ['EU', '97'],
    ['LDC', '199'],
    ['LLDC', '432'],
    ['SIDS', '722'],
    ['SSA', '202'],
    ['LAC', '419'],
    ['Russia', '643'],
    ['Laos', '418'],
    ['Vietnam', '704'],
    ['Tanzania', '834'],
    ['Hong Kong', '344'],
    ['Taiwan', '158'],
    ['Ivory Coast', '384'],
    ['East Africa', '14'],
    ['Southeast Asia', '35'],
    ['Swaziland', '748'],
    ['Burma', '104'],
    ['Cape Verde', '132'],
    ['Czech Republic', '203'],
    ['Zaire', '180'],
    ['Nauru', '520'],
    ['Turkey', '792'],
  ])('%s is area %s', (name, m49) => {
    expect(outcomeOf(name)).toBe(m49);
  });

  it.each([
    ['Bolivia', 'Plurinational State of Bolivia', '68'],
    ['Iran', 'Islamic Republic of Iran', '364'],
    ['Venezuela', 'Bolivarian Republic of Venezuela', '862'],
    ['Netherlands', 'Kingdom of the Netherlands', '528'],
    ['Falkland Islands', 'Malvinas', '238'],
    ['Cocos Islands', 'Keeling Islands', '166'],
  ])('%s and %s stand for a label with a bracket', (short, turned, m49) => {
    expect(outcomeOf(short)).toBe(m49);
    expect(outcomeOf(turned)).toBe(m49);
  });

  it.each([
    ['T\u{FC}rkiye (Turkey)', '792'],
    ['Myanmar (Burma)', '104'],
    ['Burma (Myanmar)', '104'],
    ['Eswatini (formerly Swaziland)', 'unknown'],
    ['United Kingdom (UK)', '826'],
    ['the European Union (EU)', '97'],
    ['Kenya (KEN)', '404'],
    ['Kenya (404)', '404'],
    // As answers write a place.
    ['Kenya (M49 404)', '404'],
    ['Sub-Saharan Africa (M49 202)', '202'],
    ['Congo (M49 178)', '178'],
    ['Least Developed Countries (LDCs) (M49 199)', '199'],
    ['Bolivia (Plurinational State of) (M49 68)', '68'],
    ['M49 404', '404'],
    ['m49: 004', '4'],
    // The name in brackets settles an ambiguous one.
    ['Congo (DRC)', '180'],
    ['Korea (ROK)', '410'],
    ['Micronesia (FSM)', '583'],
    // Two names of two places.
    ['Georgia (USA)', 'unknown'],
    ['China (Hong Kong)', 'unknown'],
    ['Nigeria (NE)', 'unknown'],
    ['Kenya (M49 800)', 'unknown'],
    ['Kenya (M49 999)', 'unknown'],
    ['Atlantis (M49 404)', 'unknown'],
    ['Kenya (M49)', 'unknown'],
    ['(M49 404)', 'unknown'],
    ['United Kingdom (England)', 'unknown'],
  ])('is found under two of its names, and only of its own: %s', (name, m49) => {
    expect(outcomeOf(name)).toBe(m49);
  });

  it.each([
    ['Korea, South', '410'],
    ['Korea, North', '408'],
    ['Netherlands, The', '528'],
    ["China, People's Republic of", '156'],
    ['Congo, Republic of', '178'],
    ['Palestinian Territory, Occupied', '275'],
    ['Macedonia, the former Yugoslav Republic of', '807'],
  ])('is found as other publishers list it: %s', (name, m49) => {
    expect(outcomeOf(name)).toBe(m49);
  });

  it('is found for every alias, in any case and in either Unicode form', () => {
    const wanted = AREA_ALIASES.flatMap(({ alias, m49 }) =>
      [alias, alias.toUpperCase(), alias.normalize('NFD'), alias.replaceAll('-', '\u{2013}')].map(
        (input) => [input, m49] as const,
      ),
    );
    expect(missesOf(wanted)).toStrictEqual([]);
  });

  it.each([
    ['the UK', '826'],
    ['the EU', '97'],
    ['the UAE', '784'],
    ['the DRC', '180'],
    ['the US', '840'],
    ['the USA', '840'],
    ['The U.S.', '840'],
  ])('is found with a leading "the": %s', (name, m49) => {
    expect(outcomeOf(name)).toBe(m49);
  });

  it.each([
    ['Philippines (the)', '608'],
    ['Niger (the)', '562'],
    ['United States of America (the)', '840'],
    ['Congo (the Democratic Republic of the)', '180'],
  ])('is found as ISO 3166 writes it: %s', (name, m49) => {
    expect(outcomeOf(name)).toBe(m49);
  });
});

describe('a place given by its label', () => {
  /** Labels that are in the table of ambiguous names. */
  const AMBIGUOUS_LABELS = ['178', '57'];

  it.each([
    ['as it is', (name: string) => name],
    ['in capitals', (name: string) => name.toUpperCase()],
    ['in lower case', (name: string) => name.toLowerCase()],
    ['with decomposed accents', (name: string) => name.normalize('NFD')],
    ['without accents', (name: string) => name.normalize('NFD').replace(/\p{M}/gu, '')],
    ['with a curly apostrophe', (name: string) => name.replaceAll("'", '\u{2019}')],
    ['with an acute accent for one', (name: string) => name.replaceAll("'", '\u{B4}')],
    ['without the apostrophe', (name: string) => name.replaceAll("'", '')],
    ['with en dashes', (name: string) => name.replaceAll('-', '\u{2013}')],
    ['without hyphens', (name: string) => name.replaceAll('-', ' ')],
    ['with "&"', (name: string) => name.replaceAll(' and ', ' & ')],
    ['with "St."', (name: string) => name.replaceAll('Saint ', 'St. ')],
    ['with a leading "the"', (name: string) => `the ${name}`],
    ['with non-breaking spaces', (name: string) => ` ${name.replaceAll(' ', '\u{A0}')} `],
    ['without brackets', (name: string) => name.replace(/[()[\]]/g, '')],
  ])('is found for all but the two ambiguous ones %s', (_, write) => {
    const wanted = listAreas().map(({ m49, name }) => [write(name), m49] as const);
    expect(wanted).toHaveLength(406);
    expect(
      wanted
        .filter(([input, m49]) => outcomeOf(input) !== m49)
        .map(([input, m49]) => [m49, outcomeOf(input)]),
    ).toStrictEqual(AMBIGUOUS_LABELS.map((m49) => [m49, 'ambiguous']));
  });

  it('is found for every M49 name in six languages, the names of the Congo aside', () => {
    const wanted = COUNTRIES.flatMap(({ m49, names }) =>
      Object.values(names).flatMap((name) => [
        [name.normalize('NFC'), m49] as const,
        [name.normalize('NFD'), m49] as const,
      ]),
    );
    expect(wanted).toHaveLength(248 * 6 * 2);
    expect(new Set(missesOf(wanted.filter(([, m49]) => m49 !== '178')))).toStrictEqual(new Set());
    expect(
      wanted.filter(([, m49]) => m49 === '178').map(([name]) => outcomeOf(name)),
    ).toStrictEqual(Array.from({ length: 12 }, () => 'ambiguous'));
  });

  it.each([
    ['Côte d\u{B4}Ivoire', '384'],
    ['Кения', '404'],
    ['Alemania', '276'],
    ['Allemagne', '276'],
    ['肯尼亚', '404'],
    ['Guinea', '324'],
    ['Guinea-Bissau', '624'],
    ['Niger', '562'],
    ['Nigeria', '566'],
    ['Dominica', '212'],
    ['Dominican Republic', '214'],
    ['Ireland', '372'],
    ['Northern Ireland', '828'],
    ['Samoa', '882'],
    ['Sudan', '729'],
    ['Sudan [former]', '736'],
  ])('%s is area %s and no other', (name, m49) => {
    expect(outcomeOf(name)).toBe(m49);
  });
});

describe('the input beside a settled place', () => {
  it.each(['Kenya', 'Kenya ', '\tKenya\n'])('is left out for %j', (input) => {
    expect(resolveArea(input)).toStrictEqual({ kind: 'resolved', area: KENYA });
  });

  it.each(['kenya', 'KEN', '404', ' ke '])('is echoed as sent for %j', (input) => {
    expect(resolveArea(input)).toStrictEqual({ kind: 'resolved', area: KENYA, from: input });
  });

  it('ties a former name to the present label', () => {
    expect(resolveArea('Nauru')).toMatchObject({ area: { name: 'Naoero' }, from: 'Nauru' });
  });
});

describe('a name that no place has', () => {
  const candidatesOf = (input: string): string[] => {
    const resolution = resolveArea(input);
    expect(resolution.kind).toBe('unknown');
    return 'candidates' in resolution ? codesOf(resolution.candidates) : [];
  };

  it.each([
    ['England', ['827']],
    ['Wales', ['827']],
    ['Kurdistan', ['370']],
  ])('is not taken for the only place that shares its word: %s', (input, codes) => {
    expect(candidatesOf(input)).toStrictEqual(codes);
  });

  it('comes with every place that holds all its words, in any order', () => {
    expect(candidatesOf('Republic Congo')).toStrictEqual(['178', '180']);
    expect(candidatesOf('Congo, Democratic')).toStrictEqual(['180']);
    expect(candidatesOf('Virgin')).toStrictEqual(['850', '92']);
  });

  it('comes with the places whose name in another language holds its words', () => {
    expect(candidatesOf('Emiratos Unidos')).toStrictEqual(['784']);
  });

  it('comes with ten places at most, each once', () => {
    const codes = candidatesOf('Islands');
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
  });

  it.each([
    ['Kenia', ['404']],
    ['Keny', ['404']],
    ['Hondruas', ['340']],
    // "Central Africa", as many know Middle Africa, is three letters off.
    ['Central Amerca', ['13', '17']],
    ['C\u{F4}te d\u{2019}Ivore', ['384']],
    ['cote divore', ['384']],
    ['Phillipines', ['608']],
    ['Sub Saharan Afrca', ['202']],
    // French Guiana has the word in Spanish, and Guyana is a letter off.
    ['Guayana', ['254', '328']],
    // A letter off its name in Spanish.
    ['Alemana', ['276']],
  ])(
    'and is a letter or two from one comes with it, and is not taken for it: %s',
    (input, codes) => {
      expect(candidatesOf(input)).toStrictEqual(codes);
    },
  );

  it('comes with every place it is as close to, closest first', () => {
    // One letter from "Iran" and from "Iraq".
    expect(candidatesOf('Irat').toSorted()).toStrictEqual(['364', '368']);
    // Two letters from Austria, one from Australia.
    expect(candidatesOf('Austrlia')[0]).toBe('36');
  });

  it.each([
    'Narnia',
    'Kenya Narnia',
    '',
    '   ',
    '---',
    "'",
    '-404',
    '4.04',
    '__proto__',
    'constructor',
    // Too short to tell a slip from another name.
    'KEM',
    'UKK',
  ])('has no candidates for %j', (input) => {
    expect(candidatesOf(input)).toStrictEqual([]);
  });
});

describe('a list of places', () => {
  it('keeps the order asked, and each place once', () => {
    const { areas, renamed, unresolved } = resolveAreaList([
      'Nauru',
      'Kenya',
      'KEN',
      'Kenya ',
      'World',
      'KEN',
      '404',
    ]);
    expect(areas.map(({ name }) => name)).toStrictEqual(['Naoero', 'Kenya', 'World']);
    expect(renamed).toStrictEqual([
      { input: 'Nauru', name: 'Naoero', m49: '520' },
      { input: 'KEN', name: 'Kenya', m49: '404' },
      { input: '404', name: 'Kenya', m49: '404' },
    ]);
    expect(unresolved).toStrictEqual([]);
  });

  it('reports what it could not settle and serves the rest', () => {
    const { areas, unresolved } = resolveAreaList(['Congo', 'Kenya', 'England', 'Narnia', 'Congo']);
    expect(areas).toStrictEqual([KENYA]);
    expect(unresolved).toStrictEqual([
      {
        input: 'Congo',
        reason: 'ambiguous',
        candidates: [
          { name: 'Congo', m49: '178', iso2: 'CG', iso3: 'COG', kind: 'country' },
          {
            name: 'Democratic Republic of the Congo',
            m49: '180',
            iso2: 'CD',
            iso3: 'COD',
            kind: 'country',
          },
        ],
      },
      {
        input: 'England',
        reason: 'unknown',
        candidates: [{ name: 'United Kingdom (England and Wales)', m49: '827', kind: 'other' }],
      },
      { input: 'Narnia', reason: 'unknown', candidates: [] },
    ]);
  });

  it.each([[[]], [['', '  ', '\n']]])('of blanks is empty: %j', (inputs) => {
    expect(resolveAreaList(inputs)).toStrictEqual({ areas: [], renamed: [], unresolved: [] });
  });

  it('skips a blank between names', () => {
    expect(codesOf(resolveAreaList(['Kenya', '', 'Mexico', ' ']).areas)).toStrictEqual([
      '404',
      '484',
    ]);
  });
});

describe('the areas', () => {
  it('are the 406 that hold data, each once, by name', () => {
    const areas = listAreas();
    expect(new Set(codesOf(areas)).size).toBe(406);
    expect(areas).toHaveLength(406);
    const names = areas.map(({ name }) => name);
    expect(names[0]).toBe('Afghanistan');
    expect(names.at(-1)).toBe('Zimbabwe');
    expect(names.indexOf('Åland Islands')).toBeLessThan(names.indexOf('Albania'));
    expect(names.indexOf("Côte d'Ivoire")).toBeLessThan(names.indexOf('Croatia'));
  });

  it('are found by code, with or without leading zeros', () => {
    expect(findArea('4')?.name).toBe('Afghanistan');
    expect(findArea('004')?.name).toBe('Afghanistan');
    expect(findArea('404')).toStrictEqual(KENYA);
    expect(findArea('000')).toBeUndefined();
    expect(findArea('')).toBeUndefined();
    expect(findArea('KEN')).toBeUndefined();
  });

  it('count 250 countries, which alone have ISO codes', () => {
    const countries = listAreas().filter(({ kind }) => kind === 'country');
    expect(countries).toHaveLength(250);
    expect(listAreas().filter(({ iso2, iso3 }) => iso2 && iso3)).toStrictEqual(countries);
    expect(codesOf(countries)).toContain('412');
    expect(codesOf(countries)).toContain('158');
  });

  it.each([
    ['1', 'World', 'region'],
    ['202', 'Sub-Saharan Africa', 'region'],
    ['14', 'Eastern Africa', 'region'],
    ['513', 'Europe and Northern America', 'region'],
    ['746', 'Northern Africa (exc. Sudan)', 'region'],
    ['97', 'European Union', 'group'],
    ['199', 'Least Developed Countries (LDCs)', 'group'],
    ['432', 'Landlocked developing countries (LLDCs)', 'group'],
    ['722', 'Small island developing States (SIDS)', 'group'],
    ['829', 'United Kingdom (Scotland)', 'other'],
    ['736', 'Sudan [former]', 'other'],
    ['99024', 'FAO Major Fishing Area: Atlantic, Northeast', 'other'],
    ['99072', 'Large Marine Ecosystem: North Sea', 'other'],
    ['952', 'Unallocated by country', 'other'],
  ])('include %s, "%s", a %s', (m49, name, kind) => {
    expect(findArea(m49)).toStrictEqual({ kind, m49, name });
  });
});

describe('the members of', () => {
  it('the world are all 250 countries', () => {
    const members = membersOf('1');
    expect(members).toHaveLength(250);
    expect(members).toStrictEqual(listAreas().filter(({ kind }) => kind === 'country'));
  });

  it.each([
    ['199', 'the least developed countries', 44, ['4', '729'], ['404', '64']],
    ['432', 'the landlocked developing countries', 32, ['68', '231'], ['404', '756']],
    ['722', 'the small island developing States', 53, ['520', '328'], ['470', '144']],
  ])('%s, %s, are the flagged ones', (m49, _, count, members, others) => {
    const codes = codesOf(membersOf(m49));
    expect(codes).toHaveLength(count);
    expect(codes).toStrictEqual(expect.arrayContaining(members));
    expect(codes.filter((code) => others.includes(code))).toStrictEqual([]);
  });

  it('the European Union are its 27 states', () => {
    expect(
      membersOf('97')
        ?.map(({ iso2 }) => iso2)
        .toSorted()
        .join(' '),
    ).toBe('AT BE BG CY CZ DE DK EE ES FI FR GR HR HU IE IT LT LU LV MT NL PL PT RO SE SI SK');
  });

  /** Codes of the M49 rows of these regions, sub-regions and intermediate regions. */
  const inM49 = (...regions: string[]): string[] =>
    codesOf(
      COUNTRIES.filter((row) =>
        [row.region, row.subRegion, row.intermediateRegion].some(
          (code) => code !== undefined && regions.includes(code),
        ),
      ),
    );

  it.each([
    ['2', 'Africa', 60],
    ['202', 'Sub-Saharan Africa', 53],
    ['14', 'Eastern Africa', 22],
    ['17', 'Middle Africa', 9],
    ['143', 'Central Asia', 5],
    ['150', 'Europe', 51],
    ['419', 'Latin America and the Caribbean', 52],
    ['57', 'Micronesia', 8],
  ])('%s, %s, are its M49 rows', (m49, name, count) => {
    expect(findArea(m49)?.name).toBe(name);
    expect(membersOf(m49)).toHaveLength(count);
    expect(codesOf(membersOf(m49))).toStrictEqual(inM49(m49));
  });

  it.each([
    ['62', 'Central and Southern Asia', 14, ['143', '34']],
    ['753', 'Eastern and South-Eastern Asia', 18, ['30', '35']],
    ['747', 'Northern Africa and Western Asia', 25, ['15', '145']],
    ['513', 'Europe and Northern America', 56, ['150', '21']],
    ['543', 'Oceania (exc. Australia and New Zealand)', 23, ['54', '57', '61']],
  ])('%s, %s, are those of its parts', (m49, name, count, parts) => {
    expect(findArea(m49)?.name).toBe(name);
    expect(membersOf(m49)).toHaveLength(count);
    expect(codesOf(membersOf(m49))).toStrictEqual(inM49(...parts));
  });

  it.each([
    [
      '127',
      'Southern Asia (excluding India)',
      'Afghanistan, Bangladesh, Bhutan, Iran (Islamic Republic of), Maldives, Nepal, Pakistan, Sri Lanka',
    ],
    [
      '223',
      'Eastern Asia (excluding Japan and China)',
      "China, Hong Kong Special Administrative Region, China, Macao Special Administrative Region, Democratic People's Republic of Korea, Mongolia, Republic of Korea",
    ],
    [
      '518',
      'Eastern Asia (excluding Japan)',
      "China, China, Hong Kong Special Administrative Region, China, Macao Special Administrative Region, Democratic People's Republic of Korea, Mongolia, Republic of Korea",
    ],
    [
      '485',
      'Western Asia (exc. Armenia, Azerbaijan, Cyprus, Israel and Georgia)',
      'Bahrain, Iraq, Jordan, Kuwait, Lebanon, Oman, Qatar, Saudi Arabia, State of Palestine, Syrian Arab Republic, Türkiye, United Arab Emirates, Yemen',
    ],
    [
      '746',
      'Northern Africa (exc. Sudan)',
      'Algeria, Egypt, Libya, Morocco, Tunisia, Western Sahara',
    ],
  ])('%s, %s, follow its label', (m49, name, members) => {
    expect(findArea(m49)?.name).toBe(name);
    expect(
      membersOf(m49)
        ?.map((area) => area.name)
        .join(', '),
    ).toBe(members);
  });

  it('738 are Sub-Saharan Africa and the Sudan', () => {
    expect(findArea('738')?.name).toBe('Sub-Saharan Africa (inc. Sudan)');
    expect(membersOf('738')).toHaveLength(54);
    expect(codesOf(membersOf('738'))).toStrictEqual([...inM49('202'), '729'].toSorted());
  });

  it('Middle Africa include the Congo, which the code list files under Western Africa', () => {
    expect(codesOf(membersOf('17'))).toContain('178');
    expect(codesOf(membersOf('11'))).not.toContain('178');
  });

  it.each([
    ['135', 'Caucasus and Central Asia'],
    ['514', 'Developed regions'],
    ['515', 'Developing regions'],
    ['404', 'Kenya'],
    ['829', 'United Kingdom (Scotland)'],
    ['99999', undefined],
  ])('%s, %s, are not published', (m49, name) => {
    if (name !== undefined) expect(findArea(m49)?.name).toContain(name);
    expect(membersOf(m49)).toBeUndefined();
  });

  it('any group are countries that hold data, never none', () => {
    const groups = listAreas().flatMap(({ m49 }) => membersOf(m49) ?? []);
    expect(new Set(groups.map(({ kind }) => kind))).toStrictEqual(new Set(['country']));
    expect(listAreas().filter(({ m49 }) => membersOf(m49)?.length === 0)).toStrictEqual([]);
  });
});

describe('the groups of', () => {
  it.each([
    ['404', 'Kenya', ['1', '2', '738', '202', '14']],
    ['356', 'India', ['1', '142', '62', '34']],
    ['276', 'Germany', ['1', '513', '150', '97', '155']],
    [
      '854',
      'Burkina Faso, least developed and landlocked',
      ['1', '2', '738', '202', '199', '432', '11'],
    ],
    // The small island States and Sub-Saharan Africa have 53 countries each, so they stand by name.
    ['174', 'the Comoros', ['1', '2', '738', '722', '202', '199', '14']],
  ])('%s, %s, are listed largest first', (m49, _, codes) => {
    expect(groupsOf(m49).map((area) => area.m49)).toStrictEqual(codes);
  });

  it.each([
    ['10', 'Antarctica'],
    ['412', 'Kosovo'],
    ['158', 'Other non-specified areas in Eastern Asia'],
  ])('%s, %s, are the world alone', (m49, name) => {
    expect(findArea(m49)?.name).toBe(name);
    expect(groupsOf(m49).map((area) => area.name)).toStrictEqual(['World']);
  });

  it('a place that is no country are none', () => {
    for (const m49 of ['1', '14', '514', '829', '99999']) expect(groupsOf(m49)).toStrictEqual([]);
  });

  it('every country are the ones it is a member of', () => {
    const pairs = listAreas().flatMap((group) =>
      (membersOf(group.m49) ?? []).map((country) => `${country.m49} in ${group.m49}`),
    );
    const countries = listAreas().filter(({ kind }) => kind === 'country');
    const found = countries.flatMap(({ m49 }) =>
      groupsOf(m49).map((group) => `${m49} in ${group.m49}`),
    );
    expect(found.toSorted()).toStrictEqual(pairs.toSorted());
  });
});

describe('the source of', () => {
  it.each([
    ['1', 'World', 'the UNSD M49 table'],
    ['14', 'Eastern Africa', 'the UNSD M49 table'],
    ['199', 'Least Developed Countries (LDCs)', 'the UNSD M49 table'],
    ['518', 'Eastern Asia (excluding Japan)', 'the UNSD M49 table'],
    ['62', 'Central and Southern Asia', 'the SDG regional groupings'],
    ['97', 'European Union', "the EU's list of its countries"],
  ])('%s, %s, is %s', (m49, label, name) => {
    expect(findArea(m49)?.name).toBe(label);
    expect(sourceOf(m49).name).toBe(name);
  });
});
