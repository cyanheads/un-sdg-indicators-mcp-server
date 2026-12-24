/**
 * @fileoverview How large a SELECT is once every alias, subquery and common table expression is
 * written out where it is used, which is the form the engine plans, and how much text it builds from
 * one row. Pure.
 *
 * Module contract: an estimate that errs upwards. A name it cannot follow counts as every column in
 * reach. It has no size for a table used as a value, so it gives back the name.
 *
 * @module services/canvas/sql-size
 */

import {
  COPIES,
  KEEPS_WIDTH,
  TEXT_BUILDERS,
  TEXT_CUTS,
  TEXT_GROWTH,
  TEXT_TYPES,
  TEXT_WORK,
} from './sql-functions.js';

/** A node of the engine's parse tree. */
export type Node = Readonly<Record<string, unknown>>;

/** A part of a statement, written out. */
interface Part {
  /** Expressions in it. */
  readonly expressions: number;
  /** SELECTs and tables in it. */
  readonly sources: number;
  /** Characters in all the texts it builds from one row. */
  readonly texts: number;
  /** The size of every expression times its depth, together. */
  readonly work: number;
}

/** What stands behind one column. */
interface Cell {
  /** Expressions inside each other. */
  readonly depth: number;
  readonly expressions: number;
  /** Characters in the longest text it can hold. */
  readonly width: number;
  readonly work: number;
}

/** What the names in an expression can stand for. */
interface Reach {
  /** Every column in reach together. */
  readonly all: Cell;
  /** The columns that the FROM beside the expression has for certain, by name in lower case. */
  readonly certain: ReadonlySet<string>;
  /** Every column in reach, by name in lower case. */
  readonly columns: ReadonlyMap<string, Cell>;
  /** The columns of that FROM together, which are what a star stands for. */
  readonly row: Cell;
}

/** What a query, a table or a join hands to the query that reads it. */
interface Rows extends Part {
  /** The names that are columns whatever the engine makes of a star, in lower case. */
  readonly certain: ReadonlySet<string>;
  /** By name in lower case. */
  readonly columns: ReadonlyMap<string, Cell>;
  /** Of the value, where this is an expression. */
  readonly depth: number;
  /** All columns together. */
  readonly row: Cell;
  /** Of the value, where this is an expression. */
  readonly width: number;
}

/** The queries a WITH has named, by name in lower case. */
type Named = ReadonlyMap<string, Rows>;

/** What every value weighs at least. Numbers and dates are no longer than this as a text. */
const SHORT_CHARS = 50;

const EMPTY: Cell = { depth: 0, expressions: 0, width: 0, work: 0 };
const NOTHING: Rows = {
  ...EMPTY,
  certain: new Set(),
  columns: new Map(),
  row: EMPTY,
  sources: 0,
  texts: 0,
};

/** What the engine calls a subquery that has no name. */
const UNNAMED = /^unnamed_/;

/** The joins that hand on the columns of both sides. */
const WHOLE_JOINS: ReadonlySet<unknown> = new Set(['FULL', 'INNER', 'LEFT', 'RIGHT']);

