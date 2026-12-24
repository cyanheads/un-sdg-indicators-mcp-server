/**
 * @fileoverview Registration of the tools that work on staged tables.
 *
 * Module contract: a tool that is turned off is listed for the operator, with the setting that turns
 * it on, and no client ever sees it. The settings are read when a tool is defined.
 *
 * @module mcp-server/tools/staging-gate
 */

import { type AnyToolDef, disabledTool } from '@cyanheads/mcp-ts-core';
import { readRegistrationConfig } from '@/config/server-config.js';

/** For a tool that is on whenever SQL staging is. */
export function whileStaging<Definition extends AnyToolDef>(definition: Definition): Definition {
  return readRegistrationConfig().stagingEnabled
    ? definition
    : disabledTool(definition, {
        reason: 'SQL staging is turned off in this deployment.',
        hint: 'CANVAS_PROVIDER_TYPE=duckdb',
      });
}

/** For `sdg_dataframe_drop`, which has a switch of its own besides. */
export function whileDropEnabled<Definition extends AnyToolDef>(
  definition: Definition,
): Definition {
  const { dataframeDropEnabled, stagingEnabled } = readRegistrationConfig();
  // With staging off its own switch would turn nothing on, so the hint has to name the other one.
  return stagingEnabled && !dataframeDropEnabled
    ? disabledTool(definition, {
        reason: 'Deleting staged tables is turned off in this deployment.',
        hint: 'SDG_DATAFRAME_DROP_ENABLED=true',
      })
    : whileStaging(definition);
}
