/**
 * @fileoverview Published figures of categories that callers call by another name than the source does,
 * for the two tools that take a `where`.
 * @module tests/helpers/named-categories
 */

import type { Breakdown, Where } from '@/services/sdg/shapes.js';
import { linesOf, writeFigure } from './tool-services.js';

const COLOMBIA = '170';

/** A city of Colombia under the label that the source gives it. */
const inCity = (code: string, place: string, value: number): string =>
  writeFigure({
    area: COLOMBIA,
    dims: { CUST_BREAKDOWN: code },
    place,
    series: 'SP_TRN_PUBL',
    value,
  });

/** The rows that `NAMED` needs. The cities are cut to their label and value. */
export const NAMED_ROWS: readonly string[] = [
  ...linesOf('education-completion.csv', 'SE_TOT_CPLR'),
  ...linesOf('fifty-places.csv', 'EG_ACS_ELEC'),
  ...linesOf('tools/figures.csv', 'SH_DYN_MORT'),
  ...linesOf('tools/ranking.csv', 'SL_TLF_UEM'),
  inCity('C71', 'Antioquia_Medell\u{ED}n', 98.9),
  inCity('C1064', 'Valle Del Cauca_Cali', 96.9),
  inCity('C888', 'Risaralda_Pereira', 94.9),
];

export interface NamedCategory {
  readonly area: string;
  /** The labels of the categories meant. */
  readonly breakdown: Breakdown;
  readonly series: string;
  /** The newest figure published for them. */
  readonly value: number;
  readonly where: Where;
}

const completion = (where: Where, breakdown: Breakdown, value: number): NamedCategory => ({
  area: 'Equatorial Guinea',
  breakdown: { education: 'Primary education (ISCED11_1)', ...breakdown },
  series: 'SE_TOT_CPLR',
  value,
  where: { education: 'primary', ...where },
});

export const NAMED: readonly NamedCategory[] = [
  completion({ wealth: 'poorest' }, { wealth: 'Quintile 1 (poorest)' }, 26.3),
  completion(
    { education: 'lower secondary', wealth: 'Quintile 1' },
    { education: 'Lower secondary education', wealth: 'Quintile 1 (poorest)' },
    6.73,
  ),
  completion({ wealth: 'richest' }, { wealth: 'Quintile 5 (richest)' }, 55.94),
  completion({ location: 'rural areas' }, { location: 'Rural' }, 24.32),
  completion({ sex: 'Females' }, { sex: 'Female' }, 43.18),
  completion({ sex: 'both sexes' }, {}, 42.23),
  {
    area: 'Afghanistan',
    breakdown: { location: 'Urban' },
    series: 'EG_ACS_ELEC',
    value: 73.4,
    where: { location: 'urban areas' },
  },
  {
    area: 'Kenya',
    breakdown: { age: 'under 5 years old', sex: 'Female' },
    series: 'SH_DYN_MORT',
    value: 34.6771692,
    where: { age: '0-4', sex: 'girls' },
  },
  {
    area: 'Kenya',
    breakdown: { age: '15 years old and over' },
    series: 'SL_TLF_UEM',
    value: 5.44,
    where: { age: 'aged 15 and older' },
  },
  {
    area: 'Colombia',
    breakdown: { place: 'Antioquia_Medell\u{ED}n' },
    series: 'SP_TRN_PUBL',
    value: 98.9,
    where: { place: 'Medellin' },
  },
];

/** Three cities of one name, as the source writes them for waste collection. */
export const ARGELIA: readonly string[] = [
  'Antioquia_Argelia',
  'Cauca_Argelia',
  'Valle Del Cauca_Argelia',
];

export const ARGELIA_ROWS: readonly string[] = ARGELIA.map((place, index) =>
  inCity(`C${index + 1}`, place, 10 * (index + 1)),
);

/** `count` cities without a name of their own, for a list that is too long to show. */
export const manyCities = (count: number): readonly string[] =>
  Array.from({ length: count }, (_, index) =>
    inCity(`C${index + 10}`, `Region_City ${index + 1}`, 50),
  );