/** Sizes a list of statements as `json_serialize_sql` returns them. */
export function sizeOf(
  statements: readonly unknown[],
  {
    stagedTables,
    tableColumns,
    tableNames,
  }: {
    /** The names of all staged tables, in lower case. */
    readonly stagedTables: ReadonlySet<string>;
    /** Those of every staged table, each with the characters of the longest text in it. */
    readonly tableColumns: ReadonlyMap<string, number>;
    /** What the statements call the tables they read, in lower case. */
    readonly tableNames: ReadonlySet<string>;
  },
): Part & {
  /** The first name that stands for a table where a value has to be. */
  readonly tableAsValue: string | undefined;
} {
  const cells = Array.from(tableColumns, ([name, longest]): [string, Cell] => [
    name.toLowerCase(),
    { depth: 1, expressions: 1, width: Math.max(longest, SHORT_CHARS), work: 1 },
  ]);
  const table: Rows = {
    ...NOTHING,
    certain: new Set(cells.map(([name]) => name)),
    columns: new Map(cells),
    row: {
      depth: 1,
      expressions: cells.length,
      width: cells.reduce((sum, [, { width }]) => sum + width, 0),
      work: cells.length,
    },
    sources: 1,
  };

  let tableAsValue: string | undefined;
  /** What an ORDER BY names alone, where the engine looks for an alias first. */
  const ordered = new Set<unknown>();
  const isTable = (ref: Node, { certain }: Reach): boolean => {
    const path = Array.isArray(ref.column_names) ? ref.column_names : [];
    const name = nameOf(path.at(-1));
    // What stands before a name is a table, and for a staged table it can be the database.
    if (path.length > 1) return stagedTables.has(name);
    return (tableNames.has(name) || UNNAMED.test(name)) && !certain.has(name) && !ordered.has(ref);
  };

  /** Any part of the tree. */
  const measure = (value: unknown, reach: Reach, named: Named): Rows => {
    if (Array.isArray(value)) return joined(value.map((item) => measure(item, reach, named)));
    if (!isNode(value)) return NOTHING;
    if (isQuery(value)) return measureQuery(value, reach, named);
    if (value.type === 'BASE_TABLE') {
      return renamed(named.get(nameOf(value.table_name)) ?? table, value.column_name_alias);
    }
    if (value.type === 'JOIN') {
      const { left, right, ...condition } = value;
      const first = measure(left, reach, named);
      // The second side can name the columns of the first.
      const sides = joined([first, measure(right, within(reach, first), named)]);
      const on = measure(Object.values(condition), within(reach, sides), named);
      const certain = WHOLE_JOINS.has(value.join_type) ? sides.certain : NOTHING.certain;
      return { ...sides, ...added(sides, on), certain };
    }
    if (value.class === 'COLUMN_REF') {
      if (isTable(value, reach)) tableAsValue ??= String(lastOf(value.column_names));
      return { ...NOTHING, ...cellOf(value.column_names, reach) };
    }
    // A column by its number, as in `SELECT #1`.
    if (value.class === 'POSITIONAL_REFERENCE') return { ...NOTHING, ...cellOf(undefined, reach) };
    if (value.class === 'CONSTANT') {
      return { ...NOTHING, depth: 1, expressions: 1, width: widthOf(value), work: 1 };
    }
    if (value.class === 'STAR') return measureStar(value, reach, named);
    const inside = measure(Object.values(value), reach, named);
    if (typeof value.class !== 'string') {
      const rows = renamed(inside, value.column_name_alias);
      // What else can stand in a FROM, such as a PIVOT, has other columns than what it reads.
      return typeof value.type !== 'string' || value.type === 'SUBQUERY'
        ? rows
        : { ...rows, certain: NOTHING.certain };
    }
    const copies = COPIES.get(value.function_name) ?? 1;
    // Each layer that the engine puts around the copies counts, too.
    const depth = inside.depth + copies ** 2;
    const expressions = inside.expressions * copies + 1;
    return {
      ...inside,
      ...built(value, inside),
      depth,
      expressions,
      work: inside.work * copies + expressions * depth,
    };
  };

  /** Its `columns` are those it gives another value or name than they have in the FROM. */
  const measureStar = (star: Node, reach: Reach, named: Named): Rows => {
    const { rename_list, replace_list, ...rest } = star;
    const columns = new Map<string, Cell>();
    const replaced = listOf(replace_list).map(({ key, value }) => {
      const part = measure(value, reach, named);
      keepLargest(columns, [[nameOf(key), part]]);
      return part;
    });
    for (const { key, value } of listOf(rename_list)) {
      const from = isNode(key) ? [key.column] : undefined;
      keepLargest(columns, [[nameOf(value), cellOf(from, reach)]]);
    }
    const inside = joined([measure(Object.values(rest), reach, named), ...replaced]);
    const { depth, expressions, width, work } = reach.row;
    return {
      ...added(inside, { expressions, sources: 0, texts: 0, work }),
      certain: NOTHING.certain,
      columns,
      depth: Math.max(inside.depth, depth),
      row: EMPTY,
      width: inside.width + width,
    };
  };

  const measureQuery = (query: Node, outer: Reach, before: Named): Rows => {
    const named = new Map(before);
    const { cte_map, from_table, select_list, ...rest } = query;
    for (const { key, value } of entriesOf(cte_map)) {
      named.set(nameOf(key), renamed(measure(value.query_node, outer, named), value.aliases));
    }
    // A set operation takes its names from one side and its values from all.
    if (!Array.isArray(select_list)) {
      return renamed(measure(Object.values(rest), outer, named), ['all']);
    }

    const source = measure(from_table, outer, named);
    const row = { ...source.row, expressions: Math.max(source.row.expressions, 1) };
    const reach = within(outer, { ...source, row });
    const certain = new Set<string>();
    const columns = new Map<string, Cell>();
    const aliases = new Set<string>();
    const items = select_list.filter(isNode).map((item) => {
      const part = measure(item, reach, named);
      const alias = nameOf(item.alias);
      if (item.class === 'STAR') {
        keepLargest(columns, source.columns);
        keepLargest(columns, part.columns);
      } else if (hasStar(item)) {
        // It gives each column another value under the name it has.
        keepLargest(
          columns,
          Array.from(source.columns.keys(), (name) => [name, part] as const),
        );
      }
      const name = alias || nameOf(lastOf(item.column_names));
      if (name) {
        keepLargest(columns, [[name, part]]);
        // The alias of a star is a pattern for names.
        if (item.class !== 'STAR') certain.add(name);
      }
      if (alias) {
        aliases.add(alias);
        // An alias can be named by what comes after it.
        keepLargest(reach.columns, [[alias, part]]);
      }
      return part;
    });
    for (const ref of orderedAlone(query)) {
      if (aliases.has(nameOf(lastOf(ref.column_names)))) ordered.add(ref);
    }
    const list = joined(items);
    const others = measure(Object.values(rest), reach, named);
    const { depth, expressions, width, work } = list;
    const whole = added(added(source, list), others);
    return {
      ...whole,
      certain,
      columns,
      depth,
      row: { depth, expressions, width, work },
      sources: whole.sources + 1,
      width,
    };
  };

  const nothing: Reach = { ...NOTHING, all: EMPTY };
  const { expressions, sources, texts, work } = measure(statements, nothing, new Map());
  return { expressions, sources, tableAsValue, texts, work };
}

