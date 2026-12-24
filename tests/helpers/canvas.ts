/**
 * @fileoverview A canvas store on the real SQL engine, in memory, and the tool calls made to it.
 * @module tests/helpers/canvas
 */

import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Context } from '@cyanheads/mcp-ts-core';
import {
  CanvasRegistry,
  DataCanvas,
  DuckdbProvider,
  type TableInfo,
} from '@cyanheads/mcp-ts-core/canvas';
import { config } from '@cyanheads/mcp-ts-core/config';
import { McpError } from '@cyanheads/mcp-ts-core/errors';
import { createMockContext } from '@cyanheads/mcp-ts-core/testing';
import { type CallBudget, createCallBudget } from '@/services/call-budget.js';
import { type CanvasStore, createCanvasStore } from '@/services/canvas/canvas-store.js';

type State = Context['state'];

/** One tool call. `args` are the last two arguments of every method of the store. */
export interface ToolCall {
  readonly args: [ctx: Context, call: CallBudget];
  cancel(reason?: unknown): void;
}

/** A server's canvases, with one storage behind the calls of each tenant. */
export interface TestCanvas {
  readonly canvas: DataCanvas;
  close(): Promise<void>;
  /** Canvases that exist, whoever knows about them. */
  count(): number;
  /** Everything the engine holds on one canvas, the views of queries included. */
  objectsOn(canvasId: string): Promise<readonly TableInfo[]>;
  readonly provider: DuckdbProvider;
  /** A call whose time starts now. */
  startCall(options?: { readonly limitMs?: number; readonly tenantId?: string }): ToolCall;
  /** What the calls of the default tenant find in `ctx.state`. */
  readonly state: State;
  readonly store: CanvasStore;
}

export interface TestCanvasOptions {
  readonly maxCanvases?: number;
  readonly memoryLimitMb?: number;
  /** Parent of the engine's scratch directory. */
  readonly tempRootPath?: string;
}

export function openCanvas({
  maxCanvases = 500,
  memoryLimitMb = 512,
  tempRootPath,
}: TestCanvasOptions = {}): TestCanvas {
  const provider = new DuckdbProvider({
    defaultRowLimit: config.canvas.defaultRowLimit,
    // Nothing is exported, so this directory is never made.
    exportRootPath: join(tmpdir(), 'sdg-canvas-exports'),
    memoryLimitMb,
    schemaSniffRows: 1,
    tempRootPath,
  });
  const registry = new CanvasRegistry(
    provider,
    {
      absoluteCapMs: config.canvas.absoluteCapMs,
      maxCanvasesPerTenant: maxCanvases,
      sweeperIntervalMs: 0,
      ttlMs: config.canvas.ttlMs,
    },
    () => Date.now(),
  );
  const canvas = new DataCanvas(provider, registry);
  const owner = createMockContext();
  const states = new Map<string | undefined, State>([[owner.tenantId, owner.state]]);

  return {
    canvas,
    close: () => canvas.shutdown(owner),
    count: () => registry.totalActive(),
    objectsOn: async (canvasId) => (await canvas.acquire(canvasId, owner)).describe(),
    provider,
    startCall: ({ limitMs, tenantId } = {}) => {
      const controller = new AbortController();
      const { signal } = controller;
      const ctx = createMockContext({ signal, ...(tenantId !== undefined && { tenantId }) });
      const state = states.get(ctx.tenantId) ?? ctx.state;
      states.set(ctx.tenantId, state);
      return {
        args: [
          { ...ctx, state: whileLive(state, signal) },
          createCallBudget(ctx, signal, { ...(limitMs !== undefined && { limitMs }) }),
        ],
        cancel: (reason) => controller.abort(reason),
      };
    },
    state: owner.state,
    store: createCanvasStore(canvas),
  };
}

/** What means nothing to a caller: framework methods and settings, the engine's directories, the names of helper views. */
const INTERNALS =
  /\b(?:acquire|importFrom|register(?:As|Table|View)|spillover|view)\b|\bdescribe\(\)|\bsql_[A-Z0-9]{10}\b|CANVAS_[A-Z]|mcp-canvas|memory_limit|temp_directory|this server's/;

/** The error of a call that has to fail. Fails the test when a caller would read something internal in it. */
export async function failureOf(work: Promise<unknown>): Promise<McpError> {
  const error = await work.then(
    (value) => {
      throw new Error(`The call succeeded with ${JSON.stringify(value).slice(0, 200)}.`);
    },
    (reason: unknown) => reason,
  );
  if (!(error instanceof McpError)) throw error;
  const text = `${error.message}\n${JSON.stringify(error.data)}`;
  const internal = INTERNALS.exec(text)?.[0] ?? (text.includes(tmpdir()) ? tmpdir() : undefined);
  if (internal !== undefined) throw new Error(`The caller reads "${internal}" in: ${text}`);
  return error;
}

/** `ctx.state` refuses every operation once its call is cancelled. */
const whileLive = (state: State, signal: AbortSignal): State =>
  new Proxy(state, {
    get(target, name, receiver) {
      const member: unknown = Reflect.get(target, name, receiver);
      if (typeof member !== 'function') return member;
      return async (...args: unknown[]) => {
        signal.throwIfAborted();
        return await member.apply(target, args);
      };
    },
  });
