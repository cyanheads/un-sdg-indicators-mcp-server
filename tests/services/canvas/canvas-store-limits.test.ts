/**
 * @fileoverview Tests for what ends a canvas call early, on the real SQL engine: the size of a
 * canvas with calls that arrive together, a caller that cancels, and time that runs out.
 * @module tests/services/canvas/canvas-store-limits.test
 */

import { setImmediate as nextTurn } from 'node:timers/promises';
import { config } from '@cyanheads/mcp-ts-core/config';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CanvasStore, StagedRow } from '@/services/canvas/canvas-store.js';
import { failureOf, openCanvas, type TestCanvas, type ToolCall } from '../../helpers/canvas.js';
import { watch } from '../../helpers/fake-host.js';
import { makeStagedRow, makeStagedRows } from '../../helpers/staged-rows.js';

/** Runs until it is stopped. */
const ENDLESS_SQL =
  'SELECT count(*) AS n FROM range(1000000000) a, range(1000000) b WHERE a.range % 7 = b.range % 5';

const ROOM_ELSEWHERE =
  'Send the call without canvas_id to start a new canvas, or with fewer series or places.';

let server: TestCanvas;
let store: CanvasStore;

beforeEach(() => {
  server = openCanvas();
  store = server.store;
});

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await server.close();
});

const stage = (
  rows: readonly StagedRow[],
  canvasId?: string,
  { args }: ToolCall = server.startCall(),
) => store.stage({ rows, ...(canvasId !== undefined && { canvasId }) }, ...args);

const tablesOn = async (canvasId: string) =>
  (await store.describe(canvasId, ...server.startCall().args)).tables;

/** One row, many times over, which takes no more memory than one. */
const repeatRow = (count: number): StagedRow[] => new Array<StagedRow>(count).fill(makeStagedRow());

/** One row that is counted as many, so that a canvas is full at once. */
const countAs = (count: number): readonly StagedRow[] => {
  const rows = makeStagedRows(1);
  return {
    entries: () => rows.entries(),
    length: count,
    [Symbol.iterator]: () => rows.values(),
  } as unknown as readonly StagedRow[];
};

/** A row that calls `onRead` as the engine takes it. */
const makeTripwire = (onRead: () => void): StagedRow =>
  Object.defineProperty({ ...makeStagedRow() }, 'title', {
    enumerable: true,
    get: () => {
      onRead();
      return 'Proportion of population living below the national poverty line (%)';
    },
  });

describe('one canvas with 17 tables', () => {
  let canvasId: string;
  let tables: readonly string[];

  beforeEach(async () => {
    const first = await stage(makeStagedRows(1));
    ({ canvasId } = first);
    const others = await Promise.all(
      Array.from({ length: 16 }, () => stage(makeStagedRows(1), canvasId)),
    );
    tables = [first, ...others].map(({ table }) => table);
  });

  it('takes three more, however many arrive together', async () => {
    const outcomes = await Promise.allSettled(
      Array.from({ length: 6 }, () => stage(makeStagedRows(2), canvasId)),
    );
    const staged = outcomes.flatMap((outcome) =>
      outcome.status === 'fulfilled' ? [outcome.value.table] : [],
    );
    const refused = outcomes.flatMap((outcome) =>
      outcome.status === 'rejected' ? [outcome.reason as unknown] : [],
    );
    expect([staged.length, refused.length]).toEqual([3, 3]);
    expect((await server.objectsOn(canvasId)).map(({ name }) => name).toSorted()).toEqual(
      [...tables, ...staged].toSorted(),
    );
    for (const error of refused) {
      const failure = await failureOf(Promise.reject(error));
      expect(failure.code).toBe(JsonRpcErrorCode.RateLimited);
      expect(failure.message).toBe(
        'One canvas holds at most 20 tables and 1000000 rows in all. This one has 20 tables with 23 rows, and the call would add 2.',
      );
      expect(failure.data).toEqual({
        reason: 'canvas_capacity_exhausted',
        retryable: false,
        recovery: { hint: ROOM_ELSEWHERE },
      });
    }
  });

  it('has room for one more after each table that is dropped', async () => {
    await Promise.all(Array.from({ length: 3 }, () => stage(makeStagedRows(1), canvasId)));
    await failureOf(stage(makeStagedRows(1), canvasId));
    const [table = ''] = tables;
    await store.drop(canvasId, table, ...server.startCall().args);
    // A table that has gone already makes no room.
    await store.drop(canvasId, table, ...server.startCall().args);
    await expect(stage(makeStagedRows(1), canvasId)).resolves.toMatchObject({ rowCount: 1 });
    await failureOf(stage(makeStagedRows(1), canvasId));
  });
});

