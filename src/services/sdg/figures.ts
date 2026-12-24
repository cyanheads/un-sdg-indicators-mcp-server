/**
 * @fileoverview How one observation reads: value, unit, category labels, notes. Pure.
 * @module services/sdg/figures
 */

import type { Breakdown, Figure } from './shapes.js';
import {
  type CategoryKey,
  DIMENSION_IDS,
  DIMENSION_NAMES,
  type DimensionId,
  type LabelledColumn,
  type Labels,
  type Observation,
  TOTAL,
} from './types.js';

/** In place of the source's own labels, which call `N` "Non-relevant". */
export const NATURE_TEXTS: ReadonlyMap<string, string> = new Map([
  ['C', 'country data'],
  ['CA', 'country adjusted'],
  ['E', 'estimated'],
  ['G', 'global monitoring'],
  ['M', 'modelled'],
  ['N', 'not applicable (aggregate)'],
]);

const NATURE_NOT_AVAILABLE = '_X';

/** Normal value, and status not supplied. */
const PLAIN_STATUSES: ReadonlySet<string> = new Set(['A', 'X']);

/** Unit code of a plain count. Its label, "Number", reads wrongly after a multiplier. */
const COUNT_UNIT = 'NUMBER';

/** The label of a code, or the code itself where the source gives none. */
export const labelText = (labels: Labels, column: LabelledColumn, code: string): string =>
  labels.get(column)?.get(code) ?? code;

/** A number, a bound or a range. False for a placeholder. */
export function hasValue(row: Observation): boolean {
  return row.value.kind !== 'placeholder';
}

/** A number, or a bound, which counts as the number it names. A range stands at no one point. */
export function hasSize(row: Observation): boolean {
  return row.value.kind === 'number' || row.value.kind === 'bound';
}

/** For a row with a value; throws on a placeholder. `period_covered`, `nature` and `status` are left out when they add nothing. */
export function toFigure(row: Observation, labels: Labels): Figure {
  const nature = natureOf(row, labels);
  const status = statusOf(row, labels);
  return {
    year: row.year,
    ...(row.periodCovered !== undefined && { period_covered: row.periodCovered }),
    ...valueFields(row),
    ...(row.lower !== undefined && { lower: row.lower }),
    ...(row.upper !== undefined && { upper: row.upper }),
    ...(nature !== undefined && { nature }),
    ...(status !== undefined && { status }),
  };
}

function valueFields(row: Observation): Pick<Figure, 'value' | 'value_scaled' | 'value_text'> {
  const { unitMult, value } = row;
  switch (value.kind) {
    case 'number':
      return {
        value: value.value,
        ...(unitMult !== 0 && { value_scaled: timesPowerOfTen(value.value, unitMult) }),
      };
    case 'bound':
    case 'range':
      return { value: null, value_text: value.text };
    case 'placeholder':
      throw new Error(`${row.series} has no value for area ${row.area} in ${row.year}.`);
  }
}

/** Shifts the exponent of the decimal form: 1.005 * 1000 is 1004.9999999999999 in binary arithmetic. */
export function timesPowerOfTen(value: number, power: number): number {
  const [digits, exponent = '0'] = String(value).split('e');
  return Number(`${digits}e${Number(exponent) + power}`);
}

/** Unit with its multiplier spelled out: "thousand hectares". */
export function unitOf(row: Observation, labels: Labels): string {
  const unit = labelText(labels, 'UNIT_MEASURE', row.unitCode);
  if (row.unitMult === 0) return unit;
  const power = String(row.unitMult);
  // The labels are plural: "Thousands", "Tens of thousands".
  const multiplier = labels.get('UNIT_MULT')?.get(power)?.toLowerCase() ?? `10^${power}`;
  if (row.unitCode === COUNT_UNIT) return multiplier;
  // Words only, so "Constant PPP USD" becomes "constant PPP USD".
  const unitInPhrase = unit.replace(/\b\p{Lu}\p{Ll}+/gu, (word) => word.toLowerCase());
  return `${multiplier.replace(/s of /g, ' ').replace(/s$/, '')} ${unitInPhrase}`;
}

/** Every unit and base period these rows have, each once. A field is left out when there is none. */
export function unitFields(
  rows: readonly Observation[],
  labels: Labels,
): { base_period?: string; unit?: string } {
  const units = new Set(rows.map((row) => unitOf(row, labels)));
  const basePeriods = new Set(rows.flatMap(({ basePeriod }) => basePeriod ?? []));
  return {
    ...(units.size > 0 && { unit: [...units].join('; ') }),
    ...(basePeriods.size > 0 && { base_period: [...basePeriods].join('; ') }),
  };
}

/** Undefined where the source does not say. */
export function natureOf(row: Observation, labels: Labels): string | undefined {
  return row.nature === NATURE_NOT_AVAILABLE
    ? undefined
    : (NATURE_TEXTS.get(row.nature) ?? labelText(labels, 'NATURE', row.nature));
}

/** Undefined for a status that does not change how the figure reads. */
export function statusOf(row: Observation, labels: Labels): string | undefined {
  return PLAIN_STATUSES.has(row.status) ? undefined : labelText(labels, 'OBS_STATUS', row.status);
}

/** Labels of the categories that are not totals. */
export function breakdownOf(
  categories: ReadonlyMap<DimensionId, CategoryKey>,
  labels: Labels,
): Breakdown {
  const breakdown: Breakdown = {};
  for (const dimension of DIMENSION_IDS) {
    const category = categories.get(dimension);
    if (category !== undefined && category !== TOTAL) {
      breakdown[DIMENSION_NAMES[dimension]] = categoryLabel(dimension, category, labels);
    }
  }
  return breakdown;
}

/** A `CUST_BREAKDOWN` category is its own label; the source's list only has "Custom code 01" for the code. */
export function categoryLabel(
  dimension: DimensionId,
  category: CategoryKey,
  labels: Labels,
): string {
  return dimension === 'CUST_BREAKDOWN' && category !== TOTAL
    ? category
    : labelText(labels, dimension, category);
}

/** The source's comments on a row, whole, that say more than the value does. Empty when there are none. */
export function notesOf(row: Observation): readonly string[] {
  return [row.comment, row.seriesComment].filter(
    (text): text is string =>
      text !== undefined && text.trim() !== '' && !isBoundStatement(text, row),
  );
}

/** The source's own words on the newest of these rows that has no figure. */
export function sourceNoteOf(rows: readonly Observation[]): { readonly sourceNote?: string } {
  const newest = rows
    .filter((row) => !hasValue(row) && notesOf(row).length > 0)
    .toSorted((a, b) => a.year - b.year)
    .at(-1);
  return newest ? { sourceNote: notesOf(newest).join('\n') } : {};
}

/** `Obs_Value = <2.5;` with nothing after it is only how the source writes the bound. */
function isBoundStatement(text: string, { value }: Observation): boolean {
  if (value.kind !== 'bound') return false;
  const [written, bound] = [text, value.text].map((part) => part.replace(/\s/g, ''));
  return written === `Obs_Value=${bound}` || written === `Obs_Value=${bound};`;
}
