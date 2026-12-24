/**
 * @fileoverview Tests for the gates of the dataframe tools: under each combination of the two
 * settings, which tool is on, and which setting the operator is told to change for one that is off.
 * @module tests/mcp-server/tools/staging-gate.test
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { readRegistrationConfig } from '@/config/server-config.js';
import { whileDropEnabled, whileStaging } from '@/mcp-server/tools/staging-gate.js';

const definition = tool('sdg_example', {
  description: 'An example.',
  input: z.object({}),
  output: z.object({}),
  handler: () => ({}),
  format: () => [{ type: 'text', text: '' }],
});

/** The setting that turns a tool on, or undefined for one that is on. The gate adds it to the definition. */
const settingFor = (gated: object): string | undefined =>
  /"hint":"([^"]+)"/.exec(JSON.stringify(gated))?.[1];

beforeAll(() => {
  // The first read of the environment loads a local `.env`. After it, the stubs below decide alone.
  readRegistrationConfig();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('the gates', () => {
  const STAGING = 'CANVAS_PROVIDER_TYPE=duckdb';
  const DROP = 'SDG_DATAFRAME_DROP_ENABLED=true';

  it.each([
    [undefined, undefined, undefined, DROP],
    ['', '', undefined, DROP],
    ['duckdb', 'false', undefined, DROP],
    ['duckdb', 'true', undefined, undefined],
    ['none', 'false', STAGING, STAGING],
    // Its own switch would turn nothing on here.
    ['none', 'true', STAGING, STAGING],
  ])(
    'with the engine %s and dropping %s name %s and %s',
    (engine, dropping, forStaging, forDrop) => {
      vi.stubEnv('CANVAS_PROVIDER_TYPE', engine);
      vi.stubEnv('SDG_DATAFRAME_DROP_ENABLED', dropping);
      expect(settingFor(whileStaging(definition))).toBe(forStaging);
      expect(settingFor(whileDropEnabled(definition))).toBe(forDrop);
    },
  );

  it('leave the definition that they are given as it was', () => {
    vi.stubEnv('CANVAS_PROVIDER_TYPE', 'none');
    whileStaging(definition);
    vi.stubEnv('CANVAS_PROVIDER_TYPE', 'duckdb');
    expect(whileStaging(definition)).toBe(definition);
    expect(settingFor(definition)).toBeUndefined();
  });
});
