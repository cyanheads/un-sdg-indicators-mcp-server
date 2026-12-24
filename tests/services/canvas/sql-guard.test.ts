/**
 * @fileoverview Tests for what the SQL guard refuses and what it lets through, on the real SQL engine.
 * @module tests/services/canvas/sql-guard.test
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SqlResult } from '@/services/canvas/canvas-store.js';
import { failureOf, openCanvas, type TestCanvas } from '../../helpers/canvas.js';
import { readStagedRows } from '../../helpers/staged-rows.js';

let server: TestCanvas;
let canvasId: string;
let table: string;

beforeAll(async () => {
  server = openCanvas();
  const rows = await readStagedRows('kenya.csv', 'SI_POV_NAHC');
  ({ canvasId, table } = await server.store.stage({ rows }, ...server.startCall().args));
});

afterAll(async () => {
  await server.close();
});

/** `POVERTY` stands for the name of the table. */
const query = async (sql: string): Promise<SqlResult> =>
  await server.store.query(
    { canvasId, limit: 100, sql: sql.replaceAll('POVERTY', table) },
    ...server.startCall().args,
  );

describe('a function that is not for figures', () => {
  it.each([
    ['range', 'range(year)'],
    ['generate_series', 'generate_series(1, 3)'],
    ['list_resize', 'list_resize([1], 5)'],
    ['bitstring', "bitstring('1', 8)"],
    ['levenshtein', "levenshtein(area, 'Kenia')"],
    ['damerau_levenshtein', "damerau_levenshtein(area, 'Kenia')"],
    ['list_reduce', 'list_reduce([1, 2], lambda a, b: a + b)'],
    ['list_aggregate', "list_aggregate([1, 2], 'sum')"],
    ['hex', 'hex(area)'],
    ['bin', 'bin(area)'],
    ['to_base64', 'to_base64(area::BLOB)'],
    ['string_split', "string_split(area, 'e')"],
    ['array_to_string', "array_to_string([1, 2], ', ')"],
    ['json_object', "json_object('a', area)"],
    ['struct_pack', "{'a': area}"],
    ['row', 'row(area, sex)'],
    ['current_setting', "current_setting('threads')"],
    ['json_serialize_plan', "json_serialize_plan('SELECT 1')"],
  ])('%s is refused by name, with something to do instead', async (name, call) => {
    const failure = await failureOf(query(`SELECT ${call} AS x FROM POVERTY`));
    expect(failure.message).toMatch(new RegExp(`^The function ${name} is refused, because `));
    expect(failure.data).toEqual({
      reason: 'denied_function',
      recovery: { hint: expect.stringMatching(/^\S.+\.$/) },
    });
  });

  it.each([
    ['in capitals', "SELECT HEX('a')"],
    ['in quotation marks', `SELECT "hex"('a')`],
    ['with a comment before its bracket', "SELECT hex /* a */ ('a')"],
    ['in a WHERE', "SELECT 1 FROM POVERTY WHERE hex(area) = 'x'"],
    ['in a subquery', "SELECT (SELECT hex('a'))"],
    ['in a common table expression', "WITH t AS (SELECT hex('a') AS a) SELECT 1"],
    ['in a join', 'SELECT 1 FROM POVERTY a JOIN POVERTY b ON a.area = hex(b.area)'],
    ['on one side of a UNION', "SELECT 'a' UNION ALL SELECT hex('a')"],
    ['in ORDER BY', 'SELECT area FROM POVERTY ORDER BY hex(area)'],
    ['called as a method', "SELECT 'a'.hex()"],
    ['in the order of an aggregate', 'SELECT max(year ORDER BY hex(area)) FROM POVERTY'],
    ['in a window', 'SELECT rank() OVER (ORDER BY hex(area)) FROM POVERTY'],
  ])('is found %s', async (_, sql) => {
    const failure = await failureOf(query(sql));
    expect(failure.data?.reason).toBe('denied_function');
    expect(failure.message).toContain('hex');
  });

  it('is a name like any other outside a call', async () => {
    const read = await query('SELECT \'repeat(1)\' AS repeat, 2 AS "format"');
    expect(read.rows).toEqual([{ format: 2, repeat: 'repeat(1)' }]);
  });
});

describe('a misspelt function', () => {
  it('is answered with the one it is close to', async () => {
    const failure = await failureOf(query('SELECT flor(value) FROM POVERTY'));
    expect(failure.data).toEqual({
      reason: 'denied_function',
      recovery: { hint: 'Did you mean floor?' },
    });
  });
});

