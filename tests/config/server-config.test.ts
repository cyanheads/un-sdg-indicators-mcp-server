/**
 * @fileoverview Tests for the environment variables: the strict parse, the early reads that shape
 * registration, and the canvas provider put in place when the operator names none.
 * @module tests/config/server-config.test
 */

import { parseConfig } from '@cyanheads/mcp-ts-core/config';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  readRegistrationConfig,
  type ServerConfig,
  seedCanvasDefaults,
} from '@/config/server-config.js';

const VARIABLES = [
  'CANVAS_PROVIDER_TYPE',
  'SDG_CLAMP_LIMITS',
  'SDG_DATAFRAME_DROP_ENABLED',
  'SDG_METADATA_BASE_URL',
  'SDG_SDMX_BASE_URL',
] as const;
type Variable = (typeof VARIABLES)[number];

const DEFAULTS: ServerConfig = {
  clampLimits: true,
  dataframeDropEnabled: false,
  metadataBaseUrl: 'https://unstats.un.org/SDGMetadataAPI/api/Metadata/SDMXReport',
  sdmxBaseUrl: 'https://data.un.org/WS/rest',
};

/** What an operator leaves behind who sets nothing, an unfilled install form included. */
const UNSET = [undefined, '', '   ', `\${user_config.value}`];

beforeAll(() => {
  // The first read of the environment loads a local `.env`. After it, the stubs below decide alone.
  readRegistrationConfig();
});

