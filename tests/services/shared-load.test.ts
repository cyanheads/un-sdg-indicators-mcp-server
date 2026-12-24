/**
 * @fileoverview Tests for shared loads: who waits, who leaves, and what is kept afterwards.
 * @module tests/services/shared-load.test
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { createMockContext } from '@cyanheads/mcp-ts-core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type CallBudget, createCallBudget } from '@/services/call-budget.js';
import { SharedLoad, type SharedLoadOptions } from '@/services/shared-load.js';

const TTL_MS = 60_000;

const TIMED_OUT = {
  code: JsonRpcErrorCode.Timeout,
  data: { reason: 'upstream_timeout' },
};

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

/** Every value weighs its own length. */
const createCache = (options: Partial<SharedLoadOptions<string>> = {}) =>
  new SharedLoad<string>({
    maxWeight: 10,
    ttlMs: TTL_MS,
    weigh: (value) => value.length,
    ...options,
  });

interface Caller {
  readonly call: CallBudget;
  leave(reason?: unknown): void;
}

function createCaller(limitMs?: number): Caller {
  const controller = new AbortController();
  return {
    call: createCallBudget(createMockContext(), controller.signal, {
      ...(limitMs !== undefined && { limitMs }),
    }),
    leave: (reason) => controller.abort(reason),
  };
}

/** A load that ends when the test says so. */
function createLoad() {
  const { promise, reject, resolve } = Promise.withResolvers<string>();
  const budgets: CallBudget[] = [];
  return {
    budgets,
    load: vi.fn((own: CallBudget) => {
      budgets.push(own);
      return promise;
    }),
    reject,
    resolve,
  };
}

/** The outcome of a promise, kept so that a rejection is never left unhandled while time moves. */
function watch<T>(promise: Promise<T>) {
  const outcome: { error?: unknown; settled: boolean; value?: T } = { settled: false };
  promise.then(
    (value) => Object.assign(outcome, { settled: true, value }),
    (error: unknown) => Object.assign(outcome, { error, settled: true }),
  );
  return outcome;
}

/** Lets every promise that can settle do so, without moving the clock. */
const settle = () => vi.advanceTimersByTimeAsync(0);

