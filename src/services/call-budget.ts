/**
 * @fileoverview The time and cancellation one tool call carries through every service it uses.
 * @module services/call-budget
 */

import type { RequestContext } from '@cyanheads/mcp-ts-core/utils';

/** Milliseconds since the epoch. Injected wherever time is read, so that a test can move it. */
export type Clock = () => number;

/** Time one tool call may take, set below the 60 s many clients wait so that the server's own error arrives first. */
export const CALL_LIMIT_MS = 55_000;

/** What a read that can be answered in part leaves of the call's time, to answer with whatever has arrived. */
export const ANSWER_RESERVE_MS = 5_000;

/**
 * Created once per tool call and passed to every service method that can wait. A shared load gets
 * one of its own, so transport code never needs to know whose time it is spending.
 */
export interface CallBudget {
  /** Log bindings for framework helpers. */
  readonly context: RequestContext;
  /** What is left, never negative. */
  remainingMs(): number;
  /** The owner's cancellation. Its reason is rethrown as it is, never turned into an upstream error. */
  readonly signal: AbortSignal;
  /** The same call ending `reserveMs` earlier, for a step that must leave time to answer with what it has. */
  withReserve(reserveMs: number): CallBudget;
}

/** Starts the clock at the moment of the call. In a tool handler: `createCallBudget(ctx, ctx.signal)`. */
export function createCallBudget(
  context: RequestContext,
  signal: AbortSignal,
  options: { readonly clock?: Clock; readonly limitMs?: number } = {},
): CallBudget {
  const clock = options.clock ?? Date.now;
  const endingAt = (endsAt: number): CallBudget => ({
    context,
    signal,
    remainingMs: () => Math.max(0, endsAt - clock()),
    withReserve: (reserveMs) => endingAt(endsAt - reserveMs),
  });
  return endingAt(clock() + (options.limitMs ?? CALL_LIMIT_MS));
}
