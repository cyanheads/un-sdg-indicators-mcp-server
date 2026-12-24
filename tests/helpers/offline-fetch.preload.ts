/**
 * @fileoverview Preloaded into a script's own process (`bun --preload`) in place of the network:
 * `fetch` answers from the JSON file that `OFFLINE_REPLIES` names, and any other request fails.
 * @module tests/helpers/offline-fetch.preload
 */

import { readFileSync } from 'node:fs';
import process from 'node:process';

/** By URL. */
export type OfflineReplies = Readonly<
  Record<string, { readonly body: string; readonly status: number }>
>;

const file = process.env.OFFLINE_REPLIES;
if (!file) throw new Error('OFFLINE_REPLIES names no file.');
const replies = new Map(Object.entries(JSON.parse(readFileSync(file, 'utf8')) as OfflineReplies));

const offlineFetch = async (input: string | URL | Request): Promise<Response> => {
  const url = input instanceof Request ? input.url : String(input);
  const reply = replies.get(url);
  if (!reply) throw new Error(`No reply is prepared for ${url}.`);
  return new Response(reply.body, { status: reply.status });
};

globalThis.fetch = Object.assign(offlineFetch, globalThis.fetch);
