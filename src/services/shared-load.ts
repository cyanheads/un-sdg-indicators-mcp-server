/**
 * @fileoverview One in-flight load per key, the callers waiting for it, and the bounded cache behind it.
 * @module services/shared-load
 */

import { type CallBudget, type Clock, createCallBudget } from './call-budget.js';
import { upstreamTimeout } from './upstream-error.js';

/** How long loaded values live and how much of them is kept. */
export interface SharedLoadOptions<V> {
  /** Defaults to `Date.now`. */
  readonly clock?: Clock;
  /** Bound on the summed weight of what is kept, least recently used dropped first. */
  readonly maxWeight: number;
  /** Counted from the moment a load finishes. */
  readonly ttlMs: number;
  /**
   * Weight of one value, in the unit of `maxWeight`. Read once, when the value is kept. Give every
   * value at least 1, an empty one included: values that weigh nothing pile up without a bound.
   */
  readonly weigh: (value: V) => number;
}

/** What one load brings back: cache keys and their values. Waiters receive the same map that is kept. */
export type LoadedEntries<V> = ReadonlyMap<string, V>;

interface Flight<V> {
  readonly controller: AbortController;
  readonly result: Promise<LoadedEntries<V>>;
  waiters: number;
}

interface Kept<V> {
  readonly expiresAt: number;
  readonly value: V;
  readonly weight: number;
}

const OUT_OF_TIME = 'The answer did not arrive within the time limit.';

/**
 * Callers asking for one key at the same time share one load. The load runs on a budget of its own,
 * and each caller waits on its own signal and its own remaining time, so one that leaves never ends
 * the load for the others. When the last one leaves, the load is aborted and nothing of it is kept.
 * A failed load is not kept either: every waiter gets the error and the next call starts afresh.
 */
export class SharedLoad<V extends NonNullable<unknown>> {
  readonly #clock: Clock;
  /** The flight on record for a key is the only one that may keep what it loads. */
  readonly #flights = new Map<string, Flight<V>>();
  /** In order of use, the least recent first. */
  readonly #kept = new Map<string, Kept<V>>();
  readonly #options: SharedLoadOptions<V>;
  #weight = 0;

  constructor(options: SharedLoadOptions<V>) {
    this.#clock = options.clock ?? Date.now;
    this.#options = options;
  }

  /** The kept value while it is fresh. Counts as a use. */
  peek(key: string): V | undefined {
    const kept = this.#kept.get(key);
    if (!kept) return;
    if (kept.expiresAt <= this.#clock()) {
      this.#drop(key, kept);
      return;
    }
    this.#kept.delete(key);
    this.#kept.set(key, kept);
    return kept.value;
  }

  /** The kept value, or the one a load brings back under `key`. */
  async get(key: string, call: CallBudget, load: (own: CallBudget) => Promise<V>): Promise<V> {
    const kept = this.peek(key);
    if (kept !== undefined) return kept;
    const loaded = await this.load(key, call, async (own) => new Map([[key, await load(own)]]));
    const value = loaded.get(key);
    if (value === undefined) throw new Error(`A load of "${key}" returned no entry for that key.`);
    return value;
  }

  /**
   * Joins the load running under `key`, or starts it, without looking at what is kept: check with
   * `peek` first. Use it when one load fills several keys. `load` gets the budget to work on, not
   * the caller's. Entries that weigh more than `maxWeight` together are returned and not kept.
   *
   * @throws The caller's own abort reason, untouched, when the caller cancels.
   * @throws {McpError} `upstream_timeout` when the caller's or the load's time runs out.
   */
  async load(
    key: string,
    call: CallBudget,
    load: (own: CallBudget) => Promise<LoadedEntries<V>>,
  ): Promise<LoadedEntries<V>> {
    call.signal.throwIfAborted();
    const remainingMs = call.remainingMs();
    if (remainingMs === 0) throw upstreamTimeout(OUT_OF_TIME);

    const flight = this.#flights.get(key) ?? this.#start(key, call, load);
    const left = Promise.withResolvers<never>();
    const onAbort = () => left.reject(call.signal.reason);
    const timer = setTimeout(() => left.reject(upstreamTimeout(OUT_OF_TIME)), remainingMs);
    call.signal.addEventListener('abort', onAbort, { once: true });
    flight.waiters += 1;
    try {
      return await Promise.race([flight.result, left.promise]);
    } finally {
      clearTimeout(timer);
      call.signal.removeEventListener('abort', onAbort);
      flight.waiters -= 1;
      if (flight.waiters === 0) {
        // Off the record first, so that a caller arriving now starts a new load. A finished load ignores the abort.
        this.#retire(key, flight.controller);
        flight.controller.abort();
      }
    }
  }

  /** Forgets everything. Loads still running answer their waiters, but no one joins them and nothing of them is kept. */
  clear(): void {
    this.#kept.clear();
    this.#weight = 0;
    this.#flights.clear();
  }

  #start(
    key: string,
    call: CallBudget,
    load: (own: CallBudget) => Promise<LoadedEntries<V>>,
  ): Flight<V> {
    const controller = new AbortController();
    const own = createCallBudget(call.context, controller.signal, { clock: this.#clock });
    const flight = { controller, result: this.#run(key, controller, own, load), waiters: 0 };
    this.#flights.set(key, flight);
    return flight;
  }

  async #run(
    key: string,
    controller: AbortController,
    own: CallBudget,
    load: (own: CallBudget) => Promise<LoadedEntries<V>>,
  ): Promise<LoadedEntries<V>> {
    const ended = Promise.withResolvers<never>();
    controller.signal.addEventListener('abort', () => ended.reject(controller.signal.reason), {
      once: true,
    });
    const timer = setTimeout(() => {
      this.#retire(key, controller);
      ended.reject(upstreamTimeout(OUT_OF_TIME));
      // A TimeoutError reason tells the framework's fetch helper this is a deadline, not a cancellation.
      controller.abort(new DOMException(OUT_OF_TIME, 'TimeoutError'));
    }, own.remainingMs());
    try {
      // `Promise.try` turns a synchronous throw into a rejection, which would otherwise surface before the flight is on record.
      const loaded = await Promise.race([Promise.try(load, own), ended.promise]);
      if (this.#retire(key, controller)) this.#keep(loaded);
      return loaded;
    } finally {
      clearTimeout(timer);
      this.#retire(key, controller);
    }
  }

  /** Takes a flight off the record. False when it was already off: ended, abandoned or cleared. */
  #retire(key: string, controller: AbortController): boolean {
    return this.#flights.get(key)?.controller === controller && this.#flights.delete(key);
  }

  #keep(loaded: LoadedEntries<V>): void {
    const { maxWeight, ttlMs, weigh } = this.#options;
    const expiresAt = this.#clock() + ttlMs;
    const entries = [...loaded].map(
      ([key, value]) => [key, { expiresAt, value, weight: weigh(value) }] as const,
    );
    if (entries.reduce((sum, [, kept]) => sum + kept.weight, 0) > maxWeight) return;

    for (const [key, kept] of entries) {
      const previous = this.#kept.get(key);
      if (previous) this.#drop(key, previous);
      this.#kept.set(key, kept);
      this.#weight += kept.weight;
    }
    for (const [key, kept] of this.#kept) {
      if (this.#weight <= maxWeight) break;
      this.#drop(key, kept);
    }
  }

  #drop(key: string, kept: Kept<V>): void {
    this.#kept.delete(key);
    this.#weight -= kept.weight;
  }
}
