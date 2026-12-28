/**
 * @fileoverview Tests for the headline rule on series of unlike shapes, from rows and from a coverage,
 * and for the change, the reach and the comparability of a line.
 * @module tests/services/sdg/headline.test
 */

import { describe, expect, it } from 'vitest';
import { unitOf } from '@/services/sdg/figures.js';
import {
  categoriesInUse,
  changeBetween,
  changeSince,
  comparabilityOf,
  decideCategories,
  groupLines,
  reachOf,
  selectRows,
} from '@/services/sdg/headline.js';
import { formatKey } from '@/services/sdg/sdmx-client.js';
import { parseCoverage, parseObservations } from '@/services/sdg/sdmx-parse.js';
import type { Where } from '@/services/sdg/shapes.js';
import {
  type CategoriesInUse,
  type Decision,
  DIMENSION_IDS,
  type DimensionId,
  type Observation,
  type Selection,
} from '@/services/sdg/types.js';
import { resolvePins } from '@/services/sdg/where.js';
import {
  boundValue,
  makeRow,
  numberValue,
  PLACEHOLDER,
  rangeValue,
  readFixture,
  readLabels,
  readRows,
} from '../../helpers/fixtures.js';

const LABELS = readLabels();

/** The published numbers, in the order of the rows. A row without one shows as its kind. */
const figuresOf = (rows: readonly Observation[]) =>
  rows.map(({ value }) => (value.kind === 'number' ? value.value : value.kind));

/** The settled dimensions that are not at their total. */
const categoriesUsed = ({ used }: Decision) =>
  Object.fromEntries([...used].filter(([, category]) => category !== '_T'));

/** `where` applied to rows, then the rule. Fails when a category is not in use. */
function selectWhere(rows: readonly Observation[], where: Where): Selection {
  const { pins, unmatched } = resolvePins(where, categoriesInUse(rows), LABELS);
  expect(unmatched).toEqual([]);
  return selectRows(rows, { pins });
}

const inUseOf = (dimension: DimensionId, ...categories: readonly string[]): CategoriesInUse =>
  new Map([[dimension, new Set(categories)]]);

describe('the headline of a series and place', () => {
  it.each<[string, string, string, Record<string, string>, readonly number[]]>([
    [
      'at the total of every dimension',
      'kenya.csv',
      'SI_POV_NAHC 404',
      {},
      [57.2, 40.3, 52.3, 46.8, 36.1, 42.9, 38.6, 39.8],
    ],
    [
      'with one age group and no total: under-5 mortality',
      'kenya.csv',
      'SH_DYN_MORT 404',
      { AGE: 'Y0T4' },
      [40.54448683, 39.62486532, 38.84781015],
    ],
    [
      'with one product: food prices in Afghanistan',
      'eleven-series.csv',
      'AG_FPA_COMM 4',
      { PRODUCT: 'CPC2_1_111' },
      [-0.03, -0.57],
    ],
    [
      'with one category where other places have a total: poverty in Argentina',
      'fifty-places.csv',
      'SI_POV_NAHC 32',
      { URBANISATION: 'U' },
      [30.3, 25.7, 32, 35.5, 42, 37.3, 39.2, 41.7, 38.1],
    ],
    [
      'in national currency: hourly earnings',
      'fifty-places.csv',
      'SL_EMP_EARN 4',
      { AGE: 'Y_GE15' },
      [53.37, 90.93],
    ],
    ['over several years at once: food insecurity', 'kenya.csv', 'AG_PRD_FIESMS 404', {}, [67.7]],
    ['by quarters: resistant infections', 'world.csv', 'SH_BLD_ECOLI 1', {}, [35.8]],
    ['newer than its components', 'mexico.csv', 'SH_IHR_CAPS 484', {}, [79]],
  ])('%s', async (_name, file, seriesAndArea, used, figures) => {
    const [series = '', area] = seriesAndArea.split(' ');
    const selection = selectRows(await readRows(file, series, area));
    expect(categoriesUsed(selection)).toEqual(used);
    expect(selection.noTotalFor).toEqual([]);
    expect(selection.used.size).toBe(11);
    expect(figuresOf(selection.rows)).toEqual(figures);
  });

  it.each<[string, string, string, readonly DimensionId[], number]>([
    ['unemployment by age', 'kenya.csv', 'SL_TLF_UEM 404', ['AGE'], 10],
    ['food prices, three cereals', 'eleven-series.csv', 'AG_FPA_COMM 68', ['PRODUCT'], 3],
    ['food prices, five cereals', 'eleven-series.csv', 'AG_FPA_COMM 516', ['PRODUCT'], 10],
    ['waste by economic activity', 'kenya.csv', 'EN_TWT_GENV 404', ['ACTIVITY'], 4],
    ['public transport in eight cities', 'kenya.csv', 'SP_TRN_PUBL 404', ['CUST_BREAKDOWN'], 8],
    [
      'remittances from three partners',
      'eleven-series.csv',
      'SI_RMT_COST_BC 48',
      ['CUST_BREAKDOWN'],
      6,
    ],
    [
      'school completion by level',
      'education-completion.csv',
      'SE_TOT_CPLR 226',
      ['EDUCATION_LEV'],
      3,
    ],
  ])(
    'is every category where there is no total: %s',
    async (_name, file, key, dimensions, count) => {
      const [series = '', area] = key.split(' ');
      const selection = selectRows(await readRows(file, series, area));
      expect(selection.noTotalFor).toEqual(dimensions);
      expect(categoriesUsed(selection)).toEqual({});
      expect(selection.used.size).toBe(10);
      expect(selection.rows).toHaveLength(count);
    },
  );

  it('is every age group of both sexes together, and not of either sex', async () => {
    const { rows } = selectRows(await readRows('kenya.csv', 'SL_TLF_UEM'));
    expect(new Set(rows.map(({ dims }) => dims.SEX))).toEqual(new Set(['_T']));
    expect(rows.filter(({ year }) => year === 2021).map(({ dims }) => dims.AGE)).toEqual([
      'Y_GE15',
      'Y_GE25',
      'Y15T24',
    ]);
  });

  it.each<[string, string, string, readonly DimensionId[]]>([
    ['judges, by sex and by age', 'kenya.csv', 'SG_DMK_JDC 404', ['OCCUPATION']],
    ['conflict deaths, by cause, sex and age', 'world.csv', 'VC_DTH_TOTPT 1', []],
  ])('is no row where none combines the totals: %s', async (_name, file, key, noTotalFor) => {
    const [series = '', area] = key.split(' ');
    const selection = selectRows(await readRows(file, series, area));
    expect(selection.rows).toEqual([]);
    expect(selection.noTotalFor).toEqual(noTotalFor);
    // The decision stands and tells this from a `where` that left nothing.
    expect(categoriesUsed(selection)).toEqual({});
    expect(selection.used.size).toBe(11 - noTotalFor.length);
  });

  it('is settled once over every place, and then leaves a place without that category out', async () => {
    const selection = selectRows(await readRows('fifty-places.csv', 'SI_POV_NAHC'));
    expect(categoriesUsed(selection)).toEqual({});
    expect(new Set(selection.rows.map(({ area }) => area))).toEqual(new Set(['4']));
  });

  it('keeps the rows in their given order', async () => {
    const rows = await readRows('kenya.csv', 'SI_POV_NAHC');
    expect(selectRows(rows.toReversed()).rows).toEqual(rows.toReversed());
  });

  it('of no rows is nothing', () => {
    expect(selectRows([])).toEqual({ noTotalFor: [], rows: [], used: new Map() });
  });
});