describe('a function that another database has', () => {
  it.each([
    ['ISNULL(value, 0)', 'coalesce(value, 0)'],
    ['NVL(value, 0)', 'coalesce(value, 0)'],
    ["IIF(value > 10, 'a', 'b')", 'CASE WHEN'],
    ["DECODE(area_kind, 'country', 1, 0)", 'CASE WHEN'],
    ["TO_CHAR(value, '999.9')", "format('{:.1f}', x)"],
    ['width_bucket(value, 0, 100, 10)', 'floor(value / 10) * 10'],
    ["json_object('area', area)", 'comes back as an object'],
    ["{'area': area}", 'comes back as an object'],
  ])('is answered with what does the same: %s', async (call, instead) => {
    const failure = await failureOf(query(`SELECT ${call} FROM POVERTY`));
    expect(failure.data).toEqual({
      reason: 'denied_function',
      recovery: { hint: expect.stringContaining(instead) },
    });
  });
});

describe('several values compared at once', () => {
  it.each([
    [
      'with the rows of a subquery',
      '(m49, year) IN (SELECT m49, max(year) FROM POVERTY WHERE year < 2016 GROUP BY m49)',
    ],
    ['with rows written out', "(area, year) IN (('Kenya', 2015), ('Uganda', 2015))"],
    ['with one row', "(area, year) = ('Kenya', 2015)"],
    ['with a range', '(year, 1) BETWEEN (2015, 0) AND (2015, 2)'],
    ['with a list', "list_contains([2015], year) AND list_has(['Kenya'], area)"],
  ])('works %s', async (_, condition) => {
    const { rows } = await query(`SELECT DISTINCT area, year FROM POVERTY WHERE ${condition}`);
    expect(rows).toEqual([{ area: 'Kenya', year: 2015 }]);
  });
});

describe('an expression over a list', () => {
  it.each([
    ['a lambda', 'SELECT list_transform([1, 2], x -> x + 1)'],
    ['a lambda in the other notation', 'SELECT list_transform([1, 2], lambda x: x + 1)'],
    ['a comprehension', 'SELECT [x + 1 for x in [1, 2]]'],
    ['a list of columns', 'SELECT unnest([year, year]) FROM POVERTY'],
    ['a list with a subquery', 'SELECT unnest([(SELECT 1)])'],
    ['a list of lists', 'SELECT unnest([[1], [2]])'],
    ['a list on its own', 'SELECT [1, 2]'],
    ['lists put together', 'SELECT [1] + [2]'],
    ['the parts of a date', "SELECT date_part(['year', 'month'], updated::DATE) FROM POVERTY"],
    ['the groups of a pattern', "SELECT regexp_extract(area, '(K)(e)', ['a', 'b']) FROM POVERTY"],
  ])('is refused: %s', async (_, sql) => {
    expect((await failureOf(query(sql))).data?.reason).toBe('denied_function');
  });

  it('is told how to compare with several values', async () => {
    const failure = await failureOf(query('SELECT * FROM POVERTY WHERE year = [2015, 2020]'));
    expect(failure.data).toEqual({
      reason: 'denied_function',
      recovery: { hint: expect.stringContaining('x IN (1, 2)') },
    });
  });

  it.each([
    ['rows from a list of constants', 'SELECT unnest([2015, -1]) AS x', [{ x: 2015 }, { x: -1 }]],
    [
      'several quantiles at once',
      'SELECT quantile_cont(year, [0, 1]) AS x FROM POVERTY WHERE year = 2015',
      [{ x: [2015, 2015] }],
    ],
    [
      'the edges of a histogram',
      'SELECT histogram(year, [2015, 2030]) AS x FROM POVERTY WHERE year = 2015',
      [
        {
          x: [
            { key: 2015, value: '1' },
            { key: 2030, value: '0' },
          ],
        },
      ],
    ],
  ])('works for %s', async (_, sql, rows) => {
    expect((await query(sql)).rows).toEqual(rows);
  });

  it('is refused where several quantiles are not a column of the result', async () => {
    const failure = await failureOf(
      query('SELECT q FROM (SELECT quantile_cont(year, [0.1, 0.9]) AS q FROM POVERTY)'),
    );
    expect(failure.message).toBe(
      'The function quantile_cont gives a list here, so it is only run as a column of the outermost SELECT.',
    );
    expect(failure.data).toEqual({
      reason: 'denied_function',
      recovery: { hint: 'Ask for one quantile at a time, as in quantile_cont(value, 0.9).' },
    });
  });
});

