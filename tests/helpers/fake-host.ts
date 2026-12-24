/**
 * @fileoverview A fake upstream host behind `fetch`, and the calls made to it. Use with fake timers.
 * @module tests/helpers/fake-host
 */

import { createFetchMock, createMockContext } from '@cyanheads/mcp-ts-core/testing';
import { type CallBudget, createCallBudget } from '@/services/call-budget.js';

/** What the host does with one request. */
export type Reply =
  | {
      readonly body?: string;
      /** Sent this long after the request. */
      readonly delayMs?: number;
      readonly headers?: Readonly<Record<string, string>>;
      readonly status: number;
    }
  /** No answer until the request is aborted. */
  | 'hang'
  /** The connection fails. */
  | Error;

export interface FakeHost {
  /** Milliseconds from the creation of the host to each request, in order. */
  readonly askedAt: readonly number[];
  readonly requests: readonly Request[];
  restore(): void;
}

/** Installed as `fetch`. Answers with `replies` in order and fails any request beyond them. */
export function installHost(replies: readonly Reply[]): FakeHost {
  const startedAt = Date.now();
  const askedAt: number[] = [];
  const requests: Request[] = [];
  const http = createFetchMock([
    {
      match: () => true,
      respond: (request) => {
        const reply = replies[requests.length];
        requests.push(request);
        askedAt.push(Date.now() - startedAt);
        if (reply === undefined) throw new Error(`Request ${requests.length} was not expected.`);
        return answer(reply, request);
      },
    },
  ]);
  http.install();
  return { askedAt, requests, restore: () => http.restore() };
}

function answer(reply: Reply, { signal }: Request): Promise<Response> {
  if (reply instanceof Error) return Promise.reject(reply);
  return new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    if (reply === 'hang') return;
    const { body = '', delayMs, headers = {}, status } = reply;
    const respond = () => resolve(new Response(body, { headers, status }));
    if (delayMs === undefined) respond();
    else setTimeout(respond, delayMs);
  });
}

export interface Caller {
  readonly call: CallBudget;
  cancel(reason?: unknown): void;
}

/** One tool call, whose time starts now. */
export function createCaller(limitMs?: number): Caller {
  const controller = new AbortController();
  return {
    call: createCallBudget(createMockContext(), controller.signal, {
      ...(limitMs !== undefined && { limitMs }),
    }),
    cancel: (reason) => controller.abort(reason),
  };
}

export interface Outcome<T> {
  /** Milliseconds from the moment it was watched. */
  afterMs?: number;
  error?: unknown;
  value?: T;
}

/** The end of a promise, once it comes. A rejection is never left unhandled while time moves. */
export function watch<T>(promise: Promise<T>): Outcome<T> {
  const startedAt = Date.now();
  const outcome: Outcome<T> = {};
  const end = (result: Outcome<T>) =>
    Object.assign(outcome, result, { afterMs: Date.now() - startedAt });
  promise.then(
    (value) => end({ value }),
    (error: unknown) => end({ error }),
  );
  return outcome;
}