describe('a lone city', () => {
  it.each([
    ['Andorra la Vella', 'eleven-series.csv', 'SP_TRN_PUBL', '20', [88.1]],
    ['Eldoret', 'kenya.csv', 'EN_ACS_URB_OPENSP', '404', [10.8]],
    ['Namibia, a partner country,', 'eleven-series.csv', 'SI_RMT_COST_BC', '24', [16.69, 27.64]],
  ])('%s never stands for the country', async (_name, file, series, area, figures) => {
    const selection = selectRows(await readRows(file, series, area));
    expect(selection.noTotalFor).toEqual(['CUST_BREAKDOWN']);
    expect(selection.used.has('CUST_BREAKDOWN')).toBe(false);
    expect(figuresOf(selection.rows)).toEqual(figures);
  });

  it('is what the caller gets when naming it', async () => {
    const rows = await readRows('eleven-series.csv', 'SP_TRN_PUBL', '20');
    const selection = selectWhere(rows, { place: 'Andorra la Vella' });
    expect(selection.noTotalFor).toEqual([]);
    expect(categoriesUsed(selection)).toEqual({ CUST_BREAKDOWN: 'Andorra la Vella' });
    expect(figuresOf(selection.rows)).toEqual([88.1]);
  });

  it('gives way to a national figure', () => {
    const rows = [
      makeRow({ dims: { CUST_BREAKDOWN: 'C01' }, placeLabel: 'Nairobi', value: numberValue(59.3) }),
      makeRow({ value: numberValue(12) }),
    ];
    const selection = selectRows(rows);
    expect(selection.noTotalFor).toEqual([]);
    expect(figuresOf(selection.rows)).toEqual([12]);
  });
});

describe('a place is known by its label', () => {
  const inCity = (code: string, placeLabel: string, year: number) =>
    makeRow({ dims: { CUST_BREAKDOWN: code }, placeLabel, year });

  it('where countries use one code for different cities', async () => {
    const rows = await readRows('eleven-series.csv', 'SP_TRN_PUBL');
    const first = rows.filter(({ dims }) => dims.CUST_BREAKDOWN === 'C01');
    expect(categoriesInUse(first).get('CUST_BREAKDOWN')).toEqual(
      new Set(['Andorra la Vella', 'Luanda']),
    );
    const luanda = selectWhere(first, { place: 'Luanda' });
    expect(luanda.rows.map(({ area, year }) => [area, year])).toEqual([
      ['24', 2020],
      ['24', 2025],
    ]);
  });

  it('where one country uses a code for two cities', () => {
    const rows = [inCity('C01', 'Nairobi', 2018), inCity('C01', 'Mombasa', 2020)];
    expect(selectRows(rows).noTotalFor).toEqual(['CUST_BREAKDOWN']);
    expect(groupLines(rows).map(({ rows: [row] }) => row?.placeLabel)).toEqual([
      'Nairobi',
      'Mombasa',
    ]);
    expect(selectWhere(rows, { place: 'mombasa' }).rows.map(({ year }) => year)).toEqual([2020]);
  });

  it('where one city has two codes', () => {
    const rows = [inCity('C01', 'Nairobi', 2018), inCity('C07', 'Nairobi', 2020)];
    expect(groupLines(rows).map((line) => line.rows.map(({ year }) => year))).toEqual([
      [2018, 2020],
    ]);
    const selection = selectWhere(rows, { place: 'Nairobi' });
    expect(selection.noTotalFor).toEqual([]);
    expect(selection.rows).toHaveLength(2);
  });

  // Labels as the source writes them.
  it.each([
    ['Kābul (Kabul)', ['Kabul', 'kābul', 'Kābul (Kabul)', 'Ka\u{304}bul']],
    ['Al-Qāhirah (Cairo)', ['Cairo', 'al-Qahirah']],
    ['Balqash (Balchaš, Balkhash)', ['Balqash', 'Balchas', 'Balkhash']],
    ['Būston (Čkalovsk / Chkalovsk)', ['Buston', 'Ckalovsk', 'Chkalovsk']],
    ['Abbotsford (Matsqui),BC', ['Abbotsford', 'Matsqui']],
    ["Aṭ-Ṭa'if (Ta'if)", ['Ta\u{2019}if', 'Taif']],
    ['Bolivia (Plurinational State of)', ['Bolivia']],
  ])('or by either name of it: %s', (label, names) => {
    const rows = [inCity('C01', label, 2020), inCity('C02', 'Nairobi', 2020)];
    for (const place of names) {
      const { rows: found } = selectWhere(rows, { place });
      expect([place, found.map(({ placeLabel }) => placeLabel)]).toEqual([place, [label]]);
    }
  });

  it('or by a name that two cities have, which gives both', () => {
    const rows = [
      inCity('C01', 'Tripoli', 2020),
      inCity('C02', 'Ṭarābulus (Tripoli)', 2020),
      inCity('C03', 'Tripolitania', 2020),
    ];
    const { rows: found } = selectWhere(rows, { place: 'tripoli' });
    expect(found.map(({ placeLabel }) => placeLabel)).toEqual(['Tripoli', 'Ṭarābulus (Tripoli)']);
  });

  it.each(['BC', 'Kab', 'Kabul City', '()', '-'])('but not by a part of a name: %s', (place) => {
    const rows = [
      inCity('C01', 'Kābul (Kabul)', 2020),
      inCity('C02', 'Abbotsford (Matsqui),BC', 2020),
    ];
    expect(resolvePins({ place }, categoriesInUse(rows), LABELS).unmatched).toHaveLength(1);
  });

  it('and never by its code, which means another city elsewhere', async () => {
    const rows = await readRows('eleven-series.csv', 'SP_TRN_PUBL', '20');
    expect(resolvePins({ place: 'C01' }, categoriesInUse(rows), LABELS)).toEqual({
      pins: new Map(),
      unmatched: [
        { available: ['Andorra la Vella'], hasTotal: false, name: 'place', value: 'C01' },
      ],
    });
  });
});

