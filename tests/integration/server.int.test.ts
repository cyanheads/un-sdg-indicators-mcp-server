/**
 * @fileoverview Tests for `src/index.ts` as a running server: what a client is told and offered under
 * each setting, a whole piece of work over the wire, and the starts that must fail. One stdio process
 * for each configuration, over fake upstream hosts on 127.0.0.1.
 * @module tests/integration/server.int.test
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import packageJson from '../../package.json' with { type: 'json' };
import { PUBLISHED } from '../helpers/query-answers.js';
import {
  type ListedTool,
  type LocalHosts,
  openLocalHosts,
  type StdioServer,
  startServer,
} from '../helpers/stdio-server.js';
import { shareTools } from '../helpers/tool-services.js';

const DATA_TOOLS = [
  'sdg_get_area_profile',
  'sdg_query_data',
  'sdg_rank_countries',
  'sdg_search_indicators',
  'sdg_describe_indicator',
  'sdg_list_reference',
];
const SQL_TOOLS = ['sdg_dataframe_describe', 'sdg_dataframe_query'];

const SQL_SENTENCE =
  'sdg_query_data with stage true returns a canvas_id for SQL through sdg_dataframe_describe and sdg_dataframe_query; keep it, since nothing lists canvases.';

/** The most that each tool serves in one call. */
const CAPS = {
  sdg_dataframe_query: { limit: 5000 },
  sdg_describe_indicator: { limit: 24 },
  sdg_get_area_profile: { limit: 200, rows_per_series: 200 },
  sdg_list_reference: { limit: 1000 },
  sdg_query_data: { limit: 5000 },
  sdg_rank_countries: { limit: 250 },
  sdg_search_indicators: { limit: 251 },
} as const satisfies Record<string, Readonly<Record<string, number>>>;

const POVERTY = { areas: ['Kenya'], series: ['SI_POV_NAHC'] };

interface Staged {
  readonly staged: { readonly canvas_id: string; readonly table: string };
}

const hosts = shareTools(PUBLISHED);
let local: LocalHosts;

beforeAll(async () => {
  local = await openLocalHosts();
});

afterAll(async () => {
  await local.close();
});

/** One process for every test of the enclosing `describe`. Each of them waits until it is ready. */
function serve(env: Readonly<Record<string, string>>): { readonly server: StdioServer } {
  let server: StdioServer | undefined;
  beforeAll(() => {
    server = startServer({ ...local.env, ...env });
  });
  afterAll(async () => {
    await server?.stop();
  });
  return {
    get server() {
      if (!server) throw new Error('The server has not been started.');
      return server;
    },
  };
}

const namesOf = (tools: readonly ListedTool[]): string[] => tools.map(({ name }) => name);

const toolIn = (tools: readonly ListedTool[], name: string): ListedTool => {
  const tool = tools.find((one) => one.name === name);
  if (!tool) throw new Error(`There is no ${name}.`);
  return tool;
};

