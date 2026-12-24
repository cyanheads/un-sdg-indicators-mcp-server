/**
 * @fileoverview Tests for how one observation reads: value, unit, labels and notes, on rows and
 * labels as the source publishes them.
 * @module tests/services/sdg/figures.test
 */

import { describe, expect, it } from 'vitest';
import {
  breakdownOf,
  categoryLabel,
  hasSize,
  hasValue,
  labelText,
  natureOf,
  notesOf,
  statusOf,
  toFigure,
  unitOf,
} from '@/services/sdg/figures.js';
import { DIMENSION_IDS, type DimensionId } from '@/services/sdg/types.js';
import {
  boundValue,
  makeRow,
  numberValue,
  PLACEHOLDER,
  rangeValue,
  readLabels,
  readRow,
  readRows,
} from '../../helpers/fixtures.js';

const LABELS = readLabels();

it('a label is the one of its column, or the code itself', () => {
  expect(labelText(LABELS, 'REF_AREA', '404')).toBe('Kenya');
  expect(labelText(LABELS, 'SEX', 'F')).toBe('Female');
  expect(labelText(LABELS, 'SEX', '404')).toBe('404');
  expect(labelText(LABELS, 'REF_AREA', '__proto__')).toBe('__proto__');
});

describe('a figure', () => {
  it('in thousands has the value as published and the one in the base unit', async () => {
    const row = await readRow('mexico.csv', 'AG_LND_FRSTCERT');
    expect(toFigure(row, LABELS)).toStrictEqual({
      year: 2000,
      value: 99.19,
      value_scaled: 99_190,
      nature: 'country data',
    });
  });

  it('has its interval, and the period when that is not the year', async () => {
    const row = await readRow(
      'kenya.csv',
      'AG_PRD_FIESMS',
      ({ dims }) => dims.SEX === '_T' && dims.AGE === '_T',
    );
    expect(toFigure(row, LABELS)).toStrictEqual({
      year: 2019,
      period_covered: '2018-2020',
      value: 67.7,
      lower: 66.1,
      upper: 69.2,
      nature: 'estimated',
      status: 'Estimated value',
    });
  });

  it('published as a bound has no value, only the bound', async () => {
    const [row = makeRow()] = await readRows('eleven-series.csv', 'SN_ITK_DEFC', '12');
    expect(toFigure(row, LABELS)).toStrictEqual({
      year: 2019,
      period_covered: '2018-2020',
      value: null,
      value_text: '<2.5',
      nature: 'estimated',
      status: 'Estimated value',
    });
  });

  it('published as a bound in thousands is not scaled', () => {
    const figure = toFigure(makeRow({ unitMult: 3, value: boundValue('>=', 95) }), LABELS);
    expect(figure).toMatchObject({ value: null, value_text: '>=95' });
    expect(figure).not.toHaveProperty('value_scaled');
  });

  it('of zero is a figure', async () => {
    const row = await readRow('kenya.csv', 'AG_LND_FRSTCERT');
    expect(toFigure(row, LABELS)).toMatchObject({ value: 0, value_scaled: 0 });
  });

  it('keeps an end of the interval that is zero', () => {
    expect(toFigure(makeRow({ lower: 0, upper: 0 }), LABELS)).toMatchObject({ lower: 0, upper: 0 });
  });

  it('is never made from a placeholder', async () => {
    const row = await readRow('kenya.csv', 'AG_LND_H2OAVAIL');
    expect(() => toFigure(row, LABELS)).toThrow('AG_LND_H2OAVAIL');
  });

  it('published as a range has no value, only the range and its two ends', async () => {
    const [row = makeRow()] = await readRows('figures/figures.csv', 'DI_ILL_IN', '4');
    // In millions, which nothing is scaled from.
    expect(toFigure(row, LABELS)).toStrictEqual({
      year: 2018,
      value: null,
      value_text: '1100 to 2100',
      lower: 1100,
      upper: 2100,
      nature: 'estimated',
    });
    expect(notesOf(row)).toEqual([
      'Income generation inward illicit financial flows, resulting from potential opiates exports.',
    ]);
  });

  it('is there for a number, a bound and a range, and a range has no size', () => {
    const rows = [numberValue(0), boundValue('<', 2.5), rangeValue('1 to 2'), PLACEHOLDER].map(
      (value) => makeRow({ value }),
    );
    expect(rows.map(hasValue)).toEqual([true, true, true, false]);
    expect(rows.map(hasSize)).toEqual([true, true, false, false]);
  });
});

