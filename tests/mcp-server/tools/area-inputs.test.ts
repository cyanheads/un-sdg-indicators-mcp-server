/**
 * @fileoverview Tests for the place inputs that the tools share: which of them end a call, with what
 * words, and what a list with a few bad names still comes to. How a single name is read is tested in
 * `tests/services/sdg/areas.test.ts`.
 * @module tests/mcp-server/tools/area-inputs.test
 */

import { createFail } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode, type McpError } from '@cyanheads/mcp-ts-core/errors';
import { describe, expect, it } from 'vitest';
import {
  areaListInput,
  resolveAreaNames,
  resolveAreaSelection,
  resolveSingleArea,
} from '@/mcp-server/tools/area-inputs.js';

const contract = {
  fail: createFail([
    {
      code: JsonRpcErrorCode.ValidationError,
      reason: 'ambiguous_area',
      recovery: 'Send the M49 code of the place you mean.',
      when: 'A name fits several places',
    },
    {
      code: JsonRpcErrorCode.NotFound,
      reason: 'unknown_area',
      recovery: 'Look the place up and send its name or code.',
      when: 'A name fits no place',
    },
    {
      code: JsonRpcErrorCode.ValidationError,
      reason: 'no_member_list',
      recovery: 'Name the group in areas to get its own figures.',
      when: 'members_of names a place without a list of countries',
    },
  ]),
};

type Selected = Parameters<typeof resolveAreaSelection>[0];

const one = (input: string) => resolveSingleArea(input, contract);
const select = (input: Selected) => resolveAreaSelection(input, contract);

/** The places of a selection. Fails when there is none. */
function selected(input: Selected) {
  const selection = select(input);
  if (!selection) throw new Error('No place was selected.');
  return selection;
}

const codesOf = (areas: readonly { readonly m49: string }[]) => areas.map(({ m49 }) => m49);

/** The reason and the message that end a call. Fails when nothing is thrown. */
function refusalOf(task: () => unknown): { readonly message: string; readonly reason: unknown } {
  try {
    task();
  } catch (error) {
    const { data, message } = error as McpError;
    return { message, reason: data?.reason };
  }
  throw new Error('Nothing was refused.');
}

const KENYA = { iso2: 'KE', iso3: 'KEN', kind: 'country', m49: '404', name: 'Kenya' };

/** M49 lists eight countries in Central America. */
const CENTRAL_AMERICA = ['84', '188', '222', '320', '340', '484', '558', '591'];

describe('one place', () => {
  it.each(['Kenya', ' Kenya ', 'Kenya\n'])('is taken as it stands for %j', (input) => {
    expect(one(input)).toStrictEqual({ area: KENYA });
  });

  it.each(['kenya', 'KEN', 'ke', '404', '0404'])('echoes what was sent for %j', (input) => {
    expect(one(input)).toStrictEqual({ area: KENYA, resolved_from: input });
  });

  it.each([
    ["Côte d'Ivoire", '384'],
    ['Côte d\u{2019}Ivoire', '384'],
    ['Co\u{302}te d\u{2BC}Ivoire', '384'],
    ['Cote dIvoire', '384'],
    ['Guinea\u{2013}Bissau', '624'],
    ['“Türkiye”', '792'],
    ['Turkey', '792'],
    ['Tu\u{308}rkiye', '792'],
  ])('is found the way people type and paste it: %s', (input, m49) => {
    expect(one(input).area.m49).toBe(m49);
  });

  it.each(['', '   ', '\n'])('cannot be blank: %j', (input) => {
    expect(refusalOf(() => one(input))).toEqual({
      message: 'area is blank.',
      reason: 'unknown_area',
    });
  });

  it('that fits several is refused with each of them and its code', () => {
    expect(refusalOf(() => one('Micronesia'))).toEqual({
      message:
        '"Micronesia" fits several places: Micronesia (Federated States of) (M49 583); Micronesia (M49 57).',
      reason: 'ambiguous_area',
    });
  });

  it('that fits none is refused with those of a similar name', () => {
    expect(refusalOf(() => one('Hondruas'))).toEqual({
      message:
        '"Hondruas" matches no place that has data. Places with a similar name: Honduras (M49 340).',
      reason: 'unknown_area',
    });
    expect(refusalOf(() => one('England'))).toEqual({
      message:
        '"England" matches no place that has data. Places with a similar name: United Kingdom (England and Wales) (M49 827).',
      reason: 'unknown_area',
    });
  });

  it('that fits none and shares no word is refused without a guess', () => {
    expect(refusalOf(() => one('Atlantis'))).toEqual({
      message: '"Atlantis" matches no place that has data.',
      reason: 'unknown_area',
    });
  });
});

