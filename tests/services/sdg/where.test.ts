/**
 * @fileoverview Tests for how the categories in `where` are read: the names that fit, on labels as the
 * source writes them, and those that must not.
 * @module tests/services/sdg/where.test
 */

import { describe, expect, it } from 'vitest';
import type { Where } from '@/services/sdg/shapes.js';
import {
  type CategoriesInUse,
  DIMENSION_IDS,
  DIMENSION_NAMES,
  type DimensionId,
  type Labels,
} from '@/services/sdg/types.js';
import { resolvePins } from '@/services/sdg/where.js';
import { countWork } from '../../helpers/count-work.js';
import { readLabels } from '../../helpers/fixtures.js';

const LABELS = readLabels();

const inUseOf = (dimension: DimensionId, ...categories: readonly string[]): CategoriesInUse =>
  new Map([[dimension, new Set(categories)]]);

describe('a category as people type it', () => {
  it.each<[keyof Where, DimensionId, string, readonly string[]]>([
    ['sex', 'SEX', 'F', ['Female', 'female', ' FEMALE ', 'F', 'f', 'women', 'Women']],
    ['sex', 'SEX', '_T', ['Total', 'total', 'Both sexes or no breakdown by sex', '_T']],
    ['location', 'URBANISATION', '_T', ['Total', 'TOTAL']],
    [
      'age',
      'AGE',
      'Y15T24',
      [
        '15 to 24 years old',
        '15 to 24',
        '15-24',
        '15\u{2013}24',
        '15 \u{2014} 24 years',
        'Y15T24',
        'y15t24',
      ],
    ],
    ['age', 'AGE', 'Y_GE15', ['15 years old and over', '15 and over', '15+', '15 +', '15+ years']],
    ['age', 'AGE', 'Y0T4', ['under 5 years old', 'Under 5', 'under 5 years']],
    [
      'wealth',
      'INCOME_WEALTH_QUANTILE',
      'Q1',
      ['Quintile 1 (poorest)', 'quintile 1 poorest', 'q1'],
    ],
    [
      'disability',
      'DISABILITY_STATUS',
      'PD',
      ['Persons with disability', 'persons with  disability'],
    ],
    [
      'place',
      'CUST_BREAKDOWN',
      "N'dalatando",
      ["N'dalatando", 'N\u{2019}dalatando', 'n\u{2018}dalatando', 'Ndalatando'],
    ],
    [
      'place',
      'CUST_BREAKDOWN',
      'Puebla_Tehuac\u{E1}n',
      [
        'Puebla_Tehuac\u{E1}n',
        'Puebla_Tehuaca\u{301}n',
        'puebla tehuacan',
        'Puebla\u{2013}Tehuac\u{E1}n',
      ],
    ],
  ])('in %s (%s) finds %s', (name, dimension, category, spellings) => {
    const inUse = new Map<DimensionId, ReadonlySet<string>>([
      ['SEX', new Set(['_T', 'F', 'M', '_U'])],
      ['AGE', new Set(['_T', 'Y0T4', 'Y0T14', 'Y15T24', 'Y15T49', 'Y_GE15', 'Y_GE25', '_U'])],
      ['URBANISATION', new Set(['_T', 'U', 'R', 'CITY'])],
      ['INCOME_WEALTH_QUANTILE', new Set(['_T', 'Q1', 'Q5'])],
      ['DISABILITY_STATUS', new Set(['_T', 'PD', 'PWD'])],
      ['CUST_BREAKDOWN', new Set(['Luanda', "N'dalatando", 'Puebla_Tehuac\u{E1}n'])],
    ]);
    for (const text of spellings) {
      expect([text, resolvePins({ [name]: text }, inUse, LABELS)]).toEqual([
        text,
        { pins: new Map([[dimension, new Set([category])]]), unmatched: [] },
      ]);
    }
  });

  it('that is not in use is answered with those that are, told apart where they share a name', () => {
    const inUse = new Map<DimensionId, ReadonlySet<string>>([
      ['SEX', new Set(['_T', 'F', 'M'])],
      ['EDUCATION_LEV', new Set(['ISCED11_1', 'ISCED11_10', 'ISCED11_2'])],
    ]);
    const where = { age: '15 to 24', education: 'Tertiary', sex: 'Unknown' };
    expect(resolvePins(where, inUse, LABELS)).toEqual({
      pins: new Map(),
      unmatched: [
        {
          available: ['Female', 'Male'],
          hasTotal: true,
          name: 'sex',
          value: 'Unknown',
        },
        { available: [], hasTotal: false, name: 'age', value: '15 to 24' },
        {
          available: [
            'Primary education (ISCED11_1)',
            'Primary education (ISCED11_10)',
            'Lower secondary education',
          ],
          hasTotal: false,
          name: 'education',
          value: 'Tertiary',
        },
      ],
    });
  });

  it.each([
    ['Primary education', ['ISCED11_1', 'ISCED11_10']],
    ['Primary education (ISCED11_10)', ['ISCED11_10']],
    ['primary education isced11 10', ['ISCED11_10']],
    ['ISCED11_1', ['ISCED11_1']],
  ])('that shares its name with another is found by %s', (education, codes) => {
    const inUse = inUseOf('EDUCATION_LEV', 'ISCED11_1', 'ISCED11_10', 'ISCED11_2');
    expect(resolvePins({ education }, inUse, LABELS)).toEqual({
      pins: new Map([['EDUCATION_LEV', new Set(codes)]]),
      unmatched: [],
    });
  });

  it('is never matched by a part of its label', () => {
    const inUse = inUseOf('AGE', 'Y15T24', 'Y_GE15', 'Y0T14');
    for (const age of ['15', '<15', '>15', '24', 'under', 'over', '15 to 2']) {
      expect(resolvePins({ age }, inUse, LABELS).unmatched).toHaveLength(1);
    }
  });

  it('is fixed beside another that is not in use', () => {
    const inUse = inUseOf('SEX', '_T', 'F');
    const { pins, unmatched } = resolvePins({ age: '15+', sex: 'female' }, inUse, LABELS);
    expect(pins).toEqual(new Map([['SEX', new Set(['F'])]]));
    expect(unmatched.map(({ name }) => name)).toEqual(['age']);
  });
});