describe('a table used as a value', () => {
  it.each([
    ['by its name', 'SELECT POVERTY FROM POVERTY', 'POVERTY'],
    ['by its alias', 'SELECT T FROM POVERTY t', 'T'],
    ['with its schema', 'SELECT main.POVERTY FROM POVERTY', 'POVERTY'],
    ['cast to text', 'SELECT length(t::VARCHAR) FROM POVERTY t', 't'],
    ['of a subquery', 'SELECT t FROM (SELECT 1 AS a) t', 't'],
    [
      'of a subquery without a name',
      'SELECT unnamed_subquery FROM (SELECT 1 AS a)',
      'unnamed_subquery',
    ],
    ['of a common table expression', 'WITH t AS (SELECT 1 AS a) SELECT t FROM t', 't'],
    ['of a join', 'SELECT j FROM (POVERTY a JOIN POVERTY b USING (year)) j', 'j'],
    ['of written values', 'SELECT v FROM (VALUES (1)) v', 'v'],
    ['of counted rows with a column name', 'SELECT r FROM range(3) r(a)', 'r'],
    ['that a column of the result shares its name with', 'SELECT 1 AS t, t FROM POVERTY t', 't'],
    ['in ORDER BY', 'SELECT 1 FROM POVERTY t ORDER BY t', 't'],
    ['in an expression of ORDER BY', 'SELECT 1 AS t FROM POVERTY t ORDER BY t + 1', 't'],
    [
      'that has lost the column of its name',
      'SELECT t FROM (SELECT * EXCLUDE (t) FROM (SELECT 1 AS t, 2 AS u)) t',
      't',
    ],
    [
      'when only a table it was filtered by has the column',
      'SELECT t FROM POVERTY t SEMI JOIN (SELECT 1 AS t) u ON true',
      't',
    ],
    [
      'whose column became others',
      'SELECT t FROM (PIVOT (SELECT 1 AS t, 2 AS v, 3 AS k) ON t IN (1) USING max(v)) AS t',
      't',
    ],
    ['whose column was renamed', 'SELECT g FROM (SELECT 1 AS g) g(h)', 'g'],
    ['whose column was renamed in a WITH', 'WITH g(h) AS (SELECT 1 AS g) SELECT g FROM g', 'g'],
    ['with its database', 'SELECT memory.POVERTY FROM POVERTY', 'POVERTY'],
    [
      'inside a query with a column of its name',
      'SELECT (SELECT t FROM POVERTY t LIMIT 1) FROM (SELECT 1 AS t) x',
      't',
    ],
  ])('is refused %s', async (_, sql, name) => {
    const failure = await failureOf(query(sql));
    expect(failure.message).toBe(
      `The name ${name.replace('POVERTY', table)} belongs to a table, so it cannot be used as a value.`,
    );
    expect(failure.data).toEqual({
      reason: 'invalid_sql',
      recovery: {
        hint: 'Name a column, or select whole rows with *. A table needs a name that none of its columns has.',
      },
    });
  });

  it.each([
    ['of a table', 'SELECT t.* FROM POVERTY t LIMIT 1'],
    ['that is called like the function that makes it', 'SELECT range FROM range(3)'],
    ['that takes its name from the alias', 'SELECT y FROM generate_series(2015, 2016) y'],
    ['of a table with an alias', 'SELECT t.year FROM POVERTY AS t LIMIT 1'],
  ])('is no obstacle to a column %s', async (_, sql) => {
    expect((await query(sql)).rows.length).toBeGreaterThan(0);
  });

  it.each([
    [
      'from the query it names',
      'WITH latest AS (SELECT max(year) AS latest FROM POVERTY WHERE year < 2016) SELECT latest FROM latest',
      [{ latest: 2015 }],
    ],
    [
      'from the query it names, with the name of the table before it',
      'WITH y AS (SELECT * FROM range(2015, 2016) AS t(y)) SELECT y.y FROM y',
      [{ y: '2015' }],
    ],
    [
      'of a table with another name beside it',
      'WITH latest AS (SELECT max(year) AS latest FROM POVERTY WHERE year < 2016) SELECT l.latest FROM latest l',
      [{ latest: 2015 }],
    ],
    [
      'of the other side of a join',
      'SELECT u FROM (SELECT 1 AS a) t LEFT JOIN (SELECT 1 AS a, 2 AS u) u USING (a)',
      [{ u: 2 }],
    ],
    [
      'of the result, in its order',
      'WITH gap AS (SELECT 1 AS f, 3 AS m) SELECT m - f AS gap FROM gap ORDER BY gap',
      [{ gap: 2 }],
    ],
    ['that was staged', 'SELECT value FROM (SELECT 1 AS value) AS value', [{ value: 1 }]],
  ])('leaves its name to a column %s', async (_, sql, rows) => {
    expect((await query(sql)).rows).toEqual(rows);
  });
});