describe('placeholders', () => {
  it('count when the rule decides', () => {
    const rows = [
      makeRow({ dims: { AGE: 'Y_GE15' }, year: 2020 }),
      makeRow({ status: 'O', value: PLACEHOLDER, year: 2021 }),
    ];
    // The total exists and is not published. The age group must not stand in for it.
    const selection = selectRows(rows);
    expect(categoriesUsed(selection)).toEqual({});
    expect(figuresOf(selection.rows)).toEqual(['placeholder']);
    expect(reachOf(selection.rows)).toBeUndefined();
  });

  it('can be all there is', async () => {
    const selection = selectRows(await readRows('eleven-series.csv', 'PD_AGR_LSFP', '40'));
    expect(figuresOf(selection.rows)).toEqual(['placeholder']);
  });

  it('add a category like any other row', () => {
    const rows = [
      makeRow({ dims: { PRODUCT: 'CPC2_1_111' } }),
      makeRow({ dims: { PRODUCT: 'CPC2_1_112' }, value: PLACEHOLDER }),
    ];
    expect(selectRows(rows).noTotalFor).toEqual(['PRODUCT']);
  });
});

describe('the decision', () => {
  it('and the rows are the same from a coverage and from the whole series', async () => {
    const coverage = parseCoverage(readFixture('education-completion-coverage.xml'));
    const decision = decideCategories(
      new Map([...coverage.codes].map(([dimension, codes]) => [dimension, new Set(codes)])),
    );
    const fromRows = selectRows(await readRows('education-completion.csv', 'SE_TOT_CPLR', '226'));
    expect(decision.noTotalFor).toEqual(['EDUCATION_LEV']);
    expect(decision.used).toEqual(fromRows.used);
    expect(decision.noTotalFor).toEqual(fromRows.noTotalFor);

    // The key that `education-completion-decided.csv` was fetched with.
    const dims = new Map([...decision.used].map(([dimension, code]) => [dimension, [code]]));
    expect(formatKey({ dims, series: ['SE_TOT_CPLR'] })).toBe(
      '..SE_TOT_CPLR.._T._T._T._T.._T._T._T._T._T._T',
    );
    const decided = await parseObservations(readFixture('education-completion-decided.csv'));
    expect(figuresOf(decided)).toEqual([42.23, 17.58, 5.43]);
    expect(fromRows.rows).toEqual(decided);
  });

  it('names the only category of a coverage, unless it is a place', () => {
    const inUse = new Map<DimensionId, ReadonlySet<string>>([
      ['SEX', new Set(['F'])],
      ['CUST_BREAKDOWN', new Set(['C01'])],
      ['PRODUCT', new Set(['_T', 'MF1'])],
    ]);
    expect(decideCategories(inUse)).toEqual({
      noTotalFor: ['CUST_BREAKDOWN'],
      used: new Map([
        ['SEX', 'F'],
        ['PRODUCT', '_T'],
      ]),
    });
  });

  it('takes the total wherever it stands among the categories', () => {
    expect(decideCategories(inUseOf('AGE', 'Y0T4', 'Y15T24', '_T')).used).toEqual(
      new Map([['AGE', '_T']]),
    );
  });

  it('says nothing of a dimension that has no category in use', () => {
    expect(decideCategories(inUseOf('AGE'))).toEqual({ noTotalFor: [], used: new Map() });
  });

  it('leaves a dimension open, its total included', async () => {
    const selection = selectRows(await readRows('kenya.csv', 'SH_DYN_MORT'), {
      open: new Set(['SEX']),
    });
    expect(selection.used.has('SEX')).toBe(false);
    expect(selection.noTotalFor).toEqual([]);
    expect(categoriesUsed(selection)).toEqual({ AGE: 'Y0T4' });
    const newest = selection.rows.filter(({ year }) => year === 2024);
    expect(newest.map(({ dims, value }) => [dims.SEX, value])).toEqual([
      ['_T', numberValue(38.84781015)],
      ['F', numberValue(34.6771692)],
      ['M', numberValue(42.7484691)],
    ]);
  });

  it('settles the other dimensions at their total while one is open', async () => {
    const { rows } = selectRows(await readRows('education-completion.csv', 'SE_TOT_CPLR'), {
      open: new Set(['INCOME_WEALTH_QUANTILE']),
    });
    // Six quantiles, the total among them, for three levels. No split by sex or location.
    expect(rows).toHaveLength(18);
    expect(new Set(rows.map(({ dims }) => `${dims.SEX} ${dims.URBANISATION}`))).toEqual(
      new Set(['_T _T']),
    );
  });
});

