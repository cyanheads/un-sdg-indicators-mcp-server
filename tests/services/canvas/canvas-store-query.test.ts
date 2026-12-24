/**
 * @fileoverview Tests for SQL over staged tables on the real engine: what comes back, how much of it,
 * and what a caller reads when a statement is refused.
 * @module tests/services/canvas/canvas-store-query.test
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SqlResult } from '@/services/canvas/canvas-store.js';
import { failureOf, openCanvas, type TestCanvas } from '../../helpers/canvas.js';
import { makeStagedRow, makeStagedRows, readStagedRows } from '../../helpers/staged-rows.js';

let server: TestCanvas;
/** Holds the two tables below. */
let canvasId: string;
/** Kenya's national poverty rate, eight years of it. */
let poverty: string;
/** Kenya's unemployment rate for three age groups, by sex. */
let unemployment: string;

const stage = async (
  rows: Parameters<TestCanvas['store']['stage']>[0]['rows'],
  onCanvas?: string,
) =>
  await server.store.stage(
    { rows, ...(onCanvas !== undefined && { canvasId: onCanvas }) },
    ...server.startCall().args,
  );

/** `POVERTY` and `UNEMPLOYMENT` stand for the names of the two tables. */
const query = async (sql: string, limit = 100, onCanvas = canvasId): Promise<SqlResult> =>
  await server.store.query(
    {
      canvasId: onCanvas,
      limit,
      sql: sql.replaceAll('UNEMPLOYMENT', unemployment).replaceAll('POVERTY', poverty),
    },
    ...server.startCall().args,
  );

const refusalOf = (sql: string, limit?: number, onCanvas?: string) =>
  failureOf(query(sql, limit, onCanvas));

beforeAll(async () => {
  server = openCanvas();
  const first = await stage(await readStagedRows('kenya.csv', 'SI_POV_NAHC'));
  ({ canvasId } = first);
  poverty = first.table;
  unemployment = (await stage(await readStagedRows('kenya.csv', 'SL_TLF_UEM'), canvasId)).table;
});

afterAll(async () => {
  await server.close();
});