describe('one canvas', () => {
  it('counts the rows of stages that are still running', async () => {
    const { canvasId } = await stage(makeStagedRows(5));
    const running = [server.startCall(), server.startCall()];
    const stages = Promise.allSettled(
      running.map((call) => stage(repeatRow(400_000), canvasId, call)),
    );
    // The third arrives before the first two have a table in the engine.
    const failure = await failureOf(stage(repeatRow(200_000), canvasId));
    const reason = new Error('the client went away');
    for (const { cancel } of running) cancel(reason);
    const refusal = { reason, status: 'rejected' };
    expect(await stages).toEqual([refusal, refusal]);

    expect(failure.message).toBe(
      'One canvas holds at most 20 tables and 1000000 rows in all. This one has 3 tables with 800005 rows, and the call would add 200000.',
    );
    expect(failure.data).toMatchObject({ reason: 'canvas_capacity_exhausted', retryable: false });
    expect(await server.objectsOn(canvasId)).toHaveLength(1);
  });

  it('is described without a table that is still being staged', async () => {
    const { canvasId, table } = await stage(makeStagedRows(1));
    const call = server.startCall();
    const running = watch(stage(repeatRow(400_000), canvasId, call));
    const described = await tablesOn(canvasId);
    expect(running.afterMs).toBeUndefined();
    call.cancel();
    while (running.afterMs === undefined) await nextTurn();
    expect(described.map(({ name }) => name)).toEqual([table]);
  });

  it('takes a million rows to the last one, those of a cancelled stage not counted', async () => {
    const { canvasId } = await stage(makeStagedRows(5));
    /** Ends with the reason at its first row, which it only comes to when there is room for all. */
    const tryRows = (count: number, reason: Error) => {
      const call = server.startCall();
      const rows = repeatRow(count);
      rows[0] = makeTripwire(() => call.cancel(reason));
      return stage(rows, canvasId, call);
    };
    for (const reason of [new Error('first'), new Error('second')]) {
      await expect(tryRows(999_995, reason)).rejects.toBe(reason);
    }
    const failure = await failureOf(tryRows(999_996, new Error('third')));
    expect(failure.data?.reason).toBe('canvas_capacity_exhausted');
  });

  it('is not made for a stage that is too large for any', async () => {
    const failure = await failureOf(stage(repeatRow(1_000_001)));
    expect(failure.data).toMatchObject({ reason: 'canvas_capacity_exhausted', retryable: false });
    expect(server.count()).toBe(0);
  });
});

describe('all canvases together', () => {
  const FULL = 'This server holds at most 2000000 staged rows, and has no room for 1 more.';

  it('hold two million rows, whoever staged them', async () => {
    const first = await stage(countAs(1_000_000));
    await stage(countAs(999_999), undefined, server.startCall({ tenantId: 'someone-else' }));
    await stage(makeStagedRows(1));

    const failure = await failureOf(stage(makeStagedRows(1)));
    expect(failure.code).toBe(JsonRpcErrorCode.RateLimited);
    expect(failure.message).toBe(FULL);
    // A canvas the caller already has is no way out here.
    expect(failure.data).toEqual({
      reason: 'canvas_capacity_exhausted',
      recovery: {
        hint: 'Send the call without stage and page through rows with offset, or stage again later.',
      },
    });
    // The canvas that was made for the refused rows has gone.
    expect(server.count()).toBe(3);

    await store.drop(first.canvasId, first.table, ...server.startCall().args);
    await expect(stage(countAs(1_000_000))).resolves.toMatchObject({ rowCount: 1_000_000 });
  });

  it('have room again once one has expired, and not while it is in use', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { ttlMs } = config.canvas;
    const unused = await stage(countAs(1_000_000));
    const used = await stage(countAs(1_000_000));
    vi.advanceTimersByTime(ttlMs - 1);
    expect(await tablesOn(used.canvasId)).toHaveLength(1);
    expect((await failureOf(stage(makeStagedRows(1)))).message).toBe(FULL);

    vi.advanceTimersByTime(60_002);
    await failureOf(tablesOn(unused.canvasId));
    await expect(stage(countAs(1_000_000))).resolves.toBeDefined();
    expect((await failureOf(stage(makeStagedRows(1)))).message).toBe(FULL);
    expect(await tablesOn(used.canvasId)).toHaveLength(1);
  });
});

