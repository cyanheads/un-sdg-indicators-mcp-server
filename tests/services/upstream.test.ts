/**
 * @fileoverview Tests for one request to one host: the rules that hold for any endpoint, pacing,
 * time and cancellation. The network is faked at `fetch`.
 * @module tests/services/upstream.test
 */

import { JsonRpcErrorCode, McpError, serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createUpstream, type Upstream, type UpstreamRequest } from '@/services/upstream.js';
import { upstreamReasonOf } from '@/services/upstream-error.js';
import {
  type Caller,
  createCaller,
  type FakeHost,
  installHost,
  type Outcome,
  type Reply,
  watch,
} from '../helpers/fake-host.js';

const URL_UNDER_TEST = 'https://data.example.test/WS/rest/thing';
const MAX_BODY_BYTES = 1_000;

const OK = { status: 200, body: 'complete' } as const satisfies Reply;
const asksForPause = (retryAfter?: string): Exclude<Reply, Error | string> => ({
  status: 429,
  body: 'Too many requests',
  ...(retryAfter !== undefined && { headers: { 'Retry-After': retryAfter } }),
});

const UNAVAILABLE = {
  code: JsonRpcErrorCode.ServiceUnavailable,
  data: { reason: 'upstream_unavailable' },
};
const TIMED_OUT = { code: JsonRpcErrorCode.Timeout, data: { reason: 'upstream_timeout' } };

let host: FakeHost;
let upstream: Upstream;

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-23T12:00:00Z') });
  // The middle of the retry's jitter: waits of exactly 1 s and 2 s.
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  upstream = createUpstream({
    attemptTimeoutMs: 45_000,
    maxBodyBytes: MAX_BODY_BYTES,
    name: 'UNdata',
  });
});