describe('a query', () => {
  it('averages and counts, with a count as text', async () => {
    await expect(
      query(
        'SELECT area, round(avg(value), 6) AS mean, count(*) AS n, sum(year) AS y FROM POVERTY GROUP BY 1',
      ),
    ).resolves.toEqual({
      columns: ['area', 'mean', 'n', 'y'],
      cutBySize: false,
      // The eight published rates add up to 354, and their years to 16,066.
      rows: [{ area: 'Kenya', mean: 44.25, n: '8', y: '16066' }],
      truncated: false,
    });
  });

  it('joins two tables', async () => {
    const { rows } = await query(
      `SELECT p.area, year, p.value AS poverty, u.value AS unemployment
       FROM POVERTY p JOIN UNEMPLOYMENT u USING (m49, year)
       WHERE u.sex = 'Total' AND u.age = '15 years old and over'`,
    );
    // 2021 is the only year that has both.
    expect(rows).toEqual([{ area: 'Kenya', year: 2021, poverty: 38.6, unemployment: 5.58 }]);
  });

  it('never meets a NULL in a dimension', async () => {
    const { rows } = await query(
      'SELECT sex, wealth, count(*) AS n FROM UNEMPLOYMENT GROUP BY ALL ORDER BY sex',
    );
    expect(rows).toEqual([
      { sex: 'Female', wealth: 'Total', n: '10' },
      { sex: 'Male', wealth: 'Total', n: '10' },
      { sex: 'Total', wealth: 'Total', n: '10' },
    ]);
  });

  it.each([
    ['with a semicolon', 'SELECT year FROM POVERTY WHERE value > 57;', [{ year: 1992 }]],
    [
      'with a comment',
      'SELECT year FROM POVERTY -- all\nWHERE value > 57 /* ; */',
      [{ year: 1992 }],
    ],
    ['that starts with FROM', 'FROM POVERTY SELECT max(year) AS y', [{ y: 2022 }]],
    [
      'with a WITH clause',
      'WITH p AS (SELECT * FROM POVERTY) SELECT min(year) AS y FROM p',
      [{ y: 1992 }],
    ],
    ['in other letter cases', 'select AREA from poverty limit 1', [{ area: 'Kenya' }]],
    [
      'with a window',
      'SELECT year, value - lag(value) OVER (ORDER BY year) AS change FROM POVERTY ORDER BY year LIMIT 2',
      [
        { year: 1992, change: null },
        { year: 1994, change: 40.3 - 57.2 },
      ],
    ],
    [
      'that turns years into columns',
      'PIVOT (SELECT area, year, value FROM POVERTY) ON year IN (2021, 2020) USING first(value)',
      [{ area: 'Kenya', 2020: 42.9, 2021: 38.6 }],
    ],
    [
      'with curly quotes in its text',
      `SELECT 'Côte d’Ivoire – “x”' AS t`,
      [{ t: 'Côte d’Ivoire – “x”' }],
    ],
  ])('%s runs', async (_, sql, rows) => {
    const read = await server.store.query(
      {
        canvasId,
        limit: 100,
        sql: sql.replaceAll('POVERTY', poverty).replace('poverty', poverty.toLowerCase()),
      },
      ...server.startCall().args,
    );
    expect(read.rows).toEqual(rows);
  });

  it.each([
    ['result', 'SELECT 1 AS result', { result: 1 }],
    ['result beside others', 'SELECT 1 AS a, 2 AS result, 3 AS b', { a: 1, result: 2, b: 3 }],
    ['rowid', 'SELECT 7 AS rowid', { rowid: 7 }],
    ['a number', 'SELECT 1 AS "2021"', { 2021: 1 }],
    ['words and accents', 'SELECT 1 AS "rate in %, é"', { 'rate in %, é': 1 }],
    ['nothing', 'SELECT NULL AS n', { n: null }],
  ])('may name a column %s', async (_, sql, row) => {
    const { columns, rows } = await query(sql);
    expect(rows).toEqual([row]);
    expect(columns.toSorted()).toEqual(Object.keys(row).toSorted());
  });

  it('keeps both of two columns with one name, whatever their case', async () => {
    const { columns, rows } = await query(
      'SELECT p.value, u.value, 3 AS "VALUE" FROM POVERTY p JOIN UNEMPLOYMENT u USING (year) WHERE u.value = 5.58',
    );
    expect(columns).toHaveLength(3);
    expect(columns.map((column) => rows[0]?.[column])).toEqual([38.6, 5.58, 3]);
  });

  it('gives values that JSON can hold, and none of them turns into null there', async () => {
    const { rows } = await query(
      `SELECT max(value) / 0 AS infinite, 0.0 / 0 AS undefined, max(updated::DATE) AS day,
              bool_and(is_headline) AS flag, list(year) AS list, histogram(year) AS map,
              12345678901234567890 AS long
       FROM POVERTY WHERE year = 2021`,
    );
    expect(JSON.parse(JSON.stringify(rows))).toEqual([
      {
        infinite: 'Infinity',
        undefined: 'NaN',
        day: '2026-04-09',
        flag: true,
        list: [2021],
        map: [{ key: 2021, value: '1' }],
        long: '12345678901234567890',
      },
    ]);
  });

  it('without a matching row still has its columns', async () => {
    await expect(query(`SELECT area, value FROM POVERTY WHERE area = 'kenya'`)).resolves.toEqual({
      columns: ['area', 'value'],
      cutBySize: false,
      rows: [],
      truncated: false,
    });
  });

  it('gets its own answer among others on the same canvas', async () => {
    const answers = await Promise.all(
      Array.from({ length: 12 }, (_, n) =>
        query(`SELECT ${n} AS n, count(*) AS rows FROM POVERTY`),
      ),
    );
    expect(answers.map(({ rows }) => rows)).toEqual(
      Array.from({ length: 12 }, (_, n) => [{ n, rows: '8' }]),
    );
  });
});

