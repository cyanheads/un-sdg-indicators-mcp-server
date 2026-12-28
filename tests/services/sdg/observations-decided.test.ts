/**
 * @fileoverview Tests for figures read by decided category: the requests it takes, and that its rows
 * are the ones the headline rule picks from the whole series. The network is faked at `fetch`, with
 * published rows behind it.
 * @module tests/services/sdg/observations-decided.test
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { categoryLabel } from '@/services/sdg/figures.js';
import { categoriesInUse, selectRows } from '@/services/sdg/headline.js';
import type { DecidedRead } from '@/services/sdg/observations.js';
import { parseObservations } from '@/services/sdg/sdmx-parse.js';
import type { Where } from '@/services/sdg/shapes.js';
import {
  DIMENSION_IDS,
  DIMENSION_NAMES,
  type Labels,
  type Observation,
} from '@/services/sdg/types.js';
import { resolvePins } from '@/services/sdg/where.js';
import { createCaller, type Reply, watch } from '../../helpers/fake-host.js';
import {
  endOf,
  type FakeSources,
  readLines,
  resultOf,
  selectLines,
  startServices,
  type TestServices,
  writeLine,
  writeTable,
} from '../../helpers/fake-sources.js';
import { readFixture } from '../../helpers/fixtures.js';

const SECOND = 1_000;

/** Long enough for a request to fail and for both of its retries to fail too. */
const RETRIES = 3 * SECOND;

const DOWN: Reply = { body: 'Service Unavailable', status: 503 };

const PUBLISHED = readLines(
  'kenya.csv',
  'fifty-places.csv',
  'education-completion.csv',
  'catalogue/cells.csv',
);

let services: TestServices;
let sources: FakeSources;
let labels: Labels;

beforeAll(async () => {
  // Loads the CSV library, which the parser does on first use and no fake timer can hurry.
  await parseObservations(readFixture('mexico.csv'));
});

beforeEach(async () => {
  vi.useFakeTimers({ now: new Date('2026-12-23T12:00:00Z') });
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  services = startServices(PUBLISHED);
  sources = services.sources;
  ({ labels } = await resultOf(services.catalog.get(createCaller().call)));
  sources.news();
});

