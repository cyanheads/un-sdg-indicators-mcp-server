/**
 * @fileoverview Tests for reading UNdata replies: the value rules, columns found by name, bodies that
 * are cut off, and the structure and coverage documents.
 * @module tests/services/sdg/sdmx-parse.test
 */

import { describe, expect, it } from 'vitest';
import {
  parseCoverage,
  parseObservations,
  parseStructure,
  parseStructureVersion,
} from '@/services/sdg/sdmx-parse.js';
import {
  DIMENSION_IDS,
  type LabelledColumn,
  NATIONAL_CURRENCY,
  type Observation,
  type ObsValue,
} from '@/services/sdg/types.js';
import {
  boundValue,
  numberValue,
  PLACEHOLDER,
  readFixture,
  readRow,
  readRows,
} from '../../helpers/fixtures.js';

type Cells = Readonly<Record<string, string>>;

const HTML_PAGE = '<!DOCTYPE html>\r\n<html><body><h1>Service unavailable</h1></body></html>\r\n';

/** The lines of a table without quoted line breaks. */
const linesOf = (file: string): readonly string[] => readFixture(file).split('\r\n');

const HEADER = linesOf('kenya.csv')[0] ?? '';
const COLUMNS = HEADER.split(',');

/** Maternal mortality in Kenya in 2020, a row without quoted fields. */
const PLAIN_LINE =
  linesOf('kenya.csv').find(
    (line) => line.includes(',SH_STA_MORT,404,F,') && /,2020,/.test(line),
  ) ?? '';
const PLAIN_CELLS: Cells = Object.fromEntries(
  PLAIN_LINE.split(',').map((cell, index) => [COLUMNS[index], cell]),
);
const PLAIN_ROW: Observation = {
  area: '404',
  dims: {
    SEX: 'F',
    AGE: '_T',
    URBANISATION: '_T',
    INCOME_WEALTH_QUANTILE: '_T',
    EDUCATION_LEV: '_T',
    OCCUPATION: '_T',
    CUST_BREAKDOWN: '_T',
    COMPOSITE_BREAKDOWN: '_T',
    DISABILITY_STATUS: '_T',
    ACTIVITY: '_T',
    PRODUCT: '_T',
  },
  lower: 304.87852,
  nature: 'M',
  series: 'SH_STA_MORT',
  source: 'MMEIG estimates available at https://www.who.int/publications/i/item/9789240108462',
  status: 'X',
  unitCode: 'PER_100000_LIVE_BIRTHS',
  unitMult: 0,
  updated: '2026-03-10',
  upper: 587.50142,
  value: { kind: 'number', value: 421.1587 },
  year: 2020,
};

