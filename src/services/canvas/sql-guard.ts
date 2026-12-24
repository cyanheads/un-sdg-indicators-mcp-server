/**
 * @fileoverview Checks a SQL statement before the engine prepares it, so that its result stays in
 * proportion to the staged tables: which functions and casts it uses and where, and how large it is
 * once it is written out.
 *
 * Module contract: it reads the engine's own parse of the statement, so quotes, capitals and comments
 * around a name make no difference. What is no function of the engine's, such as a file in FROM, is
 * left to the framework's gate.
 *
 * @module services/canvas/sql-guard
 */

import { z } from '@cyanheads/mcp-ts-core';
import { type CanvasInstance, SQL_GATE_REASONS } from '@cyanheads/mcp-ts-core/canvas';
import { type McpError, validationError } from '@cyanheads/mcp-ts-core/errors';
import { closest, editsAllowed } from '@/services/sdg/closest.js';
import {
  CAST_TYPES,
  COLLECTED,
  FUNCTION_NAMES,
  FUNCTIONS,
  INSTEAD,
  LIST,
  LIST_TAKERS,
  QUANTILES,
  ROW_SOURCES,
  SET_BY_CONSTANT,
  TEXT_BUILDERS,
  TEXT_TYPES,
  WITHOUT_COUNT,
} from './sql-functions.js';
import { argumentsOf, isQuery, lengthOf, type Node, sizeOf, textOf } from './sql-size.js';

/** CUBE makes two to the power of its columns, so six columns are the most. */
const MAX_GROUPINGS = 64;

/** Bounds on a statement with every alias, subquery and common table expression written out. */
const MAX_EXPRESSIONS = 10_000;
const MAX_SOURCES = 64;
/** A sum of 190 columns comes to this. */
const MAX_WORK = 5_000_000;
/** Characters in all the texts built from one row. */
const MAX_TEXT_CHARS = 40_000;

/** The type of a node that changes data. A SELECT can have one in its WITH. */
const WRITE = /^([A-Z]+)_QUERY_NODE$/;
const READS: ReadonlySet<unknown> = new Set(['CTE', 'RECURSIVE_CTE', 'SELECT', 'SET_OPERATION']);

/** Levels of the parse tree. Each function inside another takes three. */
const MAX_LEVELS = 1_000;

/** What `json_serialize_sql` returns. There are no statements when one of them is not a SELECT. */
const treeSchema = z.object({ statements: z.array(z.unknown()).default([]) });

/**
 * A text that is not one SELECT passes here: the framework's gate refuses it before it is prepared, and
 * says why.
 */