afterEach(() => {
  services.stop();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const decide = (series: string, where?: Where, call = createCaller().call): Promise<DecidedRead> =>
  services.observations.readDecided(series, where, call);

/** Year and value of every row, by place. */
const figuresOf = ({ rows }: DecidedRead) =>
  Object.fromEntries(
    Array.from(rows, ([area, list]) => [
      area,
      list.map(({ value, year }) => [year, value.kind === 'number' ? value.value : value.kind]),
    ]),
  );

/** The settled dimensions that are not at their total, and the ones without a total. */
const decisionOf = ({ decision: { noTotalFor, used } }: DecidedRead) => ({
  noTotalFor,
  used: Object.fromEntries([...used].filter(([, category]) => category !== '_T')),
});

/** Only rows of these cells are published. */
function publishOnly(...keys: readonly string[]): void {
  sources.rows = keys.flatMap((key) => selectLines(PUBLISHED, key));
}

describe('a series in its decided category', () => {
  it('takes a coverage, and then the figures of every place in the categories in use', async () => {
    const read = await resultOf(decide('SE_TOT_CPLR'));
    // The second key and the rows are those of a saved request and its answer.
    expect(sources.news()).toEqual([
      'coverage ..SE_TOT_CPLR............',
      'data ..SE_TOT_CPLR.._T._T._T._T.._T._T._T._T._T._T',
    ]);
    const answer = await parseObservations(readFixture('education-completion-decided.csv'));
    expect(read.rows).toEqual(new Map([['226', answer]]));
    expect(decisionOf(read)).toEqual({ noTotalFor: ['EDUCATION_LEV'], used: {} });
    expect(read.decision.used.size).toBe(10);
    expect(read.unmatched).toEqual([]);
  });

  it('settles on a lone category without a total, and says which', async () => {
    const read = await resultOf(decide('SL_EMP_FTLINJUR'));
    expect(decisionOf(read)).toEqual({ noTotalFor: [], used: { AGE: 'Y_GE15' } });
    expect(sources.news().at(-1)).toBe(
      'data ..SL_EMP_FTLINJUR.._T.Y_GE15._T._T._T._T._T._T._T._T._T',
    );
    expect(figuresOf(read)).toEqual({ 214: [[2008, 17.93]], 858: [[2018, 3.73]] });
  });

  it('never settles on a lone city', async () => {
    publishOnly('..SP_TRN_PUBL.20...........');
    const read = await resultOf(decide('SP_TRN_PUBL'));
    expect(decisionOf(read)).toEqual({ noTotalFor: ['CUST_BREAKDOWN'], used: {} });
    expect(sources.news().at(-1)).toBe('data ..SP_TRN_PUBL.._T._T._T._T._T._T.._T._T._T._T');
    expect(read.rows.get('20')?.map(({ placeLabel }) => placeLabel)).toEqual(['Andorra la Vella']);
  });

  it('lists the places that only have other categories, without rows', async () => {
    const read = await resultOf(decide('SI_POV_NAHC'));
    // Argentina publishes an urban figure alone.
    expect([...read.coverage.areas].toSorted()).toEqual(['32', '4', '404']);
    expect([...read.rows.keys()].toSorted()).toEqual(['4', '404']);
  });

  it('keeps its placeholders', async () => {
    const read = await resultOf(decide('PD_AGR_LSFP'));
    expect(read.rows.get('524')).toHaveLength(19);
    expect(figuresOf(read)[524]?.[0]).toEqual([2001, 'placeholder']);
  });

  it('has a decision and no rows when nobody publishes the totals together', async () => {
    publishOnly('..SG_DMK_JDC.426...........');
    const read = await resultOf(decide('SG_DMK_JDC'));
    expect(read.rows.size).toBe(0);
    expect(decisionOf(read)).toEqual({ noTotalFor: ['OCCUPATION'], used: {} });
    expect(read.decision.used.get('SEX')).toBe('_T');
    expect(read.coverage.areas).toEqual(new Set(['426']));
    expect(sources.news()).toEqual([
      'coverage ..SG_DMK_JDC............',
      'data ..SG_DMK_JDC.._T._T._T._T._T.._T._T._T._T._T',
    ]);
  });

  it.each(['ER_MRN_MARIN', 'SG_POV_DOM'])(
    'is nothing for the unpublished %s, without a request',
    async (code) => {
      for (const where of [undefined, { sex: 'Female' }, { place: 'Nairobi' }]) {
        const read = await resultOf(decide(code, where));
        expect(read.rows.size).toBe(0);
        expect(read.coverage).toMatchObject({ areas: new Set(), observations: 0 });
        expect(read.unmatched).toEqual([]);
      }
      expect(sources.news()).toEqual([]);
    },
  );
});

describe('a category that the caller names', () => {
  it('goes into both keys, and the rest is decided beside it', async () => {
    const read = await resultOf(decide('SL_TLF_UEM', { sex: 'Female' }));
    expect(sources.news()).toEqual([
      'coverage ..SL_TLF_UEM............',
      'coverage ..SL_TLF_UEM..F..........',
      'data ..SL_TLF_UEM..F.._T._T._T._T._T._T._T._T._T',
    ]);
    expect(decisionOf(read)).toEqual({ noTotalFor: ['AGE'], used: { SEX: 'F' } });
    expect(read.choices.get('SEX')).toEqual(new Set(['F']));
    expect(read.choices.get('AGE')).toEqual(new Set(['Y15T24', 'Y_GE15', 'Y_GE25']));
    expect(figuresOf(read)).toMatchObject({ 16: [[2000, 6.01]], 795: [[2010, 2.3]] });
  });

  it.each(['15 to 24 years old', '15 to 24', '15-24', '15\u{2013}24', 'Y15T24'])(
    'can be written as %j',
    async (age) => {
      const read = await resultOf(decide('SL_TLF_UEM', { age, sex: 'MALE' }));
      expect(read.unmatched).toEqual([]);
      expect(figuresOf(read)).toEqual({
        148: [[2018, 2.39]],
        262: [[2017, 72.01]],
        404: [
          [2016, 7.29],
          [2019, 11.98],
          [2021, 8.18],
        ],
      });
    },
  );

  it('selects the places that publish it and no total', async () => {
    const read = await resultOf(decide('SI_POV_NAHC', { location: 'urban' }));
    expect([...read.rows.keys()]).toEqual(['32']);
    expect(read.rows.get('32')).toHaveLength(9);
    expect(read.coverage.areas.size).toBe(3);
  });

  it('can have two codes, whose rows are both returned', async () => {
    const [plain = ''] = [writeLine('SE_TOT_CPLR', '404')];
    sources.rows = ['ISCED11_1', 'ISCED11_10', 'ISCED11_2'].map((code) =>
      plain.replace(',404,_T,_T,_T,_T,_T,', `,404,_T,_T,_T,_T,${code},`),
    );
    const read = await resultOf(decide('SE_TOT_CPLR', { education: 'Primary education' }));
    expect(sources.news().at(-1)).toBe(
      'data ..SE_TOT_CPLR.._T._T._T._T.ISCED11_1+ISCED11_10._T._T._T._T._T._T',
    );
    expect(read.decision.noTotalFor).toEqual(['EDUCATION_LEV']);
    expect(read.rows.get('404')?.map(({ dims }) => dims.EDUCATION_LEV)).toEqual([
      'ISCED11_1',
      'ISCED11_10',
    ]);
  });

  it('can be the total', async () => {
    const read = await resultOf(decide('SP_TRN_PUBL', { place: 'Total' }));
    expect(sources.news()).toEqual([
      'coverage ..SP_TRN_PUBL............',
      'coverage ..SP_TRN_PUBL........_T....',
      'data ..SP_TRN_PUBL.._T._T._T._T._T._T._T._T._T._T._T',
    ]);
    expect(figuresOf(read)).toEqual({
      1: [[2020, 60.9]],
      458: [[2020, 74.1]],
      484: [[2020, 30.7]],
    });
  });

  it('is unset when it is blank', async () => {
    const plain = await resultOf(decide('SL_TLF_UEM'));
    sources.news();
    const blank = await resultOf(decide('SL_TLF_UEM', { age: '  ', place: '', sex: '' }));
    expect(blank.rows).toEqual(plain.rows);
    expect(sources.news()).toEqual([]);
  });

  it('is reported with the ones in use when the series does not have it', async () => {
    const read = await resultOf(decide('SL_TLF_UEM', { age: '15 to 24', sex: 'purple' }));
    expect(read.unmatched).toEqual([
      {
        available: expect.arrayContaining(['Female', 'Male']),
        hasTotal: true,
        name: 'sex',
        value: 'purple',
      },
    ]);
    expect(read.rows.size).toBe(0);
    expect(read.choices.get('SEX')).toEqual(new Set(['F', 'M', '_T']));
    expect(sources.news()).toEqual(['coverage ..SL_TLF_UEM............']);
  });

  it('can match nothing together with another one, though the series has both', async () => {
    const read = await resultOf(
      decide('SG_DMK_JDC', { disability: 'Persons with disability', sex: 'Female' }),
    );
    expect(read.unmatched).toEqual([]);
    expect(read.rows.size).toBe(0);
    expect(read.decision).toEqual({ noTotalFor: [], used: new Map() });
    // The caller learns what the whole series has.
    expect(read.choices.get('SEX')).toEqual(new Set(['_T', 'F', 'M']));
    expect(read.choices.get('DISABILITY_STATUS')).toEqual(new Set(['_T', 'PD', 'PWD']));
    expect([...read.coverage.areas].toSorted()).toEqual(['1', '112', '404', '426']);
    expect(sources.news()).toEqual([
      'coverage ..SG_DMK_JDC............',
      'coverage ..SG_DMK_JDC..F........PD..',
    ]);
  });
});

describe('a city, site or partner country that the caller names', () => {
  it('is found by its label among the rows of the whole series', async () => {
    const read = await resultOf(decide('SP_TRN_PUBL', { place: 'Kuala Lumpur' }));
    expect(sources.news()).toEqual([
      'coverage ..SP_TRN_PUBL............',
      'data ..SP_TRN_PUBL............',
    ]);
    expect(figuresOf(read)).toEqual({ 458: [[2020, 76.5]] });
    expect(decisionOf(read)).toEqual({
      noTotalFor: [],
      used: { CUST_BREAKDOWN: 'Kuala Lumpur' },
    });
    expect(read.choices.get('SEX')).toEqual(new Set(['_T', 'F', 'M']));
  });

  it('is decided on its own rows, whatever the rest of the series has', async () => {
    // Every other row of the series has a total for sex. This one city has none.
    sources.rows = sources.rows.filter(
      (line) => !line.includes(',Kuala Lumpur,') || line.includes(',458,F,'),
    );
    const read = await resultOf(decide('SP_TRN_PUBL', { place: 'Kuala Lumpur' }));
    expect(decisionOf(read).used).toEqual({ CUST_BREAKDOWN: 'Kuala Lumpur', SEX: 'F' });
    expect(read.choices.get('SEX')).toEqual(new Set(['F']));
    expect(figuresOf(read)).toEqual({ 458: [[2020, 75.3]] });
  });

  it.each([
    'Tiran\u{eb} (Tirana)',
    'Tirane\u{308} (Tirana)',
    'tirane (tirana)',
    ' TIRANE  TIRANA ',
  ])('can be written as %j', async (place) => {
    expect(figuresOf(await resultOf(decide('SP_TRN_PUBL', { place })))).toEqual({
      8: [[2020, 63.6]],
    });
  });

  it.each(['C01', 'Custom code 01'])(
    'is never found by %j, which each country reuses',
    async (place) => {
      const read = await resultOf(decide('SP_TRN_PUBL', { place }));
      expect(read.rows.size).toBe(0);
      expect(read.unmatched).toMatchObject([{ name: 'place', value: place }]);
      // Three countries call their first city C01.
      expect(read.unmatched[0]?.available).toEqual(
        expect.arrayContaining(['Andorra la Vella', 'Ipoh', 'Tiran\u{eb} (Tirana)']),
      );
      expect(read.unmatched[0]?.available).not.toContain(place);
    },
  );

  it('is returned for every country that has one of that name', async () => {
    const [andorra = ''] = selectLines(PUBLISHED, '..SP_TRN_PUBL.20...........');
    sources.rows = [...sources.rows, andorra.replace(',20,', ',724,').replace(',C01,', ',C77,')];
    const read = await resultOf(decide('SP_TRN_PUBL', { place: 'Andorra la Vella' }));
    expect(figuresOf(read)).toEqual({ 20: [[2020, 88.1]], 724: [[2020, 88.1]] });
    expect(decisionOf(read).noTotalFor).toEqual([]);
  });

  it('is combined with another category', async () => {
    const both = await resultOf(decide('SP_TRN_PUBL', { place: 'Kuala Lumpur', sex: 'Female' }));
    expect(figuresOf(both)).toEqual({ 458: [[2020, 75.3]] });

    const neither = await resultOf(decide('SP_TRN_PUBL', { place: 'Ipoh', sex: 'Female' }));
    expect(neither.unmatched).toEqual([]);
    expect(neither.rows.size).toBe(0);
    expect(neither.decision).toEqual({ noTotalFor: [], used: new Map() });
    expect(neither.choices.get('CUST_BREAKDOWN')).toContain('Ipoh');
    expect(neither.choices.get('SEX')).toContain('F');
  });

  it('costs no figures where the series has no such places', async () => {
    const read = await resultOf(decide('SL_TLF_UEM', { place: 'Nairobi' }));
    expect(read.unmatched).toMatchObject([{ name: 'place', value: 'Nairobi' }]);
    expect(sources.news()).toEqual(['coverage ..SL_TLF_UEM............']);
  });

  it('costs none either when another category is not there', async () => {
    const read = await resultOf(decide('SP_TRN_PUBL', { place: 'Ipoh', sex: 'purple' }));
    expect(read.unmatched).toMatchObject([{ name: 'sex', value: 'purple' }]);
    expect(sources.news()).toEqual(['coverage ..SP_TRN_PUBL............']);
  });

  it('has no total to be found by where only single places are published', async () => {
    const read = await resultOf(decide('SI_RMT_COST_BC', { place: 'Total' }));
    expect(read.rows.size).toBe(0);
    expect(read.unmatched).toMatchObject([{ name: 'place', value: 'Total' }]);
    expect(read.unmatched[0]?.available.toSorted()).toEqual(['Nigeria', 'Ukraine']);
  });
});

describe('the rows of a decided read', () => {
  /** Every category in use on its own, and every two of different dimensions. */
  function choicesIn(rows: readonly Observation[]): readonly Where[] {
    const single = [...categoriesInUse(rows)].flatMap(([dimension, categories]) =>
      Array.from(categories, (category) => ({
        name: DIMENSION_NAMES[dimension],
        value: categoryLabel(dimension, category, labels),
      })),
    );
    return [
      {},
      ...single.map(({ name, value }) => ({ [name]: value })),
      ...single.flatMap((one, index) =>
        single
          .slice(index + 1)
          .filter(({ name }) => name !== one.name)
          .map((other) => ({ [one.name]: one.value, [other.name]: other.value })),
      ),
    ];
  }

  /** Tests per series, each with its share of the choices, so that none runs long on a busy machine. */
  const PARTS = 5;

  describe.each([
    ['SL_TLF_UEM', 'three age groups and no total'],
    ['SG_DMK_JDC', 'totals that nobody publishes together'],
    ['SP_TRN_PUBL', 'cities beside national figures'],
    ['SI_RMT_COST_BC', 'partner countries alone'],
    ['AG_FPA_COMM', 'another product in each place'],
    ['SE_TOT_CPLR', 'one level of education per row'],
    ['SI_POV_NAHC', 'one place with an urban figure alone'],
    ['SH_HIV_INCD', 'sexes and ages'],
    ['SH_DYN_MORT', 'a lone age group'],
  ])('are those of the rule over the whole of %s, with %s', (series) => {
    it.each(Array.from({ length: PARTS }, (_, part) => part + 1))(
      `part %i of ${PARTS}`,
      async (part) => {
        const all = await parseObservations(
          writeTable(selectLines(PUBLISHED, `..${series}............`)),
        );
        const every = choicesIn(all);
        expect(every.length).toBeGreaterThan(DIMENSION_IDS.length);
        const choices = every.filter((_, index) => index % PARTS === part - 1);
        let empty = 0;
        for (const where of choices) {
          const { pins, unmatched } = resolvePins(where, categoriesInUse(all), labels);
          const { noTotalFor, rows, used } = selectRows(all, { pins });
          const read = await resultOf(decide(series, where));
          const asked = JSON.stringify(where);
          expect(unmatched, asked).toEqual([]);
          expect(read.unmatched, asked).toEqual([]);
          expect(read.rows, asked).toEqual(Map.groupBy(rows, ({ area }) => area));
          expect(read.decision, asked).toEqual({ noTotalFor, used });
          if (rows.length === 0) empty += 1;
        }
        expect(empty).toBeLessThan(choices.length);
      },
    );
  });
});

describe('what a decided read leaves behind', () => {
  it('serves the same question again, and part of another one', async () => {
    await resultOf(decide('SL_TLF_UEM', { sex: 'Female' }));
    sources.news();
    await resultOf(decide('SL_TLF_UEM', { sex: 'female' }));
    expect(sources.news()).toEqual([]);
    await resultOf(decide('SL_TLF_UEM', { sex: 'Male' }));
    expect(sources.news()).toEqual([
      'coverage ..SL_TLF_UEM..M..........',
      'data ..SL_TLF_UEM..M.._T._T._T._T._T._T._T._T._T',
    ]);
  });

  it('is never taken for all that a place has', async () => {
    await resultOf(decide('SE_TOT_CPLR'));
    sources.news();
    const { read } = await resultOf(
      services.observations.readPairs(
        { areas: ['226'], series: ['SE_TOT_CPLR'] },
        createCaller().call,
      ),
    );
    expect(read.get('SE_TOT_CPLR')?.get('226')).toHaveLength(30);
    expect(sources.news()).toEqual(['data ..SE_TOT_CPLR.226...........']);
    expect((await resultOf(decide('SE_TOT_CPLR'))).rows.get('226')).toHaveLength(3);
  });

  it('is shared by two callers at the same time, one of whom cancels', async () => {
    sources.disturb = () => ({ delayMs: 2 * SECOND });
    const leaving = createCaller();
    const left = watch(decide('SE_TOT_CPLR', undefined, leaving.call));
    const staying = watch(decide('SE_TOT_CPLR'));
    await vi.advanceTimersByTimeAsync(3 * SECOND);
    const reason = new Error('The caller left.');
    leaving.cancel(reason);
    await vi.advanceTimersByTimeAsync(SECOND);
    expect(left.error).toBe(reason);
    expect(staying.value?.rows.get('226')).toHaveLength(3);
    expect(sources.news()).toHaveLength(2);
  });
});

describe('a decided read that fails', () => {
  it.each(['coverage', 'data'])('rejects with the failure of its %s', async (request) => {
    sources.disturb = (label) => (label.startsWith(request) ? DOWN : undefined);
    expect((await endOf(decide('SE_TOT_CPLR'), RETRIES)).error).toMatchObject({
      code: JsonRpcErrorCode.ServiceUnavailable,
      data: { reason: 'upstream_unavailable' },
    });
  });

  it('keeps the coverage it had read', async () => {
    sources.disturb = (label) => (label.startsWith('data') ? DOWN : undefined);
    await endOf(decide('SE_TOT_CPLR'), RETRIES);
    sources.disturb = () => undefined;
    sources.news();
    expect((await resultOf(decide('SE_TOT_CPLR'))).rows.size).toBe(1);
    expect(sources.news()).toEqual(['data ..SE_TOT_CPLR.._T._T._T._T.._T._T._T._T._T._T']);
  });

  it('gives up when the time of the call is over', async () => {
    sources.disturb = (label) => (label.startsWith('data') ? 'hang' : undefined);
    const { afterMs, error } = await endOf(decide('SE_TOT_CPLR'), 55 * SECOND);
    expect(afterMs).toBe(55_000);
    expect(error).toMatchObject({ data: { reason: 'upstream_timeout' } });
  });
});