describe('a function that collects a column', () => {
  it.each([
    ['a text', "string_agg(DISTINCT area, ', ')", 'Kenya'],
    ['a list', 'list(DISTINCT area)', ['Kenya']],
    ['the other name of it', 'array_agg(DISTINCT area)', ['Kenya']],
  ])('works as a column of the result: %s', async (_, call, value) => {
    expect((await query(`SELECT ${call} AS x FROM POVERTY ORDER BY x`)).rows).toEqual([
      { x: value },
    ]);
  });

  it('works on both sides of a UNION', async () => {
    const sql =
      "SELECT string_agg(DISTINCT area, ', ') AS x FROM POVERTY UNION ALL SELECT string_agg(DISTINCT m49, ', ') FROM POVERTY";
    expect((await query(sql)).rows).toEqual([{ x: 'Kenya' }, { x: '404' }]);
  });

  it.each([
    ['in a subquery', "SELECT x FROM (SELECT string_agg(area, ',') AS x FROM POVERTY)"],
    [
      'in a common table expression',
      'WITH t AS (SELECT list(year) AS x FROM POVERTY) SELECT 1 FROM t',
    ],
    ['in an expression', "SELECT length(string_agg(area, ',')) FROM POVERTY"],
    ['as a window', "SELECT string_agg(area, ',') OVER () FROM POVERTY"],
    ['in HAVING', "SELECT 1 FROM POVERTY HAVING string_agg(area, ',') > 'a'"],
    ['as the list of a subquery', 'SELECT ARRAY(SELECT year FROM POVERTY)'],
    ['by its other name', "SELECT max(x) FROM (SELECT listagg(area, ',') AS x FROM POVERTY)"],
  ])('is refused %s', async (_, sql) => {
    const failure = await failureOf(query(sql));
    expect(failure.data).toEqual({
      reason: 'denied_function',
      recovery: { hint: expect.stringMatching(/^\S.+\.$/) },
    });
    expect(failure.message).toMatch(
      /^The function \w+ collects a whole column, so it is only run as a column of the outermost SELECT\.$/,
    );
  });

  it('is not used again under its alias', async () => {
    const failure = await failureOf(
      query("SELECT string_agg(area, ',') AS x, concat(X, 'a') AS y FROM POVERTY"),
    );
    expect(failure.data?.reason).toBe('denied_function');
    expect(failure.message).toBe(
      'The column x collects a whole column, so nothing else in the query can use it.',
    );
  });

  it.each([['max(year, 3)'], ['arg_min(area, year, 3)'], ['max_by(area, year, 3)']])(
    'is refused where it is an aggregate with a count: %s',
    async (call) => {
      const failure = await failureOf(query(`SELECT ${call} FROM POVERTY`));
      expect(failure.data?.reason).toBe('denied_function');
      expect(failure.message).toContain('without a number of values');
    },
  );
});