describe('a figure in the base unit', () => {
  it.each([
    // In binary arithmetic 1.005 * 1000 is 1004.9999999999999.
    [1.005, 3, 1005],
    [224.097907, 6, 224_097_907],
    [14.88993, 9, 14_889_930_000],
    [0.00004, 3, 0.04],
    [-0.57, 3, -570],
    [1.1, -2, 0.011],
    [2e21, 3, 2e24],
  ])('%d times ten to the power of %i is %d', (value, unitMult, scaled) => {
    expect(toFigure(makeRow({ unitMult, value: numberValue(value) }), LABELS)).toMatchObject({
      value,
      value_scaled: scaled,
    });
  });

  it('is left out where it would repeat the value', () => {
    expect(toFigure(makeRow({ unitMult: 0 }), LABELS)).not.toHaveProperty('value_scaled');
  });
});

describe('a unit', () => {
  it.each([
    ['mexico.csv', 'AG_LND_FRSTCERT', 'thousand hectares'],
    ['mexico.csv', 'ER_FFS_CMPT_CD', 'billion USD'],
    ['kenya.csv', 'DC_FTA_TOTAL', 'million constant USD'],
    ['kenya.csv', 'GR_G14_XDC', 'million local currency'],
    ['kenya.csv', 'SI_POV_NAHC', 'Percent'],
    ['kenya.csv', 'SH_STA_MORT', 'Per 100,000 live births'],
    ['kenya.csv', 'ER_OAW_MNACD', 'pH'],
    ['kenya.csv', 'SG_GEN_EQPWNN', 'Number'],
  ])('of %s, %s is "%s"', async (file, series, unit) => {
    const [row = makeRow()] = await readRows(file, series);
    expect(unitOf(row, LABELS)).toBe(unit);
  });

  it.each([
    ['NUMBER', 3, 'thousands'],
    ['NUMBER', 6, 'millions'],
    ['T', 6, 'million metric tons'],
    ['CON_PPP_USD', 6, 'million constant PPP USD'],
    ['HA', 4, 'ten thousand hectares'],
    // No name for the multiplier: it is still stated.
    ['HA', 5, '10^5 hectares'],
  ])('%s times ten to the power of %i is "%s"', (unitCode, unitMult, unit) => {
    expect(unitOf(makeRow({ unitCode, unitMult }), LABELS)).toBe(unit);
  });

  it('without a label is its code', () => {
    expect(unitOf(makeRow({ unitCode: 'NEW_UNIT' }), LABELS)).toBe('NEW_UNIT');
  });
});

describe('the nature of a figure', () => {
  it.each([
    ['C', 'country data'],
    ['CA', 'country adjusted'],
    ['E', 'estimated'],
    ['M', 'modelled'],
    ['G', 'global monitoring'],
    ['N', 'not applicable (aggregate)'],
  ])('%s is "%s"', (nature, text) => {
    const row = makeRow({ nature });
    expect(natureOf(row, LABELS)).toBe(text);
    expect(toFigure(row, LABELS).nature).toBe(text);
  });

  it('is left out where the source does not have it', () => {
    const row = makeRow({ nature: '_X' });
    expect(natureOf(row, LABELS)).toBeUndefined();
    expect(toFigure(row, LABELS)).not.toHaveProperty('nature');
  });
});

describe('the status of a figure', () => {
  it.each([
    ['E', 'Estimated value'],
    ['B', 'Time series break'],
  ])('%s is "%s"', (status, text) => {
    const row = makeRow({ status });
    expect(statusOf(row, LABELS)).toBe(text);
    expect(toFigure(row, LABELS).status).toBe(text);
  });

  it.each(['A', 'X'])('%s does not change how it reads and is left out', (status) => {
    const row = makeRow({ status });
    expect(statusOf(row, LABELS)).toBeUndefined();
    expect(toFigure(row, LABELS)).not.toHaveProperty('status');
  });
});