describe('a caller that cancels a stage', () => {
  /** The moment, and how to bring it about. Three batches of rows go in between turns of the event loop. */
  const MOMENTS: readonly [when: string, arrange: (cancel: () => void) => readonly StagedRow[]][] =
    [
      [
        'before it starts',
        (cancel) => {
          cancel();
          return repeatRow(10);
        },
      ],
      ['at the first row', (cancel) => [makeTripwire(cancel), ...repeatRow(2_500)]],
      ['half way', (cancel) => [...repeatRow(1_250), makeTripwire(cancel), ...repeatRow(1_250)]],
      ['at the last row', (cancel) => [...repeatRow(2_500), makeTripwire(cancel)]],
    ];

  describe.each(MOMENTS)('%s', (_, arrange) => {
    it('gets its own reason back, and leaves no canvas behind', async () => {
      const call = server.startCall();
      const reason = new Error('the client went away');
      const rows = arrange(() => call.cancel(reason));
      await expect(stage(rows, undefined, call)).rejects.toBe(reason);
      expect(server.count()).toBe(0);
    });

    it('gets its own reason back, and leaves its canvas as it was', async () => {
      const { canvasId } = await stage(makeStagedRows(3));
      const before = await tablesOn(canvasId);
      const call = server.startCall();
      const reason = new Error('the client went away');
      const rows = arrange(() => call.cancel(reason));
      await expect(stage(rows, canvasId, call)).rejects.toBe(reason);
      expect(await tablesOn(canvasId)).toEqual(before);
      expect(await server.objectsOn(canvasId)).toHaveLength(1);
    });
  });

  it('is heard while a long stage runs, before all rows are read', async () => {
    const call = server.startCall();
    const reason = new Error('the client went away');
    const readLast = vi.fn();
    const outcome = watch(stage([...repeatRow(200_000), makeTripwire(readLast)], undefined, call));
    // As a cancellation arrives: in a turn of the event loop of its own.
    setImmediate(() => call.cancel(reason));
    while (outcome.afterMs === undefined) await nextTurn();
    expect(outcome.error).toBe(reason);
    expect(readLast).not.toHaveBeenCalled();
  });
});

describe('a caller that cancels', () => {
  /** Every method, on a canvas that is there. */
  const METHODS = [
    ['assertCanvas', (id: string, { args }: ToolCall) => store.assertCanvas(id, ...args)],
    ['describe', (id: string, { args }: ToolCall) => store.describe(id, ...args)],
    ['drop', (id: string, { args }: ToolCall) => store.drop(id, 'df_AAAAA_AAAAA', ...args)],
    [
      'query',
      (id: string, { args }: ToolCall) =>
        store.query({ canvasId: id, limit: 1, sql: 'SELECT 1' }, ...args),
    ],
    ['stage', (id: string, call: ToolCall) => stage(makeStagedRows(1), id, call)],
  ] as const;

  it.each(METHODS)('before %s gets its own reason, whatever that is', async (_, run) => {
    const { canvasId } = await stage(makeStagedRows(1));
    for (const reason of [new Error('gone'), 'stop', new DOMException('left', 'AbortError')]) {
      const call = server.startCall();
      call.cancel(reason);
      await expect(run(canvasId, call)).rejects.toBe(reason);
    }
    expect(await server.objectsOn(canvasId)).toHaveLength(1);
  });

  it('a running query ends it, and leaves nothing of it and the queries of others alone', async () => {
    const { canvasId, table } = await stage(makeStagedRows(4));
    const call = server.startCall();
    const reason = new Error('the client went away');
    const { query } = server.provider;
    const started = Promise.withResolvers<void>();
    vi.spyOn(server.provider, 'query').mockImplementationOnce((...args) => {
      started.resolve();
      return query.apply(server.provider, args);
    });
    const answer = store.query({ canvasId, limit: 1, sql: ENDLESS_SQL }, ...call.args);
    const outcome = watch(answer);
    await started.promise;
    const other = await store.query(
      { canvasId, limit: 1, sql: `SELECT count(*) AS n FROM ${table}` },
      ...server.startCall().args,
    );
    expect(other.rows).toEqual([{ n: '4' }]);
    expect(outcome.afterMs).toBeUndefined();

    call.cancel(reason);
    await expect(answer).rejects.toBe(reason);
    expect((await server.objectsOn(canvasId)).map(({ name }) => name)).toEqual([table]);
  });
});