describe('callers of one key', () => {
  it('share one load and get the same value', async () => {
    const cache = createCache();
    const { load, resolve } = createLoad();
    const answers = [1, 2, 3].map(() => cache.get('KEN', createCaller().call, load));
    resolve('rows');
    await expect(Promise.all(answers)).resolves.toEqual(['rows', 'rows', 'rows']);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('do not share with callers of another key', async () => {
    const cache = createCache();
    const load = vi.fn(async () => 'x');
    await Promise.all([
      cache.get('KEN', createCaller().call, load),
      cache.get('MEX', createCaller().call, load),
    ]);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('read the kept value afterwards, without a load', async () => {
    const cache = createCache();
    await cache.get('KEN', createCaller().call, async () => 'rows');
    const load = vi.fn(async () => 'other');
    await expect(cache.get('KEN', createCaller().call, load)).resolves.toBe('rows');
    expect(load).not.toHaveBeenCalled();
  });

  it('all get the error of a failed load, which is not kept', async () => {
    const cache = createCache();
    const fault = new Error('no answer');
    const { load, reject } = createLoad();
    const answers = [1, 2].map(() => watch(cache.get('KEN', createCaller().call, load)));
    reject(fault);
    await settle();
    expect(answers.map(({ error }) => error)).toEqual([fault, fault]);
    await expect(cache.get('KEN', createCaller().call, async () => 'rows')).resolves.toBe('rows');
  });

  it('get a synchronous throw of the load as a rejection, and the key is free again', async () => {
    const cache = createCache();
    const fault = new Error('bug');
    const broken = () => {
      throw fault;
    };
    await expect(cache.get('KEN', createCaller().call, broken)).rejects.toBe(fault);
    await expect(cache.get('KEN', createCaller().call, async () => 'rows')).resolves.toBe('rows');
  });
});

describe('a caller that cancels', () => {
  it('gets its own reason back, and the other one still gets the value', async () => {
    const cache = createCache();
    const { budgets, load, resolve } = createLoad();
    const [first, second] = [createCaller(), createCaller()];
    const left = watch(cache.get('KEN', first.call, load));
    const stayed = watch(cache.get('KEN', second.call, load));
    const reason = new Error('the client went away');

    first.leave(reason);
    await settle();
    expect(left.error).toBe(reason);
    expect(stayed.settled).toBe(false);
    expect(budgets[0]?.signal.aborted).toBe(false);

    resolve('rows');
    await settle();
    expect(stayed.value).toBe('rows');
    expect(cache.peek('KEN')).toBe('rows');
  });

  it('keeps a reason that is not an Error as it is', async () => {
    const cache = createCache();
    const caller = createCaller();
    const answer = watch(cache.get('KEN', caller.call, createLoad().load));
    caller.leave('stop');
    await settle();
    expect(answer.error).toBe('stop');
  });

  it('starts nothing when it had cancelled before asking', async () => {
    const cache = createCache();
    const { load } = createLoad();
    const caller = createCaller();
    const reason = new Error('too late');
    caller.leave(reason);
    await expect(cache.get('KEN', caller.call, load)).rejects.toBe(reason);
    expect(load).not.toHaveBeenCalled();
  });

  it('leaves a load with one waiter fewer, whichever of the two leaves first', async () => {
    const cache = createCache();
    const { budgets, load, resolve } = createLoad();
    const [first, second] = [createCaller(), createCaller()];
    const stayed = watch(cache.get('KEN', first.call, load));
    const left = watch(cache.get('KEN', second.call, load));
    second.leave();
    await settle();
    expect(left.settled).toBe(true);
    expect(budgets[0]?.signal.aborted).toBe(false);
    resolve('rows');
    await settle();
    expect(stayed.value).toBe('rows');
  });
});

describe('when every caller has left', () => {
  it('the load is aborted and nothing of it is kept, even if it ends anyway', async () => {
    const cache = createCache();
    const { budgets, load, resolve } = createLoad();
    const callers = [createCaller(), createCaller()];
    const answers = callers.map(({ call }) => watch(cache.get('KEN', call, load)));
    callers[0]?.leave();
    await settle();
    expect(budgets[0]?.signal.aborted).toBe(false);
    callers[1]?.leave();
    await settle();
    expect(answers.every(({ settled }) => settled)).toBe(true);
    expect(budgets[0]?.signal.aborted).toBe(true);

    resolve('late');
    await settle();
    expect(cache.peek('KEN')).toBeUndefined();
  });

  it('the next caller starts a new load, and the end of the old one does not disturb it', async () => {
    const cache = createCache();
    const [abandoned, fresh] = [createLoad(), createLoad()];
    const gone = createCaller();
    watch(cache.get('KEN', gone.call, abandoned.load));
    gone.leave();
    await settle();

    const answer = watch(cache.get('KEN', createCaller().call, fresh.load));
    abandoned.resolve('old');
    await settle();
    expect(answer.settled).toBe(false);

    const joined = watch(cache.get('KEN', createCaller().call, fresh.load));
    fresh.resolve('new');
    await settle();
    expect([answer.value, joined.value]).toEqual(['new', 'new']);
    expect(fresh.load).toHaveBeenCalledTimes(1);
    expect(cache.peek('KEN')).toBe('new');
  });

  it('a caller arriving in the same moment gets a load of its own, not the aborted one', async () => {
    const cache = createCache();
    const [abandoned, fresh] = [createLoad(), createLoad()];
    const gone = createCaller();
    const next = createCaller();
    const answer = cache.get('KEN', gone.call, abandoned.load).catch(() =>
      // Runs right after the caller was told, with no time in between.
      cache.get('KEN', next.call, fresh.load),
    );
    gone.leave();
    fresh.resolve('new');
    await expect(answer).resolves.toBe('new');
  });

  it('a load that ends just after the last caller left is not kept', async () => {
    const cache = createCache();
    const { load, resolve } = createLoad();
    const caller = createCaller();
    const answer = watch(cache.get('KEN', caller.call, load));
    await settle();
    const reason = new Error('gone');
    caller.leave(reason);
    resolve('rows');
    await settle();
    expect(answer.error).toBe(reason);
    expect(cache.peek('KEN')).toBeUndefined();
  });

  it('a load that ends just before the last caller leaves settles one way for both', async () => {
    const cache = createCache();
    const { load, resolve } = createLoad();
    const caller = createCaller();
    const answer = watch(cache.get('KEN', caller.call, load));
    await settle();
    const reason = new Error('gone');
    resolve('rows');
    caller.leave(reason);
    await settle();
    expect(answer.settled).toBe(true);
    expect(answer.error ?? answer.value).toBe(answer.error ? reason : 'rows');
    // Whatever the caller got, the key works again and holds one good value.
    await expect(cache.get('KEN', createCaller().call, async () => 'rows')).resolves.toBe('rows');
    expect(cache.peek('KEN')).toBe('rows');
  });

  it('a failure of the abandoned load reaches nobody', async () => {
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    try {
      const cache = createCache();
      const { load, reject } = createLoad();
      const caller = createCaller();
      watch(cache.get('KEN', caller.call, load));
      caller.leave();
      await settle();
      reject(new Error('aborted'));
      await settle();
      vi.useRealTimers();
      await new Promise((resolve) => setImmediate(resolve));
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });
});

describe('time', () => {
  it('ends the wait of a caller that runs out, and not the load of the others', async () => {
    const cache = createCache();
    const { budgets, load, resolve } = createLoad();
    const short = watch(cache.get('KEN', createCaller(2_000).call, load));
    const long = watch(cache.get('KEN', createCaller().call, load));
    await vi.advanceTimersByTimeAsync(1_999);
    expect(short.settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(short.error).toMatchObject(TIMED_OUT);
    expect(budgets[0]?.signal.aborted).toBe(false);
    resolve('rows');
    await settle();
    expect(long.value).toBe('rows');
  });

  it('gives the load 55 s of its own, whatever the first caller had left', async () => {
    const cache = createCache();
    const { budgets, load } = createLoad();
    watch(cache.get('KEN', createCaller(2_000).call, load));
    expect(budgets[0]?.remainingMs()).toBe(55_000);
  });

  it('does not hand the caller’s signal to the load', async () => {
    const cache = createCache();
    const { budgets, load } = createLoad();
    const caller = createCaller();
    watch(cache.get('KEN', caller.call, load));
    expect(budgets[0]?.signal).not.toBe(caller.call.signal);
  });

  it('ends a load at its 55 s for everyone, late joiners included, and keeps nothing of it', async () => {
    const cache = createCache();
    const { budgets, load, resolve } = createLoad();
    const first = watch(cache.get('KEN', createCaller(120_000).call, load));
    await vi.advanceTimersByTimeAsync(30_000);
    const joined = watch(cache.get('KEN', createCaller(120_000).call, load));
    await vi.advanceTimersByTimeAsync(24_999);
    expect([first.settled, joined.settled]).toEqual([false, false]);
    await vi.advanceTimersByTimeAsync(1);
    expect(first.error).toMatchObject(TIMED_OUT);
    expect(joined.error).toMatchObject(TIMED_OUT);
    expect(budgets[0]?.signal.aborted).toBe(true);

    resolve('late');
    await settle();
    expect(cache.peek('KEN')).toBeUndefined();
    await expect(cache.get('KEN', createCaller().call, async () => 'rows')).resolves.toBe('rows');
  });

  it('starts nothing for a caller with no time left', async () => {
    const cache = createCache();
    const { load } = createLoad();
    await expect(cache.get('KEN', createCaller(0).call, load)).rejects.toMatchObject(TIMED_OUT);
    expect(load).not.toHaveBeenCalled();
  });

  it('serves a kept value to a caller with no time left', async () => {
    const cache = createCache();
    await cache.get('KEN', createCaller().call, async () => 'rows');
    await expect(cache.get('KEN', createCaller(0).call, async () => 'other')).resolves.toBe('rows');
  });

  it('leaves no timer behind once a load has ended', async () => {
    const cache = createCache();
    await cache.get('KEN', createCaller().call, async () => 'rows');
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('what is kept', () => {
  it('lives for the TTL, counted from the end of the load', async () => {
    const cache = createCache();
    const { load, resolve } = createLoad();
    const answer = cache.get('KEN', createCaller().call, load);
    await vi.advanceTimersByTimeAsync(20_000);
    resolve('rows');
    await answer;
    await vi.advanceTimersByTimeAsync(TTL_MS - 1);
    expect(cache.peek('KEN')).toBe('rows');
    await vi.advanceTimersByTimeAsync(1);
    expect(cache.peek('KEN')).toBeUndefined();
  });

  it('is loaded again once it has expired', async () => {
    const cache = createCache();
    await cache.get('KEN', createCaller().call, async () => 'old');
    await vi.advanceTimersByTimeAsync(TTL_MS);
    await expect(cache.get('KEN', createCaller().call, async () => 'new')).resolves.toBe('new');
  });

  it('follows an injected clock', async () => {
    let now = 0;
    const cache = createCache({ clock: () => now });
    await cache.get('KEN', createCaller().call, async () => 'rows');
    now = TTL_MS;
    expect(cache.peek('KEN')).toBeUndefined();
  });

  it('drops the least recently used first, and only as many as needed', async () => {
    const cache = createCache({ maxWeight: 6 });
    for (const [key, value] of [
      ['a', 'aa'],
      ['b', 'bb'],
      ['c', 'cc'],
    ] as const) {
      await cache.get(key, createCaller().call, async () => value);
    }
    // A look counts as a use, so `b` is now the oldest.
    expect(cache.peek('a')).toBe('aa');
    await cache.get('d', createCaller().call, async () => 'dd');
    expect(cache.peek('b')).toBeUndefined();
    expect(['a', 'c', 'd'].map((key) => cache.peek(key))).toEqual(['aa', 'cc', 'dd']);
  });

  it('counts a served `get` as a use too', async () => {
    const cache = createCache({ maxWeight: 4 });
    await cache.get('a', createCaller().call, async () => 'aa');
    await cache.get('b', createCaller().call, async () => 'bb');
    await cache.get('a', createCaller().call, async () => 'xx');
    await cache.get('c', createCaller().call, async () => 'cc');
    expect([cache.peek('a'), cache.peek('b'), cache.peek('c')]).toEqual(['aa', undefined, 'cc']);
  });

  it('fills up to the bound exactly', async () => {
    const cache = createCache({ maxWeight: 4 });
    await cache.get('a', createCaller().call, async () => 'aa');
    await cache.get('b', createCaller().call, async () => 'bb');
    expect([cache.peek('a'), cache.peek('b')]).toEqual(['aa', 'bb']);
  });

  it('serves an answer larger than the bound without keeping it, or dropping the rest for it', async () => {
    const cache = createCache({ maxWeight: 4 });
    await cache.get('a', createCaller().call, async () => 'aa');
    await expect(cache.get('big', createCaller().call, async () => 'xxxxx')).resolves.toBe('xxxxx');
    expect(cache.peek('big')).toBeUndefined();
    expect(cache.peek('a')).toBe('aa');
  });

  it('gives back the weight of an expired or replaced value', async () => {
    const cache = createCache({ maxWeight: 4 });
    for (let round = 0; round < 5; round += 1) {
      await cache.load('a', createCaller().call, async () => new Map([['a', 'aaa']]));
    }
    await cache.get('b', createCaller().call, async () => 'b');
    expect([cache.peek('a'), cache.peek('b')]).toEqual(['aaa', 'b']);

    await vi.advanceTimersByTimeAsync(TTL_MS);
    expect([cache.peek('a'), cache.peek('b')]).toEqual([undefined, undefined]);
    await cache.get('c', createCaller().call, async () => 'cccc');
    expect(cache.peek('c')).toBe('cccc');
  });

  it('takes any string for a key', async () => {
    const cache = createCache();
    expect(['__proto__', 'constructor', ''].map((key) => cache.peek(key))).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
    await cache.get('__proto__', createCaller().call, async () => 'rows');
    expect(cache.peek('__proto__')).toBe('rows');
    expect(cache.peek('constructor')).toBeUndefined();
  });
});

describe('a load that fills several keys', () => {
  it('keeps each of them under its own key and hands all of them to its waiters', async () => {
    const cache = createCache();
    const entries = new Map([
      ['S KEN', 'k'],
      ['S MEX', 'm'],
    ]);
    const loaded = await cache.load('S KEN+MEX', createCaller().call, async () => entries);
    expect([...loaded]).toEqual([...entries]);
    expect([cache.peek('S KEN'), cache.peek('S MEX')]).toEqual(['k', 'm']);
    expect(cache.peek('S KEN+MEX')).toBeUndefined();
  });

  it('is kept whole or not at all', async () => {
    const cache = createCache({ maxWeight: 4 });
    await cache.load(
      'both',
      createCaller().call,
      async () =>
        new Map([
          ['a', 'aaa'],
          ['b', 'bbb'],
        ]),
    );
    expect([cache.peek('a'), cache.peek('b')]).toEqual([undefined, undefined]);
  });
});

describe('clear', () => {
  it('forgets what is kept and makes room for the full bound again', async () => {
    const cache = createCache({ maxWeight: 4 });
    await cache.get('a', createCaller().call, async () => 'aaaa');
    cache.clear();
    expect(cache.peek('a')).toBeUndefined();
    await cache.get('b', createCaller().call, async () => 'bbbb');
    expect(cache.peek('b')).toBe('bbbb');
  });

  it('lets a running load answer its waiters, keeps nothing of it, and lets no one join it', async () => {
    const cache = createCache();
    const [old, fresh] = [createLoad(), createLoad()];
    const before = watch(cache.get('KEN', createCaller().call, old.load));
    cache.clear();
    const after = watch(cache.get('KEN', createCaller().call, fresh.load));
    expect(fresh.load).toHaveBeenCalledTimes(1);

    old.resolve('old');
    await settle();
    expect(before.value).toBe('old');
    expect(cache.peek('KEN')).toBeUndefined();
    expect(after.settled).toBe(false);

    fresh.resolve('new');
    await settle();
    expect(after.value).toBe('new');
    expect(cache.peek('KEN')).toBe('new');
  });
});