/** Settings left blank, as an install form leaves them, mean the same as none. */
describe('a server with every setting left blank', () => {
  const running = serve({
    CANVAS_PROVIDER_TYPE: '',
    SDG_CLAMP_LIMITS: '',
    SDG_DATAFRAME_DROP_ENABLED: '',
  });

  it('introduces itself by its machine name and the version of the package', async () => {
    const { instructions, serverInfo } = await running.server.introduce();
    expect(serverInfo).toMatchObject({
      name: 'un-sdg-indicators-mcp-server',
      title: 'un-sdg-indicators-mcp-server',
      version: packageJson.version,
    });
    expect(instructions).toMatch(
      /^Official figures from the UN Global SDG Indicators Database\. .* This server is independent of the United Nations\.$/,
    );
    expect(instructions).toContain(` ${SQL_SENTENCE} `);
  });

  it('offers eight tools, and says of each what it does to the world', async () => {
    const tools = await running.server.listTools();
    expect(namesOf(tools)).toEqual([...DATA_TOOLS, ...SQL_TOOLS]);
    for (const { annotations, name } of tools) {
      expect(annotations, name).toMatchObject({
        idempotentHint: true,
        openWorldHint: !SQL_TOOLS.includes(name),
        readOnlyHint: true,
      });
    }
  });

  it('serves its guide, and names it in the instructions', async () => {
    const uri = 'skill://un-sdg-indicators-guide/SKILL.md';
    const guide = await running.server.readResource(uri);
    expect(guide).toMatch(/^---\nname: un-sdg-indicators-guide\n/);
    expect(guide).toContain('## What an empty answer proves');
    expect((await running.server.introduce()).instructions).toContain(uri);
  });

  it('names no tool that it does not offer', async () => {
    const [{ instructions }, tools] = [
      await running.server.introduce(),
      await running.server.listTools(),
    ];
    // "The sdg_dataframe tools" are those that are offered.
    const named = new Set(
      `${instructions}${JSON.stringify(tools)}`.match(/\bsdg_[a-z_]+\b(?! tools\b)/g),
    );
    expect([...named].toSorted()).toEqual(namesOf(tools).toSorted());
  });

  it('offers staging where the figures are', async () => {
    const tool = toolIn(await running.server.listTools(), 'sdg_query_data');
    expect(tool.inputSchema.properties).toHaveProperty('stage');
    expect(tool.inputSchema.properties).toHaveProperty('canvas_id');
    expect(tool.outputSchema?.properties).toHaveProperty('staged');
    expect(tool.description).toMatch(/send stage true and use sdg_dataframe_query/);
  });

  it('says of each count what is served above the cap, and leaves the cap out of the schema', async () => {
    const tools = await running.server.listTools();
    for (const [name, counts] of Object.entries(CAPS)) {
      const { properties } = toolIn(tools, name).inputSchema;
      for (const [count, cap] of Object.entries(counts)) {
        // Only that of any whole number.
        expect(properties[count]?.maximum, `${name} ${count}`).toBe(Number.MAX_SAFE_INTEGER);
        expect(properties[count]?.description).toContain(
          `a value above ${cap} is served as ${cap}, and the notice says so`,
        );
      }
    }
  });

  it('asks the source nothing before a call needs it', async () => {
    await running.server.listTools();
    const { structuredContent } = await running.server.call('sdg_list_reference', {
      topic: 'goals',
    });
    expect(structuredContent).toMatchObject({ total: 17 });
    expect(hosts.sources.news()).toEqual([]);
  });

  it('takes a caller from figures to a join in SQL', async () => {
    const { server } = running;
    const water = await server.call<Staged>('sdg_query_data', {
      areas: ['Kenya'],
      limit: 1,
      series: ['SP_ACS_BSRVH2O'],
      stage: true,
    });
    const { canvas_id, table } = water.structuredContent.staged;
    expect(water.structuredContent).toMatchObject({
      rows: [{ value: 45.3600235, year: 2000 }],
      staged: { row_count: 4 },
      total: 4,
    });
    expect(water.content.map(({ text }) => text).join('\n')).toContain(`\`${canvas_id}\``);
    // The two settings lead here, and the requests are those of the published service.
    expect(hosts.sources.news()).toEqual(
      expect.arrayContaining([
        'version',
        'structure 1.26',
        'coverage ..............',
        'data ..SP_ACS_BSRVH2O.404...........',
      ]),
    );

    const toilets = await server.call<Staged>('sdg_query_data', {
      areas: ['Kenya'],
      canvas_id,
      series: ['SP_ACS_BSRVSAN'],
      stage: true,
    });
    expect(toilets.structuredContent.staged.canvas_id).toBe(canvas_id);
    const second = toilets.structuredContent.staged.table;

    const described = await server.call('sdg_dataframe_describe', { canvas_id });
    expect(described.structuredContent).toMatchObject({
      tables: [
        { name: table, row_count: 4, series: ['SP_ACS_BSRVH2O'] },
        { name: second, row_count: 2, series: ['SP_ACS_BSRVSAN'] },
      ],
    });

    const joined = await server.call('sdg_dataframe_query', {
      canvas_id,
      sql: `SELECT year, a.value AS water, b.value AS toilets FROM ${table} a JOIN ${second} b USING (m49, year) WHERE a.is_headline AND b.is_headline ORDER BY year`,
    });
    expect(joined.structuredContent).toEqual({
      columns: ['year', 'water', 'toilets'],
      row_count: 2,
      rows: [
        { toilets: 34.41336823, water: 58.15642548, year: 2015 },
        { toilets: 40.88496399, water: 65.59659576, year: 2024 },
      ],
    });
    expect(joined.content[0]?.text).toContain('| 2024 | 65.59659576 | 40.88496399 |');
  });

  it('reads definitions from the other host', async () => {
    hosts.sources.news();
    const { isError } = await running.server.call('sdg_describe_indicator', {
      id: 'SI_POV_NAHC',
      sections: [],
    });
    expect(isError).not.toBe(true);
    expect(hosts.sources.news()).toContain('report SI_POV_NAHC');
  });

  it('refuses a canvas that is not there, on both surfaces, before it asks the source', async () => {
    await running.server.call('sdg_query_data', { ...POVERTY, stage: true });
    hosts.sources.news();
    const refusal = await running.server.call('sdg_query_data', {
      areas: ['Mexico'],
      canvas_id: 'AAAAAAAAAA',
      series: ['SH_STA_MORT'],
      stage: true,
    });
    const hint = 'Send the call without canvas_id to start a new canvas.';
    expect(refusal.isError).toBe(true);
    expect(refusal.structuredContent).toMatchObject({
      error: { data: { reason: 'canvas_not_found', recovery: { hint } } },
    });
    expect(refusal.content[0]?.text).toContain(hint);
    expect(hosts.sources.news()).toEqual([]);
  });

  it('has no tool that deletes', async () => {
    const call = running.server.call('sdg_dataframe_drop', {
      canvas_id: 'AAAAAAAAAA',
      table: 'df_AAAAA_AAAAA',
    });
    await expect(call).rejects.toThrow(/sdg_dataframe_drop/);
  });
});