const quoted = (cell: string): string =>
  /[",\r\n]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell;

/** The plain row once per entry, with the cells named there replaced. */
const table = (rows: readonly Cells[], columns: readonly string[] = COLUMNS): string =>
  [
    columns,
    ...rows.map((row) => columns.map((column) => ({ ...PLAIN_CELLS, ...row })[column] ?? '')),
  ]
    .map((cells) => `${cells.map(quoted).join(',')}\r\n`)
    .join('');

async function readCells(cells: Cells): Promise<Observation> {
  const [row, ...others] = await parseObservations(table([cells]));
  if (!row || others.length > 0) throw new Error('One row was written, and not one was read.');
  return row;
}

const readValue = async (OBS_VALUE: string, COMMENT_OBS = ''): Promise<ObsValue> =>
  (await readCells({ COMMENT_OBS, OBS_VALUE })).value;

const isRefused = async (csv: string): Promise<boolean> => {
  try {
    await parseObservations(csv);
    return false;
  } catch {
    return true;
  }
};

describe('a row of figures', () => {
  it('is read whole, and an empty cell leaves its field out', async () => {
    expect(await readRow('kenya.csv', 'SH_STA_MORT', ({ year }) => year === 2020)).toStrictEqual(
      PLAIN_ROW,
    );
  });

  it('is found by the names of its columns, whatever their order', async () => {
    expect(await parseObservations(table([{}], COLUMNS.toReversed()))).toStrictEqual([PLAIN_ROW]);
  });

  it('may have columns nobody asked for', async () => {
    const columns = ['NEW_AT_THE_START', ...COLUMNS, 'NEW_AT_THE_END'];
    expect(await parseObservations(table([{ NEW_AT_THE_START: '7' }], columns))).toStrictEqual([
      PLAIN_ROW,
    ]);
  });
});

describe('a value', () => {
  it.each([
    ['0', 0],
    ['-0.03', -0.03],
    ['421.1587', 421.1587],
    ['9.9E+9', 9_900_000_000],
    ['9e-9', 0.000000009],
    ['-1.00E-05', -0.00001],
    ['7.0000000000000007E-2', 0.07],
  ])('written %s is a number', async (text, value) => {
    expect(await readValue(text)).toEqual({ kind: 'number', value });
  });

  it('is a number in the rows that use an exponent', async () => {
    const waste = await readRow(
      'mexico.csv',
      'AG_FOOD_WST',
      ({ dims }) => dims.COMPOSITE_BREAKDOWN === '_T',
    );
    const products = await readRow(
      'kenya.csv',
      'EN_MAT_DOMCMPC',
      ({ dims }) => dims.PRODUCT === 'MF5',
    );
    expect([waste.value, products.value]).toEqual([numberValue(31_000_000), numberValue(0.00004)]);
  });

  it.each([
    ['Obs_Value = <2.5;', boundValue('<', 2.5)],
    ['Obs_Value = >95;', boundValue('>', 95)],
    ['Obs_Value = <=0.1;', boundValue('<=', 0.1)],
    ['Obs_Value = >=100;', boundValue('>=', 100)],
    ['Obs_Value = <2.5;  3-year average of the period 2018-2020.', boundValue('<', 2.5)],
    ['OBS_VALUE = <2.5;', boundValue('<', 2.5)],
  ])('left empty beside "%s" is that bound', async (comment, expected) => {
    expect(await readValue('', comment)).toEqual(expected);
  });

  it('is a bound in the rows that state one, and the comment stays whole', async () => {
    const [row] = await readRows('eleven-series.csv', 'SN_ITK_DEFC', '12');
    expect(row).toMatchObject({
      comment:
        'Obs_Value = <2.5;  3-year average of the period 2018-2020. Estimates are based on projected values.',
      periodCovered: '2018-2020',
      value: { kind: 'bound', bound: 2.5, op: '<', text: '<2.5' },
      year: 2019,
    });
  });

  it.each([
    ['1100', '2100', '1100 to 2100'],
    ['558.1', '4040', '558.1 to 4040'],
    ['0', '0.5', '0 to 0.5'],
    ['-5', '-2', '-5 to -2'],
    ['1.1E+3', '2.1e3', '1100 to 2100'],
  ])('written NaN between %s and %s is the range "%s"', async (LOWER_BOUND, UPPER_BOUND, text) => {
    const row = await readCells({ LOWER_BOUND, OBS_VALUE: 'NaN', UPPER_BOUND });
    expect(row).toMatchObject({ lower: Number(LOWER_BOUND), upper: Number(UPPER_BOUND) });
    expect(row.value).toEqual({ kind: 'range', text });
  });

  it.each(['', 'NaN = Not relevant', 'Obs_Value = <2.5;'])(
    'is that range whatever the comment says: %j',
    async (COMMENT_OBS) => {
      const ends = { LOWER_BOUND: '1100', UPPER_BOUND: '2100' };
      expect(await readCells({ ...ends, COMMENT_OBS, OBS_VALUE: 'NaN' })).toMatchObject({
        value: { kind: 'range', text: '1100 to 2100' },
      });
    },
  );

  it('is a range in the rows that have nothing else, and a number beside its ends', async () => {
    const rows = await readRows('figures/figures.csv', 'DI_ILL_IN');
    const valuesOf = (area: string) =>
      rows.filter((row) => row.area === area).map(({ value, year }) => [year, value]);
    expect(valuesOf('4')).toEqual([
      [2018, { kind: 'range', text: '1100 to 2100' }],
      [2019, { kind: 'range', text: '1100 to 2000' }],
      [2021, { kind: 'range', text: '1700 to 2500' }],
      [2023, { kind: 'range', text: '190 to 260' }],
    ]);
    // Peru has 1301 to 1669 around the first, and 1483 to 1949 around the second.
    expect(valuesOf('604')).toEqual([
      [2016, numberValue(1454)],
      [2017, numberValue(1657)],
    ]);
  });

  it.each([
    ['', ''],
    ['NaN', 'NaN'],
    ['1100', ''],
    ['', '2100'],
    ['1100', 'NaN'],
    ['n/a', '2100'],
  ])('written NaN between %j and %j is a placeholder', async (LOWER_BOUND, UPPER_BOUND) => {
    expect(await readCells({ LOWER_BOUND, OBS_VALUE: 'NaN', UPPER_BOUND })).toMatchObject({
      value: { kind: 'placeholder' },
    });
  });

  it.each([
    'Not published estimates',
    'NaN = Not relevant',
    '',
    // Beside NaN no comment states a figure, not even one that looks like a bound.
    'Obs_Value = <2.5;',
  ])('written NaN without ends is a placeholder beside %j', async (COMMENT_OBS) => {
    const cells = { COMMENT_OBS, LOWER_BOUND: '', OBS_VALUE: 'NaN', UPPER_BOUND: '' };
    expect((await readCells(cells)).value).toEqual({ kind: 'placeholder' });
  });

  // The row that these cells are put into has numbers in both columns of its interval.
  it.each([
    ['', ''],
    ['', 'Not published estimates'],
    ['', 'Obs_Value = NaN means no data was provided by the country'],
    ['', 'Obs_Value = 0. Implicit value'],
    ['', 'Obs_Value = <;'],
    ['', 'Obs_Value = <n/a;'],
    // The bound has to open the comment.
    ['', '3-year average. Obs_Value = <2.5;'],
  ])('%j beside %j is a placeholder', async (text, comment) => {
    expect(await readValue(text, comment)).toEqual({ kind: 'placeholder' });
  });

  // `Number` would make a figure of the last five.
  it.each(['n/a', '..', '1,234', '5 %', '1e999', ' ', '0x1F', 'Infinity', '-Infinity'])(
    'that cannot be read (%j) is a placeholder, not a wrong figure',
    async (text) => {
      expect(await readValue(text)).toEqual({ kind: 'placeholder' });
    },
  );

  it.each([
    ['kenya.csv', 'AG_LND_H2OAVAIL', 'NaN = A figure was not provided'],
    ['kenya.csv', 'ER_H2O_FWTL', 'Obs_Value = NaN means no data was provided by the country'],
  ])('withheld in %s, %s, leaves the source’s own words', async (file, series, comment) => {
    expect(await readRow(file, series)).toMatchObject({ comment, value: PLACEHOLDER });
  });

  it('is the number when a comment that starts "Obs_Value =" stands beside one', async () => {
    const rice = await readRow(
      'eleven-series.csv',
      'AG_FPA_COMM',
      ({ area, dims }) => area === '68' && dims.PRODUCT === 'CPC2_1_113',
    );
    const forest = await readRow('kenya.csv', 'AG_LND_FRSTCERT');
    expect(rice).toMatchObject({
      comment: 'Obs_Value = 0.  Santa Cruz.  Rice (first quality). Wholesale price',
      value: numberValue(-0.88),
    });
    expect(forest).toMatchObject({
      comment:
        'OBS_VALUE = 0. Implicit value as no certified area was registered by the certifying bodies',
      value: numberValue(0),
    });
    expect(await readCells({ COMMENT_OBS: 'Obs_Value = <2.5;', OBS_VALUE: '4.2' })).toMatchObject({
      comment: 'Obs_Value = <2.5;',
      value: numberValue(4.2),
    });
  });
});

describe('what goes with a value', () => {
  it.each([
    ['kenya.csv', 'AG_LND_FRSTCERT', 'HA', 3],
    ['mexico.csv', 'ER_FFS_CMPT_CD', 'USD', 9],
  ])('has the unit and the multiplier of %s, %s', async (file, series, unitCode, unitMult) => {
    expect((await readRows(file, series))[0]).toMatchObject({ unitCode, unitMult });
  });

  it('reads a negative multiplier', async () => {
    expect(await readCells({ UNIT_MULT: '-2' })).toMatchObject({ unitMult: -2 });
  });

  it.each([
    ['kenya.csv', 'GR_G14_XDC', '404'],
    ['fifty-places.csv', 'SL_EMP_EARN', '4'],
  ])('marks the national currency of %s, %s', async (file, series, area) => {
    const units = (await readRows(file, series, area)).map(({ unitCode }) => unitCode);
    expect(units).toEqual(['CUR_LCU', 'CUR_LCU']);
    expect(NATIONAL_CURRENCY).toBe('CUR_LCU');
  });

  it.each([
    ['world.csv', 'SH_BLD_ECOLI', 2016, 'Q1 2016 - Q4 2016'],
    ['kenya.csv', 'SM_POP_REFG_OR', 2000, '31 December 2000'],
    ['kenya.csv', 'SM_POP_REFG_OR', 2026, '30 June 2026'],
    ['kenya.csv', 'EG_TBA_H2CO', 2017, '2017-2018'],
    // Outside the period itself, and a range of years rather than a month.
    ['kenya.csv', 'EN_LKRV_PWAC', 2005, '2000-2004'],
    ['kenya.csv', 'SG_PLN_RECNDI', 2026, '2023-26'],
  ])('%s, %s in %i covers "%s"', async (file, series, year, period) => {
    const row = await readRow(file, series, (candidate) => candidate.year === year);
    expect(row.periodCovered).toBe(period);
  });

  it.each(['2020', ''])(
    'covers its year and says no more when TIME_DETAIL is "%s"',
    async (text) => {
      expect(await readCells({ TIME_DETAIL: text })).not.toHaveProperty('periodCovered');
    },
  );

  it('has the base period of a constant or indexed series', async () => {
    const bases = async (series: string) =>
      (await readRows('kenya.csv', series)).map(({ basePeriod }) => basePeriod);
    expect(await bases('DC_FTA_TOTAL')).toEqual(['2024', '2024']);
    expect(await bases('NV_IND_MANF')).toEqual(['2020']);
  });

  it('has no interval where the source writes NaN for its ends', async () => {
    const row = await readRow('kenya.csv', 'ER_OAW_MNACD');
    expect(row.value).toEqual(numberValue(7.981));
    expect(row).not.toHaveProperty('lower');
    expect(row).not.toHaveProperty('upper');
  });

  it('keeps an interval that starts at zero', async () => {
    expect(await readCells({ LOWER_BOUND: '0', UPPER_BOUND: '1.5' })).toMatchObject({
      lower: 0,
      upper: 1.5,
    });
  });

  it('names the place of a custom breakdown and keeps its code', async () => {
    const places = await readRows('eleven-series.csv', 'SP_TRN_PUBL', '24');
    expect(places[0]).toMatchObject({ dims: { CUST_BREAKDOWN: 'C01' }, placeLabel: 'Luanda' });
    expect(places.map(({ placeLabel }) => placeLabel)).toContain("N'dalatando");
  });

  it('has the comment on the whole line apart from the one on the row', async () => {
    const row = await readCells({ COMMENT_OBS: 'On the row', COMMENT_TS: ' On the line ' });
    expect(row).toMatchObject({ comment: 'On the row', seriesComment: 'On the line' });
  });
});

describe('free text', () => {
  it('keeps commas, quotes and line breaks', async () => {
    const equality = await readRow('kenya.csv', 'SG_GEN_EQPWNN');
    expect(equality.comment).toBe(
      'The numerical value 1 represents "Approaches requirement", 0 for "Does not meet requirement" and 2 for "Fully meets requirement".',
    );
    const deaths = await readRow(
      'world.csv',
      'VC_DTH_TOTPT',
      ({ dims }) => dims.SEX === 'F' && dims.AGE === 'Y_GE18',
    );
    expect(deaths.comment).toMatch(
      /^Simultaneous disaggregations .* number of conflicts\.\nFigures include .* when applicable\.\u{A0}Previous data/u,
    );
  });

  it('loses the outer spaces, which differ between rows that say the same', async () => {
    const internet = await readRow('fifty-places.csv', 'IT_USE_II99');
    expect(internet.comment).toBe('Aged 15 and older.');
    const infections = await readRow('kenya.csv', 'SH_BLD_ECOLI');
    expect(infections.source).toBe('AMR Surveillance National Coordinating Center');
    expect(await readCells({ COMMENT_OBS: '  ' })).not.toHaveProperty('comment');
  });

  it('can be the name of something every object has', async () => {
    const texts = ['__proto__', 'constructor', 'toString'];
    const rows = await parseObservations(table(texts.map((text) => ({ COMMENT_OBS: text }))));
    expect(rows.map(({ comment }) => comment)).toEqual(texts);
  });
});

describe('the rows of a table', () => {
  it('come in the order of the source, repeats included', async () => {
    const rows = await parseObservations(
      table([{ OBS_VALUE: '3' }, { OBS_VALUE: '1' }, { OBS_VALUE: '3' }]),
    );
    expect(rows.map(({ value }) => value)).toEqual([3, 1, 3].map(numberValue));
  });

  it('share one object for the same categories', async () => {
    const [first, second, girls] = await readRows('kenya.csv', 'SH_DYN_MORT').then((rows) => [
      rows[0],
      rows[1],
      rows.find(({ dims }) => dims.SEX === 'F'),
    ]);
    expect(first?.dims).toBeDefined();
    expect(second?.dims).toBe(first?.dims);
    expect(girls?.dims).not.toBe(first?.dims);
  });

  it('may be none at all below a header', async () => {
    expect(await parseObservations(`${HEADER}\r\n`)).toEqual([]);
  });
});

describe('a table that cannot be trusted', () => {
  it('is refused at every cut that does not fall between two rows', async () => {
    const world = readFixture('world.csv');
    // The first row whose comment holds a line break of its own.
    const start = world.lastIndexOf('\r\n', world.indexOf('Simultaneous')) + 2;
    const lastRow = world.slice(start, world.indexOf('\r\n', start) + 2);
    expect(lastRow).toMatch(/[^\r]\n/);
    const head = `${HEADER}\r\n`;
    const firstRow = `${PLAIN_LINE}\r\n`;
    const csv = head + firstRow + lastRow;
    expect(await parseObservations(csv)).toHaveLength(2);

    const accepted: number[] = [];
    for (let end = 0; end < csv.length; end += 1) {
      if (!(await isRefused(csv.slice(0, end)))) accepted.push(end);
    }
    // A cut between two rows leaves a body that nothing tells from a complete one.
    expect(accepted).toEqual([head.length, head.length + firstRow.length]);
  });

  it.each([
    ['nothing', ''],
    ['a line break', '\r\n'],
    ['an HTML page', HTML_PAGE],
    ['a word', 'languageTag1\r\n'],
    ['rows without a header', `${PLAIN_LINE}\r\n`],
    ['a row with a cell too few', `${HEADER}\r\n${PLAIN_LINE.replace(/,[^,]*$/, '')}\r\n`],
    ['a row with a cell too many', `${HEADER}\r\n${PLAIN_LINE},\r\n`],
  ])('is refused when it is %s', async (_name, csv) => {
    await expect(parseObservations(csv)).rejects.toThrow();
  });

  it.each([
    'SERIES',
    'REF_AREA',
    ...DIMENSION_IDS,
    'TIME_PERIOD',
    'OBS_VALUE',
    'OBS_STATUS',
    'UNIT_MULT',
    'UNIT_MEASURE',
    'BASE_PER',
    'NATURE',
    'TIME_DETAIL',
    'COMMENT_OBS',
    'COMMENT_TS',
    'UPPER_BOUND',
    'LOWER_BOUND',
    'SOURCE_DETAIL',
    'CUST_BREAKDOWN_LB',
    'DATA_LAST_UPDATE',
  ])('is refused without its column %s', async (missing) => {
    const columns = COLUMNS.filter((column) => column !== missing);
    expect(columns).toHaveLength(COLUMNS.length - 1);
    await expect(parseObservations(table([{}], columns))).rejects.toThrow(missing);
  });

  it.each([
    ['TIME_PERIOD', ''],
    ['TIME_PERIOD', 'NaN'],
    ['TIME_PERIOD', '2020-21'],
    ['TIME_PERIOD', '2020.5'],
    ['UNIT_MULT', ''],
    ['UNIT_MULT', 'NaN'],
    ['UNIT_MULT', '1.5'],
    ['UNIT_MULT', 'thousand'],
  ])('is refused when %s is "%s"', async (column, text) => {
    await expect(parseObservations(table([{}, { [column]: text }]))).rejects.toThrow(column);
  });
});

describe('the version of the structure', () => {
  const dataflows = readFixture('dataflow.xml');

  it('is the one the SDG dataflow names', () => {
    expect(parseStructureVersion(dataflows)).toBe('1.26');
  });

  it('is that of the structure, which can differ from that of the dataflow', () => {
    const newer = dataflows.replace('<Ref id="SDG" version="1.26"', '<Ref id="SDG" version="1.27"');
    expect(newer).not.toBe(dataflows);
    expect(parseStructureVersion(newer)).toBe('1.27');
  });

  it('is not taken from the dataflow of another agency', () => {
    const flow = '<structure:Dataflow id="DF_SDG_GLH" agencyID="IAEG-SDGs"';
    expect(dataflows).toContain(flow);
    expect(() =>
      parseStructureVersion(dataflows.replace(flow, flow.replace('-SDGs', ''))),
    ).toThrow();
  });

  it.each([
    ['an HTML page', HTML_PAGE],
    ['a cut-off document', dataflows.slice(0, dataflows.indexOf('DF_UNDATA_WDI'))],
    ['a document without the dataflow', dataflows.replaceAll('DF_SDG_GLH', 'DF_OTHER')],
  ])('is not made up from %s', (_name, xml) => {
    expect(() => parseStructureVersion(xml)).toThrow();
  });
});

describe('the structure', () => {
  const xml = readFixture('structure.xml');
  const { descriptions, labels, series } = parseStructure(xml);

  it.each<[LabelledColumn, string, string]>([
    ['SEX', 'F', 'Female'],
    ['AGE', 'Y0T4', 'under 5 years old'],
    ['URBANISATION', 'R', 'Rural'],
    ['INCOME_WEALTH_QUANTILE', 'Q1', 'Quintile 1 (poorest)'],
    // Two categories of one name are told apart by their codes.
    ['EDUCATION_LEV', 'ISCED11_1', 'Primary education (ISCED11_1)'],
    ['EDUCATION_LEV', 'ISCED11_10', 'Primary education (ISCED11_10)'],
    ['OCCUPATION', 'ISCO08_2612', 'Judges'],
    ['CUST_BREAKDOWN', 'C01', 'Custom code 01'],
    ['COMPOSITE_BREAKDOWN', 'FWS_RTL', 'Food Waste Sector: Retail'],
    ['DISABILITY_STATUS', 'PD', 'Persons with disability'],
    ['ACTIVITY', 'ISIC4_C', 'Manufacturing'],
    ['PRODUCT', 'CPC2_1_111', 'Wheat'],
    ['NATURE', 'M', 'Modeled'],
    ['OBS_STATUS', 'B', 'Time series break'],
    ['REF_AREA', '384', "Côte d'Ivoire"],
    ['UNIT_MEASURE', 'HA', 'Hectares'],
    ['UNIT_MULT', '-2', 'Hundredths'],
  ])('labels %s %s "%s"', (column, code, label) => {
    expect(labels.get(column)?.get(code)).toBe(label);
  });

  it('describes a code only where that says more than its label', () => {
    expect(descriptions.get('OBS_STATUS')?.get('B')).toMatch(
      /^Observations are characterised as such when .* \(the one given for the previous period\)\.$/,
    );
    expect(descriptions.get('SEX')?.get('F')).toBeUndefined();
    expect(descriptions.get('REF_AREA')?.get('404')).toBeUndefined();
  });

  it('lists the series in the source’s order, as published', () => {
    expect(series).toEqual([
      {
        code: 'VC_DSR_MISS',
        indicators: ['1.5.1', '11.5.1', '13.1.1'],
        title: 'Number of missing persons due to disaster [1.5.1, 11.5.1, 13.1.1]',
      },
      {
        code: 'SG_POV_DOM',
        indicators: [],
        retiredNote:
          'This series has been retired following the 2020 Revision of the SDG Global Indicator Framework.',
        title:
          'Proportion of domestically generated resources allocated by the government directly to poverty reduction programmes',
      },
      {
        code: 'SG_XPD_PR',
        indicators: ['1.b.1'],
        title:
          'Proportion of government spending which benefits\u{A0}the poorest 20 percent [1.b.1]',
      },
      {
        code: 'SH_STA_MORT',
        indicators: ['3.1.1'],
        title: 'Maternal mortality ratio [3.1.1]',
      },
      {
        code: 'ER_MRN_MARIN',
        indicators: ['14.5.1'],
        title:
          'Coverage of protected areas in relation to marine areas (Exclusive Economic Zones) [14.5.1]',
      },
    ]);
  });

  it('reads a list with a single code', () => {
    const lone = xml.replace(
      /<structure:Code id="C01">[\s\S]*?<\/structure:Code>\s*<structure:Code id="C02">[\s\S]*?<\/structure:Code>/,
      '',
    );
    expect(lone).not.toBe(xml);
    expect([...(parseStructure(lone).labels.get('CUST_BREAKDOWN') ?? [])]).toEqual([
      ['_T', 'No breakdown'],
    ]);
  });

  it('takes the version of a list that the structure refers to', () => {
    const list =
      /<structure:Codelist id="CL_SEX"[\s\S]*?<\/structure:Codelist>/.exec(xml)?.[0] ?? '';
    const older = list.replace('version="1.1"', 'version="1.0"').replaceAll('Female', 'Women');
    expect(older).toContain('Women');
    const both = xml.replace(list, `${list}${older}`);
    expect(parseStructure(both).labels.get('SEX')?.get('F')).toBe('Female');
  });

  it('takes the English name when there are others', () => {
    const english = '<common:Name xml:lang="en">Female</common:Name>';
    expect(xml).toContain(english);
    const several = xml.replace(
      english,
      `<common:Name xml:lang="fr">Femmes</common:Name>${english}<common:Name xml:lang="es">Mujeres</common:Name>`,
    );
    expect(parseStructure(several).labels.get('SEX')?.get('F')).toBe('Female');
  });

  it.each([
    ['an HTML page', HTML_PAGE],
    ['a document cut off among its lists', xml.slice(0, xml.indexOf('CL_SEX'))],
    ['a document cut off before its last tag', xml.slice(0, xml.lastIndexOf('</'))],
    [
      'a document without the list of series',
      xml.replace('Codelist id="CL_SERIES"', 'Codelist id="X"'),
    ],
    [
      'a document without one list of labels',
      xml.replace('Codelist id="CL_SEX"', 'Codelist id="X"'),
    ],
    ['another document', readFixture('coverage-one-place.xml')],
  ])('is not read from %s', (_name, body) => {
    expect(() => parseStructure(body)).toThrow();
  });
});

describe('a coverage', () => {
  const onePlace = readFixture('coverage-one-place.xml');

  it('gives the rows, places, codes and years of one series in one place', () => {
    expect(parseCoverage(onePlace)).toEqual({
      areas: new Set(['492']),
      codes: new Map([
        ['SEX', ['F']],
        ['AGE', ['_T']],
        ['URBANISATION', ['_T']],
        ['INCOME_WEALTH_QUANTILE', ['_T']],
        ['EDUCATION_LEV', ['_T']],
        ['OCCUPATION', ['_T']],
        ['CUST_BREAKDOWN', ['_T']],
        ['COMPOSITE_BREAKDOWN', ['_T']],
        ['DISABILITY_STATUS', ['_T']],
        ['ACTIVITY', ['_T']],
        ['PRODUCT', ['_T']],
      ]),
      observations: 24,
      series: new Set(['SH_STA_MORT']),
      years: { first: 2000, last: 2023 },
    });
  });

  it('gives every code in use of a series with breakdowns', () => {
    const coverage = parseCoverage(readFixture('education-completion-coverage.xml'));
    expect(coverage).toMatchObject({
      areas: new Set(['1', '4', '226', '404']),
      observations: 116_691,
      series: new Set(['SE_TOT_CPLR']),
      years: { first: 2000, last: 2024 },
    });
    expect(coverage.codes.get('SEX')).toEqual(['_T', 'F', 'M']);
    expect(coverage.codes.get('INCOME_WEALTH_QUANTILE')).toEqual([
      '_T',
      'Q1',
      'Q2',
      'Q3',
      'Q4',
      'Q5',
    ]);
    // No total among them: the service lists what is in use, and nothing else.
    expect(coverage.codes.get('EDUCATION_LEV')).toEqual(['ISCED11_1', 'ISCED11_2', 'ISCED11_3']);
  });

  const without = (position: string): string =>
    onePlace.replace(
      new RegExp(`<common:KeyValue id="${position}">[\\s\\S]*?</common:KeyValue>`),
      '',
    );

  it('of nothing has no places and no years', () => {
    const empty = onePlace
      .replace(/<structure:CubeRegion[\s\S]*<\/structure:CubeRegion>/, '')
      .replace('>24<', '>0<');
    expect(parseCoverage(empty)).toMatchObject({
      areas: new Set(),
      observations: 0,
      series: new Set(),
    });
    expect(parseCoverage(empty)).not.toHaveProperty('years');
  });

  it.each([
    ['an HTML page', HTML_PAGE],
    ['a cut-off document', onePlace.slice(0, onePlace.indexOf('<common:KeyValue id="AGE">'))],
    ['a document without the number of rows', onePlace.replace('obs_count', 'other')],
    ['a document that counts rows and names no series', without('SERIES')],
    ['a document that counts rows and names no place', without('REF_AREA')],
    ['another document', readFixture('dataflow.xml')],
  ])('is never read as "nothing there" from %s', (_name, xml) => {
    expect(xml).not.toBe(onePlace);
    expect(() => parseCoverage(xml)).toThrow();
  });
});