beforeEach(() => {
  for (const variable of VARIABLES) vi.stubEnv(variable, undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

/** The config is parsed once per process, so each start gets a module of its own. */
async function start(env: Partial<Record<Variable, string | undefined>> = {}) {
  for (const [variable, value] of Object.entries(env)) vi.stubEnv(variable, value);
  vi.resetModules();
  const { getServerConfig } = await import('@/config/server-config.js');
  return getServerConfig;
}

/** The error of a start that must fail. */
async function failStart(env: Partial<Record<Variable, string>>): Promise<Error> {
  const getServerConfig = await start(env);
  try {
    getServerConfig();
  } catch (error) {
    if (error instanceof Error) return error;
  }
  throw new Error(`The configuration was accepted: ${JSON.stringify(env)}.`);
}

describe('the configuration', () => {
  it('has a default for everything', async () => {
    expect((await start())()).toStrictEqual(DEFAULTS);
  });

  it.each(UNSET)('takes %j as not set, in every variable', async (value) => {
    const env = Object.fromEntries(VARIABLES.map((variable) => [variable, value]));
    expect((await start(env))()).toStrictEqual(DEFAULTS);
  });

  it('takes every variable', async () => {
    const getServerConfig = await start({
      SDG_CLAMP_LIMITS: 'false',
      SDG_DATAFRAME_DROP_ENABLED: 'true',
      SDG_METADATA_BASE_URL: 'https://metadata.example.org/reports',
      SDG_SDMX_BASE_URL: 'https://sdmx.example.org/rest',
    });
    expect(getServerConfig()).toStrictEqual({
      clampLimits: false,
      dataframeDropEnabled: true,
      metadataBaseUrl: 'https://metadata.example.org/reports',
      sdmxBaseUrl: 'https://sdmx.example.org/rest',
    });
  });

  it('is read once', async () => {
    const getServerConfig = await start({ SDG_CLAMP_LIMITS: 'false' });
    const first = getServerConfig();
    vi.stubEnv('SDG_CLAMP_LIMITS', 'true');
    expect(getServerConfig()).toBe(first);
    expect(first.clampLimits).toBe(false);
  });

  it('names every variable that is wrong, in one error', async () => {
    const error = await failStart({
      SDG_CLAMP_LIMITS: 'maybe',
      SDG_DATAFRAME_DROP_ENABLED: '2',
      SDG_METADATA_BASE_URL: 'metadata',
      SDG_SDMX_BASE_URL: 'ftp://data.un.org',
    });
    expect(error).toMatchObject({ code: JsonRpcErrorCode.ConfigurationError });
    for (const variable of VARIABLES.filter((name) => name !== 'CANVAS_PROVIDER_TYPE')) {
      expect(error.message).toContain(variable);
    }
  });
});

describe.each([
  ['SDG_CLAMP_LIMITS', 'clampLimits'],
  ['SDG_DATAFRAME_DROP_ENABLED', 'dataframeDropEnabled'],
] as const)('%s', (variable, field) => {
  it.each([
    ['true', true],
    ['1', true],
    ['yes', true],
    ['TRUE', true],
    ['false', false],
    ['0', false],
    ['no', false],
    ['off', false],
    ['False', false],
  ])('of %j is %s', async (value, expected) => {
    expect((await start({ [variable]: value }))()[field]).toBe(expected);
  });

  it.each(['maybe', '2', 'flase', 'null'])('of %j is refused by name', async (value) => {
    expect((await failStart({ [variable]: value })).message).toContain(variable);
  });
});

describe.each([
  ['SDG_SDMX_BASE_URL', 'sdmxBaseUrl'],
  ['SDG_METADATA_BASE_URL', 'metadataBaseUrl'],
] as const)('%s', (variable, field) => {
  it.each([
    ['https://mirror.example.org', 'https://mirror.example.org'],
    ['https://mirror.example.org/', 'https://mirror.example.org'],
    ['https://mirror.example.org/WS/rest///', 'https://mirror.example.org/WS/rest'],
    ['  https://mirror.example.org/WS/rest\n', 'https://mirror.example.org/WS/rest'],
    ['https://mirror.example.org:8443/WS', 'https://mirror.example.org:8443/WS'],
    ['http://localhost:8080/rest/', 'http://localhost:8080/rest'],
    ['http://127.0.0.1:8080', 'http://127.0.0.1:8080'],
    ['http://[::1]:8080/rest', 'http://[::1]:8080/rest'],
  ])('takes %j as %s', async (value, url) => {
    expect((await start({ [variable]: value }))()[field]).toBe(url);
  });

  it.each([
    ['plain http', 'http://data.un.org/WS/rest'],
    ['http on a private address', 'http://192.168.1.10/rest'],
    ['http on a name that starts like a loopback one', 'http://127.0.0.1.example.org'],
    ['http on a name that starts like localhost', 'http://localhost.example.org'],
    ['loopback only as the user name', 'http://localhost@data.un.org/WS/rest'],
    ['another scheme', 'file:///etc/hosts'],
    ['no scheme', 'data.un.org/WS/rest'],
    ['no host', 'https://'],
    ['a user name', 'https://reader@data.un.org/WS/rest'],
    ['a query', 'https://data.un.org/WS/rest?format=csv'],
    ['a fragment', 'https://data.un.org/WS/rest#data'],
    // With nothing after the mark, a path appended to the URL would still land behind it.
    ['an empty query', 'https://data.un.org/WS/rest?'],
    ['an empty fragment', 'https://data.un.org/WS/rest#'],
  ])('refuses a URL with %s', async (_, value) => {
    const error = await failStart({ [variable]: value });
    expect(error).toMatchObject({ code: JsonRpcErrorCode.ConfigurationError });
    expect(error.message).toContain(variable);
  });

  it('refuses credentials without repeating them', async () => {
    const error = await failStart({ [variable]: 'https://reader:hunter2@data.un.org/WS/rest' });
    expect(error.message).toContain(variable);
    expect(JSON.stringify({ ...error, message: error.message })).not.toContain('hunter2');
  });
});

describe('the early read', () => {
  it.each(UNSET)('takes %j as not set', (value) => {
    for (const variable of VARIABLES) vi.stubEnv(variable, value);
    expect(readRegistrationConfig()).toStrictEqual({
      clampLimits: true,
      dataframeDropEnabled: false,
      stagingEnabled: true,
    });
  });

  it('takes each variable on its own', () => {
    vi.stubEnv('SDG_CLAMP_LIMITS', 'false');
    expect(readRegistrationConfig()).toStrictEqual({
      clampLimits: false,
      dataframeDropEnabled: false,
      stagingEnabled: true,
    });
    vi.stubEnv('SDG_DATAFRAME_DROP_ENABLED', 'true');
    expect(readRegistrationConfig().dataframeDropEnabled).toBe(true);
    vi.stubEnv('CANVAS_PROVIDER_TYPE', 'none');
    expect(readRegistrationConfig().stagingEnabled).toBe(false);
  });

  it('never registers the drop tool with staging off', () => {
    vi.stubEnv('CANVAS_PROVIDER_TYPE', 'none');
    vi.stubEnv('SDG_DATAFRAME_DROP_ENABLED', 'true');
    expect(readRegistrationConfig()).toMatchObject({
      dataframeDropEnabled: false,
      stagingEnabled: false,
    });
  });

  it('never throws: a wrong value leaves its default and the other values in place', () => {
    vi.stubEnv('SDG_CLAMP_LIMITS', 'maybe');
    vi.stubEnv('SDG_DATAFRAME_DROP_ENABLED', 'true');
    vi.stubEnv('SDG_SDMX_BASE_URL', 'not a url');
    expect(readRegistrationConfig()).toStrictEqual({
      clampLimits: true,
      dataframeDropEnabled: true,
      stagingEnabled: true,
    });
    vi.stubEnv('SDG_CLAMP_LIMITS', 'false');
    vi.stubEnv('SDG_DATAFRAME_DROP_ENABLED', 'maybe');
    vi.stubEnv('CANVAS_PROVIDER_TYPE', 'sqlite');
    expect(readRegistrationConfig()).toStrictEqual({
      clampLimits: false,
      dataframeDropEnabled: false,
      stagingEnabled: true,
    });
  });

  it('leaves a wrong flag to the parse at startup, which reports it', async () => {
    vi.stubEnv('SDG_CLAMP_LIMITS', 'maybe');
    expect(readRegistrationConfig().clampLimits).toBe(true);
    expect((await failStart({ SDG_CLAMP_LIMITS: 'maybe' })).message).toContain('SDG_CLAMP_LIMITS');
  });

  it('leaves a wrong canvas provider to the framework, which reports it', () => {
    vi.stubEnv('CANVAS_PROVIDER_TYPE', 'sqlite');
    expect(readRegistrationConfig().stagingEnabled).toBe(true);
    expect(() => parseConfig()).toThrow('CANVAS_PROVIDER_TYPE');
  });
});

describe('the canvas limits', () => {
  it.each(UNSET)('are lower than those of the framework when they are %j', (value) => {
    vi.stubEnv('CANVAS_MAX_CANVASES_PER_TENANT', value);
    vi.stubEnv('CANVAS_TTL_MS', value);
    seedCanvasDefaults();
    expect(parseConfig().canvas).toMatchObject({ maxCanvasesPerTenant: 100, ttlMs: 7_200_000 });
  });

  it('are those of the operator when there are any', () => {
    vi.stubEnv('CANVAS_MAX_CANVASES_PER_TENANT', '7');
    vi.stubEnv('CANVAS_TTL_MS', '90000');
    seedCanvasDefaults();
    expect(parseConfig().canvas).toMatchObject({ maxCanvasesPerTenant: 7, ttlMs: 90_000 });
  });
});

describe('the canvas provider', () => {
  it.each(UNSET)('becomes duckdb when it is %j', (value) => {
    vi.stubEnv('CANVAS_PROVIDER_TYPE', value);
    seedCanvasDefaults();
    expect(process.env.CANVAS_PROVIDER_TYPE).toBe('duckdb');
    expect(parseConfig().canvas.providerType).toBe('duckdb');
  });

  it.each(['none', 'duckdb', 'sqlite'])('stays %s when the operator says so', (value) => {
    vi.stubEnv('CANVAS_PROVIDER_TYPE', value);
    seedCanvasDefaults();
    expect(process.env.CANVAS_PROVIDER_TYPE).toBe(value);
  });
});