describe('where', () => {
  it('is applied before the rule, which then sees only the rows that are left', async () => {
    const deaths = await readRows('world.csv', 'VC_DTH_TOTPT');
    expect(selectRows(deaths).rows).toEqual([]);
    const women = selectWhere(deaths, { sex: 'Female' });
    expect(categoriesUsed(women)).toEqual({ SEX: 'F' });
    expect(figuresOf(women.rows)).toEqual([7.9]);
    const unknown = selectWhere(deaths, { age: 'Unknown', sex: 'Unknown' });
    expect(figuresOf(unknown.rows)).toEqual([9.7]);
  });

  it('changes what the rule settles in the other dimensions', async () => {
    const judges = await readRows('kenya.csv', 'SG_DMK_JDC');
    const women = selectWhere(judges, { sex: 'female' });
    expect(women.noTotalFor).toEqual(['OCCUPATION']);
    expect(figuresOf(women.rows)).toEqual([0.941, 1.08067, 1.03109, 1.11111]);
    const young = selectWhere(judges, { age: 'under 45 years old', occupation: 'Judges' });
    expect(young.noTotalFor).toEqual([]);
    expect(categoriesUsed(young)).toEqual({ AGE: 'Y0T44', OCCUPATION: 'ISCO08_2612' });
    expect(figuresOf(young.rows)).toEqual([0.66067]);
  });

  it('picks one category of a dimension that has a total', async () => {
    const selection = selectWhere(await readRows('kenya.csv', 'SH_DYN_MORT'), { sex: 'Male' });
    expect(categoriesUsed(selection)).toEqual({ AGE: 'Y0T4', SEX: 'M' });
    expect(figuresOf(selection.rows)).toEqual([44.61256597, 43.61006042, 42.7484691]);
  });

  it('that leaves nothing decides nothing', async () => {
    // Under 15 is there for both sexes together only.
    const rows = await readRows('fifty-places.csv', 'SH_HIV_INCD', '32');
    expect(selectWhere(rows, { age: 'under 15', sex: 'female' })).toEqual({
      noTotalFor: [],
      rows: [],
      used: new Map(),
    });
  });

  it('keeps every code of a label that has two', () => {
    const [isced, other] = ['ISCED11_1', 'ISCED11_10'].map((code) =>
      makeRow({ dims: { EDUCATION_LEV: code } }),
    );
    if (!isced || !other) throw new Error('Two rows were made.');
    const rows = [isced, other, makeRow({ dims: { EDUCATION_LEV: 'ISCED11_2' } }), makeRow()];
    const both = selectWhere(rows, { education: 'primary education' });
    expect(both.noTotalFor).toEqual(['EDUCATION_LEV']);
    expect(both.rows).toEqual([isced, other]);
    const lone = selectWhere(rows.slice(1), { education: 'primary education' });
    expect(lone.noTotalFor).toEqual([]);
    expect(categoriesUsed(lone)).toEqual({ EDUCATION_LEV: 'ISCED11_10' });
  });

  it.each<[string, Where | undefined]>([
    ['is absent', undefined],
    ['is empty', {}],
    ['has only blanks', { age: '', place: '   ', sex: '' }],
  ])('fixes nothing when it %s', async (_name, where) => {
    const rows = await readRows('kenya.csv', 'SH_DYN_MORT');
    expect(resolvePins(where, categoriesInUse(rows), LABELS)).toEqual({
      pins: new Map(),
      unmatched: [],
    });
  });
});

describe('lines', () => {
  it('hold the rows that share every category, in order of first appearance', async () => {
    const { rows } = selectRows(await readRows('kenya.csv', 'SL_TLF_UEM'));
    const lines = groupLines(rows);
    expect(lines.map((line) => [line.categories.get('AGE'), figuresOf(line.rows)])).toEqual([
      ['Y_GE15', [9.6, 2.76, 5.01, 5.58]],
      ['Y_GE25', [1.56, 3.35, 4.21]],
      ['Y15T24', [7.36, 12.85, 12.33]],
    ]);
    expect([...(lines[0]?.categories.keys() ?? [])]).toEqual([...DIMENSION_IDS]);
  });

  it('run by year whatever the order of the rows, placeholders included', () => {
    const rows = [
      makeRow({ year: 2021 }),
      makeRow({ value: PLACEHOLDER, year: 2019 }),
      makeRow({ year: 2020 }),
    ];
    expect(groupLines(rows).map((line) => line.rows.map(({ year }) => year))).toEqual([
      [2019, 2020, 2021],
    ]);
  });
});

