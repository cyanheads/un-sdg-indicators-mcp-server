/**
 * @fileoverview Rows to stage: published figures in the shape of a staged table.
 * @module tests/helpers/staged-rows
 */

import type { StagedRow } from '@/services/canvas/canvas-store.js';
import { findArea } from '@/services/sdg/areas.js';
import { categoryLabel, hasValue, notesOf, toFigure, unitOf } from '@/services/sdg/figures.js';
import { categoryOf } from '@/services/sdg/headline.js';
import { parseObservations } from '@/services/sdg/sdmx-parse.js';
import {
  type BreakdownName,
  DIMENSION_IDS,
  DIMENSION_NAMES,
  type Observation,
  TOTAL,
} from '@/services/sdg/types.js';
import { readFixture, readLabels } from './fixtures.js';

/** Kenya's national poverty rate for 2021, from `kenya.csv`. `fields` replaces single columns. */
export const makeStagedRow = (fields: Partial<StagedRow> = {}): StagedRow => ({
  series: 'SI_POV_NAHC',
  title: 'Proportion of population living below the national poverty line (%)',
  indicator: '1.2.1',
  area: 'Kenya',
  m49: '404',
  iso3: 'KEN',
  area_kind: 'country',
  year: 2021,
  period_covered: null,
  value: 38.6,
  value_text: null,
  value_scaled: null,
  lower: null,
  upper: null,
  unit: 'Percentage',
  base_period: null,
  nature: 'country adjusted',
  status: null,
  sex: 'Total',
  age: 'Total',
  location: 'Total',
  wealth: 'Total',
  education: 'Total',
  occupation: 'Total',
  place: 'Total',
  category: 'Total',
  disability: 'Total',
  activity: 'Total',
  product: 'Total',
  is_headline: true,
  source: 'Poverty and Inequality Platform, World Bank',
  note: null,
  updated: '2026-04-09',
  ...fields,
});

/** The row for one year each, from 2000 on. */
export const makeStagedRows = (
  count: number,
  fields: Partial<StagedRow> = {},
): readonly StagedRow[] =>
  Array.from({ length: count }, (_, index) => makeStagedRow({ year: 2000 + index, ...fields }));

/** Every figure of an excerpt, or those of some series, in the order of the source. */
export async function readStagedRows(
  file: string,
  ...series: readonly string[]
): Promise<readonly StagedRow[]> {
  const labels = readLabels();
  const wanted = (row: Observation) => series.length === 0 || series.includes(row.series);
  const rows = (await parseObservations(readFixture(file))).filter(
    (row) => hasValue(row) && wanted(row),
  );
  if (rows.length === 0) throw new Error(`${file} has no figure of ${series.join(' or ')}.`);

  return rows.map((row) => {
    const { basePeriod, dims, source, updated } = row;
    const place = findArea(row.area);
    if (!place) throw new Error(`${row.area} is not a place of the source.`);
    const figure = toFigure(row, labels);
    const categories = Object.fromEntries(
      DIMENSION_IDS.map((id) => {
        const category = categoryOf(row, id);
        return [
          DIMENSION_NAMES[id],
          category === TOTAL ? 'Total' : categoryLabel(id, category, labels),
        ];
      }),
    ) as Record<BreakdownName, string>;
    return {
      series: row.series,
      title: null,
      indicator: null,
      area: place.name,
      m49: place.m49,
      iso3: place.iso3 ?? null,
      area_kind: place.kind,
      year: figure.year,
      period_covered: figure.period_covered ?? null,
      value: figure.value,
      value_text: figure.value_text ?? null,
      value_scaled: figure.value_scaled ?? null,
      lower: figure.lower ?? null,
      upper: figure.upper ?? null,
      unit: unitOf(row, labels),
      base_period: basePeriod ?? null,
      nature: figure.nature ?? null,
      status: figure.status ?? null,
      ...categories,
      is_headline: DIMENSION_IDS.every((id) => dims[id] === TOTAL),
      source: source ?? null,
      note: notesOf(row).join('\n') || null,
      updated,
    };
  });
}