describe('a text that is built', () => {
  it.each([
    ['joined', "concat(area, ' ', year)", 'Kenya 2015'],
    ['joined by an operator', "area || '!'", 'Kenya!'],
    ['joined with a separator', "concat_ws(', ', area, NULL, year)", 'Kenya, 2015'],
    ['cleaned', "replace(replace(area, 'K', ''), 'ya', 'a')", 'ena'],
    ['cleaned by a pattern', "regexp_replace(area, '[a-z]+', '-')", 'K-'],
    ['cut', 'upper(left(area, 3))', 'KEN'],
    ['taken apart', "split_part(concat(year, '-07'), '-', 1)", '2015'],
    ['made of a number', "concat(round(12.345, 1)::VARCHAR, '%')", '12.3%'],
    ['with a longer replacement', "replace(area, 'K', 'The K')", 'The Kenya'],
    ['filled up on the left', "lpad(m49, 5, '0')", '00404'],
    ['filled up on the right', "rpad(area, 1_0, '.')", 'Kenya.....'],
    ['repeated', "repeat('ab', 3)", 'ababab'],
    // The figure is 36.1.
    ['formatted', "format('{:.2f}%', value / 7)", '5.16%'],
    ['formatted the other way', "printf('%.1f', value / 7)", '5.2'],
    ['made of a date', "strftime(DATE '2015-02-01', '%B %Y')", 'February 2015'],
  ])('runs: %s', async (_, expression, x) => {
    const { rows } = await query(
      `SELECT ${expression} AS x FROM POVERTY WHERE year = 2015 LIMIT 1`,
    );
    expect(rows).toEqual([{ x }]);
  });

  it.each([
    ['a replacement from a column', "replace(area, 'K', note)"],
    ['a search text from a column', "replace(area, sex, '')"],
    ['an empty search text', "replace(area, '', '')"],
    ['a long replacement for a pattern', "regexp_replace(area, 'K', 'KK', 'g')"],
  ])('is refused: %s', async (_, expression) => {
    const failure = await failureOf(query(`SELECT ${expression} FROM POVERTY`));
    expect(failure.data).toEqual({
      reason: 'denied_function',
      recovery: { hint: expect.stringMatching(/CASE WHEN/) },
    });
  });

  it.each([
    ['lpad', "lpad(area, year, ' ')", 'length', "lpad(m49, 3, '0')"],
    ['rpad', "rpad(area, length(sex), ' ')", 'length', "rpad(area, 40, '.')"],
    ['repeat', 'repeat(area, year)', 'length', "repeat('*', 10)"],
    ['format', 'format(note, year)', 'pattern', "format('{:.1f}', value)"],
    ['format', "format('{:{}}', area, year)", 'pattern', "format('{:.1f}', value)"],
    ['printf', "printf('%*d', year, year)", 'pattern', "printf('%.1f', value)"],
  ])(
    'is refused when only the values decide its length: %s in %s',
    async (name, call, what, as) => {
      const failure = await failureOf(query(`SELECT ${call} FROM POVERTY`));
      expect(failure.message).toBe(
        what === 'length'
          ? `The function ${name} is only run with its length written as a number.`
          : `The function ${name} is only run with its pattern written out, widths included.`,
      );
      expect(failure.data).toEqual({
        reason: 'denied_function',
        recovery: { hint: `Write it as in ${as}.` },
      });
    },
  );

  it('is refused when one call would set the length of many columns', async () => {
    const failure = await failureOf(query("SELECT lpad(COLUMNS(*)::VARCHAR, 9, '0') FROM POVERTY"));
    expect(failure.message).toBe('The function lpad is only run on one column at a time.');
    expect(failure.data).toEqual({
      reason: 'denied_function',
      recovery: { hint: 'Write one call for each column you need.' },
    });
    const { rows } = await query(
      "SELECT lpad((SELECT max(m49) FROM (SELECT * FROM POVERTY)), 5, '0') AS x",
    );
    expect(rows).toEqual([{ x: '00404' }]);
  });

  const many = (count: number, part: string) =>
    Array.from({ length: count }, () => part).join(', ');

  it('has a bound on how much of it one statement builds', async () => {
    // A short text weighs 50 characters.
    const joined = (count: number) =>
      `SELECT length(concat(${many(count, 'area')})) AS n FROM POVERTY LIMIT 1`;
    expect((await query(joined(800))).rows).toEqual([{ n: '4000' }]);
    const failure = await failureOf(query(joined(801)));
    expect(failure.message).toBe(
      'Written out in full, the query builds texts of more than 40000 characters from one row.',
    );
    expect(failure.data).toEqual({
      reason: 'invalid_sql',
      recovery: { hint: expect.stringContaining('left(note, 200)') },
    });
  });

  it.each([
    [
      'by columns that build on each other',
      `WITH a AS (SELECT concat(${many(4, 'area')}) AS x FROM POVERTY)${['b', 'c', 'd'].map((name, i) => `, ${name} AS (SELECT concat(${many(4, 'x')}) AS x FROM ${'abc'[i]})`).join('')} SELECT concat(${many(4, 'x')}) FROM d`,
    ],
    [
      'by a long constant',
      `SELECT concat('${'a'.repeat(4_000)}', ${many(10, 'x')}) FROM (SELECT concat('${'a'.repeat(4_000)}', area) AS x FROM POVERTY)`,
    ],
    [
      'by functions inside each other',
      `SELECT ${'upper('.repeat(200)}concat(${many(5, 'area')})${')'.repeat(200)} FROM POVERTY`,
    ],
    ['by casts', `SELECT ${many(801, 'year::TEXT')} FROM POVERTY`],
    ['from columns named by number', `SELECT concat(${many(200, '#1')}) FROM POVERTY`],
    [
      'by taking texts apart',
      `SELECT split_part(concat(${many(30, 'area')}), 'e', 1) FROM POVERTY`,
    ],
    ['by filling up', "SELECT lpad(area, 10_001, '0') FROM POVERTY"],
    ['by filling up on the right', "SELECT rpad(area, 1000000000, '0') FROM POVERTY"],
    ['by repeating', "SELECT repeat('x', 1000000000)"],
    ['by a pattern with a width', "SELECT format('{:>1000000000}', area) FROM POVERTY"],
    ['by the other pattern with a width', "SELECT printf('%1000000000d', year) FROM POVERTY"],
    ['by a pattern with many fields', `SELECT format('${'{0}'.repeat(100)}', area) FROM POVERTY`],
    [
      'by a replacement inside another',
      `SELECT replace(replace(area, 'n', '${'a'.repeat(900)}'), 'a', '${'x'.repeat(900)}') FROM POVERTY`,
    ],
    [
      'in a star that replaces a column',
      `SELECT * REPLACE (concat(${many(801, 'area')}) AS area) FROM POVERTY`,
    ],
    [
      'from a column that a star replaced',
      `SELECT concat(${many(30, 'area')}) FROM (SELECT * REPLACE (concat(${many(30, 'area')}) AS area) FROM POVERTY)`,
    ],
    [
      'from a column that a star renamed',
      `SELECT concat(${many(30, 'area')}) FROM (SELECT * EXCLUDE (area) RENAME (x AS area) FROM (SELECT concat(${many(30, 'area')}) AS x, area FROM POVERTY))`,
    ],
    [
      'from columns that one expression changed',
      `SELECT concat(${many(30, 'area')}) FROM (SELECT concat(COLUMNS(*), ${many(30, 'area')}), * FROM (SELECT area FROM POVERTY))`,
    ],
    [
      'with letters of more bytes',
      `SELECT translate(concat(${many(300, 'area')}), 'a', 'é') FROM POVERTY`,
    ],
  ])('counts what is built %s', async (_, sql) => {
    expect((await failureOf(query(sql))).message).toContain('more than 40000 characters');
  });

  it.each([
    [
      'in a subquery, from a column of the query around it that was renamed',
      `WITH t(b) AS (SELECT concat(${many(30, 'area')}) FROM POVERTY) SELECT (SELECT concat(${many(30, 'b')})) FROM t`,
    ],
    [
      'in a FROM, from a column beside it',
      `SELECT y FROM (SELECT concat(${many(30, 'area')}) AS x FROM POVERTY) a, LATERAL (SELECT concat(${many(30, 'x')}) AS y) b`,
    ],
    [
      'in a FROM, from a column beside it that was renamed',
      `SELECT y FROM (SELECT concat(${many(30, 'area')}) FROM POVERTY) a(x), LATERAL (SELECT concat(${many(30, 'x')}) AS y) b`,
    ],
    [
      'with a separator',
      `SELECT concat_ws(left(concat(${many(10, 'area')}), 500), ${many(75, 'area')}) FROM POVERTY`,
    ],
  ])('counts what is built %s', async (_, sql) => {
    expect((await failureOf(query(sql))).message).toContain('more than 40000 characters');
  });

  it.each([
    ["split_part(left(concat(X), 500), 'e', 1)", 'K'],
    ["split_part(substring(concat(X), 1, 500), 'e', 1)", 'K'],
    ["split_part(right(concat(X), 500), 'e', 1)", 'K'],
  ])('counts a text that was cut as long as it was cut to: %s', async (expression, x) => {
    const { rows } = await query(
      `SELECT ${expression.replace('X', many(30, 'area'))} AS x FROM POVERTY LIMIT 1`,
    );
    expect(rows).toEqual([{ x }]);
  });

  it('is not built by a query that reads itself', async () => {
    const failure = await failureOf(
      query(
        "WITH RECURSIVE t(n, x) AS (SELECT 1, 'a' UNION ALL SELECT n + 1, x || x FROM t WHERE n < 3) SELECT * FROM t",
      ),
    );
    expect(failure.data?.reason).toBe('denied_function');
    expect(failure.message).toContain('recursive');
  });
});