/** Codes that the saved excerpt leaves out, with their labels as the source writes them. */
const SOURCE: Labels = new Map([
  ...LABELS,
  [
    'AGE',
    new Map([
      ['_T', 'All age ranges or no breakdown by age'],
      ['M0', 'under 1 month old'],
      ['M12T23', '12 to 23 months'],
      ['M36T59', '36 to 59 months old'],
      ['Y0', 'under 1 year old'],
      ['Y0T4', 'under 5 years old'],
      ['Y0T5', 'under 6 years old (Y0T5)'],
      ['Y0T6', 'under 6 years old (Y0T6)'],
      ['Y0T14', 'under 15 years old'],
      ['Y0T59', 'under 59 years old'],
      ['Y15T24', '15 to 24 years old'],
      ['Y15T49', '15 to 49 years old'],
      ['Y_GE15', '15 years old and over'],
      ['Y_GE65', '65 years old and over'],
      ['_U', 'Unknown'],
    ]),
  ],
  [
    'URBANISATION',
    new Map([
      ['_T', 'Total'],
      ['U', 'Urban'],
      ['R', 'Rural'],
      ['CITY', 'City'],
      ['TSUB', 'Town and semi-dense area'],
    ]),
  ],
  [
    'INCOME_WEALTH_QUANTILE',
    new Map([
      ['_T', 'Total (national average) or no breakdown'],
      ['Q1', 'Quintile 1 (poorest)'],
      ['Q2', 'Quintile 2'],
      ['Q5', 'Quintile 5 (richest)'],
      ['B40', 'Bottom 40%'],
      ['R60', 'Richest 60%'],
    ]),
  ],
  [
    'EDUCATION_LEV',
    new Map([
      ['_T', 'Total or no breakdown by education level'],
      ['ISCED11_02', 'Pre-primary education (ISCED11_02)'],
      ['ISCED11_1', 'Primary education (ISCED11_1)'],
      ['ISCED11_2', 'Lower secondary education'],
      ['ISCED11_3', 'Upper secondary education (ISCED11_3)'],
      ['ISCED11A_01', 'Never attended an education programme / No schooling'],
      ['AGG_5T8', 'Tertiary education'],
      ['AGG_2_3', 'Secondary education (lower and upper secondary education)'],
      ['AGG_0_1', 'Primary education or less'],
      ['AGG_GE2', 'Secondary education or above'],
    ]),
  ],
  [
    'ACTIVITY',
    new Map([
      ['_T', 'No breakdown'],
      ['ISIC4_A', 'Agriculture, forestry and fishing'],
      ['ISIC4_A01_A0210_A0322', 'Agriculture (ISIC4 A01 A0210 A0322)'],
      ['ISIC4_GTT', 'Services (G to T)'],
      ['ISIC4_GTS_HH', 'Services, and activities by households'],
    ]),
  ],
]);