describe('a call with no time left', () => {
  it.each([
    [
      'query',
      (id: string, { args }: ToolCall) =>
        store.query({ canvasId: id, limit: 1, sql: ENDLESS_SQL }, ...args),
    ],
    ['stage', (id: string, call: ToolCall) => stage(repeatRow(200_000), id, call)],
  ] as const)('ends a %s as a timeout', async (_, run) => {
    const { canvasId } = await stage(makeStagedRows(1));
    const failure = await failureOf(run(canvasId, server.startCall({ limitMs: 0 })));
    expect(failure.code).toBe(JsonRpcErrorCode.Timeout);
    expect(await server.objectsOn(canvasId)).toHaveLength(1);
  });
});

describe('time', () => {
  beforeEach(() => {
    // The engine works in real time. The clock of the call is set, and with it the time limit on its waits.
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
      const controller = new AbortController();
      setTimeout(() => controller.abort(new DOMException('Out of time.', 'TimeoutError')), ms);
      return controller.signal;
    });
  });

  /** Lets the engine and the store do what they can without time passing. */
  const settle = async () => {
    for (let turn = 0; turn < 50; turn += 1) await nextTurn();
  };

  it('that runs out ends a query, and says how to make it lighter', async () => {
    const { canvasId, table } = await stage(makeStagedRows(1));
    const call = server.startCall({ limitMs: 1_500 });
    const answer = failureOf(store.query({ canvasId, limit: 1, sql: ENDLESS_SQL }, ...call.args));
    const outcome = watch(answer);
    vi.advanceTimersByTime(1_499);
    await settle();
    expect(outcome.afterMs).toBeUndefined();
    vi.advanceTimersByTime(1);
    const failure = await answer;
    expect(failure.code).toBe(JsonRpcErrorCode.Timeout);
    expect(failure.message).toBe('The SQL engine did not finish within the time limit.');
    expect(failure.data).toEqual({
      recovery: {
        hint: 'Filter or aggregate each table before joining or sorting it, and select only the columns you need.',
      },
    });
    expect((await server.objectsOn(canvasId)).map(({ name }) => name)).toEqual([table]);
  });

  it.each([
    ['a new canvas', false],
    ['the canvas of the caller', true],
  ])('that runs out half way through a stage leaves nothing of it on %s', async (_, isHeld) => {
    const held = await stage(makeStagedRows(2));
    const rows = [
      ...repeatRow(1_250),
      makeTripwire(() => vi.advanceTimersByTime(2_000)),
      ...repeatRow(1_250),
    ];
    const failure = await failureOf(
      stage(rows, isHeld ? held.canvasId : undefined, server.startCall({ limitMs: 2_000 })),
    );
    expect(failure.code).toBe(JsonRpcErrorCode.Timeout);
    expect(failure.message).toBe('The SQL engine did not finish within the time limit.');
    expect(failure.data).toEqual({
      recovery: { hint: expect.stringMatching(/fewer series or places, or leave out stage\.$/) },
    });
    expect(server.count()).toBe(1);
    expect((await tablesOn(held.canvasId)).map(({ name }) => name)).toEqual([held.table]);
  });

  it('that ran out does not hide that the caller has cancelled', async () => {
    const { canvasId } = await stage(makeStagedRows(1));
    const call = server.startCall({ limitMs: 1_000 });
    const reason = new Error('the client went away');
    const rows = [
      makeTripwire(() => {
        vi.advanceTimersByTime(1_000);
        call.cancel(reason);
      }),
      ...repeatRow(10),
    ];
    await expect(stage(rows, canvasId, call)).rejects.toBe(reason);
  });
});