/** What an expression can name when it stands beside `rows`, and `outer` is around both. */
const within = (
  outer: Reach,
  { certain, columns, row }: Rows,
): Reach & { readonly columns: Map<string, Cell> } => ({
  all: {
    depth: Math.max(outer.all.depth, row.depth),
    expressions: outer.all.expressions + row.expressions,
    width: outer.all.width + row.width,
    work: outer.all.work + row.work,
  },
  certain,
  columns: new Map([...outer.columns, ...columns]),
  row,
});

/** The names that an ORDER BY of this query has as whole expressions. */
const orderedAlone = ({ modifiers }: Node): readonly Node[] =>
  (Array.isArray(modifiers) ? modifiers : [])
    .flatMap(({ orders }: Node) => (Array.isArray(orders) ? orders : []))
    .map(({ expression }: Node) => expression)
    .filter(isNode)
    .filter(({ column_names }) => Array.isArray(column_names) && column_names.length === 1);

/** The arguments of a function call, in order. */
export const argumentsOf = ({ arguments: given }: Node): readonly Node[] =>
  (Array.isArray(given) ? given : []).map(({ expression }: Node) => expression).filter(isNode);

const isNode = (value: unknown): value is Node => typeof value === 'object' && value !== null;
const listOf = (value: unknown): readonly Node[] =>
  Array.isArray(value) ? value.filter(isNode) : [];

/** It is worked out once for each column, as with `upper(COLUMNS(*))`. The star of a subquery is not its own. */
function hasStar(expression: Node): boolean {
  const waiting: unknown[] = [expression];
  while (waiting.length > 0) {
    const value = waiting.pop();
    if (!isNode(value) || isQuery(value)) continue;
    if (value.class === 'STAR') return true;
    waiting.push(...Object.values(value));
  }
  return false;
}

/** A SELECT, or several put together. */
export const isQuery = ({ type }: Node): boolean =>
  typeof type === 'string' && type.endsWith('_NODE');

const nameOf = (value: unknown): string => (typeof value === 'string' ? value.toLowerCase() : '');
const lastOf = (value: unknown): unknown => (Array.isArray(value) ? value.at(-1) : undefined);

function cellOf(path: unknown, { all, columns }: Reach): Cell {
  const { depth, expressions, width, work } = columns.get(nameOf(lastOf(path))) ?? all;
  return {
    depth: Math.max(depth, 1),
    expressions: Math.max(expressions, 1),
    width: Math.max(width, SHORT_CHARS),
    work: Math.max(work, 1),
  };
}

const widthOf = ({ literal }: Node): number =>
  Math.max(SHORT_CHARS, isNode(literal) ? String(literal.text).length : 0);

/** The characters that a call such as `left(note, 200)` keeps, when a constant says how many. */
function cutTo(call: Node): number {
  const position = TEXT_CUTS.get(call.function_name);
  const count = position === undefined ? undefined : argumentsOf(call)[position];
  if (count?.class !== 'CONSTANT' || !isNode(count.literal)) return Number.POSITIVE_INFINITY;
  return count.literal.kind === 'INTEGER'
    ? Math.max(SHORT_CHARS, Number(count.literal.text))
    : Number.POSITIVE_INFINITY;
}

/** The text of a constant, when it is one. */
export const textOf = (node: Node | undefined): string | undefined =>
  node?.class === 'CONSTANT' && isNode(node.literal) && node.literal.kind === 'STRING'
    ? String(node.literal.text)
    : undefined;

/** The number of a constant, when it is a whole one. The engine takes `1_000` for a thousand. */
const countOf = (node: Node | undefined): number | undefined =>
  node?.class === 'CONSTANT' && isNode(node.literal) && node.literal.kind === 'INTEGER'
    ? Number(String(node.literal.text).replaceAll('_', ''))
    : undefined;

/** The most bytes that a letter has. */
const LETTER_BYTES = 4;
/** What a field shows at the most when it holds a number: the largest has 309 digits before its point. */
const FIELD_CHARS = 450;