/** Every category of `SOURCE` in use, or those of one dimension replaced. */
const allInUse = (
  replaced: Partial<Record<DimensionId, readonly string[]>> = {},
): CategoriesInUse =>
  new Map(DIMENSION_IDS.map((id) => [id, new Set(replaced[id] ?? SOURCE.get(id)?.keys())]));

/** The categories that `text` fits in one dimension. */
function categoriesFor(name: keyof Where, text: string, inUse = allInUse()): readonly string[] {
  const { pins, unmatched } = resolvePins({ [name]: text }, inUse, SOURCE);
  const [found, ...others] = pins.values();
  expect(others).toEqual([]);
  expect(unmatched.map(({ value }) => value)).toEqual(found ? [] : [text]);
  return [...(found ?? [])];
}

describe('another name of a category', () => {
  it('never supplies an unpublished total or replaces a matching source label', () => {
    const split = inUseOf('SEX', 'F', 'M');
    for (const sex of ['both', 'both sexes', 'Total']) {
      expect(categoriesFor('sex', sex, split)).toEqual([]);
    }
    const labels: Labels = new Map([['SEX', new Map([['B', 'Both']])]]);
    const result = resolvePins({ sex: 'both' }, inUseOf('SEX', '_T', 'B'), labels);
    expect(result.pins.get('SEX')).toEqual(new Set(['B']));
    expect(categoriesFor('age', 'both')).toEqual([]);
  });

  it.each<[keyof Where, string, readonly string[]]>([
    ['sex', 'F', ['females', 'Females', 'woman', 'women', 'girl', 'girls']],
    ['sex', 'M', ['males', 'man', 'men', 'boy', 'boys']],
    ['sex', '_T', ['both sexes', 'Both Sexes', 'both', ' BOTH ']],
    ['age', 'Y0T4', ['0-4', '0 to 4', '0\u{2013}4 years', 'aged 0 to 4', 'ages 0-4']],
    ['age', 'Y0T4', ['below 5', 'less than 5 years', 'younger than 5', 'aged under 5']],
    ['age', 'Y0T4', ['under 5 years of age', 'under the age of 5', 'below the age of 5']],
    ['age', 'Y0T14', ['0-14', 'below 15 years old']],
    // Its code says up to 59, and its label under 59.
    ['age', 'Y0T59', ['0-59', 'under 59']],
    ['age', 'Y0T5', ['0-5', 'under 6 years old (Y0T5)']],
    ['age', 'Y0T6', ['0-6']],
    ['age', 'M0', ['below 1 month', 'less than 1 month old']],
    ['age', 'M36T59', ['36-59 months', 'aged 36 to 59 months']],
    ['age', 'Y15T24', ['aged 15-24', 'ages 15 to 24', 'age 15-24', '15-24 yrs', '15-24 year olds']],
    ['age', 'Y_GE15', ['15 and older', '15 or older', '15 or more', '15 and more']],
    ['age', 'Y_GE15', ['15 and above', '15 or above', '15 or over', '15 and up', '15 plus']],
    ['age', 'Y_GE15', ['aged 15 and older', 'ages 15+', '15 years or older', '15 years plus']],
    ['age', 'Y_GE15', ['15 years of age and older', 'Aged 15 years and above']],
    ['age', '_T', ['all ages', 'All Ages']],
    ['location', 'U', ['urban area', 'Urban areas']],
    ['location', 'R', ['rural area', 'rural areas']],
    ['location', 'CITY', ['cities', 'Cities']],
    ['location', 'TSUB', ['towns and semi-dense areas', 'Town & semi-dense area']],
    ['wealth', 'Q1', ['Quintile 1', 'poorest', 'The poorest', 'poorest quintile', 'poorest 20%']],
    ['wealth', 'Q1', ['poorest 20 percent', 'poorest 20 per cent']],
    ['wealth', 'Q5', ['quintile 5', 'richest', 'Richest quintile', 'richest 20%']],
    ['wealth', 'B40', ['bottom 40', 'bottom 40 per cent']],
    ['education', 'ISCED11_02', ['pre-primary', 'Pre-primary education']],
    ['education', 'ISCED11_1', ['primary', 'Primary education']],
    ['education', 'ISCED11_2', ['lower secondary']],
    ['education', 'ISCED11_3', ['upper secondary', 'upper secondary education']],
    ['education', 'AGG_2_3', ['secondary', 'Secondary education']],
    ['education', 'AGG_5T8', ['tertiary']],
    ['education', 'AGG_0_1', ['primary or less']],
    ['education', 'AGG_GE2', ['secondary or above']],
    ['education', 'ISCED11A_01', ['no schooling', 'Never attended an education programme']],
    ['disability', 'PD', ['with disability', 'with disabilities', 'people with disabilities']],
    ['disability', 'PD', ['persons with disabilities', 'person with a disability']],
    ['disability', 'PWD', ['without disabilities', 'people without disability']],
    ['product', 'MF4', ['fossil fuels', 'Fossil Fuels']],
    ['product', 'MF2', ['metal ores']],
  ])('of %s finds %s: %j', (name, category, spellings) => {
    for (const text of spellings) {
      expect([text, categoriesFor(name, text)]).toEqual([text, [category]]);
    }
  });

  it.each<[keyof Where, readonly string[]]>([
    ['sex', ['all', 'women and men', 'adult', 'persons']],
    ['age', ['15', '5', '0', '4', 'over 15', 'older than 15', '0-3', 'over', 'under', 'plus']],
    ['age', ['old', 'aged', 'years', 'all', 'all years', 'and over', '+', 'of']],
    ['age', ['kids', 'children', 'youth', 'adults', 'working age', 'infants']],
    ['location', ['area', 'areas', 'town', 'all areas', 'urban and rural']],
    ['wealth', ['rich', 'poor', 'middle class', 'non-poor', 'quintile', '20%', 'percent']],
    ['wealth', ['national average', 'poorest 60%', 'richest 40%']],
    ['education', ['education', 'ISCED11', 'higher education', 'lower and upper secondary']],
    ['disability', ['disability', 'disabled', 'persons', 'with', 'a']],
    ['activity', ['services', 'agriculture', 'G to T']],
    ['product', ['fossil', 'material flows', 'fuels']],
    ['occupation', ['professionals', 'lawyers']],
  ])('is never a word of %s without one fixed meaning: %j', (name, words) => {
    for (const text of words) expect([text, categoriesFor(name, text)]).toEqual([text, []]);
  });

  it('is found where its category is in use, and does not stand in for a neighbour', () => {
    const levels = allInUse({ EDUCATION_LEV: ['_T', 'ISCED11_1', 'ISCED11_2', 'ISCED11_3'] });
    expect(categoriesFor('education', 'secondary', levels)).toEqual([]);
    expect(categoriesFor('education', 'primary', levels)).toEqual(['ISCED11_1']);
    const ages = allInUse({ AGE: ['_T', 'Y0T14', 'Y_GE15'] });
    expect(categoriesFor('age', '0-4', ages)).toEqual([]);
    // Without a total in use, no name of it fits either.
    expect(categoriesFor('age', 'all ages', allInUse({ AGE: ['Y0T14'] }))).toEqual([]);
  });

  it('keeps every category that has it', () => {
    const inUse = allInUse({ EDUCATION_LEV: ['ISCED11_1', 'ISCED11_10', 'ISCED11_2'] });
    const { pins } = resolvePins({ education: 'primary' }, inUse, LABELS);
    expect([...(pins.get('EDUCATION_LEV') ?? [])]).toEqual(['ISCED11_1', 'ISCED11_10']);
    expect(categoriesFor('age', 'below 6')).toEqual(['Y0T5', 'Y0T6']);
  });

  it('gives way to a label that is written like it', () => {
    const labels: Labels = new Map([
      [
        'PRODUCT',
        new Map([
          ['A', 'Fossil fuels (material flows)'],
          ['B', 'Fossil fuels'],
        ]),
      ],
    ]);
    const { pins } = resolvePins({ product: 'fossil fuels' }, inUseOf('PRODUCT', 'A', 'B'), labels);
    expect(pins).toEqual(new Map([['PRODUCT', new Set(['B'])]]));
  });

  it('is read in every dimension at once', () => {
    const where = {
      age: 'aged 15 and older',
      disability: 'people without disabilities',
      education: 'primary',
      location: 'rural areas',
      place: 'medellin',
      sex: 'women',
      wealth: 'poorest 20%',
    };
    const inUse = allInUse({ CUST_BREAKDOWN: ['_T', 'Antioquia_Medell\u{ED}n'] });
    expect(resolvePins(where, inUse, SOURCE)).toEqual({
      pins: new Map([
        ['SEX', new Set(['F'])],
        ['AGE', new Set(['Y_GE15'])],
        ['URBANISATION', new Set(['R'])],
        ['INCOME_WEALTH_QUANTILE', new Set(['Q1'])],
        ['EDUCATION_LEV', new Set(['ISCED11_1'])],
        ['CUST_BREAKDOWN', new Set(['Antioquia_Medell\u{ED}n'])],
        ['DISABILITY_STATUS', new Set(['PWD'])],
      ]),
      unmatched: [],
    });
  });

  it('leaves every code and every label with its own category', () => {
    let read = 0;
    for (const dimension of DIMENSION_IDS) {
      const labels = [...(SOURCE.get(dimension) ?? [])];
      if (dimension === 'CUST_BREAKDOWN') continue;
      for (const [code, label] of labels) {
        for (const text of [code, label, label.toUpperCase()]) {
          const found = categoriesFor(DIMENSION_NAMES[dimension], text);
          expect([text, found.includes(code)]).toEqual([text, true]);
          read += 1;
        }
      }
    }
    expect(read).toBeGreaterThan(150);
  });
});