describe('a cast', () => {
  it.each([
    ['year::VARCHAR', '2015'],
    ['year::text', '2015'],
    ['CAST(year AS DECIMAL(6, 1))', '2015.0'],
    ["TRY_CAST('x' AS INTEGER)", null],
    ["DATE '2015-01-31'", '2015-01-31'],
    ['year::float8', 2015],
    ['year::INT32', 2015],
    ["DATE '2015-01-31' + INTERVAL '1 year' > DATE '2016-01-30'", true],
    ['(year > 2000)::int', 1],
  ])('runs: %s', async (expression, x) => {
    const { rows } = await query(
      `SELECT ${expression} AS x FROM POVERTY WHERE year = 2015 LIMIT 1`,
    );
    expect(rows).toEqual([{ x }]);
  });

  it.each([
    ['BLOB'],
    ['BIT'],
    ['JSON'],
    ['VARCHAR[]'],
    ['DOUBLE[9]'],
    ['STRUCT(a INTEGER)'],
    ['BIGNUM'],
  ])('to %s is refused', async (type) => {
    const failure = await failureOf(query(`SELECT area::${type} FROM POVERTY`));
    expect(failure.data).toEqual({
      reason: 'denied_function',
      recovery: { hint: 'Cast to a number, VARCHAR, BOOLEAN, DATE or TIMESTAMP.' },
    });
  });
});

describe('a source of rows', () => {
  it.each([
    ['range', 'SELECT sum(range) AS s FROM range(2015, 2018)', { s: '6048' }],
    [
      'generate_series',
      'SELECT count(*) AS s FROM generate_series(2015, 2018) AS y(year)',
      { s: '4' },
    ],
  ])('%s works in FROM', async (_, sql, row) => {
    expect((await query(sql)).rows).toEqual([row]);
  });

  it('is still checked in its arguments', async () => {
    const failure = await failureOf(query("SELECT * FROM range(length(hex('a')))"));
    expect(failure.message).toContain('The function hex is refused');
  });
});