describe('a list of names beside another subject', () => {
  const NOTHING = { areas: [], resolved_areas: [], unresolved_areas: [] };

  it.each([[undefined], [[]], [['']], [['', '  ', '\t']]])('may hold nothing: %j', (inputs) => {
    expect(resolveAreaNames(inputs)).toStrictEqual(NOTHING);
  });

  it('is never refused, also when no name in it can be settled', () => {
    const { areas, unresolved_areas } = resolveAreaNames(['Congo', 'Atlantis']);
    expect(areas).toEqual([]);
    expect(
      unresolved_areas.map(({ candidates, input, reason }) => [input, reason, codesOf(candidates)]),
    ).toEqual([
      ['Congo', 'ambiguous', ['178', '180']],
      ['Atlantis', 'unknown', []],
    ]);
  });

  it('gives each place once, and every input that is not its label', () => {
    const { areas, resolved_areas } = resolveAreaNames(['Nauru', 'Kenya', '', 'KEN']);
    expect(areas.map(({ name }) => name)).toEqual(['Naoero', 'Kenya']);
    expect(resolved_areas).toEqual([
      { input: 'Nauru', m49: '520', name: 'Naoero' },
      { input: 'KEN', m49: '404', name: 'Kenya' },
    ]);
  });
});

describe('places to read figures for', () => {
  it.each<[Selected]>([
    [{}],
    [{ areas: [] }],
    [{ areas: ['', ' '] }],
    [{ members_of: '' }],
    [{ members_of: '  ' }],
    [{ areas: [''], members_of: ' ' }],
  ])('are not given by %j', (input) => {
    expect(select(input)).toBeUndefined();
  });

  it('are served when some of the names cannot be settled, and those are listed', () => {
    const { areas, group, named, unresolved_areas } = selected({
      areas: ['Atlantis', 'Kenya', 'Congo', 'Uganda'],
    });
    expect(codesOf(areas)).toEqual(['404', '800']);
    expect(named).toEqual(areas);
    expect(group).toBeUndefined();
    expect(unresolved_areas.map(({ input, reason }) => [input, reason])).toEqual([
      ['Atlantis', 'unknown'],
      ['Congo', 'ambiguous'],
    ]);
  });

  it('are refused when no name is known, each with its own sentence', () => {
    expect(refusalOf(() => select({ areas: ['Atlantis', '', 'England'] }))).toEqual({
      message:
        '"Atlantis" matches no place that has data. "England" matches no place that has data. Places with a similar name: United Kingdom (England and Wales) (M49 827).',
      reason: 'unknown_area',
    });
  });

  it('are refused as ambiguous when one of the names could still be settled by a code', () => {
    expect(refusalOf(() => select({ areas: ['Atlantis', 'Congo'] }))).toEqual({
      message:
        '"Atlantis" matches no place that has data. "Congo" fits several places: Congo (M49 178); Democratic Republic of the Congo (M49 180).',
      reason: 'ambiguous_area',
    });
  });
});