describe('the reach', () => {
  it('of the other breakdowns can start years before the headline', async () => {
    const rows = await readRows('mexico.csv', 'SH_IHR_CAPS');
    expect(reachOf(selectRows(rows).rows)).toEqual({ first_year: 2024, last_year: 2024 });
    expect(reachOf(rows)).toEqual({ first_year: 2010, last_year: 2024 });
  });

  it('runs between published values, bounds included and placeholders not', async () => {
    expect(reachOf(await readRows('eleven-series.csv', 'SN_ITK_DEFC', '21'))).toEqual({
      first_year: 2000,
      last_year: 2020,
    });
    const rows = [2018, 2019, 2021, 2022].map((year) =>
      makeRow({ value: year === 2018 || year === 2022 ? PLACEHOLDER : numberValue(1), year }),
    );
    expect(reachOf(rows.toReversed())).toEqual({ first_year: 2019, last_year: 2021 });
    // Every figure of Afghanistan is a range.
    expect(reachOf(await readRows('figures/figures.csv', 'DI_ILL_IN', '4'))).toEqual({
      first_year: 2018,
      last_year: 2023,
    });
  });

  it('is absent without a published value', async () => {
    expect(reachOf(await readRows('eleven-series.csv', 'PD_AGR_LSFP'))).toBeUndefined();
    expect(reachOf([])).toBeUndefined();
  });
});