describe('ordinary work over staged tables', () => {
  it.each([
    ['a mean for each year', 'SELECT year, avg(value) FROM POVERTY GROUP BY year'],
    ['a histogram', 'SELECT histogram(year) FROM POVERTY'],
    ['a list of values', "SELECT string_agg(year::VARCHAR, ', ' ORDER BY year) FROM POVERTY"],
    [
      'groupings by six columns',
      'SELECT count(*) FROM POVERTY GROUP BY CUBE(sex, age, location, wealth, place, year)',
    ],
    [
      'a pivot by hand',
      `SELECT area, ${Array.from({ length: 60 }, (_, i) => `max(CASE WHEN year = ${1965 + i} THEN value END) AS y${1965 + i}`).join(', ')} FROM POVERTY GROUP BY area`,
    ],
    [
      'the change from first to last year',
      'WITH h AS (SELECT * FROM POVERTY WHERE is_headline), f AS (SELECT area, min(year) AS y0, max(year) AS y1 FROM h GROUP BY area), j AS (SELECT f.area, a.value AS v0, b.value AS v1 FROM f JOIN h a ON a.area = f.area AND a.year = f.y0 JOIN h b ON b.area = f.area AND b.year = f.y1) SELECT *, v1 - v0 AS diff, round(100 * (v1 - v0) / nullif(v0, 0), 1) AS pct FROM j ORDER BY diff',
    ],
    [
      'three layers of window functions',
      "WITH r AS (SELECT area, year, value, lag(value) OVER (PARTITION BY area ORDER BY year) AS prev FROM POVERTY), d AS (SELECT *, value - prev AS d, (value - prev) / nullif(prev, 0) AS g FROM r), z AS (SELECT *, avg(g) OVER (ORDER BY year) AS mg, stddev(g) OVER () AS sg FROM d) SELECT CASE WHEN g > mg + 2 * sg THEN 'fast' WHEN g < mg - 2 * sg THEN 'slow' ELSE 'usual' END AS pace, count(*) FROM z GROUP BY 1",
    ],
    [
      'ten measures side by side',
      `WITH b AS (SELECT * FROM POVERTY)${Array.from({ length: 10 }, (_, i) => `, c${i} AS (SELECT area, avg(value) AS v FROM b WHERE year > ${2000 + i} GROUP BY area)`).join('')} SELECT c0.area FROM c0 ${Array.from({ length: 9 }, (_, i) => `LEFT JOIN c${i + 1} USING (area)`).join(' ')}`,
    ],
    [
      'years counted up',
      'WITH RECURSIVE y(n) AS (SELECT 1992 UNION ALL SELECT n + 1 FROM y WHERE n < 2022) SELECT n FROM y LEFT JOIN POVERTY ON year = n',
    ],
  ])('runs: %s', async (_, sql) => {
    expect((await query(sql)).rows.length).toBeGreaterThan(0);
  });
});

describe('a statement that is long once it is written out', () => {
  const steps = (count: number, step: (i: number) => string) =>
    Array.from({ length: count }, (_, i) => step(i)).join('');
  /** Each step uses the one before it twice. */
  const SHAPES: readonly [what: string, sql: (count: number) => string][] = [
    [
      'aliases that build on each other',
      (n) => `SELECT 1 AS a0${steps(n, (i) => `, a${i} + a${i} AS a${i + 1}`)}`,
    ],
    [
      'common table expressions',
      (n) =>
        `WITH t0 AS (SELECT 1 AS a)${steps(n, (i) => `, t${i + 1} AS (SELECT a + a AS a FROM t${i})`)} SELECT a FROM t${n}`,
    ],
    [
      'common table expressions with columns renamed',
      (n) =>
        `WITH t0(b) AS (SELECT 1)${steps(n, (i) => `, t${i + 1}(b) AS (SELECT b + b FROM t${i})`)} SELECT b FROM t${n}`,
    ],
    [
      'subqueries inside each other',
      (n) => `SELECT a FROM ${'(SELECT a + a AS a FROM '.repeat(n)}(SELECT 1 AS a)${')'.repeat(n)}`,
    ],
    [
      'all columns twice',
      (n) =>
        `WITH t0 AS (SELECT 1 AS a)${steps(n, (i) => `, t${i + 1} AS (SELECT *, * FROM t${i})`)} SELECT 1 FROM t${n}`,
    ],
  ];

  it.each(SHAPES)('runs with few steps and is refused with many: %s', async (_, sql) => {
    await expect(query(sql(5))).resolves.toMatchObject({ truncated: false });
    const failure = await failureOf(query(sql(40)));
    expect(failure.message).toBe('Written out in full, the query has more than 10000 expressions.');
    expect(failure.data).toEqual({
      reason: 'invalid_sql',
      recovery: { hint: expect.stringMatching(/fewer times, cut long texts first/) },
    });
  });

  it.each([
    [
      'a sum of many columns',
      `SELECT ${Array.from({ length: 900 }, () => 'value').join('+')} FROM POVERTY`,
    ],
    [
      'functions inside each other',
      `SELECT ${'abs('.repeat(400)}year${')'.repeat(400)} FROM POVERTY`,
    ],
    [
      'aliases in a long chain',
      `SELECT abs(year) AS a0${steps(139, (i) => `, abs(a${i}) AS a${i + 1}`)} FROM POVERTY`,
    ],
    [
      'nullif inside itself',
      `SELECT ${'nullif('.repeat(12)}value${', 1)'.repeat(12)} FROM POVERTY`,
    ],
    [
      'split_part inside itself',
      `SELECT ${'split_part('.repeat(9)}area${", 'x', 1)".repeat(9)} FROM POVERTY`,
    ],
  ])('is refused for how deep it goes: %s', async (_, sql) => {
    expect((await failureOf(query(sql))).message).toMatch(
      /too many expressions inside each other|more than \d+ (?:characters|expressions)/,
    );
  });

  it.each([
    [
      'a sum of a hundred columns',
      `SELECT ${Array.from({ length: 100 }, () => 'value').join('+')} AS x FROM POVERTY`,
    ],
    [
      'a CASE of a hundred branches',
      `SELECT CASE ${steps(100, (i) => ` WHEN year = ${1900 + i} THEN ${i}`)} END AS x FROM POVERTY`,
    ],
    [
      'a chain of thirty aliases',
      `SELECT year AS a0${steps(30, (i) => `, a${i} + 1 AS a${i + 1}`)} FROM POVERTY`,
    ],
  ])('runs with ordinary depth: %s', async (_, sql) => {
    expect((await query(sql)).rows.length).toBeGreaterThan(0);
  });

  it('is refused for its tables too', async () => {
    const sql = (n: number) =>
      `WITH t0 AS (SELECT area FROM POVERTY)${steps(n, (i) => `, t${i + 1} AS (SELECT area FROM t${i} UNION ALL SELECT area FROM t${i})`)} SELECT count(*) AS n FROM t${n}`;
    expect((await query(sql(3))).rows).toEqual([{ n: '64' }]);
    const failure = await failureOf(query(sql(8)));
    expect(failure.message).toBe(
      'Written out in full, the query has more than 64 SELECTs and tables.',
    );
  });
});

