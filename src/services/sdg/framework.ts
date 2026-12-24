/**
 * @fileoverview Lookups in the bundled indicator framework. They never wait for the catalogue.
 * @module services/sdg/framework
 */

import { GOALS, INDICATORS, TARGETS } from '@/data/framework.generated.js';
import type { GoalRow, IndicatorRow, TargetRow } from '@/data/types.js';
import { withoutEdgeMarks } from './fold.js';

const goals = new Map(GOALS.map((row) => [row.goal, row]));
const targets = new Map(TARGETS.map((row) => [row.target, row]));
const indicators = new Map(INDICATORS.map((row) => [row.indicator, row]));

/** `SDG target 6.A:`, `(6.a)` and `6.a` are one number, and so are `Indicator 3.B.1` and `3.b.1`. */
const normaliseNumber = (input: string): string =>
  withoutEdgeMarks(input)
    .toLowerCase()
    .replace(/^(?:sdg[^\p{L}\p{N}]*)?(?:(?:goal|target|indicator)[^\p{L}\p{N}]*)?/u, '');

export function findGoal(goal: number): GoalRow | undefined {
  return goals.get(goal);
}

/** Case, a leading "SDG" or "Target" and marks around the number do not matter. */
export function findTarget(input: string): TargetRow | undefined {
  return targets.get(normaliseNumber(input));
}

/** Case, a leading "SDG" or "Indicator" and marks around the number do not matter. */
export function findIndicator(input: string): IndicatorRow | undefined {
  return indicators.get(normaliseNumber(input));
}
