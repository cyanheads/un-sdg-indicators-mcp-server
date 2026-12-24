/**
 * @fileoverview Tests for `sdg_dataframe_query`: the cells on both surfaces, what the limits leave out
 * and say about it, and what a caller reads for each refusal. The SQL engine is the real one.
 * @module tests/mcp-server/tools/definitions/dataframe-query.tool.test
 */

import { setImmediate as nextTurn } from 'node:timers/promises';
import { config } from '@cyanheads/mcp-ts-core/config';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { dataframeQueryTool } from '@/mcp-server/tools/definitions/dataframe-query.tool.js';
import { initCanvasStore } from '@/services/canvas/canvas-store.js';
import { makeStagedRow, readStagedRows } from '../../../helpers/staged-rows.js';
import {
  queryCanvas,
  refuseQuery,
  renewCanvases,
  shareCanvases,
  stageRows,
} from '../../../helpers/staging.js';
import { readMarkdown } from '../../../helpers/surfaces.js';
import { refusalOf, useFakeTime } from '../../../helpers/tool-services.js';

useFakeTime();

describe('sdg_dataframe_query', () => {
  const canvases = shareCanvases();
  let canvasId: string;
  /** Kenya's national poverty rate, eight years of it. */
  let poverty: string;
  /** Kenya's unemployment rate for three age groups, by sex: 30 rows. */
  let unemployment: string;

  beforeAll(async () => {
    const first = await stageRows(canvases, await readStagedRows('kenya.csv', 'SI_POV_NAHC'));
    canvasId = first.canvas_id;
    poverty = first.table;
    const rows = await readStagedRows('kenya.csv', 'SL_TLF_UEM');
    unemployment = (await stageRows(canvases, rows, canvasId)).table;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** `POVERTY` and `UNEMPLOYMENT` stand for the names of the two tables. */
  const named = (sql: string): string =>
    sql.replaceAll('UNEMPLOYMENT', unemployment).replaceAll('POVERTY', poverty);

  const query = (sql: string, limit?: number) => queryCanvas(canvasId, named(sql), limit);
  const refusal = (sql: string, limit?: number) => refuseQuery(canvasId, named(sql), limit);

  describe('an answer', () => {
    it('has the columns in the order selected, the rows in the order of the query, and no more', async () => {
      const answer = await query(
        'SELECT year, area, value FROM POVERTY WHERE year > 2015 ORDER BY year DESC',
      );
      expect(answer.data).toEqual({
        columns: ['year', 'area', 'value'],
        row_count: 3,
        rows: [
          { area: 'Kenya', value: 39.8, year: 2022 },
          { area: 'Kenya', value: 38.6, year: 2021 },
          { area: 'Kenya', value: 42.9, year: 2020 },
        ],
      });
      expect(answer.text).toBe(
        [
          '3 rows.',
          '',
          '| year | area | value |',
          '| --- | --- | --- |',
          '| 2022 | Kenya | 39.8 |',
          '| 2021 | Kenya | 38.6 |',
          '| 2020 | Kenya | 42.9 |',
        ].join('\n'),
      );
    });

    it('joins two measures', async () => {
      const { data } = await query(
        "SELECT a.area, a.year, a.value AS poverty, b.value AS unemployment FROM POVERTY a JOIN UNEMPLOYMENT b USING (m49, year) WHERE a.is_headline AND a.area_kind = 'country' AND b.sex = 'Total' AND b.age = '15 years old and over'",
      );
      // 2021 is the only year that has both.
      expect(data.rows).toEqual([{ area: 'Kenya', poverty: 38.6, unemployment: 5.58, year: 2021 }]);
    });

    it('has counts and sums of whole numbers as strings, and the year as a number', async () => {
      const answer = await query(
        'SELECT count(*) AS n, sum(year) AS years, max(year) AS last, round(avg(value), 6) AS mean, 12345678901234567890 AS long FROM POVERTY',
      );
      // The eight published rates add up to 354, and their years to 16,066.
      expect(answer.data.rows).toEqual([
        { last: 2022, long: '12345678901234567890', mean: 44.25, n: '8', years: '16066' },
      ]);
      expect(answer.text).toMatch(/^1 row\.\n/);
    });

    it('names the second of two equal columns apart', async () => {
      const { data } = await query(
        'SELECT a.value, b.value FROM POVERTY a JOIN UNEMPLOYMENT b USING (year) WHERE b.value = 5.58',
      );
      expect(data.columns).toEqual(['value', 'value_1']);
      expect(data.rows).toEqual([{ value: 38.6, value_1: 5.58 }]);
    });

    it.each<[string, string, unknown, string]>([
      ['NULL', 'NULL', null, '*NULL*'],
      ['an empty text', "''", '', ''],
      ['the word NULL', "'NULL'", 'NULL', 'NULL'],
      ['the word NULL with stars', "'*NULL*'", '*NULL*', '\\*NULL\\*'],
      ['spaces around a text', "' a '", ' a ', '&#32;a&#32;'],
      ['pipes', "'a | b|c'", 'a | b|c', 'a \\| b\\|c'],
      ['a line break', "'one' || chr(10) || 'two'", 'one\ntwo', 'one&#10;two'],
      ['a table row in a text', "chr(10) || '| 1 |'", '\n| 1 |', '&#10;\\| 1 \\|'],
      ['markup', "'<b>`x`</b>'", '<b>`x`</b>', '\\<b>\\`x\\`\\</b>'],
      ['a list', 'quantile_disc(2021, [0, 1])', [2021, 2021], '\\[2021,2021\\]'],
      ['a list with a gap', 'list(NULL::INTEGER)', [null], '\\[null\\]'],
      ['a list of texts', "list('a|b')", ['a|b'], '\\["a\\|b"\\]'],
      [
        'a count of values',
        "histogram('a')",
        [{ key: 'a', value: '1' }],
        '\\[{"key":"a","value":"1"}\\]',
      ],
      ['a truth value', 'false', false, 'false'],
      ['a zero', '0', 0, '0'],
      ['a small number', '9e-9::DOUBLE', 9e-9, '9e-9'],
      ['a division by zero', '1.0 / 0', 'Infinity', 'Infinity'],
      ['a date', "DATE '2026-04-09'", '2026-04-09', '2026-04-09'],
    ])('shows %s as what it is', async (_, expression, value, cell) => {
      const answer = await query(`SELECT 1 AS a, ${expression} AS b, 2 AS c`);
      expect(answer.data.rows).toEqual([{ a: 1, b: value, c: 2 }]);
      expect(answer.text.split('\n').at(-1)).toBe(`| 1 | ${cell} | 2 |`);
    });

    it('shows the names of columns as they are', async () => {
      const { data } = await query('SELECT 1 AS "rate | %", 2 AS "a_b*", 3 AS "2021"');
      expect(data.columns).toEqual(['rate | %', 'a_b*', '2021']);
    });

    it.each([
      ['a semicolon and a line break', 'SELECT max(year) AS y FROM POVERTY;\n'],
      ['comments', '-- newest\nSELECT max(year) AS y /* only */ FROM POVERTY'],
      ['no-break spaces', 'SELECT\u{a0}max(year) AS\u{a0}y FROM\u{a0}POVERTY'],
      ['line breaks of another system', 'SELECT max(year) AS y\r\nFROM POVERTY\r\n'],
    ])('is the same for SQL pasted with %s', async (_, sql) => {
      expect((await query(sql)).data.rows).toEqual([{ y: 2022 }]);
    });
  });

  describe('an answer without rows', () => {
    it('keeps the columns, and says how text is compared', async () => {
      const answer = await query("SELECT area, value FROM POVERTY WHERE area = 'kenya'");
      expect(answer.data).toEqual({
        columns: ['area', 'value'],
        notice: expect.stringMatching(/^No row matches\. .* capitals included: SELECT DISTINCT/),
        row_count: 0,
        rows: [],
      });
      expect(answer.text).toContain('0 rows.\n\n| area | value |\n| --- | --- |');
      expect(answer.text).toContain(answer.notice);
    });

    it.each([
      ['a curly apostrophe', 'C\u{f4}te d\u{2019}Ivoire'],
      ['an accent of its own', "Co\u{302}te d''Ivoire"],
      ['no accent', "Cote d''Ivoire"],
    ])('says so for a place written with %s', async (_, name) => {
      const { canvas_id, table } = await stageRows(canvases, [
        makeStagedRow({ area: "C\u{f4}te d'Ivoire", iso3: 'CIV', m49: '384' }),
      ]);
      const count = async (text: string) =>
        await queryCanvas(canvas_id, `SELECT value FROM ${table} WHERE area = '${text}'`);
      expect((await count("C\u{f4}te d''Ivoire")).data.row_count).toBe(1);
      const answer = await count(name);
      expect(answer.data.row_count).toBe(0);
      expect(answer.notice).toContain('Text is compared as written');
    });
  });

  describe('the limit', () => {
    it('is 100 rows unless the call has another, and the answer says that there are more', async () => {
      const answer = await query('SELECT range AS n FROM range(150) ORDER BY n');
      expect(answer.data.rows).toHaveLength(100);
      expect(answer.data).toMatchObject({ cap: 100, row_count: 100, shown: 100, truncated: true });
      expect(answer.data).not.toHaveProperty('applied_limit');
      expect(answer.notice).toBe(
        'The query has more rows than the 100 returned. Aggregate, add a WHERE clause, or page with ORDER BY, LIMIT and OFFSET in the SQL. A higher limit returns more, 5000 at most.',
      );
      expect(answer.text).toContain(answer.notice);
      expect(answer.text).toMatch(/truncated/i);
    });

    it.each([
      ['as many rows as there are', 'SELECT year FROM POVERTY', 8, 8],
      ['more', 'SELECT year FROM POVERTY', 50, 8],
      ['a limit that the SQL has already', 'SELECT year FROM POVERTY LIMIT 3', 3, 3],
    ])('of %s leaves nothing to say', async (_, sql, limit, count) => {
      const answer = await query(sql, limit);
      expect(Object.keys(answer.data).toSorted()).toEqual(['columns', 'row_count', 'rows']);
      expect(answer.data.row_count).toBe(count);
    });

    it('is served up to 5,000 rows, with no advice to ask for more', async () => {
      const answer = await query('SELECT range AS n FROM range(5001)', 5000);
      expect(answer.data).toMatchObject({ cap: 5000, row_count: 5000, shown: 5000 });
      expect(answer.data).not.toHaveProperty('applied_limit');
      expect(answer.notice).toMatch(/^The query has more rows than the 5000 returned\./);
      expect(answer.notice).not.toContain('A higher limit');
    });

    it('is lowered above that, and the answer says so, cut or not', async () => {
      const lowered = 'limit 9000 is above the most this tool serves, so 5000 was applied.';
      const cut = await query('SELECT range AS n FROM range(6000)', 9000);
      expect(cut.data).toMatchObject({ applied_limit: 5000, cap: 5000, row_count: 5000 });
      expect(cut.notice).toContain('The query has more rows than the 5000 returned.');
      expect(cut.notice).toContain(lowered);

      const whole = await query('SELECT year FROM POVERTY', 9000);
      expect(whole.data).toMatchObject({ applied_limit: 5000, row_count: 8 });
      expect(whole.data).not.toHaveProperty('truncated');
      expect(whole.notice).toBe(lowered);
    });

    it('goes on with LIMIT and OFFSET in the SQL, as the answer says', async () => {
      const page = (offset: number) =>
        query(`SELECT year FROM POVERTY ORDER BY year LIMIT 5 OFFSET ${offset}`);
      const [first, second] = [await page(0), await page(5)];
      expect([...first.data.rows, ...second.data.rows].map(({ year }) => year)).toEqual([
        1992, 1994, 1997, 2005, 2015, 2020, 2021, 2022,
      ]);
    });

    it('of the operator is named instead when it is lower', async () => {
      vi.spyOn(config.canvas, 'defaultRowLimit', 'get').mockReturnValue(5);
      const answer = await query('SELECT year FROM POVERTY ORDER BY year', 200);
      expect(answer.data).toMatchObject({ cap: 5, row_count: 5, shown: 5, truncated: true });
      expect(answer.notice).toMatch(/^The query has more rows than the 5 returned\./);
      // It would return no more.
      expect(answer.notice).not.toContain('A higher limit');
    });

    it.each([0, -1, 1.5])('cannot be %d', async (limit) => {
      const { code, message } = await refusal('SELECT 1', limit);
      expect(code).toBe(JsonRpcErrorCode.InvalidParams);
      expect(message).toContain('limit');
    });

    it('is refused above 5,000 where the operator wants it so', async () => {
      vi.stubEnv('SDG_CLAMP_LIMITS', 'false');
      vi.resetModules();
      try {
        const strict = await import('@/mcp-server/tools/definitions/dataframe-query.tool.js');
        const refused = await refusalOf(strict.dataframeQueryTool, {
          canvas_id: canvasId,
          limit: 5001,
          sql: 'SELECT 1',
        });
        expect(refused.code).toBe(JsonRpcErrorCode.InvalidParams);
        expect(refused.message).toContain('5000');
      } finally {
        vi.unstubAllEnvs();
        vi.resetModules();
      }
    });
  });

  it('cut by its size says that, and does not blame the limit', async () => {
    const { canvas_id, table } = await stageRows(canvases, [
      makeStagedRow({ note: 'short', year: 2001 }),
      makeStagedRow({ note: 'x'.repeat(20_000_000), year: 2002 }),
    ]);
    const answer = await queryCanvas(canvas_id, `SELECT year, note FROM ${table} ORDER BY year`);
    expect(answer.data).toMatchObject({
      cap: 100,
      row_count: 1,
      rows: [{ note: 'short', year: 2001 }],
      shown: 1,
      truncated: true,
    });
    expect(answer.notice).toMatch(/^Only the first row came back, .* at most 20 MB\./);
    expect(answer.notice).toContain('Select fewer columns, shorten long text');
    expect(answer.notice).not.toMatch(/higher limit|more rows than/);
  });

  describe('a refusal', () => {
    /**
     * For each declared reason that a statement can provoke: the statement, and what the message and
     * the recovery say. `sql_parse_error` and `denied_function_in_plan` are declared because the
     * engine can report them, and no statement is known that gets that far.
     */
    const REFUSALS: readonly [
      reason: string,
      what: string,
      sql: string,
      message: RegExp,
      recovery: RegExp,
    ][] = [
      [
        'missing_table',
        'a table that is not there',
        'SELECT * FROM df_AAAAA_AAAAA',
        /"df_AAAAA_AAAAA" does not exist/,
        /^Call sdg_dataframe_describe with this canvas_id to see the tables it holds\.$/,
      ],
      [
        'invalid_sql',
        'a misspelled column',
        'SELECT valu FROM POVERTY',
        /"valu" not found/,
        /sdg_dataframe_describe/,
      ],
      [
        'invalid_sql',
        'curly quotes around a text',
        'SELECT 1 FROM POVERTY WHERE area = \u{2018}Kenya\u{2019}',
        /\u{2018}Kenya\u{2019}/u,
        /names/,
      ],
      [
        'sql_execution_error',
        'a cast that fails',
        'SELECT area::INTEGER FROM POVERTY',
        /'Kenya' to INT32/,
        /TRY_CAST/,
      ],
      [
        'sql_execution_error',
        'an argument that makes no sense',
        'SELECT * FROM range(0, 10, 0)',
        /interval cannot be 0/,
        /^Correct the expression the message names, or leave out the rows it fails on with a WHERE clause\.$/,
      ],
      [
        'non_select_statement',
        'a statement that writes',
        'DROP TABLE POVERTY',
        /must be SELECT/,
        /read-only/,
      ],
      [
        'non_select_statement',
        'SQL in a code fence',
        '```sql\nSELECT 1\n```',
        /must be SELECT/,
        /SELECT/,
      ],
      ['non_select_statement', 'a blank', ' ', /must be SELECT/, /SELECT/],
      [
        'multi_statement',
        'two statements',
        'SELECT 1; SELECT 2',
        /exactly one SQL statement/,
        /one SELECT/,
      ],
      [
        'invalid_sql',
        'a text as long as an argument says',
        "SELECT repeat('a', 1000000000)",
        /^Written out in full, the query builds texts of more than 40000 characters from one row\.$/,
        /cut long texts first, as in left\(note, 200\)/,
      ],
      [
        'denied_function',
        'a text as long as a value says',
        "SELECT lpad(area, year, ' ') FROM POVERTY",
        /^The function lpad is only run with its length written as a number\.$/,
        /^Write it as in lpad\(m49, 3, '0'\)\.$/,
      ],
      [
        'denied_function',
        'a function that is not on the list',
        'SELECT hex(area) FROM POVERTY',
        /^The function hex is refused, because only those that keep a result in proportion to the tables are run\.$/,
        /^Use aggregates, window functions, arithmetic, and text functions such as concat, lower and substring\.$/,
      ],
      [
        'denied_function',
        'a file reader',
        "SELECT * FROM read_csv('/etc/hosts')",
        /read_csv/,
        /^Read the staged tables, which sdg_dataframe_describe lists/,
      ],
      [
        'sql_read_only',
        'a file as a table',
        "SELECT * FROM '/etc/hosts'",
        /names a file/,
        /sdg_dataframe_describe/,
      ],
      [
        'system_catalog_access',
        'the list of all tables',
        'SELECT * FROM information_schema.tables',
        /information_schema/,
        /sdg_dataframe_describe/,
      ],
      [
        'plan_operator_not_allowed',
        'SHOW TABLES',
        'SHOW TABLES',
        /disallowed/,
        /^Send one read-only SELECT with joins, .* For names, call sdg_dataframe_describe\.$/,
      ],
    ];

    it.each(REFUSALS)(
      'as %s, for %s, has the reason, the message and the way on',
      async (reason, _, sql, message, recovery) => {
        const refused = await refusal(sql);
        expect(refused).toMatchObject({
          code:
            reason === 'missing_table'
              ? JsonRpcErrorCode.NotFound
              : JsonRpcErrorCode.ValidationError,
          reason,
        });
        expect(refused.message).toMatch(message);
        expect(refused.recovery).toMatch(recovery);
        // Names that the caller sent stand as code there.
        const shown = readMarkdown(refused.text).replaceAll('`', '');
        expect(shown).toContain(refused.message);
        expect(shown).toContain(refused.recovery);
        // Methods and tools that this server does not have.
        expect(shown).not.toMatch(/registerTable|importFrom|dataframe-describe|CANVAS_|\bview\b/);
      },
    );

    it('leaves the tables as they were', async () => {
      for (const sql of [
        'DELETE FROM POVERTY',
        'DROP TABLE POVERTY',
        'SELECT 1; DROP TABLE POVERTY',
      ]) {
        await refusal(sql);
      }
      expect((await query('SELECT count(*) AS n FROM POVERTY')).data.rows).toEqual([{ n: '8' }]);
    });

    it('of a table on another canvas does not say that there is one', async () => {
      const other = await stageRows(canvases, [makeStagedRow()]);
      const refused = JSON.stringify(await refusal(`SELECT * FROM ${other.table}`));
      const invented = JSON.stringify(await refusal('SELECT * FROM df_AAAAA_AAAAA'));
      expect(refused.replaceAll(other.table, 'df_AAAAA_AAAAA')).toBe(invented);
    });

    it.each([
      ['nothing', '', /sql/],
      ['more than 10,000 characters', `SELECT 1${' '.repeat(9_993)}`, /sql.*10000/s],
    ])('of %s names the input', async (_, sql, message) => {
      const refused = await refusal(sql);
      expect(refused.code).toBe(JsonRpcErrorCode.InvalidParams);
      expect(refused.message).toMatch(message);
    });

    it('is never the answer to the longest statement there may be', async () => {
      const { data } = await query(`SELECT 1 AS n${' '.repeat(9_987)}`);
      expect(data.rows).toEqual([{ n: 1 }]);
    });

    it.each(['AAAAAAAAAA', '----------'])(
      'of the unknown canvas %s says how to get one',
      async (id) => {
        const refused = await refuseQuery(id, 'SELECT 1');
        expect(refused).toMatchObject({
          code: JsonRpcErrorCode.NotFound,
          message: 'No canvas has this id, or it has expired.',
          reason: 'canvas_not_found',
          recovery: 'Call sdg_query_data with stage true to stage the data again.',
        });
        expect(refused.text).toContain(refused.recovery);
        expect(refused.text).not.toContain(canvasId);
      },
    );

    it.each(['', 'df_7KQ2M_X4D9P', 'AAAAAAAAAA '])(
      'of "%s" says what an id looks like',
      async (id) => {
        const refused = await refuseQuery(id, 'SELECT 1');
        expect(refused.code).toBe(JsonRpcErrorCode.InvalidParams);
        expect(refused.message).toMatch(/canvas_id.*A table name is not a canvas ID/s);
      },
    );
  });

  it('declares the reasons that it can give, and no other', () => {
    expect(dataframeQueryTool.errors?.map(({ reason }) => reason).toSorted()).toEqual([
      'canvas_not_found',
      'canvas_unavailable',
      'denied_function',
      'denied_function_in_plan',
      'invalid_sql',
      'missing_table',
      'multi_statement',
      'non_select_statement',
      'plan_operator_not_allowed',
      'sql_execution_error',
      'sql_parse_error',
      'sql_read_only',
      'system_catalog_access',
    ]);
  });

  it('ends a query that is running when the caller cancels', async () => {
    const controller = new AbortController();
    const running = refusalOf(
      dataframeQueryTool,
      {
        canvas_id: canvasId,
        // Runs until it is stopped.
        sql: 'SELECT count(*) AS n FROM range(1000000000) a, range(1000000) b WHERE a.range % 7 = b.range % 5',
      },
      { engine: true, signal: controller.signal },
    );
    await nextTurn();
    controller.abort(new Error('the client went away'));
    const refused = await running;
    expect(refused.code).toBe(JsonRpcErrorCode.RequestCancelled);
    expect(refused.message).toContain('the client went away');
    expect((await query('SELECT count(*) AS n FROM POVERTY')).data.rows).toEqual([{ n: '8' }]);
  });
});

describe('sdg_dataframe_query without the SQL engine', () => {
  renewCanvases();

  it('is refused with the way to go on without it', async () => {
    initCanvasStore(undefined);
    const refused = await refuseQuery('AAAAAAAAAA', 'SELECT 1');
    expect(refused).toMatchObject({
      code: JsonRpcErrorCode.ServiceUnavailable,
      message: 'The SQL engine is not available.',
      reason: 'canvas_unavailable',
      recovery:
        'Tables cannot be staged right now. Call sdg_query_data without stage and page through rows with offset.',
    });
    expect(refused.text).toContain(refused.recovery);
  });
});