describe('the limit', () => {
  it.each([
    [8, 8, false],
    [9, 8, false],
    [7, 7, true],
    [1, 1, true],
  ])('of %i on eight rows gives %i, truncated: %s', async (limit, count, truncated) => {
    const read = await query('SELECT year FROM POVERTY ORDER BY year', limit);
    expect(read.rows).toEqual(
      [1992, 1994, 1997, 2005, 2015, 2020, 2021, 2022].slice(0, count).map((year) => ({ year })),
    );
    expect(read).toMatchObject({ cutBySize: false, truncated });
  });

  it('counts the rows left by a LIMIT in the SQL', async () => {
    await expect(query('SELECT year FROM POVERTY LIMIT 3', 3)).resolves.toMatchObject({
      truncated: false,
    });
    await expect(query('SELECT year FROM POVERTY LIMIT 4', 3)).resolves.toMatchObject({
      truncated: true,
    });
  });

  it('takes the first rows in the order of the query', async () => {
    const { rows, truncated } = await query(
      'SELECT range AS n FROM range(200000) ORDER BY n DESC',
      5_000,
    );
    expect(rows.map(({ n }) => n)).toEqual(
      Array.from({ length: 5_000 }, (_, i) => String(199_999 - i)),
    );
    expect(truncated).toBe(true);
  });
});

describe('the 20 MB of one result', () => {
  /** A canvas with one row for each note, dated 2001, 2002 and so on. `NOTES` stands for the table. */
  const queryNotes = async (notes: readonly string[], sql: string, limit?: number) => {
    const { canvasId: id, table } = await stage(
      notes.map((note, i) => makeStagedRow({ note, year: 2001 + i })),
    );
    return await query(sql.replaceAll('NOTES', table), limit, id);
  };
  const LONG = 'x'.repeat(9_999_000);

  it('hold 5,000 staged rows with the longest texts of the source', async () => {
    const [longest = makeStagedRow()] = (await readStagedRows('kenya.csv')).toSorted(
      (a, b) => (b.note?.length ?? 0) - (a.note?.length ?? 0),
    );
    expect(longest.note?.length).toBeGreaterThan(1_000);
    const wide = await stage(Array.from({ length: 5_000 }, () => longest));
    const { cutBySize, rows, truncated } = await query(
      `SELECT * FROM ${wide.table}`,
      5_000,
      wide.canvasId,
    );
    expect({ cutBySize, truncated }).toEqual({ cutBySize: false, truncated: false });
    expect(rows).toHaveLength(5_000);
  });

  it('cut a larger one between rows, and mark it', async () => {
    const read = await queryNotes([LONG, LONG, LONG], 'SELECT year, note FROM NOTES ORDER BY year');
    expect(read.rows.map(({ note, year }) => [year, String(note).length])).toEqual([
      [2001, 9_999_000],
      [2002, 9_999_000],
    ]);
    expect(read).toMatchObject({ columns: ['year', 'note'], cutBySize: true, truncated: true });
  });

  it('are filled without a mark when nothing is left over', async () => {
    const read = await queryNotes([LONG, LONG], 'SELECT note FROM NOTES');
    expect(read.rows).toHaveLength(2);
    expect(read).toMatchObject({ cutBySize: false, truncated: false });
  });

  it('do not take the blame for a result that the limit ended', async () => {
    const read = await queryNotes([LONG, LONG, LONG], 'SELECT note FROM NOTES', 2);
    expect(read.rows).toHaveLength(2);
    expect(read).toMatchObject({ cutBySize: false, truncated: true });
  });

  it('count bytes, not characters', async () => {
    // Accented letters, of two bytes each.
    const accented = 'é'.repeat(5_000_000);
    const read = await queryNotes([accented, accented], 'SELECT note FROM NOTES');
    expect(read.rows).toHaveLength(1);
    expect(read.cutBySize).toBe(true);
  });

  it('count what is written for each row besides its texts', async () => {
    const name = 'n'.repeat(4_000);
    const read = await query(`SELECT 1 AS "${name}" FROM range(6000)`, 5_000);
    expect(read.cutBySize).toBe(true);
    expect(read.rows.length).toBeGreaterThan(4_900);
  });

  it('hold what texts built from the longest staged ones take, and those have a bound', async () => {
    const count = (notes: number) =>
      queryNotes(
        ['x'.repeat(5_000), 'x'],
        `SELECT max(length(concat(${Array.from({ length: notes }, () => 'note').join(', ')}))) AS n FROM NOTES`,
      );
    expect((await count(8)).rows).toEqual([{ n: '40000' }]);
    expect((await failureOf(count(9))).message).toContain('more than 40000 characters');
  });

  it('refuse a first row that is larger, and say what helps', async () => {
    const failure = await failureOf(queryNotes(['x'.repeat(20_000_001)], 'SELECT note FROM NOTES'));
    expect(failure.code).toBe(JsonRpcErrorCode.ValidationError);
    expect(failure.message).toBe(
      'The first row alone is larger than the 20000000 bytes one result may have.',
    );
    expect(failure.data).toEqual({
      reason: 'sql_execution_error',
      recovery: { hint: 'Select fewer columns, or shorten long text with left(column, 200).' },
    });
  });
});

