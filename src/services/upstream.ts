/**
 * @fileoverview One request to one upstream host: pacing, retry, time limits, and what a reply means.
 *
 * Module contract:
 * - One `Upstream` per host, created in `setup()` and disposed in `teardown()`. It owns the host's pacer.
 * - Fetch, status check, completeness and parsing all happen inside the retried attempt.
 * - Everything thrown is an `upstream_*` error from `upstream-error.ts`, an `InternalError` for a
 *   request this server built wrongly, or the reason of `call.signal`, untouched. No framework
 *   `reason` and no part of a body gets out, except as `cause`.
 *
 * @module services/upstream
 */

import {
  internalError,
  JsonRpcErrorCode,
  McpError,
  rateLimited,
  serviceUnavailable,
} from '@cyanheads/mcp-ts-core/errors';
import {
  createPacer,
  fetchWithTimeout,
  type RequestContext,
  withExtra,
  withRetry,
} from '@cyanheads/mcp-ts-core/utils';
import type { CallBudget } from './call-budget.js';
import {
  upstreamRateLimited,
  upstreamReasonOf,
  upstreamTimeout,
  upstreamUnavailable,
} from './upstream-error.js';

/** Settings of one host. */
export interface UpstreamOptions {
  /** Longest single attempt. An attempt also never outlasts the call it is made for. */
  readonly attemptTimeoutMs: number;
  /** Largest body that is read, once it is unpacked. A larger one ends the request. */
  readonly maxBodyBytes: number;
  /** Name for logs and messages, such as `UNdata`. Never a URL. */
  readonly name: string;
}

/** A non-2xx reply, as the endpoint's own rules see it. */
export interface UpstreamReply {
  readonly body: string;
  readonly status: number;
}

/**
 * What an endpoint makes of a non-2xx reply: an ordinary answer, or proof that the request itself
 * was wrong, which is neither retried nor blamed on the upstream.
 */
export type ReplyVerdict<T> =
  { readonly kind: 'answer'; readonly value: T } | { readonly kind: 'bad_request' };

/** One GET. */
export interface UpstreamRequest<T> {
  /** Label for logs. */
  readonly endpoint: string;
  /** Statuses that are an ordinary outcome here, so that they are not logged as errors. */
  readonly expectedStatuses?: readonly number[];
  /** Reads a non-2xx reply. `undefined` leaves it to the rules that hold for every host. */
  readonly judge?: (reply: UpstreamReply) => ReplyVerdict<T> | undefined;
  /** Checks that a 2xx body is complete and turns it into a value. Whatever it throws counts as a cut-off body and is retried. */
  readonly parse: (body: string) => Promise<T> | T;
  readonly url: string;
}

/** The seam a test replaces: a fake calls `request.parse` on a saved body. */
export interface Upstream {
  /** Stops the pacer. Queued requests are rejected as cancelled. */
  dispose(): void;
  /** Resolves with the parsed body or the verdict's answer. */
  get<T>(request: UpstreamRequest<T>, call: CallBudget): Promise<T>;
}

/**
 * Given on every request, because Node's `fetch` fills in `Accept-Language: *` where Bun's sends
 * nothing, and the SDMX service chooses the column and decimal separators of its CSV by this header.
 */
const REQUEST_HEADERS = { 'accept-language': 'en' };

/** No host here publishes a limit, so the server keeps its own low one. */
const MAX_IN_FLIGHT = 2;

/** Pause after a 429 that names none, doubled for each one in a row up to `LONGEST_WAIT_MS`. */
const FIRST_PAUSE_MS = 5_000;

/** The longest pause a call sits out. Past it the caller hears at once how long to wait. */
const LONGEST_WAIT_MS = 30_000;

/** The longest a named pause is kept without asking again, so that one wrong header cannot stop the server for good. */
const LONGEST_PAUSE_MS = 3_600_000;