export async function checkSql(
  instance: CanvasInstance,
  {
    sql,
    stagedTables,
    tableColumns,
  }: {
    readonly sql: string;
    /** The names of all staged tables, in lower case. */
    readonly stagedTables: ReadonlySet<string>;
    /** Those of every staged table, each with the characters of the longest text in it. */
    readonly tableColumns: ReadonlyMap<string, number>;
  },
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
  const wholeColumns = new Set(outermostSelects(statements).flatMap(collectedColumns));
  const takenLists = new Set<unknown>();
  const comparedRows = new Set<unknown>();
  for (const { inFrom, inRecursion, inSized, level, node } of nodesOf(statements)) {
    if (level > MAX_LEVELS) throw tooLarge(TOO_DEEP);
    if (inSized && node.class === 'STAR') {
      throw refuse(
        `The function ${inSized} is only run on one column at a time.`,
        'deniedFunction',
        'Write one call for each column you need.',
      );
    }
    const write = WRITE.exec(String(node.type))?.[1];
    if (write && !READS.has(write)) {
      throw refuse(`${write} is refused, because a query may only read.`, 'nonSelectStatement');
    }
    if (LIST_TAKERS.has(node.function_name)) {
      for (const given of argumentsOf(node)) takenLists.add(given);
    }
    // The names in COLUMNS(['year', 'value']).
    if (node.class === 'STAR') takenLists.add(node.expr);
    for (const side of comparedIn(node)) comparedRows.add(side);
    // As in (m49, year) IN (SELECT m49, max(year) ...).
    if (!(node.function_name === 'row' && comparedRows.has(node))) {
      checkCall(node, {
        inFrom,
        isTaken: takenLists.has(node),
        isWholeColumn: wholeColumns.has(node),
      });
    }
    checkCast(node);
    if (inRecursion && buildsText(node)) {
      throw refuse(
        'A recursive query is refused when it builds a text.',
        'deniedFunction',
        'Let it count, and build the text in the SELECT that reads it.',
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
  for (const select of outermostSelects(statements)) checkAliases(select);

  const { expressions, sources, tableAsValue, texts, work } = sizeOf(statements, {
    stagedTables,
    tableColumns,
    tableNames: tableNames(statements),
  });
  if (tableAsValue !== undefined) {
    // `sizeOf` measures columns, and has no size for a whole row.
    throw refuse(
      `The name ${tableAsValue} belongs to a table, so it cannot be used as a value.`,
      'invalidSql',
      'Name a column, or select whole rows with *. A table needs a name that none of its columns has.',
    );
  }
  const excess =
    expressions > MAX_EXPRESSIONS
      ? `has more than ${MAX_EXPRESSIONS} expressions`
      : sources > MAX_SOURCES
        ? `has more than ${MAX_SOURCES} SELECTs and tables`
        : texts > MAX_TEXT_CHARS
          ? `builds texts of more than ${MAX_TEXT_CHARS} characters from one row`
          : work > MAX_WORK
            ? TOO_DEEP
            : undefined;
  if (excess) throw tooLarge(excess);
}

const TOO_DEEP = 'has too many expressions inside each other';

const tooLarge = (excess: string): McpError =>
  refuse(
    `Written out in full, the query ${excess}.`,
    'invalidSql',
    'Use earlier columns and common table expressions fewer times, cut long texts first, as in left(note, 200), or split the work over several queries.',
  );

/** Refuses a call to a function that is not listed, or that is not listed for this place or these arguments. */
function checkCall(
  node: Node,
  {
    inFrom,
    isTaken,
    isWholeColumn,
  }: {
    readonly inFrom: boolean;
    /** It is an argument of a function that takes a list. */
    readonly isTaken: boolean;
    readonly isWholeColumn: boolean;
  },
): void {
  if (node.class === 'LAMBDA') {
    throw refuse(
      'Lambdas are refused, because a result has to stay in proportion to the tables.',
      'deniedFunction',
      ROWS_NOT_LISTS,
    );
  }
  const name = node.function_name;
  if (typeof name !== 'string') return;
  if (!(inFrom ? ROW_SOURCES : FUNCTIONS).has(name)) {
    throw refuse(
      `The function ${name} is refused, because only those that keep a result in proportion to the tables are run.`,
      'deniedFunction',
      insteadOf(name, inFrom),
    );
  }

  const given = argumentsOf(node);
  if (isCollected(node) && !isWholeColumn) {
    throw refuse(
      `The function ${name} ${COLLECTED.has(name) ? 'collects a whole column' : 'gives a list here'}, so it is only run as a column of the outermost SELECT.`,
      'deniedFunction',
      COLLECTED.has(name)
        ? 'Do the rest of the work on rows, with GROUP BY and window functions, and collect last. For one value of a group, use first(value ORDER BY year) or arg_max(value, year).'
        : `Ask for one quantile at a time, as in ${name}(value, 0.9).`,
    );
  }
  if (given.length > (WITHOUT_COUNT.get(name) ?? given.length)) {
    throw refuse(
      `The function ${name} is only run without a number of values.`,
      'deniedFunction',
      'For the first few of each group, use QUALIFY row_number() OVER (PARTITION BY m49 ORDER BY value) <= 3.',
    );
  }
  if (name === LIST && !(isTaken && given.every(isConstant))) {
    throw refuse(
      'A list is only run when it holds constants, and inside unnest, histogram or a quantile.',
      'deniedFunction',
      `Write x IN (1, 2) to compare with several values. ${ROWS_NOT_LISTS}`,
    );
  }
  const sized = SET_BY_CONSTANT.get(name);
  if (sized && lengthOf(node, 0) === undefined) {
    throw refuse(
      `The function ${name} is only run with its ${sized.what === 'length' ? 'length written as a number' : 'pattern written out, widths included'}.`,
      'deniedFunction',
      `Write it as in ${sized.as}.`,
    );
  }
  if (name === 'replace' ? lengthOf(node, 0) === undefined : !replacesBriefly(name, given)) {
    throw refuse(
      `The function ${name} is only run with constants, and ${name === 'replace' ? 'with a text to look for' : 'with a new text of at most one character'}.`,
      'deniedFunction',
      "To put a longer text in place of a value, use CASE WHEN area = 'UK' THEN 'United Kingdom' ELSE area END.",
    );
  }
}

const ROWS_NOT_LISTS =
  'Work on rows in place of lists: unnest, GROUP BY and window functions do the same.';

function insteadOf(name: string, inFrom: boolean): string {
  const instead = INSTEAD.get(name);
  if (instead) return instead;
  if (inFrom) {
    return 'Read the staged tables, which sdg_dataframe_describe lists, or rows from range, generate_series or unnest.';
  }
  if (/^(?:array|list|map|struct)_/.test(name)) return ROWS_NOT_LISTS;
  const [near] = closest(name, FUNCTION_NAMES, (known) => known, editsAllowed(name));
  return near
    ? `Did you mean ${near}?`
    : 'Use aggregates, window functions, arithmetic, and text functions such as concat, lower and substring.';
}

function checkCast(node: Node): void {
  if (node.class !== 'CAST' || !isNode(node.type_expr)) return;
  const name = String(node.type_expr.type_name);
  if (CAST_TYPES.has(name.toLowerCase())) return;
  throw refuse(
    `A cast to ${name} is refused.`,
    'deniedFunction',
    'Cast to a number, VARCHAR, BOOLEAN, DATE or TIMESTAMP.',
  );
}

/** What a comparison compares, and what is looked for in a list or a subquery. */
function comparedIn(node: Node): readonly unknown[] {
  switch (node.class) {
    case 'BETWEEN':
      return [node.input, node.lower, node.upper];
    case 'COMPARISON':
      return [node.left, node.right];
    case 'OPERATOR':
      return /^COMPARE_(?:NOT_)?IN$/.test(String(node.type)) && Array.isArray(node.children)
        ? node.children
        : [];
    case 'SUBQUERY':
      return [node.child];
    default:
      return [];
  }
}

/** Every name that a FROM gives to a table, in lower case. */
function tableNames(statements: readonly unknown[]): ReadonlySet<string> {
  const names = new Set<string>();
  for (const { node } of nodesOf(statements)) {
    if (typeof node.type !== 'string' || node.class !== undefined) continue;
    // Without new names for its columns, the alias of counted rows is the name of their one column.
    const isColumn =
      node.type === 'TABLE_FUNCTION' &&
      node.with_ordinality === 'WITHOUT_ORDINALITY' &&
      !(Array.isArray(node.column_name_alias) && node.column_name_alias.length > 0);
    // An alias takes the place of the name.
    const name = isColumn ? undefined : node.alias || node.table_name;
    if (typeof name === 'string' && name !== '') names.add(name.toLowerCase());
  }
  return names;
}

const buildsText = (node: Node): boolean =>
  TEXT_BUILDERS.has(node.function_name) ||
  (node.class === 'CAST' &&
    isNode(node.type_expr) &&
    TEXT_TYPES.has(String(node.type_expr.type_name).toLowerCase()));

const isConstant = (node: Node): boolean =>
  node.class === 'CONSTANT' || (node.function_name === '-' && argumentsOf(node).every(isConstant));

/** A pattern can match at every letter, so what `regexp_replace` puts there is one character. */
function replacesBriefly(name: string, [, pattern, replacement]: readonly Node[]): boolean {
  if (name !== 'regexp_replace') return true;
  const to = textOf(replacement);
  return textOf(pattern) !== undefined && to !== undefined && Buffer.byteLength(to) <= 1;
}

/** The SELECTs whose rows are the result: one, or those that a UNION puts together. */
function outermostSelects(statements: readonly unknown[]): Node[] {
  const waiting = statements.map((statement) => (isNode(statement) ? statement.node : undefined));
  const selects: Node[] = [];
  while (waiting.length > 0) {
    const node = waiting.pop();
    if (!isNode(node)) continue;
    if (Array.isArray(node.select_list)) selects.push(node);
    else if (node.type === 'SET_OPERATION_NODE' && Array.isArray(node.children)) {
      waiting.push(...node.children);
    }
  }
  return selects;
}

/** It gives back a column in one value, or several values in a list. */
const isCollected = (node: Node): boolean =>
  COLLECTED.has(node.function_name) ||
  (QUANTILES.has(node.function_name) &&
    argumentsOf(node).some(({ function_name }) => function_name === LIST));

/** The columns of a SELECT that are nothing but a collected column. */
const collectedColumns = ({ select_list }: Node): Node[] =>
  (Array.isArray(select_list) ? select_list : [])
    .filter(isNode)
    .filter((item) => item.class === 'FUNCTION' && isCollected(item));

/** An alias stands for its whole expression wherever the SELECT that sets it names it again. */
function checkAliases(select: Node): void {
  const aliases = new Map(
    collectedColumns(select).flatMap(({ alias }) =>
      typeof alias === 'string' && alias !== '' ? [[alias.toLowerCase(), alias]] : [],
    ),
  );
  if (aliases.size === 0) return;
  // An order may name the column, since it needs no second copy.
  const { cte_map, from_table, modifiers, ...parts } = select;
  for (const { node } of nodesOf(parts)) {
    if (node.class !== 'COLUMN_REF' || !Array.isArray(node.column_names)) continue;
    const alias = aliases.get(String(node.column_names.at(-1)).toLowerCase());
    if (alias === undefined) continue;
    throw refuse(
      `The column ${alias} collects a whole column, so nothing else in the query can use it.`,
      'deniedFunction',
      'Give it a name that no other expression uses.',
    );
  }
}

const isNode = (value: unknown): value is Node => typeof value === 'object' && value !== null;

const refuse = (message: string, reason: keyof typeof SQL_GATE_REASONS, hint?: string): McpError =>
  validationError(message, {
    reason: SQL_GATE_REASONS[reason],
    ...(hint !== undefined && { recovery: { hint } }),
  });

/** One object of the parse tree. */
interface Place {
  /** It is the function that a FROM reads. */
  readonly inFrom: boolean;
  /** A recursive query holds it. */
  readonly inRecursion: boolean;
  /** The function around it that writes a text as long as a constant says, in the same query. */
  readonly inSized: string | undefined;
  /** Objects and arrays around it. */
  readonly level: number;
  readonly node: Node;
}

/** Every object in the parse tree, each before those inside it. */
function* nodesOf(tree: unknown): Generator<Place> {
  const waiting: (Omit<Place, 'node'> & { readonly value: unknown })[] = [
    { inFrom: false, inRecursion: false, inSized: undefined, level: 0, value: tree },
  ];
  for (let next = waiting.pop(); next; next = waiting.pop()) {
    const { inFrom, level, value } = next;
    if (!isNode(value)) continue;
    const inRecursion = next.inRecursion || value.type === 'RECURSIVE_CTE_NODE';
    const sized = SET_BY_CONSTANT.has(value.function_name)
      ? String(value.function_name)
      : undefined;
    const inSized = isQuery(value) ? undefined : (sized ?? next.inSized);
    yield { inFrom, inRecursion, inSized, level, node: value };
    for (const [key, child] of Object.entries(value)) {
      waiting.push({
        inFrom: value.type === 'TABLE_FUNCTION' && key === 'function',
        inRecursion,
        inSized,
        level: level + 1,
        value: child,
      });
    }
  }
}
