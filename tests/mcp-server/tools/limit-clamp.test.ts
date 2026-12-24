/**
 * @fileoverview Tests for count inputs: what the schema advertises and what is served, with
 * `SDG_CLAMP_LIMITS` on and off.
 * @module tests/mcp-server/tools/limit-clamp.test
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { runToolContract } from '@cyanheads/mcp-ts-core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type CountSpec, countInput, serveCount } from '@/mcp-server/tools/limit-clamp.js';

const LIMIT: CountSpec = {
  cap: 200,
  defaultValue: 20,
  description: 'Series to return.',
  name: 'limit',
};

/** The input as a client reads it from the tool list. */
const advertised = (): unknown =>
  z.toJSONSchema(z.object({ limit: countInput(LIMIT) }), { io: 'input' }).properties?.limit;

/** The value the handler gets, or `rejected`. */
function accept(limit: unknown): number | 'rejected' | undefined {
  const parsed = z.object({ limit: countInput(LIMIT) }).safeParse({ limit });
  return parsed.success ? parsed.data.limit : 'rejected';
}

/** A tool with one count, which says what it served. */
const createCounter = () =>
  tool('count_series', {
    description: 'Counts series.',
    input: z.object({ limit: countInput(LIMIT) }),
    output: z.object({ served: z.number().describe('Series served.') }),
    enrichment: { notice: z.string().optional().describe('What was changed.') },
    handler(input, ctx) {
      const { notice, value } = serveCount(input.limit, LIMIT);
      if (notice !== undefined) ctx.enrich.notice(notice);
      return { served: value };
    },
    format: ({ served }) => [{ type: 'text', text: `Served ${served}` }],
  });

const textOf = (content: readonly { readonly type: string }[]): string =>
  content.map((block) => ('text' in block ? block.text : '')).join('\n');

beforeEach(() => {
  vi.stubEnv('SDG_CLAMP_LIMITS', undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe.each([undefined, '', 'true', 'maybe'])('with SDG_CLAMP_LIMITS %j', (setting) => {
  beforeEach(() => {
    vi.stubEnv('SDG_CLAMP_LIMITS', setting);
  });

  it('the schema has a default and a minimum, and names the cap only in words', () => {
    const schema = advertised();
    expect(schema).toMatchObject({ default: 20, minimum: 1, type: 'integer' });
    expect(schema).not.toHaveProperty('maximum', 200);
    expect(schema).toHaveProperty('description', expect.stringMatching(/^Series to return\. /));
    expect(schema).toHaveProperty('description', expect.stringMatching(/\b20\b.*\b200\b/));
  });

  it.each([
    [undefined, 20],
    [1, 1],
    [200, 200],
    [201, 201],
    [1_000_000, 1_000_000],
  ])('%j reaches the tool as %d', (requested, value) => {
    expect(accept(requested)).toBe(value);
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 'all', null])(
    '%j is rejected',
    (requested) => {
      expect(accept(requested)).toBe('rejected');
    },
  );

  it('a count above the cap is served at the cap, and both surfaces say so', async () => {
    const result = await runToolContract(createCounter(), { limit: 5000 });
    expect(result.isError).not.toBe(true);
    expect(result.structuredContent).toMatchObject({
      served: 200,
      notice: expect.stringMatching(/\blimit\b.*\b5000\b.*\b200\b/),
    });
    expect(textOf(result.content)).toMatch(/Served 200/);
    expect(textOf(result.content)).toMatch(/\blimit\b.*\b5000\b.*\b200\b/);
  });

  it('a count at the cap is served without a notice', async () => {
    const result = await runToolContract(createCounter(), { limit: 200 });
    expect(result.structuredContent).toStrictEqual({ served: 200 });
  });
});

describe('with SDG_CLAMP_LIMITS off', () => {
  beforeEach(() => {
    vi.stubEnv('SDG_CLAMP_LIMITS', 'false');
  });

  it('the schema carries the cap as its maximum', () => {
    const schema = advertised();
    expect(schema).toMatchObject({ default: 20, maximum: 200, minimum: 1, type: 'integer' });
    expect(schema).toHaveProperty('description', expect.stringMatching(/\b20\b.*\b200\b/));
    expect(schema).not.toHaveProperty('description', expect.stringMatching(/served as/));
  });

  it.each([
    [undefined, 20],
    [1, 1],
    [200, 200],
    [201, 'rejected'],
    [0, 'rejected'],
    [1.5, 'rejected'],
  ])('%j comes to %j', (requested, outcome) => {
    expect(accept(requested)).toBe(outcome);
  });

  it('a count above the cap is an error that names the input and the cap', async () => {
    const result = await runToolContract(createCounter(), { limit: 5000 });
    expect(result.isError).toBe(true);
    expect(textOf(result.content)).toMatch(/\blimit\b/);
    expect(textOf(result.content)).toMatch(/\b200\b/);
  });
});

describe('the setting', () => {
  it('is read when the tool is defined, not when the module loads', () => {
    expect(accept(201)).toBe(201);
    vi.stubEnv('SDG_CLAMP_LIMITS', 'false');
    expect(accept(201)).toBe('rejected');
  });
});

describe('serveCount', () => {
  it.each([1, 199, 200])('serves %d as asked, without a notice', (requested) => {
    expect(serveCount(requested, LIMIT)).toStrictEqual({ value: requested });
  });

  it('names the input, the requested and the applied value above the cap', () => {
    const { notice, value } = serveCount(201, { ...LIMIT, name: 'rows_per_series' });
    expect(value).toBe(200);
    expect(notice).toContain('rows_per_series');
    expect(notice).toContain('201');
    expect(notice).toMatch(/\b200\b/);
  });
});