export function createUpstream({
  attemptTimeoutMs,
  maxBodyBytes,
  name,
}: UpstreamOptions): Upstream {
  /**
   * `baseMs` is 0 because every 429 that reaches the pacer carries the length of its pause. With a
   * base of its own the pacer would stretch a short `Retry-After` to that base, and the same
   * maximum could not both end the doubling at 30 s and hold a longer `Retry-After`.
   */
  const pacer = createPacer({
    cooldown: { baseMs: 0, maxMs: LONGEST_PAUSE_MS },
    maxConcurrent: MAX_IN_FLIGHT,
    name,
  });

  /** One entry per request in the pacer's queue. Aborting it takes the request out of the queue and leaves the running ones alone. */
  const queued = new Set<AbortController>();

  const paused = (seconds: number, cause?: unknown): McpError =>
    rateLimited(`${name} asked for a pause.`, { retryAfter: seconds }, { cause });

  /** The rules that hold for every host. Runs inside the pacer, so a 429 holds back every other caller too. */
  const faultOf = (status: number, error: McpError): McpError => {
    if (status === 429) {
      const doubled = FIRST_PAUSE_MS * 2 ** pacer.cooldown.consecutive;
      const seconds =
        namedPauseSeconds(error.data?.retryAfter) ?? Math.min(doubled, LONGEST_WAIT_MS) / 1000;
      if (seconds * 1000 > LONGEST_WAIT_MS) {
        for (const place of queued) place.abort(paused(seconds));
      }
      return paused(seconds, error);
    }
    // 408 is the host giving up on a slow request, a fault of the moment like a 5xx.
    if (status >= 500 || status === 408) {
      return serviceUnavailable(`${name} answered with status ${status}.`, undefined, {
        cause: error,
      });
    }
    return upstreamUnavailable(`${name} refused the request with status ${status}.`, {
      cause: error,
      retryable: false,
    });
  };

  /** The text of a 2xx reply, from the host that was asked and of a size this server can hold. */
  const readBody = async (response: Response, askedUrl: string): Promise<string> => {
    // The data service answers with a redirect to another path of its own.
    if (response.redirected && URL.parse(response.url)?.origin !== URL.parse(askedUrl)?.origin) {
      await response.body?.cancel();
      throw upstreamUnavailable(`${name} sent the request on to another address.`, {
        retryable: false,
      });
    }
    const decoder = new TextDecoder();
    let text = '';
    let bytes = 0;
    for await (const chunk of response.body ?? []) {
      bytes += chunk.byteLength;
      // Leaving the loop closes the connection.
      if (bytes > maxBodyBytes) {
        throw upstreamUnavailable(`${name} sent more than this server can read.`, {
          retryable: false,
        });
      }
      text += decoder.decode(chunk, { stream: true });
    }
    return text + decoder.decode();
  };

  const attempt = async <T>(
    { expectedStatuses = [], judge, parse, url }: UpstreamRequest<T>,
    call: CallBudget,
    context: RequestContext,
    signal: AbortSignal,
  ): Promise<T> => {
    let body: string;
    try {
      const timeoutMs = Math.min(attemptTimeoutMs, call.remainingMs());
      const response = await fetchWithTimeout(url, timeoutMs, context, {
        expectedStatuses: [...expectedStatuses],
        headers: REQUEST_HEADERS,
        signal,
      });
      body = await readBody(response, url);
    } catch (error) {
      const status = error instanceof McpError ? error.data?.status : undefined;
      if (!(error instanceof McpError) || typeof status !== 'number') throw error;
      const verdict = judge?.({ body: String(error.data?.body), status });
      if (verdict?.kind === 'answer') return verdict.value;
      if (verdict?.kind === 'bad_request') {
        throw internalError(`This server sent ${name} a malformed request.`, undefined, {
          cause: error,
        });
      }
      throw faultOf(status, error);
    }
    try {
      return await parse(body);
    } catch (error) {
      throw serviceUnavailable(`${name} sent an incomplete answer.`, undefined, { cause: error });
    }
  };

  /** Turns what the retries end with into what the module contract promises. */
  const translate = (error: unknown): unknown => {
    if (!(error instanceof McpError) || upstreamReasonOf(error)) return error;
    // The pacer reports a call whose time ran out in its queue as a rate limit. No upstream asked for that wait.
    const code = error.data?.shedKind === 'wait_elapsed' ? JsonRpcErrorCode.Timeout : error.code;
    switch (code) {
      case JsonRpcErrorCode.InternalError:
      case JsonRpcErrorCode.RequestCancelled:
        return error;
      case JsonRpcErrorCode.RateLimited: {
        const retryAfter = error.data?.retryAfter;
        return upstreamRateLimited(`${name} asked for a pause before the next request.`, {
          cause: error,
          ...(typeof retryAfter === 'number' && { retryAfterSeconds: Math.ceil(retryAfter) }),
        });
      }
      case JsonRpcErrorCode.Timeout:
        return upstreamTimeout(`${name} did not answer within the time limit.`, { cause: error });
      case JsonRpcErrorCode.ServiceUnavailable:
        return upstreamUnavailable(`${name} could not be reached or answered with a fault.`, {
          cause: error,
        });
      // A redirect that leads nowhere, for one. The same request would meet it again.
      default:
        return upstreamUnavailable(`${name} could not be read.`, {
          cause: error,
          retryable: false,
        });
    }
  };

  return {
    dispose: () => pacer.dispose(),
    async get(request, call) {
      call.signal.throwIfAborted();
      const deadlineMs = call.remainingMs();
      if (deadlineMs === 0) throw upstreamTimeout(`No time was left to ask ${name}.`);
      const context = withExtra(call.context, { endpoint: request.endpoint });
      try {
        return await withRetry(
          ({ remainingMs, signal }) => {
            const pauseMs = pacer.cooldown.remainingMs;
            if (pauseMs > LONGEST_WAIT_MS) throw paused(Math.ceil(pauseMs / 1000));
            const place = new AbortController();
            queued.add(place);
            return pacer
              .run(
                () => {
                  queued.delete(place);
                  return attempt(request, call, context, signal);
                },
                { maxWaitMs: remainingMs, signal: AbortSignal.any([signal, place.signal]) },
              )
              .finally(() => queued.delete(place));
          },
          {
            baseDelayMs: 1_000,
            context,
            deadlineMs,
            maxDelayMs: LONGEST_WAIT_MS,
            maxRetries: 2,
            operation: `${name} ${request.endpoint}`,
            signal: call.signal,
          },
        );
      } catch (error) {
        call.signal.throwIfAborted();
        throw translate(error);
      }
    },
  };
}

/** Seconds a `Retry-After` header asks for, as a count or a date. Undefined when it asks for no wait at all. */
function namedPauseSeconds(header: unknown): number | undefined {
  if (typeof header !== 'string') return;
  const text = header.trim();
  const seconds = /^\d+$/.test(text)
    ? Number(text)
    : Math.ceil((Date.parse(text) - Date.now()) / 1000);
  return seconds > 0 ? seconds : undefined;
}
