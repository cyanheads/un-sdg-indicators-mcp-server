/**
 * @fileoverview The selected rows of an `sdg_query_data` call as rows of a SQL table. Pure.
 * @module mcp-server/tools/query-data-staging
 */

import type { StagedRow } from '@/services/canvas/canvas-store.js';
import { notesOf, toFigure, unitOf } from '@/services/sdg/figures.js';
import { TOTAL_WORD } from '@/services/sdg/headline.js';
import type { Breakdown } from '@/services/sdg/shapes.js';
import type { BreakdownName, Labels } from '@/services/sdg/types.js';
import type { SelectedRow } from './query-data-selection.js';

/** One table row per figure, in the given order. Nothing is cut. */
export function toStagedRows(rows: readonly SelectedRow[], labels: Labels): StagedRow[] {
  return rows.map(({ line, observation }) => {
    const { area, breakdown, series } = line;
    const figure = toFigure(observation, labels);
    return {
      series: series.info.code,
      title: series.info.title,
      indicator: series.indicator,
      area: area.name,
      m49: area.m49,
      iso3: area.iso3 ?? null,
      area_kind: area.kind,
      year: figure.year,
      period_covered: figure.period_covered ?? null,
      value: figure.value,
      value_text: figure.value_text ?? null,
      value_scaled: figure.value_scaled ?? null,
      lower: figure.lower ?? null,
      upper: figure.upper ?? null,
      unit: unitOf(observation, labels),
      base_period: observation.basePeriod ?? null,
      nature: figure.nature ?? null,
      status: figure.status ?? null,
      ...categoryColumns(breakdown),
      is_headline: line.isHeadline,
      source: observation.source ?? null,
      note: notesOf(observation).join('\n') || null,
      updated: observation.updated,
    };
  });
}

/** `breakdown` leaves out a dimension at its total, and a column of the table is never NULL there. */
const categoryColumns = ({
  activity = TOTAL_WORD,
  age = TOTAL_WORD,
  category = TOTAL_WORD,
  disability = TOTAL_WORD,
  education = TOTAL_WORD,
  location = TOTAL_WORD,
  occupation = TOTAL_WORD,
  place = TOTAL_WORD,
  product = TOTAL_WORD,
  sex = TOTAL_WORD,
  wealth = TOTAL_WORD,
}: Breakdown): Record<BreakdownName, string> => ({
  activity,
  age,
  category,
  disability,
  education,
  location,
  occupation,
  place,
  product,
  sex,
  wealth,
});