describe('the change', () => {
  const between = (first: Partial<Observation>, last: Partial<Observation>) =>
    changeBetween(
      makeRow({ year: 2010, ...first }),
      makeRow({ year: 2020, ...last }),
      LABELS,
      null,
    );

  it('of a percentage is in percentage points', async () => {
    const rows = await readRows('kenya.csv', 'SI_POV_NAHC');
    const [first = makeRow(), last = makeRow()] = [rows[0], rows.at(-1)];
    // From 57.2 to 39.8.
    expect(changeBetween(first, last, LABELS, null)).toEqual({
      absolute: -17.4,
      first_year: 1992,
      last_year: 2022,
      percent: -30.42,
      unit: 'percentage points',
    });
  });

  it.each([
    // From 224.097907 to 125.459542.
    ['DC_FTA_TOTAL', -98.638365, -44.02, 'million constant USD'],
    // From 190,864 to 218,443: one country's own currency compares with itself.
    ['GR_G14_XDC', 27_579, 14.45, 'million local currency'],
    // From 421.1587 to 420.85372.
    ['SH_STA_MORT', -0.30498, -0.0724, 'Per 100,000 live births'],
  ])('of %s has the unit of its values', async (series, absolute, percent, unit) => {
    const [first = makeRow(), last = makeRow()] = await readRows('kenya.csv', series);
    expect(changeBetween(first, last, LABELS, null)).toMatchObject({ absolute, percent, unit });
    expect(unitOf(last, LABELS)).toBe(unit);
  });

  it('has the sign of the difference when the first value is negative', async () => {
    const [first = makeRow(), last = makeRow()] = await readRows(
      'eleven-series.csv',
      'AG_FPA_COMM',
      '4',
    );
    // From -0.03 to -0.57.
    expect(changeBetween(first, last, LABELS, null)).toMatchObject({
      absolute: -0.54,
      percent: -1800,
    });
    expect(between({ value: numberValue(-2) }, { value: numberValue(1) })).toMatchObject({
      absolute: 3,
      percent: 150,
    });
  });

  it.each([5, 0, -3])('from zero to %i has no percent', (value) => {
    expect(between({ value: numberValue(0) }, { value: numberValue(value) })).toMatchObject({
      absolute: value,
      percent: null,
    });
  });

  it.each([
    [21.1, 23.4, 2.3],
    [0.1, 0.3, 0.2],
    [0.00004, 0.00003, -0.00001],
    [1.005, 1, -0.005],
    [712_860_625, 9_891_700.2, -702_968_924.8],
    // Written with an exponent once they are this small, or this large.
    [3e-7, 1e-7, -2e-7],
    [1.5e21, 2e21, 5e20],
    [5, 5, 0],
  ])('from %d to %d is exactly %d', (first, last, absolute) => {
    const change = between({ value: numberValue(first) }, { value: numberValue(last) });
    expect(change?.absolute).toBe(absolute);
  });

  it.each<[string, Partial<Observation>, Partial<Observation>]>([
    ['the first value is a bound', { value: boundValue('<', 2.5) }, {}],
    ['the last value is a bound', {}, { value: boundValue('<', 2.5) }],
    ['the first value is a range', { lower: 1, upper: 3, value: rangeValue('1 to 3') }, {}],
    ['the last value is a range', {}, { lower: 1, upper: 3, value: rangeValue('1 to 3') }],
    ['a value is a placeholder', {}, { value: PLACEHOLDER }],
    ['both are of one year', { year: 2020 }, {}],
    ['the units differ', { unitCode: 'USD' }, { unitCode: 'CON_USD' }],
    ['the multipliers differ', { unitMult: 3 }, { unitMult: 6 }],
    ['the base periods differ', { basePeriod: '2015' }, { basePeriod: '2021' }],
    ['only one has a base period', {}, { basePeriod: '2021' }],
  ])('is withheld when %s', (_name, first, last) => {
    expect(between({}, {})).toBeDefined();
    expect(between(first, last)).toBeUndefined();
  });

  const YES_NO = 'Countries that are parties to the Nagoya Protocol (1 = YES; 0 = NO)';
  const LEVELS =
    'Progress by countries in the degree of implementation of international instruments aiming to combat illegal, unreported and unregulated fishing (level of implementation: 1 lowest to 5 highest)';
  const GUARANTEES =
    'Degree to which the legal framework (including customary law) guarantees women\u{2019}s equal rights to land ownership and/or control (1=No evidence to 6=Highest levels of guarantees)';
  const underTitle = (title: string | null, first: number, last: number) =>
    changeBetween(
      makeRow({ value: numberValue(first), year: 2010 }),
      makeRow({ value: numberValue(last), year: 2020 }),
      LABELS,
      title,
    );

  it.each([
    [YES_NO, 0, 1],
    [YES_NO, 1, 1],
    [LEVELS, 3, 5],
    // The title names the ends only.
    [GUARANTEES, 2, 4],
    [
      'Countries with procedures in law or policy for participation by service users/communities in planning program in rural drinking-water supply, by level of definition in procedures (10 = Clearly defined; 5 = Not clearly defined ; 0 = NA)',
      10,
      5,
    ],
    [
      "Countries with systems to track and make public allocations for gender equality and women's empowerment (0 = does not meet the requirement; 1 = approached the requirement; 2  =  Fully meets requirement)",
      0,
      2,
    ],
  ])('is withheld between codes: %s, %d to %d', (title, first, last) => {
    expect(underTitle(null, first, last)).toBeDefined();
    expect(underTitle(title, first, last)).toBeUndefined();
  });

  it.each([
    // The parties of the world in 2015 and in 2025.
    [YES_NO, 69, 141],
    [YES_NO, 0, 7],
    [YES_NO, 0.4, 0.9],
    [LEVELS, 3.2, 3.9],
    // Numbers that explain nothing.
    ['Countries with birth registration data that are at least 90 percent complete', 80, 90],
    ['Proportion of youth in parliament (age 45 or below)', 12, 30],
  ])('is given between counts and averages: %s, %d to %d', (title, first, last) => {
    expect(underTitle(title, first, last)).toEqual(underTitle(null, first, last));
    expect(underTitle(title, first, last)).toBeDefined();
  });

  /** With the comment on the later figure. */
  const besideNote = (comment: string, first = 1, last = 3) =>
    between({ value: numberValue(first) }, { comment, value: numberValue(last) });

  it('is withheld between the stages that the comments of 8.b.1 explain', async () => {
    const [first = makeRow(), last = makeRow()] = await readRows(
      'figures/figures.csv',
      'SL_CPA_YEMP',
      '404',
    );
    expect([first.value, last.value]).toEqual([numberValue(1), numberValue(3)]);
    expect(changeBetween(first, last, LABELS, null)).toBeUndefined();
    const without = { ...last, comment: 'Reported by the ministry' };
    expect(changeBetween(first, without, LABELS, null)).toMatchObject({ absolute: 2 });
    // The notes of the later figure count, which are the ones an answer shows.
    expect(changeBetween(without, { ...first, year: 2026 }, LABELS, null)).toBeUndefined();
    expect(changeBetween(first, { ...without, year: 2026 }, LABELS, null)).toMatchObject({
      absolute: 2,
    });
  });

  it.each([
    'Legend: 0 - None; 1 - Drafted; 2 - Adopted; 3 - In operation',
    'LEGEND : 0 - None; 3 - In operation',
    ' legend:0-None;3-In operation',
    'Legend: 0 \u{2013} None; 3 \u{2014} In operation',
    'Legend: 0 \u{2212} None; 3 \u{2010} In operation',
    'Legend: 0 - None, not even a draft, 1 - Drafted, 3 - In operation',
    'Legend: 0 - None | 3 - In operation',
    'Legend:\n0 - None\n1 - Drafted\n3 - In operation',
    'Legend:\r\n0 - None;\r\n3 - In operation',
    // A number inside the text of an entry is no code.
    'Legend: 0 - None since 1990; 1 - Drafted; 3 - In operation, after 2 - 3 years; 4 - Reviewed',
  ])('is withheld under the legend %j', (comment) => {
    expect(besideNote(comment)).toBeUndefined();
    expect(besideNote(comment, 1.5, 2.5)).toMatchObject({ absolute: 1 });
    expect(besideNote(comment, 1, 5)).toMatchObject({ absolute: 4 });
  });

  it('is withheld under a legend on the whole line', () => {
    const seriesComment = 'Legend: 0 - None; 3 - In operation';
    const last = { comment: 'Provisional', seriesComment, value: numberValue(3) };
    expect(between({}, last)).toBeUndefined();
  });

  it.each([
    // One entry explains no scale.
    'Legend: 1 - The country has a strategy',
    // Classes of an amount: from 0 to 10, from 11 to 20.
    'Legend: 0 - 10 low; 11 - 20 high',
    'Legend: E - Estimated; M - Modelled',
    'Legend: 1; 2; 3',
    // It may explain something else than the value.
    'Reported by the ministry. Legend: 0 - None; 3 - In operation',
    'Scale: 0 - None; 3 - In operation',
    'Legend: scores of 0 - None; 1 - Drafted; 3 - In operation',
    // Comments that the source has on percentages, on food prices and on gender equality in budgets.
    'Aged 16-74. EU classification DEG_URBA = 1 (Cities - densely populated area); RURAL can not be filled by us: DEG_URBA has 2 more codes (2=internediate density areas and 3=thinly populated areas) ; Only Sending/Receiving E-Mails',
    'Abnormally high defined as IFPA>=1. Moderately high defined as 0.5=<IFPA< 1. Twelve month average of monthly price anomalies',
    '(1 = YES; 0 = NO; 3 = OTHER)',
  ])('is given beside a comment that explains no codes: %j', (comment) => {
    expect(besideNote(comment)).toMatchObject({ absolute: 2, percent: 200 });
  });

  it('is given between a code of the title and one of the legend', () => {
    // Neither scale has both numbers.
    const rows = [
      makeRow({ value: numberValue(1), year: 2010 }),
      makeRow({ comment: 'Legend: 4 - Low; 6 - High', value: numberValue(5), year: 2020 }),
    ] as const;
    expect(changeBetween(...rows, LABELS, YES_NO)).toMatchObject({ absolute: 4 });
  });
});

/** Rows of one line, a year apart from 2015 on. */
const compare = (...rows: readonly Partial<Observation>[]) =>
  comparabilityOf(
    rows.map((row, index) => makeRow({ year: 2015 + index, ...row })),
    LABELS,
  );
