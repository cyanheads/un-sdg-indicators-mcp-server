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

describe('a function whose result an argument sizes', () => {
  it.each([
    ['repeat', "repeat('ab', 3)"],
    ['lpad', "lpad(year::VARCHAR, 6, '0')"],
    ['rpad', "rpad(year::VARCHAR, 6, '0')"],
    ['format', "format('{:.1f}', value)"],
    ['printf', "printf('%.1f', value)"],
    ['range', 'range(year)'],
    ['generate_series', 'generate_series(1, 3)'],
    ['list_resize', 'list_resize([1], 5)'],
    ['bitstring', "bitstring('1', 8)"],
    ['levenshtein', "levenshtein(area, 'Kenia')"],
    ['list_reduce', 'list_reduce([1, 2], lambda a, b: a + b)'],
    ['list_aggregate', "list_aggregate([1, 2], 'sum')"],
  ])('%s is refused by name, with something to do instead', async (name, call) => {
    const failure = await failureOf(query(`SELECT ${call} AS x FROM POVERTY`));
    expect(failure.message).toMatch(new RegExp(`^The function ${name} is refused, because `));
    expect(failure.data).toEqual({
      reason: 'denied_function',
      recovery: { hint: expect.stringMatching(/^\S.+\.$/) },
    });
  });

  it.each([
    ['in capitals', "SELECT REPEAT('a', 2)"],
    ['in quotation marks', `SELECT "repeat"('a', 2)`],
    ['with a comment before its bracket', "SELECT repeat /* a */ ('a', 2)"],
    ['in a WHERE', "SELECT 1 FROM POVERTY WHERE repeat(area, 2) = 'x'"],
    ['in a subquery', "SELECT (SELECT repeat('a', 2))"],
    ['in a common table expression', "WITH t AS (SELECT repeat('a', 2) AS a) SELECT 1"],
    ['in a join', 'SELECT 1 FROM POVERTY a JOIN POVERTY b ON a.area = repeat(b.area, 1)'],
    ['on one side of a UNION', "SELECT 'a' UNION ALL SELECT repeat('a', 2)"],
    ['in ORDER BY', 'SELECT area FROM POVERTY ORDER BY repeat(area, 2)'],
    ['called as a method', "SELECT 'a'.repeat(2)"],
    ['inside a lambda', "SELECT list_transform(['a'], lambda x: repeat(x, 2))"],
  ])('is found %s', async (_, sql) => {
    const failure = await failureOf(query(sql));
    expect(failure.data?.reason).toBe('denied_function');
    expect(failure.message).toContain('repeat');
  });

  it('is a name like any other outside a call', async () => {
    const read = await query('SELECT \'repeat(1)\' AS repeat, 2 AS "format"');
    expect(read.rows).toEqual([{ format: 2, repeat: 'repeat(1)' }]);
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
    const failure = await failureOf(query("SELECT * FROM range(length(repeat('a', 3)))"));
    expect(failure.message).toContain('The function repeat is refused');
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
      recovery: { hint: expect.stringMatching(/fewer times, or split the work/) },
    });
  });

  it('is refused for its tables too', async () => {
    const sql = (n: number) =>
      `WITH t0 AS (SELECT area FROM POVERTY)${steps(n, (i) => `, t${i + 1} AS (SELECT area FROM t${i} UNION ALL SELECT area FROM t${i})`)} SELECT count(*) AS n FROM t${n}`;
    expect((await query(sql(3))).rows).toEqual([{ n: '64' }]);
    const failure = await failureOf(query(sql(8)));
    expect(failure.message).toBe(
      'Written out in full, the query has more than 256 SELECTs and tables.',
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

  it.each([
    ['as an alias', 'SELECT 1 AS "__proto__"'],
    ['in a common table expression', 'WITH t("__proto__") AS (SELECT 1) SELECT * FROM t'],
  ])('has no column that would be lost, named %s', async (_, sql) => {
    const failure = await failureOf(query(sql));
    expect(failure.data?.reason).toBe('invalid_sql');
    expect(failure.message).toContain('__proto__');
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