describe('a refused statement', () => {
  /**
   * What was sent, the reason, and what the message and the recovery have to say. Without a recovery
   * here the caller reads the one that the tool declares for the reason.
   */
  const REFUSALS: readonly [
    what: string,
    sql: string,
    reason: string,
    message: RegExp,
    recovery: RegExp | undefined,
  ][] = [
    [
      'an unknown column',
      'SELECT valu FROM POVERTY',
      'invalid_sql',
      /"valu" not found.*\n.*"value"/,
      /sdg_dataframe_describe/,
    ],
    [
      'an unknown function',
      'SELECT foo(value) FROM POVERTY',
      'denied_function',
      /^The function foo is refused/,
      /Use aggregates/,
    ],
    ['an unknown type', 'SELECT 1::money', 'denied_function', /money/, /Cast to a number/],
    [
      'an unknown schema',
      'SELECT * FROM other.POVERTY',
      'invalid_sql',
      /schema "other" does not exist/,
      /schema.*sdg_dataframe_describe/,
    ],
    [
      'a column outside GROUP BY',
      'SELECT area, value FROM POVERTY GROUP BY area',
      'invalid_sql',
      /"value" must appear in the GROUP BY/,
      /names/,
    ],
    [
      'a syntax error',
      'SELECT area FROM POVERTY WHERE',
      'invalid_sql',
      /syntax error at or near "WHERE"/,
      /syntax.*read-only SELECT/,
    ],
    ['a text without its end', `SELECT 'a`, 'invalid_sql', /unterminated/, /syntax/],
    [
      'curly quotes around a text',
      'SELECT 1 FROM POVERTY WHERE area = ‘Kenya’',
      'invalid_sql',
      /"‘Kenya’" not found/,
      /names/,
    ],
    [
      'a cast that fails',
      'SELECT area::INTEGER FROM POVERTY',
      'sql_execution_error',
      /'Kenya' to INT32/,
      /TRY_CAST/,
    ],
    [
      'an overflow',
      'SELECT year * 2000000000 FROM POVERTY',
      'sql_execution_error',
      /Overflow/,
      /HUGEINT or DOUBLE/,
    ],
    [
      'a subquery of many rows',
      'SELECT (SELECT year FROM POVERTY)',
      'sql_execution_error',
      /More than one row/,
      /rows/,
    ],
    [
      'a pattern that is none',
      `SELECT regexp_matches(area, '(') FROM POVERTY`,
      'sql_execution_error',
      /missing \)/,
      /pattern/,
    ],
    [
      'a zero step',
      'SELECT * FROM range(0, 10, 0)',
      'sql_execution_error',
      /interval cannot be 0/,
      undefined,
    ],
    [
      'a part of a date that no date has',
      'SELECT date_part(area, updated::DATE) FROM POVERTY',
      'sql_execution_error',
      /"Kenya" not recognized/,
      /\S/,
    ],
    [
      'a date that does not exist',
      'SELECT make_date(year, 13, 1) FROM POVERTY',
      'sql_execution_error',
      /Date out of range/,
      /\S/,
    ],
    ['DROP', 'DROP TABLE POVERTY', 'non_select_statement', /must be SELECT/, /read-only/],
    ['DELETE', 'DELETE FROM POVERTY', 'non_select_statement', /must be SELECT/, /read-only/],
    [
      'UPDATE',
      'UPDATE POVERTY SET value = 0',
      'non_select_statement',
      /must be SELECT/,
      /read-only/,
    ],
    [
      'INSERT',
      'INSERT INTO POVERTY SELECT * FROM POVERTY',
      'non_select_statement',
      /must be SELECT/,
      /read-only/,
    ],
    [
      'CREATE',
      'CREATE OR REPLACE TABLE POVERTY AS SELECT 1',
      'non_select_statement',
      /must be SELECT/,
      /read-only/,
    ],
    [
      'ALTER',
      'ALTER TABLE POVERTY RENAME TO x',
      'non_select_statement',
      /must be SELECT/,
      /read-only/,
    ],
    [
      'COPY to a file',
      `COPY POVERTY TO 'out.csv'`,
      'non_select_statement',
      /must be SELECT/,
      /read-only/,
    ],
    ['ATTACH', `ATTACH 'x.db'`, 'non_select_statement', /must be SELECT/, /read-only/],
    ['SET', 'SET threads = 1', 'non_select_statement', /must be SELECT/, /read-only/],
    [
      'PIVOT without its values',
      'PIVOT POVERTY ON year USING sum(value)',
      'non_select_statement',
      /must be SELECT/,
      /lists its values/,
    ],
    ['words', 'how poor is Kenya', 'non_select_statement', /must be SELECT/, /SELECT/],
    ['a blank', ' ', 'non_select_statement', /must be SELECT/, /SELECT/],
    [
      'a DELETE inside a SELECT',
      'WITH d AS (DELETE FROM POVERTY RETURNING *) SELECT * FROM d',
      'non_select_statement',
      /^DELETE is refused, because a query may only read\.$/,
      undefined,
    ],
    [
      'two statements',
      'SELECT 1; SELECT 2',
      'multi_statement',
      /exactly one SQL statement/,
      /one SELECT/,
    ],
    [
      'a DROP behind a SELECT',
      'SELECT 1 -- x\n; DROP TABLE POVERTY',
      'multi_statement',
      /exactly one SQL statement/,
      /one SELECT/,
    ],
    [
      'a file reader',
      `SELECT * FROM read_csv('/etc/hosts')`,
      'denied_function',
      /read_csv/,
      /sdg_dataframe_describe/,
    ],
    [
      'a quoted file reader',
      `SELECT * FROM "read_text"('/etc/hosts')`,
      'denied_function',
      /read_text/,
      /sdg_dataframe_describe/,
    ],
    [
      'a directory listing',
      `SELECT * FROM glob('/*')`,
      'denied_function',
      /glob/,
      /sdg_dataframe_describe/,
    ],
    [
      'a setting',
      `SELECT current_setting('temp_' || 'directory')`,
      'denied_function',
      /current_setting/,
      /Use aggregates/,
    ],
    [
      'a table named in a text',
      `SELECT * FROM query_table('POVERTY')`,
      'denied_function',
      /query_table/,
      /sdg_dataframe_describe/,
    ],
    [
      'a file as a table',
      `SELECT * FROM '/etc/hosts'`,
      'sql_read_only',
      /"\/etc\/hosts" names a file/,
      /sdg_dataframe_describe/,
    ],
    [
      'a URL as a table',
      `SELECT * FROM 'https://example.com/a.csv'`,
      'sql_read_only',
      /names a file/,
      /sdg_dataframe_describe/,
    ],
    [
      'the list of tables',
      'SELECT * FROM information_schema.tables',
      'system_catalog_access',
      /information_schema/,
      /sdg_dataframe_describe/,
    ],
    [
      'the catalogue of the engine',
      'SELECT * FROM duckdb_tables()',
      'denied_function',
      /duckdb_tables/,
      /sdg_dataframe_describe/,
    ],
    [
      'the catalogue of another engine',
      'SELECT * FROM sqlite_master',
      'system_catalog_access',
      /sqlite_master/,
      /sdg_dataframe_describe/,
    ],
    ['SHOW TABLES', 'SHOW TABLES', 'plan_operator_not_allowed', /disallowed/, undefined],
    [
      'a function over a column as a table',
      'SELECT * FROM POVERTY, range(year)',
      'plan_operator_not_allowed',
      /disallowed/,
      undefined,
    ],
  ];

  it.each(REFUSALS)(
    'with %s says why and what to do',
    async (_, sql, reason, message, recovery) => {
      const failure = await refusalOf(sql);
      expect(failure.code).toBe(JsonRpcErrorCode.ValidationError);
      expect(failure.data?.reason).toBe(reason);
      expect(failure.message).toMatch(message);
      // The engine's excerpt of a statement shows one the caller never sent.
      expect(failure.message).not.toMatch(/\n\n|LINE \d/);
      expect(failure.data).toEqual({
        reason,
        ...(recovery && { recovery: { hint: expect.stringMatching(recovery) } }),
      });

      const objects = await server.objectsOn(canvasId);
      expect(new Map(objects.map(({ name, rowCount }) => [name, rowCount]))).toEqual(
        new Map([
          [poverty, 8],
          [unemployment, 30],
        ]),
      );
    },
  );

  it.each([
    ['misspelled', 'SELECT * FROM df_AAAAA_AAAAA', 'df_AAAAA_AAAAA'],
    ['with a space in it', 'SELECT * FROM "df AAAAA"', 'df AAAAA'],
    ['in a join', 'SELECT * FROM POVERTY JOIN gone USING (year)', 'gone'],
    ['behind the main schema', 'SELECT * FROM main.gone', 'gone'],
  ])('with a table that is %s names it and the way to the others', async (_, sql, name) => {
    const failure = await refusalOf(sql);
    expect(failure.code).toBe(JsonRpcErrorCode.NotFound);
    expect(failure.message).toContain(`"${name}" does not exist`);
    expect(failure.literals).toEqual([name]);
    expect(failure.data).toEqual({
      reason: 'missing_table',
      recovery: {
        hint: 'Call sdg_dataframe_describe with this canvas_id to see the tables it holds.',
      },
    });
  });

  it('cannot reach a table of another canvas, and does not say that there is one', async () => {
    const other = await stage(makeStagedRows(3));
    const failure = await refusalOf(`SELECT * FROM ${other.table}`);
    expect(failure.data?.reason).toBe('missing_table');
    expect(`${failure.message}${JSON.stringify(failure.data)}`).not.toContain(other.canvasId);

    const near = `${other.table.slice(0, -1)}_`;
    const suggestion = await refusalOf(`SELECT * FROM ${near}`);
    expect(suggestion.message).not.toContain(other.table);
  });

  it('quotes no more than a thousand characters of a long value', async () => {
    const failure = await refusalOf(
      `SELECT concat(area, '${'y'.repeat(3_000)}')::INTEGER FROM POVERTY`,
    );
    expect(failure.data?.reason).toBe('sql_execution_error');
    expect(failure.message).toMatch(/^Conversion Error: Could not convert string 'Kenyay/);
    expect(failure.message).toHaveLength(1_000);
  });

  it('is one longer than 10,000 characters, by one', async () => {
    const [longest, longer] = [9_992, 9_993].map((spaces) => `SELECT 1${' '.repeat(spaces)}`);
    await expect(query(longest ?? '')).resolves.toMatchObject({ rows: [{ 1: 1 }] });
    const failure = await refusalOf(longer ?? '');
    expect(failure.code).toBe(JsonRpcErrorCode.ValidationError);
    expect(failure.message).toBe(
      'The statement is 10001 characters long. The most one query takes is 10000.',
    );
    expect(failure.data).toEqual({
      reason: 'invalid_sql',
      recovery: { hint: 'Shorten the statement, or split the work over several queries.' },
    });
  });

  it('that needs more memory than there is gets advice on the SQL, not on the engine', async () => {
    const small = openCanvas({ memoryLimitMb: 64 });
    try {
      const { canvasId: id, table } = await small.store.stage(
        { rows: [makeStagedRow({ note: 'x'.repeat(1_000_000) })] },
        ...small.startCall().args,
      );
      const failure = await failureOf(
        small.store.query(
          {
            canvasId: id,
            limit: 1,
            sql: `SELECT string_agg(note, '') AS s FROM ${table}, range(200)`,
          },
          ...small.startCall().args,
        ),
      );
      expect(failure.code).toBe(JsonRpcErrorCode.ValidationError);
      expect(failure.message).toBe('The query needs more memory than one canvas has.');
      expect(failure.data).toEqual({
        reason: 'sql_execution_error',
        recovery: {
          hint: 'Filter or aggregate each table before joining or sorting it, and select only the columns you need.',
        },
      });
      expect(await small.objectsOn(id)).toHaveLength(1);
    } finally {
      await small.close();
    }
  });
});