describe('a breakdown', () => {
  it('names the categories and leaves the totals out', () => {
    const categories = new Map<DimensionId, string>([
      ...DIMENSION_IDS.map((id) => [id, '_T'] as const),
      ['SEX', 'F'],
      ['AGE', 'Y15T24'],
    ]);
    expect(breakdownOf(categories, LABELS)).toStrictEqual({
      sex: 'Female',
      age: '15 to 24 years old',
    });
  });

  it('has a name of its own for every dimension', () => {
    const categories = new Map<DimensionId, string>([
      ['SEX', 'M'],
      ['AGE', 'Y0T4'],
      ['URBANISATION', 'R'],
      ['INCOME_WEALTH_QUANTILE', 'Q1'],
      ['EDUCATION_LEV', 'ISCED11_1'],
      ['OCCUPATION', 'ISCO08_2612'],
      ['CUST_BREAKDOWN', 'Nairobi'],
      ['COMPOSITE_BREAKDOWN', 'FWS_RTL'],
      ['DISABILITY_STATUS', 'PD'],
      ['ACTIVITY', 'ISIC4_C'],
      ['PRODUCT', 'CPC2_1_111'],
    ]);
    expect(breakdownOf(categories, LABELS)).toStrictEqual({
      sex: 'Male',
      age: 'under 5 years old',
      location: 'Rural',
      wealth: 'Quintile 1 (poorest)',
      education: 'Primary education (ISCED11_1)',
      occupation: 'Judges',
      place: 'Nairobi',
      category: 'Food Waste Sector: Retail',
      disability: 'Persons with disability',
      activity: 'Manufacturing',
      product: 'Wheat',
    });
  });

  it('never shows a place as "Custom code 01"', () => {
    expect(LABELS.get('CUST_BREAKDOWN')?.get('C01')).toBe('Custom code 01');
    expect(categoryLabel('CUST_BREAKDOWN', 'C01', LABELS)).toBe('C01');
  });

  it('shows a code the source has no label for', () => {
    expect(categoryLabel('PRODUCT', 'NEW_PRODUCT', LABELS)).toBe('NEW_PRODUCT');
  });
});

describe('the notes on a figure', () => {
  it.each(['Obs_Value = <2.5;', 'Obs_Value = <2.5;  ', 'Obs_Value = <2.5', 'Obs_Value=<2.5;'])(
    'are none when the comment is only how the bound is written: "%s"',
    (comment) => {
      expect(notesOf(makeRow({ comment, value: boundValue('<', 2.5) }))).toEqual([]);
    },
  );

  it('keep the comment whole when it says more than the bound', async () => {
    const [row = makeRow()] = await readRows('eleven-series.csv', 'SN_ITK_DEFC', '12');
    expect(notesOf(row)).toEqual([
      'Obs_Value = <2.5;  3-year average of the period 2018-2020. Estimates are based on projected values.',
    ]);
  });

  it('keep a comment that starts "Obs_Value =" beside a number', async () => {
    const row = await readRow('kenya.csv', 'AG_LND_FRSTCERT');
    expect(notesOf(row)).toEqual([
      'OBS_VALUE = 0. Implicit value as no certified area was registered by the certifying bodies',
    ]);
    expect(notesOf(makeRow({ comment: 'Obs_Value = <2.5;', value: numberValue(4.2) }))).toEqual([
      'Obs_Value = <2.5;',
    ]);
  });

  it.each([
    ['kenya.csv', 'SI_RMT_COST', 'Third quarter of the specified year.'],
    ['kenya.csv', 'AG_LND_H2OAVAIL', 'NaN = A figure was not provided'],
  ])('have the source’s words in %s, %s', async (file, series, note) => {
    expect(notesOf(await readRow(file, series))).toEqual([note]);
  });

  it('have the comment on the row, then the one on the line', () => {
    const row = makeRow({ comment: 'On the row', seriesComment: 'On the line' });
    expect(notesOf(row)).toEqual(['On the row', 'On the line']);
  });

  it('are none on a row without comments', () => {
    expect(notesOf(makeRow())).toEqual([]);
  });
});