const kindsOf = (...rows: readonly Partial<Observation>[]) =>
  compare(...rows).map(({ kind }) => kind);

describe('comparability', () => {
  it('of two rows alike has nothing to say', () => {
    expect(compare({}, {}, {})).toEqual([]);
  });

  it.each<[string, readonly Partial<Observation>[]]>([
    ['no row', []],
    ['one value', [{ status: 'B' }]],
    [
      'one value among placeholders',
      [{ value: PLACEHOLDER }, {}, { source: 'X', value: PLACEHOLDER }],
    ],
    ['no value', [{ value: PLACEHOLDER }, { source: 'X', value: PLACEHOLDER }]],
  ])('of %s is empty', (_name, rows) => {
    expect(compare(...rows)).toEqual([]);
  });

  it.each<[string, Partial<Observation>, Partial<Observation>, readonly string[]]>([
    ['source', { source: 'Census' }, { source: 'Survey' }, ['Census', 'Survey']],
    ['nature', { nature: 'C' }, { nature: 'E' }, ['country data', 'estimated']],
    ['status', { status: 'A' }, { status: 'E' }, ['Estimated value']],
    ['note', { comment: 'Partial data' }, { comment: 'All data' }, ['Partial data', 'All data']],
    ['source', {}, { source: 'Survey' }, ['Survey']],
    ['note', { seriesComment: 'Rural areas only' }, {}, ['Rural areas only']],
  ])('names a %s that differs, with both sides', (kind, first, last, texts) => {
    const [entry, ...others] = compare(first, {}, last);
    expect(others).toEqual([]);
    expect(entry?.kind).toBe(kind);
    for (const text of ['2015', '2017', ...texts]) expect(entry?.detail).toContain(text);
  });

  it('compares the first value with the last and not with those between', () => {
    expect(kindsOf({ source: 'A' }, { source: 'B' }, { source: 'A' })).toEqual([]);
    expect(
      kindsOf({ source: 'B', value: PLACEHOLDER }, {}, {}, { nature: 'E', value: PLACEHOLDER }),
    ).toEqual([]);
  });

  // Comments of food insecurity, hunger, disaster strategies, unemployment and sea water in Kenya and the world.
  it.each<[string, Partial<Observation>, Partial<Observation>]>([
    [
      'the period that each figure averages',
      {
        comment:
          '3-year average of the period 2014-2016. For years when official national data are not available the values are projected using FAO data or estimates.',
        periodCovered: '2014-2016',
      },
      {
        comment:
          '3-year average of the period 2023-2025. For years when official national data are not available the values are projected using FAO data or estimates.',
        periodCovered: '2023-2025',
      },
    ],
    [
      'the period, written with spaces',
      {
        comment:
          'The value represents the number of countries that reported (over 2015 - 2023 period) having a National DRR Strategy',
        periodCovered: '2015-2023',
      },
      {
        comment:
          'The value represents the number of countries that reported (over 2015 - 2025 period) having a National DRR Strategy',
        periodCovered: '2015-2025',
      },
    ],
    [
      'a break on the first row, which lies before both figures',
      {
        comment:
          'Repository: ILO-STATISTICS - Micro data processing | Break in series: Methodology revised',
      },
      { comment: 'Repository: ILO-STATISTICS - Micro data processing' },
    ],
    [
      'white space',
      { comment: 'Mooring Name:  Kuruwitu | LATITUDE: -3.81| LONGITUDE: 39.84' },
      { comment: 'Mooring Name:  Kuruwitu | LATITUDE: -3.81 | LONGITUDE: 39.84' },
    ],
  ])('does not count notes that differ only by %s', (_name, first, last) => {
    expect(compare(first, last)).toEqual([]);
  });

  it('counts what else such a note says, and quotes both notes whole', () => {
    const first = '3-year average of the period 2000-2002.';
    const last = '3-year average of the period 2023-2025. Estimates are based on projected values.';
    expect(
      compare(
        { comment: first, periodCovered: '2000-2002' },
        { comment: last, periodCovered: '2023-2025' },
      ),
    ).toEqual([{ detail: `2015: ${first}\n2016: ${last}`, kind: 'note' }]);
    // The period of the other row is no period of this one.
    expect(
      kindsOf({ comment: 'Survey of 2014', periodCovered: '2015' }, { comment: 'Survey of 2015' }),
    ).toEqual(['note']);
    expect(
      kindsOf(
        { comment: 'Partial data;Break in series with previous year for which data are available' },
        { comment: 'Excluding Private non-profit' },
      ),
    ).toEqual(['note']);
  });

  it('does not count a status that changes nothing, or the way a bound is written', () => {
    expect(kindsOf({ status: 'A' }, { status: 'X' })).toEqual([]);
    expect(
      kindsOf(
        { comment: 'Obs_Value = <2.5;', value: boundValue('<', 2.5) },
        { value: numberValue(3) },
      ),
    ).toEqual([]);
  });

  it('of unemployment in Kenya names the census, the survey and the note', async () => {
    const rows = (await readRows('kenya.csv', 'SL_TLF_UEM')).filter(
      ({ dims }) => dims.SEX === '_T' && dims.AGE === 'Y_GE15',
    );
    const [source, note, ...others] = comparabilityOf(rows, LABELS);
    expect(others).toEqual([]);
    expect(source?.kind).toBe('source');
    expect(source?.detail).toMatch(
      /2009: PC - Population Census[\s\S]*2021: HS - Continuous household survey/,
    );
    expect(note?.kind).toBe('note');
    expect(note?.detail).toMatch(/2021: Repository: ILO-STATISTICS - Micro data processing/);
  });
});

