/**
 * @fileoverview The M49 region and sub-region of a country, under the names the source gives them.
 * Pure over the bundled tables.
 * @module services/canvas/m49-regions
 */

import { COUNTRIES } from '@/data/m49.generated.js';
import { findArea } from '@/services/sdg/areas.js';

/** Where M49 puts a country. Both are null for a region, a group, and a place M49 puts nowhere. */
export type M49Regions = { readonly region: string | null; readonly sub_region: string | null };

const NOWHERE: M49Regions = { region: null, sub_region: null };

const nameOf = (m49: string | undefined): string | null =>
  (m49 !== undefined && findArea(m49)?.name) || null;

const regionsByCountry = new Map(
  COUNTRIES.map(({ m49, region, subRegion }): [string, M49Regions] => [
    m49,
    { region: nameOf(region), sub_region: nameOf(subRegion) },
  ]),
);

/** Takes the code without leading zeros. */
export const regionsOf = (m49: string): M49Regions => regionsByCountry.get(m49) ?? NOWHERE;
