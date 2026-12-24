/**
 * @fileoverview Saved excerpts of upstream responses, read as text or through the real parsers.
 * @module tests/helpers/fixtures
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseObservations, parseStructure } from '@/services/sdg/sdmx-parse.js';
import {
  DIMENSION_IDS,
  type DimensionId,
  type Labels,
  type Observation,
  type ObsValue,
} from '@/services/sdg/types.js';

const DIRECTORY = resolve(import.meta.dirname, '../fixtures');

/** The file as it was served, line breaks included. `README.md` beside it names each source. */
export function readFixture(name: string): string {
  return readFileSync(resolve(DIRECTORY, name), 'utf8');
}

/** Rows of one series and place, in the order of the source. Fails when the excerpt has none. */
export async function readRows(
  file: string,
  series: string,
  area?: string,
): Promise<readonly Observation[]> {
  const rows = (await parseObservations(readFixture(file))).filter(
    (row) => row.series === series && (area === undefined || row.area === area),
  );
  if (rows.length === 0) throw new Error(`${file} has no row of ${series} for ${area}.`);
  return rows;
}

/** The one row of a series in an excerpt that satisfies `isWanted`. */
export async function readRow(
  file: string,
  series: string,
  isWanted: (row: Observation) => boolean = () => true,
): Promise<Observation> {
  const [row, ...others] = (await readRows(file, series)).filter(isWanted);
  if (!row || others.length > 0) throw new Error(`${file} has no single such row of ${series}.`);
  return row;
}

/** The labels of the excerpt of the code lists. */
export function readLabels(): Labels {
  return parseStructure(readFixture('structure.xml')).labels;
}

export const numberValue = (value: number): ObsValue => ({ kind: 'number', value });

export const boundValue = (op: '<' | '<=' | '>' | '>=', bound: number): ObsValue => ({
  kind: 'bound',
  bound,
  op,
  text: `${op}${bound}`,
});

export const rangeValue = (text: string): ObsValue => ({ kind: 'range', text });

export const PLACEHOLDER: ObsValue = { kind: 'placeholder' };

/** A percentage at every total. `dims` replaces single categories. */
export function makeRow({
  dims = {},
  ...fields
}: Partial<Omit<Observation, 'dims'>> & {
  readonly dims?: Partial<Record<DimensionId, string>>;
} = {}): Observation {
  const totals = Object.fromEntries(DIMENSION_IDS.map((id) => [id, '_T']));
  return {
    area: '404',
    dims: { ...totals, ...dims } as Record<DimensionId, string>,
    nature: 'C',
    series: 'XX_TEST',
    status: 'A',
    unitCode: 'PT',
    unitMult: 0,
    updated: '2026-01-01',
    value: numberValue(1),
    year: 2020,
    ...fields,
  };
}
