/**
 * @fileoverview The three upstream failures a tool declares, and the test for them.
 * @module services/upstream-error
 */

import { McpError, rateLimited, serviceUnavailable, timeout } from '@cyanheads/mcp-ts-core/errors';

const UPSTREAM_REASONS = [
  'upstream_rate_limited',
  'upstream_timeout',
  'upstream_unavailable',
] as const;

/** `data.reason` of every failure that comes from an upstream rather than from the caller's input. */
export type UpstreamReason = (typeof UPSTREAM_REASONS)[number];

/**
 * The upstream could not be reached or answered with a fault. `retryable: false` marks a refusal
 * that the same request would meet again; left out, the tool's own contract entry decides.
 */
export function upstreamUnavailable(
  message: string,
  options: { readonly cause?: unknown; readonly retryable?: false } = {},
): McpError {
  return serviceUnavailable(
    message,
    {
      reason: 'upstream_unavailable' satisfies UpstreamReason,
      ...(options.retryable === false && { retryable: false }),
    },
    { cause: options.cause },
  );
}

/** The answer did not arrive in the time the call had left. */
export function upstreamTimeout(
  message: string,
  options: { readonly cause?: unknown } = {},
): McpError {
  return timeout(
    message,
    { reason: 'upstream_timeout' satisfies UpstreamReason },
    { cause: options.cause },
  );
}

/** The upstream asked for a pause that the retries did not outlast. */
export function upstreamRateLimited(
  message: string,
  options: { readonly cause?: unknown; readonly retryAfterSeconds?: number } = {},
): McpError {
  return rateLimited(
    message,
    {
      reason: 'upstream_rate_limited' satisfies UpstreamReason,
      ...(options.retryAfterSeconds !== undefined && { retryAfter: options.retryAfterSeconds }),
    },
    { cause: options.cause },
  );
}

/**
 * Why an upstream failed, or `undefined` for anything else: a cancellation, a bad key, a bug. Code
 * that degrades (a deferred series, a definition marked unavailable) does so only on a reason and
 * rethrows the rest.
 */
export function upstreamReasonOf(error: unknown): UpstreamReason | undefined {
  if (!(error instanceof McpError)) return;
  return UPSTREAM_REASONS.find((reason) => reason === error.data?.reason);
}