describe('a break in the series', () => {
  const breaksOf = (rows: readonly Observation[]) =>
    comparabilityOf(rows, LABELS).filter(({ kind }) => kind === 'series_break');
  const breaksIn = (...rows: readonly Partial<Observation>[]) =>
    compare(...rows).flatMap(({ detail, kind }) => (kind === 'series_break' ? [detail] : []));
  const STATED: Partial<Observation> = { comment: 'Break in series: Methodology revised' };

  it.each([
    ['eleven-series.csv', 'SL_EMP_FTLINJUR', '480', 2002, 'Other or unspecified type of break'],
    ['fifty-places.csv', 'SL_EMP_EARN', '4', 2020, 'Methodology revised'],
  ])(
    'is read from the comment under a normal status: %s, %s',
    async (file, series, area, year, text) => {
      const rows = await readRows(file, series, area);
      expect(rows.map(({ status }) => status)).toEqual(['A', 'A']);
      const [stated, ...others] = breaksOf(rows);
      expect(others).toEqual([]);
      // Only the statement about the break, out of several between pipes.
      expect(stated?.detail).toBe(`${year}: Break in series: ${text}`);
    },
  );

  it('is found on every row it stands on, the last included', async () => {
    const breaks = breaksOf(await readRows('kenya.csv', 'GB_POP_SCIERD'));
    expect(breaks.map(({ detail }) => /^[\d, ]+(?=:)/.exec(detail)?.[0])).toEqual([
      '2010',
      '2022',
      '2024',
    ]);
    for (const { detail } of breaks) {
      expect(detail).toContain('Break in series with previous year for which data are available');
    }
  });

  it('is read from the status, and one on the first row lies before both figures', async () => {
    const rows = await readRows('kenya.csv', 'EN_LKRV_PWAC');
    expect(rows.map(({ status, year }) => [year, status])).toEqual([
      [2005, 'B'],
      [2006, 'B'],
    ]);
    const [entry, ...others] = comparabilityOf(rows, LABELS);
    expect(others).toEqual([]);
    expect(entry?.kind).toBe('series_break');
    expect(entry?.detail).toMatch(/^2006: Time series break/);
    expect(entry?.detail).not.toContain('2005:');
  });

  it.each<[string, Partial<Observation>]>([
    ['the status', { status: 'B' }],
    ['the comment', STATED],
  ])('counts between the two figures only: %s', (_name, broken) => {
    const [before, first, between, last, after] = [2015, 2016, 2017, 2018, 2019];
    const rowsWithBreakIn = (year: number) =>
      [before, first, between, last, after].map((each) =>
        makeRow({
          year: each,
          ...(each === before || each === after ? { value: PLACEHOLDER } : {}),
          ...(each === year ? broken : {}),
        }),
      );
    const found = [before, first, between, last, after].filter(
      (year) => breaksOf(rowsWithBreakIn(year)).length > 0,
    );
    expect(found).toEqual([between, last]);
  });

  it('counts on a year without a figure between the two', () => {
    expect(breaksIn({}, { status: 'B', value: PLACEHOLDER }, {})).toHaveLength(1);
  });

  it('is listed once with all its years when each row repeats it', () => {
    expect(breaksIn({}, STATED, {}, STATED, STATED)).toEqual([
      '2016, 2018, 2019: Break in series: Methodology revised',
    ]);
  });

  it('is not named a second time as a status that differs', () => {
    expect(kindsOf({}, { status: 'B' })).toEqual(['series_break']);
    expect(kindsOf({ status: 'B' }, {})).toEqual([]);
  });

  it('is found whatever its case, and not in a comment on something else', () => {
    expect(breaksIn({}, { comment: 'BREAK IN SERIES' })).toHaveLength(1);
    expect(breaksIn({}, { comment: 'Outbreak in several regions' })).toEqual([]);
  });

  it('is stated once when both the status and the comment have it', () => {
    expect(breaksIn({}, { ...STATED, status: 'B' })).toEqual([
      '2016: Break in series: Methodology revised',
    ]);
  });
});

describe('the change since a year', () => {
  /** One line: a survey at first, a placeholder that states a break, a range, then estimates. */
  const rows = [
    makeRow({ source: 'Survey', value: numberValue(4), year: 2012 }),
    makeRow({ value: PLACEHOLDER, year: 2014 }),
    makeRow({ source: 'Survey', value: numberValue(5), year: 2015 }),
    makeRow({ status: 'B', value: PLACEHOLDER, year: 2016 }),
    makeRow({ source: 'Survey', value: rangeValue('5 to 7'), year: 2017 }),
    makeRow({ source: 'Census', value: numberValue(8), year: 2020 }),
  ] as const;
  const last = rows[5];
  const since = (year: number, end: Observation = last) =>
    changeSince(year, end, rows, LABELS, null);

  it('starts at the first figure from that year on, never at a placeholder', () => {
    expect(since(2000)).toMatchObject({ baseline: rows[0], change: { absolute: 4 } });
    expect(since(2013)).toMatchObject({ baseline: rows[2], change: { absolute: 3 } });
    expect(since(2015)?.baseline).toBe(rows[2]);
  });

  it('has no amount from a range, which no later number replaces', () => {
    const reading = since(2016);
    expect(reading?.baseline).toBe(rows[4]);
    expect(reading).not.toHaveProperty('change');
    expect(reading?.comparability.map(({ kind }) => kind)).toEqual(['source']);
  });

  it('tells what differs up to its end and no further, placeholders between included', () => {
    expect(since(2015)?.comparability.map(({ kind }) => kind)).toEqual(['source', 'series_break']);
    expect(since(2012, rows[2])).toMatchObject({ change: { absolute: 1 }, comparability: [] });
  });

  it('is nothing without a figure before the end', () => {
    expect(since(2018)).toBeUndefined();
    expect(since(2020)).toBeUndefined();
    expect(since(2012, rows[0])).toBeUndefined();
  });
});