describe('a server with SDG_DATAFRAME_DROP_ENABLED=true', () => {
  const running = serve({ SDG_DATAFRAME_DROP_ENABLED: 'true' });

  it('offers the tool that deletes, marked as such, and no other text speaks of it', async () => {
    const [{ instructions }, tools] = [
      await running.server.introduce(),
      await running.server.listTools(),
    ];
    expect(namesOf(tools)).toEqual([...DATA_TOOLS, ...SQL_TOOLS, 'sdg_dataframe_drop']);
    const drop = toolIn(tools, 'sdg_dataframe_drop');
    expect(drop.annotations).toMatchObject({
      destructiveHint: true,
      idempotentHint: true,
      openWorldHint: false,
      readOnlyHint: false,
    });
    const others = tools.filter((tool) => tool !== drop);
    expect(`${instructions}${JSON.stringify(others)}`).not.toContain('sdg_dataframe_drop');
  });

  it('deletes a table on request', async () => {
    const { server } = running;
    const staged = await server.call<Staged>('sdg_query_data', { ...POVERTY, stage: true });
    const { canvas_id, table } = staged.structuredContent.staged;
    const dropped = await server.call('sdg_dataframe_drop', { canvas_id, table });
    expect(dropped.structuredContent).toEqual({ dropped: true, table });
    const described = await server.call('sdg_dataframe_describe', { canvas_id });
    expect(described.structuredContent).toMatchObject({ tables: [] });
  });
});

describe('a server with CANVAS_PROVIDER_TYPE=none', () => {
  // The other switch turns nothing on by itself.
  const running = serve({ CANVAS_PROVIDER_TYPE: 'none', SDG_DATAFRAME_DROP_ENABLED: 'true' });

  it('offers the six tools for figures, and nothing it says speaks of SQL or staging', async () => {
    const [{ instructions }, tools] = [
      await running.server.introduce(),
      await running.server.listTools(),
    ];
    expect(namesOf(tools)).toEqual(DATA_TOOLS);
    for (const text of [instructions, ...tools.map((tool) => JSON.stringify(tool))]) {
      expect(text).not.toMatch(/\bSQL\b|\bstag(?:e|ed|es|ing)\b|canvas|dataframe/i);
    }
    expect(instructions).toContain(
      'This database gives no on-track verdicts and no past releases. The first call can take about 15 seconds.',
    );
  });

  it('serves figures, and stages none for a caller that asks from memory', async () => {
    const plain = await running.server.call('sdg_query_data', POVERTY);
    expect(plain.structuredContent).toMatchObject({ outcome: 'ok', total: 8 });
    const asked = await running.server.call('sdg_query_data', { ...POVERTY, stage: true });
    expect(asked.content[0]?.text).not.toMatch(/canvas_id `|sdg_dataframe/);
    expect(asked.structuredContent).not.toHaveProperty('staged');
  });

  it.each([...SQL_TOOLS, 'sdg_dataframe_drop'])('has no %s to call', async (name) => {
    const call = running.server.call(name, { canvas_id: 'AAAAAAAAAA', sql: 'SELECT 1' });
    await expect(call).rejects.toThrow(name);
  });
});

describe('a server with SDG_CLAMP_LIMITS=false', () => {
  const running = serve({ SDG_CLAMP_LIMITS: 'false' });

  it('has the cap of each count in its schema', async () => {
    const tools = await running.server.listTools();
    for (const [name, counts] of Object.entries(CAPS)) {
      const { properties } = toolIn(tools, name).inputSchema;
      for (const [count, cap] of Object.entries(counts)) {
        expect(properties[count]?.maximum, `${name} ${count}`).toBe(cap);
        expect(properties[count]?.description).toContain(`at most ${cap}.`);
        expect(properties[count]?.description).not.toContain('is served as');
      }
    }
  });

  it('refuses a value above it', async () => {
    const refusal = await running.server.call('sdg_query_data', { ...POVERTY, limit: 5001 });
    expect(refusal.isError).toBe(true);
    expect(refusal.content[0]?.text).toMatch(/limit.*5000/s);
  });
});

describe('a process', () => {
  it('ends on SIGTERM without an error, and has written nothing but messages to stdout', async () => {
    const server = startServer(local.env);
    await server.call('sdg_query_data', { ...POVERTY, stage: true });
    const { code, strayLines } = await server.stop();
    expect({ code, strayLines }).toEqual({ code: 0, strayLines: [] });
  });

  it.each([
    ['SDG_SDMX_BASE_URL', 'http://data.un.org/WS/rest'],
    ['SDG_METADATA_BASE_URL', 'unstats.un.org'],
    ['SDG_CLAMP_LIMITS', 'maybe'],
    ['SDG_DATAFRAME_DROP_ENABLED', '2'],
    ['CANVAS_PROVIDER_TYPE', 'sqlite'],
  ])('does not start with %s=%s, and names the setting', async (name, value) => {
    const { code, stderr, strayLines } = await startServer({ ...local.env, [name]: value }).ended;
    expect(code).toBe(1);
    expect(stderr).toContain('Configuration error');
    expect(stderr).toContain(name);
    // A message for the operator, not a stack.
    expect(stderr).not.toMatch(/^\s+at /m);
    expect(strayLines).toEqual([]);
  });
});