describe('a result', () => {
  it('takes 500 columns and refuses more', async () => {
    const select = (count: number) =>
      `SELECT ${Array.from({ length: count }, (_, i) => `${i} AS c${i}`).join(', ')}`;
    expect((await query(select(500))).columns).toHaveLength(500);
    const failure = await failureOf(query(select(501)));
    expect(failure.message).toBe(
      'The query returns 501 columns. The most one result may have is 500.',
    );
    expect(failure.data).toEqual({
      reason: 'invalid_sql',
      recovery: { hint: 'Name the columns you need instead of selecting all of them.' },
    });
  });

  it('takes 20,000 characters in the names of its columns and refuses more', async () => {
    const select = (length: number) =>
      `SELECT ${['a', 'b', 'c', 'd'].map((letter) => `1 AS ${letter.repeat(length / 4)}`).join(', ')}, 1 AS`;
    await expect(query(`${select(8_000)} e`)).resolves.toBeDefined();
    const named = (length: number) =>
      `SELECT COLUMNS(['year', 'value', 'area', 'sex']) AS '${'n'.repeat(length)}_\\0' FROM POVERTY LIMIT 1`;
    expect((await query(named(4_990))).columns).toHaveLength(4);
    const failure = await failureOf(query(named(4_999)));
    expect(failure.message).toBe(
      'The names of the columns take 20016 characters. The most one result may have is 20000.',
    );
    expect(failure.data).toEqual({
      reason: 'invalid_sql',
      recovery: { hint: 'Give the columns shorter names with AS.' },
    });
  });

  it.each([
    ['as an alias', 'SELECT 1 AS "__proto__"'],
    ['in a common table expression', 'WITH t("__proto__") AS (SELECT 1) SELECT * FROM t'],
    [
      'after a value',
      "SELECT * FROM (PIVOT POVERTY ON area IN ('__proto__') USING sum(value) GROUP BY year)",
    ],
  ])('has no column that would be lost, named %s', async (_, sql) => {
    const failure = await failureOf(query(sql));
    expect(failure.message).toBe('A column of the result cannot be called __proto__.');
    expect(failure.data).toEqual({
      reason: 'invalid_sql',
      recovery: { hint: 'Give it another name with AS.' },
    });
  });

  it('can have that name as a text', async () => {
    expect((await query("SELECT '__proto__' AS name")).rows).toEqual([{ name: '__proto__' }]);
  });
});

describe('the text of a statement', () => {
  it('may not hold a NUL character', async () => {
    const failure = await failureOf(query('SELECT 1\0; DROP TABLE POVERTY'));
    expect(failure.data?.reason).toBe('invalid_sql');
    expect(failure.message).toBe('The SQL holds a NUL character.');
  });

  it('may group in 64 ways and no more', async () => {
    const failure = await failureOf(
      query(
        'SELECT count(*) FROM POVERTY GROUP BY CUBE(sex, age, location, wealth, place, year, area)',
      ),
    );
    expect(failure.message).toBe('A query may group in 64 ways, and this one has more.');
    expect(failure.data).toEqual({
      reason: 'invalid_sql',
      recovery: { hint: 'Name the groupings you need with GROUPING SETS.' },
    });
  });

  it('is read with the quotes people paste in it', async () => {
    const { rows } = await query("SELECT 'Côte d''Ivoire’s “share”' AS s");
    expect(rows).toEqual([{ s: "Côte d'Ivoire’s “share”" }]);
  });
});