describe('a city in a label with its region', () => {
  const placesFor = (place: string, ...labels: readonly string[]): readonly string[] =>
    categoriesFor('place', place, allInUse({ CUST_BREAKDOWN: labels }));

  it.each([
    'Medell\u{ED}n',
    'medellin',
    'MEDELLIN',
    'Antioquia_Medell\u{ED}n',
    'antioquia medellin',
  ])('is found by %s', (place) => {
    const labels = ['Antioquia_Medell\u{ED}n', 'Antioquia_Caldas', 'Valle Del Cauca_Cali'];
    expect(placesFor(place, ...labels)).toEqual(['Antioquia_Medell\u{ED}n']);
  });

  it('is every city of the name', () => {
    const cities = ['Antioquia_Argelia', 'Cauca_Argelia', 'Valle Del Cauca_Argelia'];
    expect(placesFor('Argelia', 'Antioquia_Medell\u{ED}n', ...cities)).toEqual(cities);
  });

  it('gives way to a label that is the name alone', () => {
    const labels = ['Antioquia_Caldas', 'Boyaca_Caldas', 'Caldas_Manizales', 'Caldas'];
    expect(placesFor('Caldas', ...labels)).toEqual(['Caldas']);
  });

  it('is that of its own region where the name is a region too', () => {
    const labels = ['Puebla_Puebla', 'Puebla_Tehuac\u{E1}n', 'Tlaxcala_Puebla'];
    expect(placesFor('Puebla', ...labels)).toEqual(['Puebla_Puebla']);
  });

  it('is not found by a region, nor where a label has the two the other way round', () => {
    const labels = ['M\u{E9}xico_Toluca', 'M\u{E9}xico_Huixquilucan', 'Huixquilucan_Mexico'];
    expect(placesFor('mexico', ...labels)).toEqual([]);
    expect(placesFor('Antioquia', 'Antioquia_Medell\u{ED}n')).toEqual([]);
  });

  it.each([
    ['01', 'HL_01'],
    ['HL', 'HL_01'],
    ['3', 'St_3'],
    ['22.0', 'COASTAL_SEA_58.0_22.0'],
    ['Norte', 'Cuenca_Pac\u{ED}fico_Norte'],
    ['A Nova', 'Idanha_A_Nova'],
    ['env', 'Marine Strategy, https://www.bsbd.bg/bg/m_env'],
  ])('is no part %s of %s', (place, label) => {
    expect(placesFor(place, label)).toEqual([]);
  });
});

describe('the text of a caller', () => {
  it.each([
    'and over ',
    'or older ',
    ' plus',
    '+',
    '15 ',
    'less than ',
    'aged ',
    'women ',
    'per cent ',
    ' ',
    '_',
    '(',
  ])('is read in steps that grow no faster than it: %j', (piece) => {
    const work = (length: number): number => {
      const text = piece.repeat(Math.ceil(length / piece.length)).slice(0, length);
      const where = Object.fromEntries(
        DIMENSION_IDS.map((id) => [DIMENSION_NAMES[id], `x${text}`]),
      );
      return countWork(() => {
        expect(resolvePins(where, allInUse(), SOURCE).pins.size).toBe(0);
      });
    };
    expect(work(80_000)).toBeLessThan(17 * work(5_000));
  });
});
