/**
 * @fileoverview Turns the place inputs of a tool, `area`, `areas` and `members_of`, into areas.
 *
 * Module contract:
 * - Pass the handler's `ctx` as the last argument. A miss that ends the call is thrown through its
 *   `ctx.fail`, so the code and the recovery text are the ones the tool declares, and a tool that
 *   leaves one of the reasons out does not compile. There is nothing to catch and nothing to check.
 * - Declare the reasons inline on the tool, each with `thrownBy: 'service'`, because the handler's own
 *   text does not show the throw. The message names the candidates with their M49 codes.
 * - One place (`area`): `resolveSingleArea`. It throws `ambiguous_area` or `unknown_area`.
 * - Places to read figures for (`areas` with `members_of`): `resolveAreaSelection`. `undefined` means
 *   that neither was given, which each tool answers in its own way. It throws the two reasons above,
 *   for `members_of` or when nothing at all could be settled, and `no_member_list`. Otherwise there is
 *   at least one area, and what was not settled is in `unresolved_areas`.
 * - Places beside a subject of their own (`areas` alone): `resolveAreaNames`. It never throws, because
 *   the rest of the answer does not depend on them.
 * - Blank entries are skipped, and a blank `members_of` or a list of blanks counts as not given.
 * - `resolved_areas` and `unresolved_areas` are the output fields of the same name, ready to return.
 *
 * @module mcp-server/tools/area-inputs
 */

import { z } from '@cyanheads/mcp-ts-core';
import type { McpError } from '@cyanheads/mcp-ts-core/errors';
import { membersOf, resolveArea, resolveAreaList } from '@/services/sdg/areas.js';
import type { ResolvedArea, UnresolvedArea } from '@/services/sdg/shapes.js';
import type { Area } from '@/services/sdg/types.js';

/** Why a place could not be settled. */
export type AreaMiss = 'ambiguous_area' | 'unknown_area';

/** A handler's `ctx`, seen only as the errors it can raise. */
export interface AreaContract<Reason extends string = AreaMiss> {
  readonly fail: (reason: Reason, message: string) => McpError;
}

/** Places from a list of names. */
export interface NamedAreas {
  /** In the order asked, each once. */
  readonly areas: readonly Area[];
  /** Only the inputs that differ from the label. */
  readonly resolved_areas: ResolvedArea[];
  readonly unresolved_areas: UnresolvedArea[];
}

/** Places from `areas` and `members_of` together. */
export interface AreaSelection extends NamedAreas {
  /** The places of `areas`, then the countries of `members_of` by name, each once. Never empty. */
  readonly areas: readonly Area[];
  /** What `members_of` names. Its own figure is not asked for: it is in `areas` only when named there. */
  readonly group?: Area;
  /** The places of the `areas` input alone, in the order asked, each once. */
  readonly named: readonly Area[];
}

/** Every country can be named in one call, as World in `members_of` names them all. */
const MAX_AREAS = 250;

/** The `areas` input. `purpose` is a full sentence on what the tool does with the places. */
export const areaListInput = (purpose: string, max = MAX_AREAS) =>
  z
    .array(z.string())
    .max(max)
    .optional()
    .describe(
      `${purpose} Names, ISO codes or M49 codes such as Kenya, KEN or 404, at most ${max}; sdg_list_reference with topic areas lists them. A name that fits no single place is listed in unresolved_areas.`,
    );

/** `resolved_from` is the input when it differs from the label, ready to spread into the output. */
export function resolveSingleArea(
  input: string,
  contract: AreaContract,
): { readonly area: Area; readonly resolved_from?: string } {
  if (input.trim() === '') throw contract.fail('unknown_area', 'area is blank.');
  const resolution = resolveArea(input);
  if (resolution.kind !== 'resolved') {
    const { candidates, kind: reason } = resolution;
    throw missOf([{ candidates, input, reason }], contract);
  }
  const { area, from } = resolution;
  return { area, ...(from !== undefined && { resolved_from: from }) };
}

export function resolveAreaNames(inputs: readonly string[] = []): NamedAreas {
  const { areas, renamed, unresolved } = resolveAreaList(inputs);
  return { areas, resolved_areas: [...renamed], unresolved_areas: [...unresolved] };
}

export function resolveAreaSelection(
  input: {
    readonly areas?: readonly string[] | undefined;
    readonly members_of?: string | undefined;
  },
  contract: AreaContract<AreaMiss | 'no_member_list'>,
): AreaSelection | undefined {
  const named = resolveAreaNames(input.areas);
  const wanted = input.members_of?.trim() ? input.members_of : undefined;
  if (wanted === undefined) {
    if (named.areas.length > 0) return { ...named, named: named.areas };
    if (named.unresolved_areas.length > 0) throw missOf(named.unresolved_areas, contract);
    return;
  }

  const group = resolveArea(wanted);
  if (group.kind !== 'resolved') {
    const { candidates, kind: reason } = group;
    throw missOf([{ candidates, input: wanted, reason }], contract, 'members_of ');
  }
  const members = membersOf(group.area.m49);
  if (!members) {
    throw contract.fail(
      'no_member_list',
      `members_of "${wanted}" is ${nameOf(group.area)}, which has no list of member countries. Name it in areas to get its own figures.`,
    );
  }
  const { from } = group;
  const isNew =
    from !== undefined && !named.resolved_areas.some((resolved) => resolved.input === from);
  return {
    ...named,
    areas: [...new Set([...named.areas, ...members])],
    group: group.area,
    named: named.areas,
    resolved_areas: [
      ...named.resolved_areas,
      ...(isNew ? [{ input: from, m49: group.area.m49, name: group.area.name }] : []),
    ],
  };
}

/** An input that led to no single place, as `resolveArea` or `resolveAreaList` reports it. */
export interface Miss {
  readonly candidates: readonly Pick<Area, 'm49' | 'name'>[];
  readonly input: string;
  readonly reason: UnresolvedArea['reason'];
}

/** One ambiguous name among the misses makes the whole ambiguous, because its candidates are the nearest way on. */
function missOf(misses: readonly Miss[], contract: AreaContract, field = ''): McpError {
  const isAmbiguous = misses.some(({ reason }) => reason === 'ambiguous');
  return contract.fail(
    isAmbiguous ? 'ambiguous_area' : 'unknown_area',
    misses.map((miss) => `${field}${describeMiss(miss)}`).join(' '),
  );
}

/** A sentence or two for an error message, raw. For a tool whose own reason covers a place it cannot settle. */
export function describeMiss({ candidates, input, reason }: Miss): string {
  const names = candidates.map(nameOf).join('; ');
  if (reason === 'ambiguous') return `"${input}" fits several places: ${names}.`;
  const miss = `"${input}" matches no place that has data.`;
  return names === '' ? miss : `${miss} Places with a similar name: ${names}.`;
}

const nameOf = ({ m49, name }: Pick<Area, 'm49' | 'name'>): string => `${name} (M49 ${m49})`;
