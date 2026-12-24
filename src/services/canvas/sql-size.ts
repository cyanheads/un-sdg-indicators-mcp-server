/**
 * @fileoverview How large a SELECT is once every alias, subquery and common table expression is
 * written out where it is used, which is the form the engine plans. Pure.
 *
 * Module contract: an estimate that errs upwards. A name it cannot follow counts as a whole row.
 *
 * @module services/canvas/sql-size
 */

/** A node of the engine's parse tree. */
type Node = Readonly<Record<string, unknown>>;

/** A part of a statement, written out. */
interface Part {
  /** Expressions in it. */
  readonly expressions: number;
  /** SELECTs and tables in it. */
  readonly sources: number;
}

/** What a query, a table or a join hands to the query that reads it. */
interface Rows extends Part {
  /** Expressions behind each column, by name in lower case. */
  readonly columns: ReadonlyMap<string, number>;
  /** Expressions behind all columns together. */
  readonly row: number;
}

/** The queries a WITH has named, by name in lower case. */
type Named = ReadonlyMap<string, Rows>;

const NOTHING: Rows = { columns: new Map(), expressions: 0, row: 0, sources: 0 };

/** Sizes a list of statements as `json_serialize_sql` returns them. `tableColumns` are those of every staged table. */
export function sizeOf(statements: unknown, tableColumns: readonly string[]): Part {
  const table: Rows = {
    columns: new Map(tableColumns.map((name) => [name.toLowerCase(), 1])),
    expressions: 0,
    row: tableColumns.length,
    sources: 1,
  };

  /** Any part of the tree. `from` holds the columns it can name. */
  const measure = (value: unknown, from: Rows, named: Named): Rows => {
    if (Array.isArray(value)) return joined(value.map((item) => measure(item, from, named)));
    if (!isNode(value)) return NOTHING;
    if (typeof value.type === 'string' && value.type.endsWith('_NODE')) {
      return measureQuery(value, from, named);
    }
    if (value.type === 'BASE_TABLE') {
      return renamed(named.get(nameOf(value.table_name)) ?? table, value.column_name_alias);
    }
    if (value.type === 'JOIN') {
      const { left, right, ...condition } = value;
      const sides = joined([measure(left, from, named), measure(right, from, named)]);
      return { ...sides, ...added(sides, measure(Object.values(condition), sides, named)) };
    }
    if (value.class === 'COLUMN_REF') return ofSize(sizeOfColumn(value.column_names, from));
    const inside = measure(Object.values(value), from, named);
    if (value.class === 'STAR') return ofSize(inside.expressions + from.row);
    return typeof value.class === 'string'
      ? { ...inside, expressions: inside.expressions + 1 }
      : renamed(inside, value.column_name_alias);
  };

  const measureQuery = (query: Node, outer: Rows, before: Named): Rows => {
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
    /** What an expression can name: a column of the source, or an alias set before it. */
    const names = new Map([...outer.columns, ...source.columns]);
    const reach = { ...source, columns: names, row: Math.max(source.row, 1) };
    const columns = new Map<string, number>();
    const items = select_list.filter(isNode).map((item) => {
      const part = measure(item, reach, named);
      const alias = nameOf(item.alias);
      if (item.class === 'STAR') keepLargest(columns, source.columns);
      const name = alias || nameOf(lastOf(item.column_names));
      if (name) keepLargest(columns, [[name, part.expressions]]);
      if (alias) keepLargest(names, [[alias, part.expressions]]);
      return part;
    });
    const list = joined(items);
    const others = measure(Object.values(rest), reach, named);
    return {
      columns,
      expressions: source.expressions + list.expressions + others.expressions,
      row: list.expressions,
      sources: source.sources + list.sources + others.sources + 1,
    };
  };

  return measure(statements, NOTHING, new Map());
}

const isNode = (value: unknown): value is Node => typeof value === 'object' && value !== null;
const nameOf = (value: unknown): string => (typeof value === 'string' ? value.toLowerCase() : '');
const lastOf = (value: unknown): unknown => (Array.isArray(value) ? value.at(-1) : undefined);
const ofSize = (expressions: number): Rows => ({ ...NOTHING, expressions });

const sizeOfColumn = (path: unknown, { columns, row }: Rows): number =>
  Math.max(columns.get(nameOf(lastOf(path))) ?? row, 1);

const added = (a: Part, b: Part): Part => ({
  expressions: a.expressions + b.expressions,
  sources: a.sources + b.sources,
});

function joined(parts: readonly Rows[]): Rows {
  const columns = new Map<string, number>();
  for (const part of parts) keepLargest(columns, part.columns);
  const row = parts.reduce((sum, part) => sum + part.row, 0);
  return { ...parts.reduce(added, NOTHING), columns, row };
}

/** New names say nothing about the columns behind them, so none is kept. */
const renamed = (rows: Rows, names: unknown): Rows =>
  Array.isArray(names) && names.length > 0 ? { ...rows, columns: new Map() } : rows;

function keepLargest(
  sizes: Map<string, number>,
  others: Iterable<readonly [name: string, size: number]>,
): void {
  for (const [name, size] of others) sizes.set(name, Math.max(sizes.get(name) ?? 0, size));
}

/** The queries of a WITH, in order. */
const entriesOf = (map: unknown): { readonly key: unknown; readonly value: Node }[] =>
  (isNode(map) && Array.isArray(map.map) ? map.map : []).filter(
    (entry) => isNode(entry) && isNode(entry.value),
  );
