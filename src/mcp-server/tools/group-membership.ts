/**
 * @fileoverview What an answer says of who belongs to a region or group: the list it follows, and the
 * day that was read. Pure over the bundled tables.
 *
 * Module contract: every text is raw. The caller escapes it.
 *
 * @module mcp-server/tools/group-membership
 */

import { EXTRA_COUNTRIES } from '@/data/area-aliases.js';
import { GROUP_SOURCES } from '@/data/area-groups.js';
import type { GroupSourceRow } from '@/data/types.js';
import { listAreas, sourceOf, WORLD_M49 } from '@/services/sdg/areas.js';
import { listOf } from '@/services/sdg/english.js';
import type { Area } from '@/services/sdg/types.js';

/** Each source is named once, in the order they come. `group` is the one meant, where the answer is about more than that. */
export function membershipText(sources: readonly GroupSourceRow[], group?: string): string {
  const distinct = [...new Set(sources)];
  const byDay = Map.groupBy(distinct, ({ retrieved }) => retrieved);
  const parts = Array.from(
    byDay,
    ([day, read]) => `${listOf(read.map(({ name }) => name))} as read on ${day}`,
  );
  return `Membership${group === undefined ? '' : ` of ${group}`} follows ${listOf(parts)}. A recent change may not be in ${distinct.length === 1 ? 'it' : 'them'}.`;
}

/** World is no list of its own: it is the M49 table, and the countries that only the data has. */
function worldText(): string {
  const { name, retrieved } = sourceOf(WORLD_M49);
  const extra = listAreas().filter(({ m49 }) => EXTRA_COUNTRIES.some((row) => row.m49 === m49));
  return `World is every country and area of ${name} as read on ${retrieved}, and ${listOf(extra.map((area) => area.name))}, which only UNdata lists.`;
}

/** For a list of the countries of one group, or of the groups of one country. */
export function membershipOf(groups: readonly Area[]): string {
  return groups.every(({ m49 }) => m49 === WORLD_M49)
    ? worldText()
    : membershipText(groups.map(({ m49 }) => sourceOf(m49)));
}

/** For figures of the countries of a group. Nothing for World, which leaves none out. */
export function membershipOfFigures(group: Area | undefined): string | undefined {
  if (!group || group.m49 === WORLD_M49) return;
  return membershipText([sourceOf(group.m49)], group.name);
}

/** Every source with its link and date, and the groups that do not follow the M49 table. */
export function membershipSourcesText(): string {
  const { m49, ...others } = GROUP_SOURCES;
  const cite = ({ name, retrieved, url }: GroupSourceRow): string =>
    `${name} (${url}) as read on ${retrieved}`;
  const exceptions = Object.values(others).map((source) => {
    const groups = listAreas().filter((area) => sourceOf(area.m49) === source);
    return `${groups.map(({ name }) => name).join('; ')}: ${cite(source)}.`;
  });
  return [
    `Which countries belong to a region or group follows ${cite(m49)}, except for these.`,
    ...exceptions,
    worldText(),
  ].join(' ');
}
