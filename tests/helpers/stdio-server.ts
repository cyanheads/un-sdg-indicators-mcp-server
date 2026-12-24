/**
 * @fileoverview The server as a process of its own, started from `src/index.ts` with Bun and spoken to
 * over stdio, and the two upstream hosts on 127.0.0.1 for it to ask.
 * @module tests/helpers/stdio-server
 */

import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { createInterface } from 'node:readline';

const ENTRY = resolve(import.meta.dirname, '../../src/index.ts');

/** The rest of the environment is that of a fresh install. */
const PASSED_ON = ['HOME', 'PATH', 'TMPDIR'] as const;

/** One tool as `tools/list` has it. */
export interface ListedTool {
  readonly annotations?: Readonly<Record<string, unknown>>;
  readonly description: string;
  readonly inputSchema: {
    readonly properties: Readonly<
      Record<string, { readonly description?: string; readonly maximum?: number }>
    >;
  };
  readonly name: string;
  readonly outputSchema?: { readonly properties: Readonly<Record<string, unknown>> };
}

/** What `initialize` answers with. */
export interface Introduction {
  readonly instructions: string;
  readonly serverInfo: { readonly name: string; readonly title: string; readonly version: string };
}

/** What `tools/call` answers with. `Output` names the fields that the test reads. */
export interface CallResult<Output = unknown> {
  readonly content: readonly { readonly text: string; readonly type: string }[];
  readonly isError?: boolean;
  readonly structuredContent: Output;
}

interface Message {
  readonly error?: { readonly code: number; readonly message: string };
  readonly id?: number;
  readonly result?: unknown;
}

/** How a process ended. */
export interface Exit {
  readonly code: number | null;
  readonly stderr: string;
  /** Lines of stdout that are not JSON. A client cannot read those. */
  readonly strayLines: readonly string[];
}

export interface StdioServer {
  call<Output>(name: string, input: Readonly<Record<string, unknown>>): Promise<CallResult<Output>>;
  /** Fulfilled when the process has ended, whatever ended it. */
  readonly ended: Promise<Exit>;
  /** Fails when the process ends before it has answered. */
  introduce(): Promise<Introduction>;
  listTools(): Promise<readonly ListedTool[]>;
  /** The text of one resource. Fails when the server has none at `uri`. */
  readResource(uri: string): Promise<string>;
  /** Sends SIGTERM to this process and no other. */
  stop(): Promise<Exit>;
}

/** Starts one process. It is ready when `introduce` is. */
export function startServer(env: Readonly<Record<string, string>>): StdioServer {
  const directory = mkdtempSync(join(tmpdir(), 'sdg-server-'));
  // Away from the repository, whose `.env` would be read otherwise.
  const child = spawn('bun', [ENTRY], {
    cwd: directory,
    env: {
      ...Object.fromEntries(PASSED_ON.map((name) => [name, process.env[name] ?? ''])),
      LOGS_DIR: join(directory, 'logs'),
      MCP_LOG_LEVEL: 'warning',
      MCP_TRANSPORT_TYPE: 'stdio',
      ...env,
    },
    stdio: 'pipe',
  });
  const waiting = new Map<number, (message: Message) => void>();
  const ended = watchEnd(child, waiting, directory);

  let introduction: Promise<Introduction> | undefined;
  let lastId = 0;
  const request = async <Result>(method: string, params: object): Promise<Result> => {
    lastId += 1;
    const id = lastId;
    const answered = new Promise<Message>((settle) => waiting.set(id, settle));
    child.stdin.write(`${JSON.stringify({ id, jsonrpc: '2.0', method, params })}\n`);
    const message = await Promise.race([answered, ended]);
    if ('stderr' in message) throw new Error(`The server ended: ${message.stderr}`);
    if (message.error) throw new Error(`${message.error.code}: ${message.error.message}`);
    return message.result as Result;
  };
  const introduce = (): Promise<Introduction> => {
    introduction ??= (async () => {
      const result = await request<Introduction>('initialize', {
        capabilities: {},
        clientInfo: { name: 'test', version: '0' },
        protocolVersion: '2025-06-18',
      });
      child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
      return result;
    })();
    return introduction;
  };

  return {
    call: async <Output>(name: string, input: Readonly<Record<string, unknown>>) => {
      await introduce();
      return await request<CallResult<Output>>('tools/call', { arguments: input, name });
    },
    ended,
    introduce,
    listTools: async () => {
      await introduce();
      return (await request<{ tools: readonly ListedTool[] }>('tools/list', {})).tools;
    },
    readResource: async (uri) => {
      await introduce();
      const { contents } = await request<{ contents: readonly { readonly text: string }[] }>(
        'resources/read',
        { uri },
      );
      return contents.map(({ text }) => text).join('');
    },
    stop: async () => {
      child.kill('SIGTERM');
      return await ended;
    },
  };
}

/** Hands each answer to who waits for it, and collects the rest of what the process says. */
async function watchEnd(
  child: ChildProcessWithoutNullStreams,
  waiting: ReadonlyMap<number, (message: Message) => void>,
  directory: string,
): Promise<Exit> {
  const strayLines: string[] = [];
  let stderr = '';
  child.stderr.setEncoding('utf8').on('data', (text: string) => {
    stderr += text;
  });
  // A process that has ended already cannot be written to, and `ended` tells of that.
  child.stdin.on('error', () => undefined);
  createInterface({ input: child.stdout }).on('line', (line) => {
    try {
      const message = JSON.parse(line) as Message;
      if (message.id !== undefined) waiting.get(message.id)?.(message);
    } catch {
      strayLines.push(line);
    }
  });
  const [code] = (await once(child, 'close')) as [number | null];
  rmSync(directory, { force: true, recursive: true });
  return { code, stderr, strayLines };
}

const HOSTS = {
  metadata: 'https://unstats.un.org/SDGMetadataAPI/api/Metadata/SDMXReport',
  sdmx: 'https://data.un.org/WS/rest',
} as const;

/** The upstream hosts on a port of this machine. */
export interface LocalHosts {
  close(): Promise<void>;
  /** The settings that send a server here. */
  readonly env: Readonly<Record<'SDG_METADATA_BASE_URL' | 'SDG_SDMX_BASE_URL', string>>;
}

/** Answers every request with what `fetch` of this process gives for the real URL, so install the fake sources first. */
export async function openLocalHosts(): Promise<LocalHosts> {
  const server = createServer(async (request, response) => {
    const [, host = '', path = ''] = /^\/(\w+)(\/.*)$/.exec(request.url ?? '') ?? [];
    const base = Object.hasOwn(HOSTS, host) ? HOSTS[host as keyof typeof HOSTS] : undefined;
    if (base === undefined) {
      response.writeHead(404).end();
      return;
    }
    const answer = await fetch(`${base}${path}`);
    response.writeHead(answer.status).end(await answer.text());
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    close: async () => {
      server.closeAllConnections();
      server.close();
      await once(server, 'close');
    },
    env: {
      SDG_METADATA_BASE_URL: `${origin}/metadata`,
      SDG_SDMX_BASE_URL: `${origin}/sdmx`,
    },
  };
}
