/**
 * @fileoverview Tests for the time and cancellation of one tool call.
 * @module tests/services/call-budget.test
 */

import { createMockContext } from '@cyanheads/mcp-ts-core/testing';
import { describe, expect, it } from 'vitest';
import { createCallBudget } from '@/services/call-budget.js';

/** A clock that a test moves by hand. */
function createClock(now = 1_000_000) {
  return {
    read: () => now,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

describe('createCallBudget', () => {
  it('gives a call 55 s, below the 60 s many clients wait', () => {
    const { read } = createClock();
    const call = createCallBudget(createMockContext(), new AbortController().signal, {
      clock: read,
    });
    expect(call.remainingMs()).toBe(55_000);
  });

  it('counts down from the moment of the call and never goes below zero', () => {
    const clock = createClock();
    const call = createCallBudget(createMockContext(), new AbortController().signal, {
      clock: clock.read,
    });
    clock.advance(54_999);
    expect(call.remainingMs()).toBe(1);
    clock.advance(1);
    expect(call.remainingMs()).toBe(0);
    clock.advance(10_000);
    expect(call.remainingMs()).toBe(0);
  });

  it('takes a limit of its own', () => {
    const { read } = createClock();
    const call = createCallBudget(createMockContext(), new AbortController().signal, {
      clock: read,
      limitMs: 1_500,
    });
    expect(call.remainingMs()).toBe(1_500);
  });

  it('hands on the context and the very signal it was given', () => {
    const context = createMockContext();
    const { signal } = new AbortController();
    const call = createCallBudget(context, signal);
    expect(call.context).toBe(context);
    expect(call.signal).toBe(signal);
  });
});

describe('withReserve', () => {
  it('ends earlier by the reserve, on the same clock, and leaves the call itself alone', () => {
    const clock = createClock();
    const call = createCallBudget(createMockContext(), new AbortController().signal, {
      clock: clock.read,
    });
    const step = call.withReserve(5_000);
    expect(step.remainingMs()).toBe(50_000);
    clock.advance(50_000);
    expect(step.remainingMs()).toBe(0);
    expect(call.remainingMs()).toBe(5_000);
  });

  it('adds up when a step reserves time of its own', () => {
    const { read } = createClock();
    const call = createCallBudget(createMockContext(), new AbortController().signal, {
      clock: read,
    });
    expect(call.withReserve(5_000).withReserve(3_000).remainingMs()).toBe(47_000);
  });

  it('is out of time at once when the reserve is all there is', () => {
    const { read } = createClock();
    const call = createCallBudget(createMockContext(), new AbortController().signal, {
      clock: read,
      limitMs: 2_000,
    });
    expect(call.withReserve(5_000).remainingMs()).toBe(0);
  });

  it('is cancelled with the call', () => {
    const controller = new AbortController();
    const step = createCallBudget(createMockContext(), controller.signal).withReserve(1_000);
    controller.abort();
    expect(step.signal.aborted).toBe(true);
  });
});