describe('the countries of a group', () => {
  it('are its members by name, without the group itself', () => {
    const { areas, group, resolved_areas, unresolved_areas } = selected({
      members_of: 'Central America',
    });
    expect(areas.map(({ name }) => name)).toEqual([
      'Belize',
      'Costa Rica',
      'El Salvador',
      'Guatemala',
      'Honduras',
      'Mexico',
      'Nicaragua',
      'Panama',
    ]);
    expect(group).toMatchObject({ kind: 'region', m49: '13', name: 'Central America' });
    expect(resolved_areas).toEqual([]);
    expect(unresolved_areas).toEqual([]);
  });

  it('follow the places named, each once, which are told apart from them', () => {
    const { areas, named } = selected({
      areas: ['Mexico', 'KEN', 'Atlantis', 'Kenya'],
      members_of: '13',
    });
    expect(codesOf(named)).toEqual(['484', '404']);
    expect(codesOf(areas).slice(0, 2)).toEqual(['484', '404']);
    expect(codesOf(areas).toSorted()).toEqual([...CENTRAL_AMERICA, '404'].toSorted());
  });

  it('come with the figures of the group when it is named as a place too', () => {
    const { areas } = selected({ areas: ['Central America'], members_of: 'Central America' });
    expect(codesOf(areas)).toEqual(['13', ...CENTRAL_AMERICA]);
  });

  it('are all 250 for the world', () => {
    const { areas, named } = selected({ members_of: 'world' });
    expect(areas).toHaveLength(250);
    expect(named).toEqual([]);
    expect(new Set(areas.map(({ kind }) => kind))).toEqual(new Set(['country']));
  });

  it('are served beside a name that cannot be settled', () => {
    const { areas, unresolved_areas } = selected({ areas: ['Congo'], members_of: '13' });
    expect(codesOf(areas)).toEqual(CENTRAL_AMERICA);
    expect(unresolved_areas.map(({ input }) => input)).toEqual(['Congo']);
  });

  it('show the group under its label when it was sent under another name, once', () => {
    const named = { input: 'SSA', m49: '202', name: 'Sub-Saharan Africa' };
    expect(selected({ members_of: 'SSA' }).resolved_areas).toEqual([named]);
    expect(selected({ areas: ['SSA'], members_of: 'SSA' }).resolved_areas).toEqual([named]);
    expect(selected({ areas: ['KEN'], members_of: 'SSA' }).resolved_areas).toEqual([
      { input: 'KEN', m49: '404', name: 'Kenya' },
      named,
    ]);
  });

  it.each([
    ['Kenya', 'Kenya (M49 404)'],
    [
      '514',
      'Developed regions (Europe, Cyprus, Israel, Northern America, Japan, Australia & New Zealand) (M49 514)',
    ],
    [
      'Developed countries',
      'Developed regions (Europe, Cyprus, Israel, Northern America, Japan, Australia & New Zealand) (M49 514)',
    ],
  ])('are not known for %s, and the way to its own figures is given', (input, place) => {
    expect(refusalOf(() => select({ areas: ['Uganda'], members_of: input }))).toEqual({
      message: `members_of "${input}" is ${place}, which has no list of member countries. Name it in areas to get its own figures.`,
      reason: 'no_member_list',
    });
  });

  it.each([
    [
      'Micronesia',
      'ambiguous_area',
      'members_of "Micronesia" fits several places: Micronesia (Federated States of) (M49 583); Micronesia (M49 57).',
    ],
    ['Atlantis', 'unknown_area', 'members_of "Atlantis" matches no place that has data.'],
  ])('are refused for %s, whatever else was named', (input, reason, message) => {
    expect(refusalOf(() => select({ areas: ['Kenya'], members_of: input }))).toEqual({
      message,
      reason,
    });
  });
});

describe('the list input', () => {
  const schema = areaListInput('Places to compare.');

  it('takes 250 places and no more, or as many as the tool says', () => {
    const takes = (list: typeof schema, length: number) =>
      list.safeParse(Array.from({ length }, String)).success;
    expect([250, 251].map((length) => takes(schema, length))).toEqual([true, false]);
    const short = areaListInput('Places to check.', 50);
    expect([50, 51].map((length) => takes(short, length))).toEqual([true, false]);
    expect(short.description).toContain('at most 50;');
  });

  it('may be left out, and says what it is for and where to find a name', () => {
    expect(schema.safeParse(undefined).success).toBe(true);
    expect(schema.description).toMatch(/^Places to compare\. /);
    expect(schema.description).toContain('at most 250;');
    expect(schema.description).toContain('sdg_list_reference with topic areas');
  });
});
