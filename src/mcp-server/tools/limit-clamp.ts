/**
 * @fileoverview Count inputs: what a tool advertises, and what it serves when a caller asks for more.
 * @module mcp-server/tools/limit-clamp
 */

import { z } from '@cyanheads/mcp-ts-core';
import { readRegistrationConfig } from '@/config/server-config.js';

/** One count input. Declare it once per tool and pass it to both functions here. */
export interface CountSpec {
  /** The most the tool serves in one call. */
  readonly cap: number;
  readonly defaultValue: number;
  /** What is counted, as a full sentence: "Series to return." The default and the cap are added to it. */
  readonly description: string;
  /** The input's own name, for the notice. */
  readonly name: string;
}

/** What a requested count comes to. */
export interface ServedCount {
  /** Notice fragment naming the requested and the applied value. Present only when they differ. */
  readonly notice?: string;
  readonly value: number;
}

/**
 * Input schema of a count: an integer from 1, with its default. The cap becomes the schema's maximum
 * only under `SDG_CLAMP_LIMITS=false`. The setting is read when this is called, so call it while the
 * tool is being defined.
 */
export function countInput(spec: CountSpec): z.ZodDefault<z.ZodNumber> {
  const { cap, defaultValue, description } = spec;
  const count = z.number().int().min(1);
  return readRegistrationConfig().clampLimits
    ? count
        .default(defaultValue)
        .describe(
          `${description} Default ${defaultValue}; a value above ${cap} is served as ${cap}, and the notice says so.`,
        )
    : count
        .max(cap)
        .default(defaultValue)
        .describe(`${description} Default ${defaultValue}, at most ${cap}.`);
}

/** Applies the cap. */
export function serveCount(requested: number, spec: CountSpec): ServedCount {
  const { cap, name } = spec;
  return requested > cap
    ? {
        notice: `${name} ${requested} is above the most this tool serves, so ${cap} was applied.`,
        value: cap,
      }
    : { value: requested };
}
