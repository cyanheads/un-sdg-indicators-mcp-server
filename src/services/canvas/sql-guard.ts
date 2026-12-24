/**
 * @fileoverview Refuses SQL whose result is not in proportion to the staged tables, before the engine
 * prepares it: functions that build a value or a list as large as an argument says, a few that no query
 * over figures needs, and statements that are far larger written out than they look.
 *
 * Module contract: it reads the engine's own parse of the statement, so quotes, capitals and comments
 * around a name make no difference. What the framework's gate refuses is left to that gate.
 *
 * @module services/canvas/sql-guard
 */

import { z } from '@cyanheads/mcp-ts-core';
import { type CanvasInstance, SQL_GATE_REASONS } from '@cyanheads/mcp-ts-core/canvas';
import { type McpError, validationError } from '@cyanheads/mcp-ts-core/errors';
import { sizeOf } from './sql-size.js';

interface Refusal {
  /** What does the same job, as a whole sentence. */
  readonly instead?: string;
  /** The one place where it is refused. Unset, it is refused everywhere. */
  readonly only?: 'in FROM' | 'outside FROM';
  readonly why: string;
}

/** An argument sets the size of what these build. For `format` and `printf` it stands in the pattern. */
const OUT_OF_PROPORTION = 'because a result has to stay in proportion to the tables';

const FORMATTED: Refusal = {
  why: OUT_OF_PROPORTION,
  instead: "concat(round(x, 1), '%') makes the same text.",
};
const PADDED: Refusal = {
  why: OUT_OF_PROPORTION,
  instead: "right(concat('00', x), 2) pads a short text.",
};
const LONG_TEXTS: Refusal = {
  why: 'because it is meant for short texts',
  instead: 'jaro_winkler_similarity compares two texts as well.',
};
const IDLE: Refusal = { why: 'because it only waits' };
/** In FROM these give rows a batch at a time, within the time limit and the row limit. */
const rowSource = (name: string): Refusal => ({
  why: OUT_OF_PROPORTION,
  only: 'outside FROM',
  instead: `It works in FROM, as in SELECT * FROM ${name}(2015, 2026).`,
});
/** In FROM these are macros of the engine, which call functions that are refused here. */
const HISTOGRAM_TABLE: Refusal = {
  why: OUT_OF_PROPORTION,
  only: 'in FROM',
  instead: 'In the SELECT list, histogram counts each value.',
};

const REFUSALS: ReadonlyMap<unknown, Refusal> = new Map<string, Refusal>([
  [
    'approx_top_k',
    {
      why: OUT_OF_PROPORTION,
      instead: 'Count with GROUP BY, and take the first with ORDER BY and LIMIT.',
    },
  ],
  ['array_resize', { why: OUT_OF_PROPORTION }],
  ['bitstring', { why: OUT_OF_PROPORTION }],
  ['bitstring_agg', { why: OUT_OF_PROPORTION }],
  ['combine_aggr', { why: OUT_OF_PROPORTION }],
  ['equi_width_bins', { why: OUT_OF_PROPORTION }],
  ['format', FORMATTED],
  ['generate_series', rowSource('generate_series')],
  ['histogram', HISTOGRAM_TABLE],
  ['histogram_values', HISTOGRAM_TABLE],
  ['json_pretty', { why: OUT_OF_PROPORTION }],
  ['list_resize', { why: OUT_OF_PROPORTION }],
  ['lpad', PADDED],
  ['printf', FORMATTED],
  ['range', rowSource('range')],
  ['repeat', { why: OUT_OF_PROPORTION }],
  ['repeat_row', { why: OUT_OF_PROPORTION }],
  ['rpad', PADDED],
  ['variant_bytes_to_variant', { why: OUT_OF_PROPORTION }],
  ['array_reduce', { why: OUT_OF_PROPORTION }],
  ['list_reduce', { why: OUT_OF_PROPORTION }],
  ['reduce', { why: OUT_OF_PROPORTION }],

  ['damerau_levenshtein', LONG_TEXTS],
  ['editdist3', LONG_TEXTS],
  ['levenshtein', LONG_TEXTS],

  ['pg_sleep', IDLE],
  ['sleep_ms', IDLE],

  ['json_serialize_plan', { why: 'because it returns how a query would run, not data' }],
  // Of these the engine reads a text as SQL or as the name of a function, which this check does not see.
  ['json_execute_serialized_sql', { why: 'because it runs SQL from a text' }],
  ['query', { why: 'because it runs SQL from a text' }],
  ['to_aggregate_state', { why: 'because it takes the name of a function from a text' }],
  ...['aggregate', 'array_aggr', 'array_aggregate', 'list_aggr', 'list_aggregate'].map(
    (name): [string, Refusal] => [
      name,
      {
        why: 'because it takes the name of a function from a text',
        instead: 'Use the function itself, such as list_sum or list_avg.',
      },
    ],
  ),
]);