afterEach(() => {
  upstream.dispose();
  host?.restore();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const REQUEST: UpstreamRequest<string> = {
  endpoint: 'thing',
  parse: (body) => {
    if (body !== 'complete') throw new Error(`Cut off: ${body}`);
    return 'parsed';
  },
  url: URL_UNDER_TEST,
};

const ask = (
  { call }: Caller = createCaller(),
  request: Partial<UpstreamRequest<string>> = {},
): Outcome<string> => watch(upstream.get({ ...REQUEST, ...request }, call));

const settle = () => vi.advanceTimersByTimeAsync(0);
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

/** What a tool passes on: the message, the data, never the cause. */
function visibleText(error: unknown): string {
  if (!(error instanceof McpError)) throw new Error(`Not an McpError: ${String(error)}`);
  return `${error.message} ${JSON.stringify(error.data)}`;
}

describe('a request', () => {
  it('resolves with what the parser makes of the body', async () => {
    host = installHost([OK]);
    const outcome = ask();
    await settle();
    expect(outcome.value).toBe('parsed');
    expect(host.requests.map(({ method, url }) => [method, url])).toEqual([
      ['GET', URL_UNDER_TEST],
    ]);
  });

  it('waits for a parser that takes its time', async () => {
    host = installHost([OK]);
    const outcome = ask(createCaller(), { parse: async (body) => `${body} later` });
    await settle();
    expect(outcome.value).toBe('complete later');
  });

  it('asks for English on every attempt, since the service answers `*` with a server error', async () => {
    host = installHost([{ status: 503 }, { status: 503 }, OK]);
    ask();
    await pass(3_000);
    expect(host.requests.map(({ headers }) => headers.get('accept-language'))).toEqual([
      'en',
      'en',
      'en',
    ]);
  });

  it('follows the redirect of the base URL and asks for English there too', async () => {
    host = installHost([{ status: 302, headers: { Location: '/legacy/ws/rest/thing' } }, OK]);
    const outcome = ask();
    await settle();
    expect(outcome.value).toBe('parsed');
    expect(host.requests[1]?.url).toBe('https://data.example.test/legacy/ws/rest/thing');
    expect(host.requests[1]?.headers.get('accept-language')).toBe('en');
  });
});

describe('429', () => {
  it('waits a short Retry-After out, without stretching it', async () => {
    host = installHost([asksForPause('2'), OK]);
    const outcome = ask();
    await pass(1_999);
    expect(host.askedAt).toEqual([0]);
    await pass(1);
    expect(host.askedAt).toEqual([0, 2_000]);
    expect(outcome.value).toBe('parsed');
  });

  it('reads a Retry-After written as a date', async () => {
    host = installHost([asksForPause('Wed, 23 Dec 2026 12:00:07 GMT'), OK]);
    const outcome = ask();
    await pass(6_999);
    expect(host.askedAt).toEqual([0]);
    await pass(1);
    expect(host.askedAt).toEqual([0, 7_000]);
    expect(outcome.value).toBe('parsed');
  });

  it('waits 5 s, then 10 s, when no Retry-After comes, and then gives up with the next wait', async () => {
    host = installHost([asksForPause(), asksForPause(), asksForPause()]);
    const outcome = ask();
    await pass(55_000);
    expect(host.askedAt).toEqual([0, 5_000, 15_000]);
    expect(outcome.afterMs).toBe(15_000);
    expect(outcome.error).toMatchObject({
      code: JsonRpcErrorCode.RateLimited,
      data: { reason: 'upstream_rate_limited', retryAfter: 20 },
    });
  });

  it('doubles from call to call, up to 30 s', async () => {
    host = installHost(Array.from({ length: 5 }, () => asksForPause()));
    ask();
    await pass(15_000);
    const second = ask();
    await pass(55_000);
    expect(host.askedAt).toEqual([0, 5_000, 15_000, 35_000, 65_000]);
    expect(second.error).toMatchObject({
      data: { reason: 'upstream_rate_limited', retryAfter: 30 },
    });
  });

  it('starts again at 5 s after a success', async () => {
    host = installHost([asksForPause(), OK, asksForPause(), OK]);
    ask();
    await pass(5_000);
    ask();
    await pass(5_000);
    expect(host.askedAt).toEqual([0, 5_000, 5_000, 10_000]);
  });

  it.each(['soon', ''])('takes a Retry-After it cannot read (%j) for none', async (header) => {
    host = installHost([asksForPause(header), OK]);
    ask();
    await pass(4_999);
    expect(host.askedAt).toEqual([0]);
    await pass(1);
    expect(host.askedAt).toEqual([0, 5_000]);
  });

  it.each(['0', 'Wed, 23 Dec 2026 11:59:00 GMT'])(
    'uses the initial backoff when Retry-After is over already (%j)',
    async (header) => {
      host = installHost([asksForPause(header), OK]);
      const outcome = ask();
      await pass(4_999);
      expect(host.askedAt).toEqual([0]);
      await pass(1);
      expect(host.askedAt).toEqual([0, 5_000]);
      expect(outcome.value).toBe('parsed');
    },
  );

  it('sits out 30 s, the longest wait there is', async () => {
    host = installHost([asksForPause('30'), OK]);
    const outcome = ask();
    await pass(30_000);
    expect(host.askedAt).toEqual([0, 30_000]);
    expect(outcome.value).toBe('parsed');
  });

  it.each([31, 120])('does not sit out %i s: the caller hears of it at once', async (seconds) => {
    host = installHost([asksForPause(String(seconds))]);
    const outcome = ask();
    await settle();
    expect(outcome).toMatchObject({
      afterMs: 0,
      error: {
        code: JsonRpcErrorCode.RateLimited,
        data: { reason: 'upstream_rate_limited', retryAfter: seconds },
      },
    });
    expect(host.askedAt).toEqual([0]);
  });

  it('holds a second caller for the rest of the pause the first one met', async () => {
    host = installHost([asksForPause('10'), OK, OK]);
    const first = ask();
    await pass(1_000);
    const second = ask();
    await pass(8_999);
    expect(host.askedAt).toEqual([0]);
    await pass(1);
    expect(host.askedAt).toEqual([0, 10_000, 10_000]);
    expect([first.value, second.value]).toEqual(['parsed', 'parsed']);
  });

  it('tells a second caller at once about a long pause, without a request', async () => {
    host = installHost([asksForPause('120'), OK]);
    ask();
    await pass(20_000);
    const second = ask();
    await settle();
    expect(second).toMatchObject({
      afterMs: 0,
      error: { data: { reason: 'upstream_rate_limited', retryAfter: 100 } },
    });
    expect(host.askedAt).toEqual([0]);

    await pass(100_000);
    const third = ask();
    await settle();
    expect(third.value).toBe('parsed');
  });

  it('holds a caller that was queued when the pause came', async () => {
    host = installHost([
      { ...asksForPause('10'), delayMs: 500 },
      { ...OK, delayMs: 1_000 },
      OK,
      OK,
    ]);
    ask();
    ask();
    const queued = ask();
    await pass(10_499);
    expect(host.askedAt).toEqual([0, 0]);
    await pass(1);
    expect(host.askedAt).toEqual([0, 0, 10_500, 10_500]);
    expect(queued.value).toBe('parsed');
  });

  it.each([40, 120])(
    'tells a caller that was queued at once when the pause is %i s',
    async (seconds) => {
      host = installHost([
        { ...asksForPause(String(seconds)), delayMs: 500 },
        { ...OK, delayMs: 1_000 },
      ]);
      ask();
      ask();
      const queued = ask();
      await pass(1_000);
      expect(queued).toMatchObject({
        afterMs: 500,
        error: { data: { reason: 'upstream_rate_limited', retryAfter: seconds } },
      });
    },
  );

  it('gives up at once on a wait that outlasts the call', async () => {
    host = installHost([asksForPause('20')]);
    const outcome = ask(createCaller(10_000));
    await settle();
    expect(outcome).toMatchObject({
      afterMs: 0,
      error: { data: { reason: 'upstream_rate_limited', retryAfter: 20 } },
    });
  });

  it('does not hold requests to another host', async () => {
    host = installHost([asksForPause('20'), OK]);
    const other = createUpstream({
      attemptTimeoutMs: 20_000,
      maxBodyBytes: MAX_BODY_BYTES,
      name: 'Metadata',
    });
    try {
      ask();
      await settle();
      const outcome = watch(other.get(REQUEST, createCaller().call));
      await settle();
      expect(outcome.value).toBe('parsed');
    } finally {
      other.dispose();
    }
  });
});

describe('a fault of the host', () => {
  it.each([408, 500, 501, 502, 503, 504])(
    '%i is retried twice, then upstream_unavailable',
    async (status) => {
      const fault: Reply = { status, body: 'Server fault' };
      host = installHost([fault, fault, fault]);
      const outcome = ask();
      await pass(3_000);
      expect(host.askedAt).toEqual([0, 1_000, 3_000]);
      expect(outcome.error).toMatchObject(UNAVAILABLE);
    },
  );

  it('that passes is not noticed by the caller', async () => {
    host = installHost([{ status: 500 }, OK]);
    const outcome = ask();
    await pass(1_000);
    expect(outcome.value).toBe('parsed');
  });

  it('on the network is retried, then upstream_unavailable', async () => {
    const fault = new TypeError('fetch failed');
    host = installHost([fault, fault, fault]);
    const outcome = ask();
    await pass(3_000);
    expect(host.askedAt).toHaveLength(3);
    expect(outcome.error).toMatchObject(UNAVAILABLE);
  });

  it('leaves the choice to retry open to the tool’s own contract', async () => {
    host = installHost([{ status: 503 }, { status: 503 }, { status: 503 }]);
    const outcome = ask();
    await pass(3_000);
    expect((outcome.error as McpError).data).not.toHaveProperty('retryable');
  });
});

describe('a refusal', () => {
  it.each([400, 401, 403, 404, 410, 422, 451])(
    '%i is upstream_unavailable without a retry, and says that a retry is pointless',
    async (status) => {
      host = installHost([{ status, body: 'No.' }]);
      const outcome = ask();
      await pass(10_000);
      expect(host.askedAt).toEqual([0]);
      expect(outcome).toMatchObject({
        afterMs: 0,
        error: {
          code: JsonRpcErrorCode.ServiceUnavailable,
          data: { reason: 'upstream_unavailable', retryable: false },
        },
      });
    },
  );

  it('is what a redirect that leads nowhere comes to', async () => {
    host = installHost(
      Array.from({ length: 30 }, () => ({
        status: 302,
        headers: { Location: URL_UNDER_TEST },
      })),
    );
    const outcome = ask();
    await pass(10_000);
    expect(outcome.error).toMatchObject({ data: { reason: 'upstream_unavailable' } });
  });
});

describe('a redirect away from the host', () => {
  it.each([
    ['to another host', 'https://elsewhere.example.test/WS/rest/thing'],
    ['to another port', 'https://data.example.test:8443/WS/rest/thing'],
    ['to a connection without encryption', 'http://data.example.test/WS/rest/thing'],
  ])('%s is not read, and not tried again', async (_, location) => {
    host = installHost([{ status: 302, headers: { Location: location } }, OK]);
    const outcome = ask();
    await pass(10_000);
    expect(host.requests).toHaveLength(2);
    expect(outcome.error).toMatchObject(UNAVAILABLE);
    expect(visibleText(outcome.error)).not.toContain('example.test');
  });
});

describe('the size of a body', () => {
  const askForLength = () => ask(createCaller(), { parse: (body) => String(body.length) });

  it('may reach the limit of the host', async () => {
    host = installHost([{ status: 200, body: 'x'.repeat(MAX_BODY_BYTES) }]);
    const outcome = askForLength();
    await settle();
    expect(outcome.value).toBe('1000');
  });

  it('past the limit ends the request, which is not tried again', async () => {
    host = installHost([{ status: 200, body: `${'x'.repeat(MAX_BODY_BYTES)}x` }]);
    const outcome = askForLength();
    await pass(10_000);
    expect(host.requests).toHaveLength(1);
    expect(outcome.error).toMatchObject(UNAVAILABLE);
  });

  it('is counted in bytes, and letters of several bytes come out whole', async () => {
    host = installHost([{ status: 200, body: '\u{FEFF}Côte d\u{2019}Ivoire' }]);
    const outcome = ask(createCaller(), { parse: (body) => body });
    await settle();
    expect(outcome.value).toBe('Côte d\u{2019}Ivoire');
    host.restore();
    host = installHost([{ status: 200, body: 'é'.repeat(501) }]);
    const refused = askForLength();
    await pass(10_000);
    expect(refused.error).toMatchObject(UNAVAILABLE);
  });
});

describe('a 200 whose body is not complete', () => {
  it.each([
    ['an error page', '<!DOCTYPE html><html><body>Service unavailable</body></html>'],
    ['a cut-off body', 'compl'],
    ['an empty body', ''],
  ])('%s is retried, then upstream_unavailable', async (_name, body) => {
    const cut: Reply = { status: 200, body };
    host = installHost([cut, cut, cut]);
    const outcome = ask();
    await pass(3_000);
    expect(host.askedAt).toEqual([0, 1_000, 3_000]);
    expect(outcome.error).toMatchObject(UNAVAILABLE);
  });

  it('is replaced by a whole one from the next attempt', async () => {
    host = installHost([{ status: 200, body: 'compl' }, OK]);
    const outcome = ask();
    await pass(1_000);
    expect(outcome.value).toBe('parsed');
  });

  it('is retried whatever kind of error the parser throws', async () => {
    host = installHost([OK, OK, OK]);
    const outcome = ask(createCaller(), {
      parse: () => {
        throw new McpError(JsonRpcErrorCode.ValidationError, 'Bad CSV', {
          reason: 'csv_parse_failed',
          sample: 'SECRET ROW',
        });
      },
    });
    await pass(3_000);
    expect(host.askedAt).toHaveLength(3);
    expect(outcome.error).toMatchObject(UNAVAILABLE);
    expect(visibleText(outcome.error)).not.toMatch(/csv_parse_failed|SECRET ROW/);
  });
});

describe('what an endpoint makes of a reply of its own', () => {
  it('an answer is returned as it is, without a retry', async () => {
    host = installHost([{ status: 500, body: 'Nothing there' }]);
    const judge = vi.fn(() => ({ kind: 'answer' as const, value: 'empty' }));
    const outcome = ask(createCaller(), { judge });
    await settle();
    expect(outcome.value).toBe('empty');
    expect(judge).toHaveBeenCalledExactlyOnceWith({ body: 'Nothing there', status: 500 });
  });

  it('a bad request is this server’s own fault: an InternalError, not retried', async () => {
    host = installHost([{ status: 500, body: 'Conversion failed' }]);
    const outcome = ask(createCaller(), { judge: () => ({ kind: 'bad_request' }) });
    await pass(10_000);
    expect(host.askedAt).toEqual([0]);
    expect(outcome.error).toMatchObject({ code: JsonRpcErrorCode.InternalError });
    expect(upstreamReasonOf(outcome.error)).toBeUndefined();
  });

  it('no opinion leaves the reply to the general rules', async () => {
    const fault: Reply = { status: 500, body: 'Out of memory' };
    host = installHost([fault, fault, fault]);
    const outcome = ask(createCaller(), { judge: () => undefined });
    await pass(3_000);
    expect(outcome.error).toMatchObject(UNAVAILABLE);
  });

  it('is not asked about a 200', async () => {
    host = installHost([OK]);
    const judge = vi.fn();
    ask(createCaller(), { judge });
    await settle();
    expect(judge).not.toHaveBeenCalled();
  });
});

describe('what reaches the caller', () => {
  it.each<[string, readonly Reply[]]>([
    ['a refusal', [{ status: 403, body: 'SECRET BODY' }]],
    ['a server fault', Array.from({ length: 3 }, () => ({ status: 500, body: 'SECRET BODY' }))],
    ['an incomplete body', Array.from({ length: 3 }, () => ({ status: 200, body: 'SECRET BODY' }))],
    ['a long pause', [{ status: 429, body: 'SECRET BODY', headers: { 'Retry-After': '99' } }]],
    ['a silent host', ['hang', 'hang']],
  ])(
    'of %s is no part of the body, no URL and no reason of the framework',
    async (_name, replies) => {
      host = installHost(replies);
      const outcome = ask();
      await pass(55_000);
      const { cause, data } = outcome.error as McpError;
      expect(visibleText(outcome.error)).not.toMatch(/SECRET|https?:|example\.test/);
      expect(
        Object.keys(data ?? {}).filter((key) => !/^(?:reason|retryable|retryAfter)$/.test(key)),
      ).toEqual([]);
      expect(upstreamReasonOf(outcome.error)).toBeDefined();
      expect(cause).toBeDefined();
    },
  );
});

describe('time', () => {
  it('ends an attempt after 45 s and the call after 55 s', async () => {
    host = installHost(['hang', 'hang']);
    const outcome = ask();
    await pass(44_999);
    expect(host.requests[0]?.signal.aborted).toBe(false);
    await pass(1);
    expect(host.requests[0]?.signal.aborted).toBe(true);
    await pass(9_999);
    expect(host.askedAt).toEqual([0, 46_000]);
    expect(outcome.afterMs).toBeUndefined();
    await pass(1);
    expect(outcome).toMatchObject({ afterMs: 55_000, error: TIMED_OUT });
    expect(host.requests[1]?.signal.aborted).toBe(true);
  });

  it('never lets an attempt outlast the call', async () => {
    host = installHost(['hang']);
    const outcome = ask(createCaller(10_000));
    await pass(10_000);
    expect(outcome).toMatchObject({ afterMs: 10_000, error: TIMED_OUT });
    expect(host.askedAt).toEqual([0]);
  });

  it('gives a slow first attempt a second chance', async () => {
    host = installHost(['hang', OK]);
    const outcome = ask();
    await pass(46_000);
    expect(outcome.value).toBe('parsed');
  });

  it('counts an attempt from its start, not from its place in the queue', async () => {
    upstream.dispose();
    upstream = createUpstream({
      attemptTimeoutMs: 5_000,
      maxBodyBytes: MAX_BODY_BYTES,
      name: 'UNdata',
    });
    const slow: Reply = { ...OK, delayMs: 4_000 };
    host = installHost([slow, slow, slow]);
    ask();
    ask();
    const queued = ask();
    await pass(8_000);
    expect(host.askedAt).toEqual([0, 0, 4_000]);
    expect(queued.value).toBe('parsed');
  });

  it('that runs out in the queue is a timeout, not a rate limit no one asked for', async () => {
    host = installHost(['hang', 'hang']);
    ask();
    ask();
    const queued = ask(createCaller(3_000));
    await pass(3_000);
    expect(queued).toMatchObject({ afterMs: 3_000, error: TIMED_OUT });
    expect(host.askedAt).toEqual([0, 0]);
  });

  it('that is over already sends nothing', async () => {
    host = installHost([]);
    const outcome = ask(createCaller(0));
    await settle();
    expect(outcome.error).toMatchObject(TIMED_OUT);
    expect(host.askedAt).toEqual([]);
  });

  it('leaves no timer behind once the answer is there', async () => {
    host = installHost([OK]);
    ask();
    await settle();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('a caller that cancels', () => {
  const reason = new Error('the client went away');

  it('before the request sends nothing and gets its reason', async () => {
    host = installHost([]);
    const caller = createCaller();
    caller.cancel(reason);
    const outcome = ask(caller);
    await settle();
    expect(outcome.error).toBe(reason);
    expect(host.askedAt).toEqual([]);
  });

  it('during the request ends it and gets its reason', async () => {
    host = installHost(['hang']);
    const caller = createCaller();
    const outcome = ask(caller);
    await pass(100);
    caller.cancel(reason);
    await settle();
    expect(outcome.error).toBe(reason);
    expect(host.requests[0]?.signal.aborted).toBe(true);
  });

  it('in the queue gives up its place and gets its reason', async () => {
    const slow: Reply = { ...OK, delayMs: 1_000 };
    host = installHost([slow, slow, OK]);
    ask();
    ask();
    const caller = createCaller();
    const gone = ask(caller);
    const next = ask();
    await pass(500);
    caller.cancel(reason);
    await settle();
    expect(gone.error).toBe(reason);
    await pass(500);
    expect(next.value).toBe('parsed');
    expect(host.askedAt).toEqual([0, 0, 1_000]);
  });

  it('between two attempts gets its reason and no second attempt', async () => {
    host = installHost([{ status: 503 }]);
    const caller = createCaller();
    const outcome = ask(caller);
    await pass(500);
    caller.cancel(reason);
    await pass(10_000);
    expect(outcome).toMatchObject({ afterMs: 500 });
    expect(outcome.error).toBe(reason);
    expect(host.askedAt).toEqual([0]);
  });

  it('during a pause gets its reason', async () => {
    host = installHost([asksForPause('20')]);
    const caller = createCaller();
    const outcome = ask(caller);
    await pass(3_000);
    caller.cancel(reason);
    await pass(30_000);
    expect(outcome.afterMs).toBe(3_000);
    expect(outcome.error).toBe(reason);
    expect(host.askedAt).toEqual([0]);
  });

  it.each([
    ['a string', 'stop'],
    ['a TimeoutError of its own', new DOMException('client deadline', 'TimeoutError')],
    ['an McpError', serviceUnavailable('not ours')],
  ])('with %s gets exactly that back', async (_name, given) => {
    host = installHost(['hang']);
    const caller = createCaller();
    const outcome = ask(caller);
    await pass(100);
    caller.cancel(given);
    await settle();
    expect(outcome.error).toBe(given);
  });
});

describe('pacing', () => {
  it('keeps two requests in flight and sends the rest in order', async () => {
    host = installHost([
      { ...OK, delayMs: 1_000 },
      { ...OK, delayMs: 3_000 },
      { ...OK, delayMs: 1_000 },
      OK,
    ]);
    for (const name of ['a', 'b', 'c', 'd']) {
      ask(createCaller(), { url: `${URL_UNDER_TEST}/${name}` });
    }
    await settle();
    expect(host.askedAt).toEqual([0, 0]);
    await pass(3_000);
    expect(host.askedAt).toEqual([0, 0, 1_000, 2_000]);
    expect(host.requests.map(({ url }) => url.slice(-1))).toEqual(['a', 'b', 'c', 'd']);
  });

  it('gives the slot of a failed request to the next one', async () => {
    host = installHost([{ status: 403 }, 'hang', OK]);
    ask();
    ask(createCaller(5_000));
    const third = ask();
    await settle();
    expect(third.value).toBe('parsed');
    await pass(5_000);
  });
});

describe('dispose', () => {
  it('rejects what is queued as cancelled, not as a fault of the host', async () => {
    host = installHost(['hang', 'hang']);
    ask(createCaller(1_000));
    ask(createCaller(1_000));
    const queued = ask();
    await settle();
    upstream.dispose();
    await settle();
    expect(queued.error).toMatchObject({ code: JsonRpcErrorCode.RequestCancelled });
    expect(upstreamReasonOf(queued.error)).toBeUndefined();
    await pass(1_000);
  });
});
