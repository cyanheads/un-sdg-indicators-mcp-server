/**
 * @fileoverview Places: names to areas, kinds, and who belongs to a region or group. Pure over the
 * bundled tables.
 *
 * Module contract: covers exactly the areas of `SOURCE_AREAS`, so an area found here has data for some
 * series. A miss is a value; which misses are errors is the tool's decision.
 *
 * @module services/sdg/areas
 */

import { AMBIGUOUS_NAMES, AREA_ALIASES, EXTRA_COUNTRIES } from '@/data/area-aliases.js';
import { AREA_GROUPS } from '@/data/area-groups.js';
import { COUNTRIES, SOURCE_AREAS } from '@/data/m49.generated.js';
import { closest, editsAllowed } from './closest.js';
import { foldText } from './fold.js';
import type { ResolvedArea, UnresolvedArea } from './shapes.js';
import type { Area, AreaKind, AreaResolution } from './types.js';

/** What a list of place names comes to. */
export interface AreaListResolution {
  /** In the order asked, each area once. */
  readonly areas: readonly Area[];
  /** Only the inputs that differ from the label. */
  readonly renamed: readonly ResolvedArea[];
  readonly unresolved: readonly UnresolvedArea[];
}

const WORLD = '1';
const LEAST_DEVELOPED = '199';
const LANDLOCKED = '432';
const SMALL_ISLANDS = '722';

/** How many places a miss names. */
const MAX_CANDIDATES = 10;

const byName = new Intl.Collator('en').compare;

const isoCodes = new Map([...COUNTRIES, ...EXTRA_COUNTRIES].map((row) => [row.m49, row]));

/** Country codes per region and group. World is left out, being every country. */
const memberCodes = new Map<string, Set<string>>();

for (const row of COUNTRIES) {
  const memberOf = [
    row.region,
    row.subRegion,
    row.intermediateRegion,
    row.ldc ? LEAST_DEVELOPED : undefined,
    row.lldc ? LANDLOCKED : undefined,
    row.sids ? SMALL_ISLANDS : undefined,
  ];
  for (const area of memberOf) {
    if (area === undefined) continue;
    const codes = memberCodes.get(area) ?? new Set<string>();
    memberCodes.set(area, codes.add(row.m49));
  }
}

const expand = (codes: readonly string[]): string[] =>
  codes.flatMap((code) => [...(memberCodes.get(code) ?? [code])]);

for (const { m49, members } of AREA_GROUPS) {
  if (!members) continue;
  memberCodes.set(
    m49,
    new Set(expand(members.of)).difference(new Set(expand(members.except ?? []))),
  );
}

const groupKinds = new Map<string, AreaKind>([
  [LEAST_DEVELOPED, 'group'],
  [LANDLOCKED, 'group'],
  [SMALL_ISLANDS, 'group'],
  ...AREA_GROUPS.map(({ m49, kind }) => [m49, kind] as const),
]);

function kindOf(m49: string): AreaKind {
  if (isoCodes.has(m49)) return 'country';
  return groupKinds.get(m49) ?? (m49 === WORLD || memberCodes.has(m49) ? 'region' : 'other');
}

const allAreas: readonly Area[] = SOURCE_AREAS.map(({ m49, name }) => {
  const iso = isoCodes.get(m49);
  return { name, m49, ...(iso && { iso2: iso.iso2, iso3: iso.iso3 }), kind: kindOf(m49) };
}).sort((a, b) => byName(a.name, b.name));

const areasByCode = new Map(allAreas.map((area) => [area.m49, area]));

/** For the hand-written tables, whose codes all hold data. */
function bundledArea(m49: string): Area {
  const area = areasByCode.get(m49);
  if (!area) throw new Error(`The bundled tables name area ${m49}, which holds no data.`);
  return area;
}

const areasByIso = new Map<string, Area>();
for (const area of allAreas) {
  if (area.iso2 && area.iso3) areasByIso.set(area.iso2, area).set(area.iso3, area);
}

const ambiguousNames = new Map(
  AMBIGUOUS_NAMES.map(({ name, candidates }) => [foldText(name), candidates.map(bundledArea)]),
);

const areasByAlias = new Map(
  AREA_ALIASES.map(({ alias, m49 }) => [foldText(alias), bundledArea(m49)]),
);