/** CUBE makes two to the power of its columns, so six columns are the most. */
const MAX_GROUPINGS = 64;

/** Bounds on a statement with every alias, subquery and common table expression written out. */
const MAX_EXPRESSIONS = 10_000;
const MAX_SOURCES = 256;

/** The type of a node that changes data. A SELECT can have one in its WITH. */
const WRITE = /^([A-Z]+)_QUERY_NODE$/;
const READS: ReadonlySet<unknown> = new Set(['CTE', 'RECURSIVE_CTE', 'SELECT', 'SET_OPERATION']);

/** Setting this on an object does nothing, so a row would come back without the column. */
const LOST_NAME = '__proto__';

/** What `json_serialize_sql` returns. There are no statements when one of them is not a SELECT. */
const treeSchema = z.object({ statements: z.array(z.unknown()).default([]) });

/**
 * `tableColumns` are the columns of every staged table. A text that is not one SELECT passes here: the
 * framework's gate refuses it before it is prepared, and says why.
 */
export async function checkSql(
  instance: CanvasInstance,
  { sql, tableColumns }: { readonly sql: string; readonly tableColumns: readonly string[] },
  signal: AbortSignal,
): Promise<void> {
  // The engine reads no further than this character, and would report an error in SQL that was not sent.
  if (sql.includes('\0')) throw refuse('The SQL holds a NUL character.', 'invalidSql');

  const { rows } = await instance.query(
    `SELECT json_serialize_sql('${sql.replaceAll("'", "''")}')::VARCHAR AS tree`,
    { signal },
  );
  const { statements } = treeSchema.parse(JSON.parse(String(rows[0]?.tree)));
  let groupings = 0;
  for (const { inFrom, node } of nodesOf(statements)) {
    if (Object.entries(node).some(([key, value]) => value === LOST_NAME && key !== 'text')) {
      throw refuse(`The name ${LOST_NAME} cannot be used here. Choose another.`, 'invalidSql');
    }
    const write = WRITE.exec(String(node.type))?.[1];
    if (write && !READS.has(write)) {
      throw refuse(`${write} is refused, because a query may only read.`, 'nonSelectStatement');
    }
    const refusal = REFUSALS.get(node.function_name);
    if (refusal && refusal.only !== (inFrom ? 'outside FROM' : 'in FROM')) {
      const { instead = 'Leave it out.', why } = refusal;
      throw refuse(
        `The function ${node.function_name} is refused, ${why}.`,
        'deniedFunction',
        instead,
      );
    }
    if (Array.isArray(node.group_sets)) groupings += node.group_sets.length;
    if (groupings > MAX_GROUPINGS) {
      throw refuse(
        `A query may group in ${MAX_GROUPINGS} ways, and this one has more.`,
        'invalidSql',
        'Name the groupings you need with GROUPING SETS.',
      );
    }
  }

  const { expressions, sources } = sizeOf(statements, tableColumns);
  if (expressions > MAX_EXPRESSIONS || sources > MAX_SOURCES) {
    throw refuse(
      `Written out in full, the query has more than ${expressions > MAX_EXPRESSIONS ? `${MAX_EXPRESSIONS} expressions` : `${MAX_SOURCES} SELECTs and tables`}.`,
      'invalidSql',
      'Use earlier columns and common table expressions fewer times, or split the work over several queries.',
    );
  }
}

const refuse = (message: string, reason: keyof typeof SQL_GATE_REASONS, hint?: string): McpError =>
  validationError(message, {
    reason: SQL_GATE_REASONS[reason],
    ...(hint !== undefined && { recovery: { hint } }),
  });

/** Every object in the parse tree, and whether it is the function that a FROM reads. */
function* nodesOf(
  tree: unknown,
): Generator<{ inFrom: boolean; node: Readonly<Record<string, unknown>> }> {
  const waiting = [{ inFrom: false, value: tree }];
  for (let next = waiting.pop(); next; next = waiting.pop()) {
    const { inFrom, value } = next;
    if (typeof value !== 'object' || value === null) continue;
    const node = value as Readonly<Record<string, unknown>>;
    yield { inFrom, node };
    for (const [key, child] of Object.entries(node)) {
      waiting.push({ inFrom: node.type === 'TABLE_FUNCTION' && key === 'function', value: child });
    }
  }
}
