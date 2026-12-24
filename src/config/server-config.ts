/**
 * @fileoverview Environment variables of this server: the strict parse, and the early reads that
 * decide which tools and inputs are registered.
 * @module config/server-config
 */

import { z } from '@cyanheads/mcp-ts-core';
import { parseEnvConfig } from '@cyanheads/mcp-ts-core/config';

const CANVAS_PROVIDER_VARIABLE = 'CANVAS_PROVIDER_TYPE';

const LOOPBACK_HOSTS: readonly string[] = ['localhost', '127.0.0.1', '[::1]'];

const isUpstreamUrl = (value: string): boolean => {
  const url = URL.parse(value);
  // A bare `?` or `#` leaves `search` and `hash` empty, and would still swallow every path appended to it.
  if (!url || url.username || url.password || /[?#]/.test(value)) return false;
  return (
    url.protocol === 'https:' || (url.protocol === 'http:' && LOOPBACK_HOSTS.includes(url.hostname))
  );
};

/** A base URL that paths are appended to, hence no query, no fragment and no trailing slash. */
const upstreamUrl = z
  .string()
  .trim()
  .refine(
    isUpstreamUrl,
    'Must be an https:// URL (http:// only on localhost, 127.0.0.1 or [::1]) without credentials, a query or a fragment.',
  )
  .transform((url) => url.replace(/\/+$/, ''));

const ServerConfigSchema = z.object({
  clampLimits: z
    .stringbool()
    .default(true)
    .describe('Serve a count above its cap at the cap. False rejects it.'),
  dataframeDropEnabled: z.stringbool().default(false).describe('Register sdg_dataframe_drop.'),
  metadataBaseUrl: upstreamUrl
    .default('https://unstats.un.org/SDGMetadataAPI/api/Metadata/SDMXReport')
    .describe('Definitions service.'),
  sdmxBaseUrl: upstreamUrl.default('https://data.un.org/WS/rest').describe('Observation service.'),
});

/** The validated environment. */
export type ServerConfig = z.infer<typeof ServerConfigSchema>;

let _config: ServerConfig | undefined;

/** Parsed once. Called in `setup()`, so that an invalid variable stops startup and is named in the banner. */
export function getServerConfig(): ServerConfig {
  _config ??= parseEnvConfig(ServerConfigSchema, {
    clampLimits: 'SDG_CLAMP_LIMITS',
    dataframeDropEnabled: 'SDG_DATAFRAME_DROP_ENABLED',
    metadataBaseUrl: 'SDG_METADATA_BASE_URL',
    sdmxBaseUrl: 'SDG_SDMX_BASE_URL',
  });
  return _config;
}

/**
 * Tool modules read these while they are being imported, before any startup banner can report a bad
 * value. Each field therefore falls back to its default on its own, and the invalid value is
 * reported afterwards by `getServerConfig()`, or by the framework for the canvas provider.
 */
const RegistrationConfigSchema = z.object({
  canvasProvider: z.enum(['duckdb', 'none']).default('duckdb').catch('duckdb'),
  clampLimits: z.stringbool().default(true).catch(true),
  dataframeDropEnabled: z.stringbool().default(false).catch(false),
});

/** What shapes registration. */
export interface RegistrationConfig {
  /** A count above its cap is served at the cap. False puts the cap in the input schema instead. */
  readonly clampLimits: boolean;
  /** `sdg_dataframe_drop` is registered. Never true with staging off. */
  readonly dataframeDropEnabled: boolean;
  /** The dataframe tools are registered, and `sdg_query_data` takes `stage` and `canvas_id`. */
  readonly stagingEnabled: boolean;
}

/** Never throws, and right in whatever order modules load: it reads the environment, `.env` included, on every call. */
export function readRegistrationConfig(): RegistrationConfig {
  const { canvasProvider, clampLimits, dataframeDropEnabled } = parseEnvConfig(
    RegistrationConfigSchema,
    {
      canvasProvider: CANVAS_PROVIDER_VARIABLE,
      clampLimits: 'SDG_CLAMP_LIMITS',
      dataframeDropEnabled: 'SDG_DATAFRAME_DROP_ENABLED',
    },
  );
  const stagingEnabled = canvasProvider === 'duckdb';
  return {
    clampLimits,
    dataframeDropEnabled: dataframeDropEnabled && stagingEnabled,
    stagingEnabled,
  };
}

/** The framework leaves staging off, and otherwise allows 500 canvases that each last a day. */
const CANVAS_DEFAULTS: readonly (readonly [variable: string, value: string])[] = [
  [CANVAS_PROVIDER_VARIABLE, 'duckdb'],
  ['CANVAS_MAX_CANVASES_PER_TENANT', '100'],
  // Two hours.
  ['CANVAS_TTL_MS', '7200000'],
];

/**
 * Sets the framework's canvas variables that the operator left out. Called before `createApp()`,
 * which reads them.
 */
export function seedCanvasDefaults(): void {
  for (const [variable, value] of CANVAS_DEFAULTS) {
    const { set } = parseEnvConfig(z.object({ set: z.string().optional() }), { set: variable });
    if (set === undefined) process.env[variable] = value;
  }
}