const areasByLabel = new Map<string, Area>([
  ...COUNTRIES.flatMap(({ m49, names }) => {
    const area = areasByCode.get(m49);
    return area ? Object.values(names).map((name) => [foldText(name), area] as const) : [];
  }),
  ...allAreas.map((area) => [foldText(area.name), area] as const),
]);

const allNames = [...areasByLabel, ...areasByAlias];

/** Every name an area goes by, as words. The shortest come first, so the closest fit is met first. */
const wordsOfNames = allNames
  .map(([name, area]) => ({ area, words: new Set(name.split(' ')) }))
  .sort((a, b) => a.words.size - b.words.size || byName(a.area.name, b.area.name));

/** Areas with every word of the input in one of their names, closest first. */
function candidatesFor(folded: string): readonly Area[] {
  if (folded === '') return [];
  const wanted = new Set(folded.split(' '));
  const found = wordsOfNames.filter(({ words }) => wanted.isSubsetOf(words));
  return [...new Set(found.map(({ area }) => area))];
}

/** Areas with a name a letter or two from the input, closest first. */
const misspeltAs = (folded: string): readonly Area[] => [
  ...new Set(
    closest(folded, allNames, ([name]) => name, editsAllowed(folded)).map(([, area]) => area),
  ),
];

/** "the US" is `US`, and "Philippines (the)", as ISO 3166 writes it, is `Philippines`. */
const withoutArticle = (name: string): string =>
  name.replace(/^the /i, '').replace(/ ?\(the\)$/i, '');

/** Names, ISO codes or an M49 code with or without leading zeros. */
export function resolveArea(input: string): AreaResolution {
  const asked = input.trim();
  const resolved = (area: Area): AreaResolution => ({
    kind: 'resolved',
    area,
    ...(asked !== area.name && { from: input }),
  });

  if (/^\d+$/.test(asked)) {
    const area = findArea(asked);
    return area ? resolved(area) : { kind: 'unknown', candidates: [] };
  }

  const name = withoutArticle(asked);
  const folded = foldText(name);
  const ambiguous = ambiguousNames.get(folded);
  if (ambiguous) return { kind: 'ambiguous', candidates: ambiguous };

  const area =
    // ASCII letters only: upper-casing turns some others into a pair, `ß` into the code `SS`.
    (/^[a-z]{2,3}$/i.test(name) ? areasByIso.get(name.toUpperCase()) : undefined) ??
    areasByAlias.get(folded) ??
    areasByLabel.get(folded);
  if (area) return resolved(area);
  const candidates = new Set([...candidatesFor(folded), ...misspeltAs(folded)]);
  return { kind: 'unknown', candidates: [...candidates].slice(0, MAX_CANDIDATES) };
}

/** The place an input settles on, or else every place it could mean, closest first. For a list, which has room for all. */
export function areasCalled(input: string): readonly Area[] {
  const found = resolveArea(input);
  if (found.kind === 'resolved') return [found.area];
  if (found.kind === 'ambiguous') return found.candidates;
  return candidatesFor(foldText(withoutArticle(input.trim())));
}

/** Blank entries are skipped. */
export function resolveAreaList(inputs: readonly string[]): AreaListResolution {
  const areas = new Set<Area>();
  const renamed: ResolvedArea[] = [];
  const unresolved: UnresolvedArea[] = [];
  for (const input of new Set(inputs)) {
    if (input.trim() === '') continue;
    const resolution = resolveArea(input);
    if (resolution.kind !== 'resolved') {
      unresolved.push({ input, reason: resolution.kind, candidates: [...resolution.candidates] });
      continue;
    }
    const { area, from } = resolution;
    areas.add(area);
    if (from !== undefined) renamed.push({ input: from, name: area.name, m49: area.m49 });
  }
  return { areas: [...areas], renamed, unresolved };
}

/** Takes the code with or without leading zeros. */
export function findArea(m49: string): Area | undefined {
  return areasByCode.get(m49.replace(/^0+/, ''));
}

/** All of them, by name. */
export function listAreas(): readonly Area[] {
  return allAreas;
}

/** The countries of a region or group, by name. Undefined when it has no member list, as for a country. World has all 250. */
export function membersOf(m49: string): readonly Area[] | undefined {
  if (m49 === WORLD) return allAreas.filter((area) => area.kind === 'country');
  const codes = memberCodes.get(m49);
  return codes && allAreas.filter((area) => codes.has(area.m49));
}