/**
 * The characters that a call of `SET_BY_CONSTANT` writes, or those that a `replace` between
 * constants can. Undefined when no constant says it.
 *
 * @param width - Characters in all arguments together.
 */
export function lengthOf(call: Node, width: number): number | undefined {
  const [first, second, third] = argumentsOf(call);
  const count = countOf(second);
  switch (call.function_name) {
    case 'lpad':
    case 'rpad':
      return count === undefined ? undefined : count * LETTER_BYTES;
    case 'repeat':
      return count === undefined ? undefined : count * width;
    case 'format':
    case 'printf': {
      const pattern = textOf(first);
      // `%*d` and `{:{}}` take the width from a value.
      if (pattern === undefined || /%[^a-z%]*\*|\{[^{}]*\{/i.test(pattern)) return;
      const fields = pattern.match(/[%{]/g)?.length ?? 0;
      const widths = (pattern.match(/\d+/g) ?? []).reduce((sum, digits) => sum + Number(digits), 0);
      return pattern.length + widths + fields * Math.max(width, FIELD_CHARS);
    }
    case 'replace': {
      const from = textOf(second);
      const to = textOf(third);
      if (!from || to === undefined) return;
      return width * Math.max(1, Buffer.byteLength(to) / Buffer.byteLength(from));
    }
    default:
      return;
  }
}

/** The width of what an expression gives back, and the texts built so far. */
function built(node: Node, inside: Rows): Pick<Rows, 'texts' | 'width'> {
  const { texts, width } = inside;
  const name = node.function_name;
  if (node.class === 'CAST') {
    return isNode(node.type_expr) && TEXT_TYPES.has(nameOf(node.type_expr.type_name))
      ? { texts: texts + width, width }
      : { texts, width: SHORT_CHARS };
  }
  // A collation counts like a function that writes a text.
  if (TEXT_BUILDERS.has(name) || node.class === 'COLLATE') {
    // The separator stands between all the others.
    const growth = name === 'concat_ws' ? argumentsOf(node).length : (TEXT_GROWTH.get(name) ?? 1);
    const length = Math.max(
      lengthOf(node, width) ?? Math.min(width * growth, cutTo(node)),
      SHORT_CHARS,
    );
    return { texts: texts + length * (TEXT_WORK.get(name) ?? 1), width: length };
  }
  const isShort =
    typeof name === 'string'
      ? !KEEPS_WIDTH.has(name)
      : node.class === 'COMPARISON' || node.class === 'CONJUNCTION';
  // The parts of a CASE, a COALESCE and a subquery are texts that come out as they went in.
  return { texts, width: isShort ? SHORT_CHARS : width };
}

const added = (a: Part, b: Part): Part => ({
  expressions: a.expressions + b.expressions,
  sources: a.sources + b.sources,
  texts: a.texts + b.texts,
  work: a.work + b.work,
});

const deepest = (cells: readonly Cell[]): number =>
  cells.reduce((most, { depth }) => Math.max(most, depth), 0);

function joined(parts: readonly Rows[]): Rows {
  const certain = new Set(parts.flatMap((part) => [...part.certain]));
  const columns = new Map<string, Cell>();
  for (const part of parts) keepLargest(columns, part.columns);
  const total = (sizeIn: (part: Rows) => number): number =>
    parts.reduce((sum, part) => sum + sizeIn(part), 0);
  return {
    ...parts.reduce(added, NOTHING),
    certain,
    columns,
    depth: deepest(parts),
    row: {
      depth: deepest(parts.map(({ row }) => row)),
      expressions: total(({ row }) => row.expressions),
      width: total(({ row }) => row.width),
      work: total(({ row }) => row.work),
    },
    width: total(({ width }) => width),
  };
}

/** New names say nothing about the columns behind them, so none is kept. */
const renamed = (rows: Rows, names: unknown): Rows =>
  Array.isArray(names) && names.length > 0
    ? { ...rows, certain: NOTHING.certain, columns: new Map() }
    : rows;

function keepLargest(
  cells: Map<string, Cell>,
  others: Iterable<readonly [name: string, cell: Cell]>,
): void {
  for (const [name, { depth, expressions, width, work }] of others) {
    const known = cells.get(name) ?? EMPTY;
    cells.set(name, {
      depth: Math.max(known.depth, depth),
      expressions: Math.max(known.expressions, expressions),
      width: Math.max(known.width, width),
      work: Math.max(known.work, work),
    });
  }
}

/** The queries of a WITH, in order. */
const entriesOf = (map: unknown): { readonly key: unknown; readonly value: Node }[] =>
  (isNode(map) && Array.isArray(map.map) ? map.map : []).filter(
    (entry) => isNode(entry) && isNode(entry.value),
  );
