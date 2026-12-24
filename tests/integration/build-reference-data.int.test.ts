/**
 * @fileoverview Runs of the reference-data script itself, in a copy of the repository and without a
 * network, to see what it writes and when it writes nothing.
 * @module tests/integration/build-reference-data.int.test
 */

import { execFile } from 'node:child_process';
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Sources } from '../../scripts/build-reference-data.js';
import { readFixture } from '../helpers/fixtures.js';
import type { OfflineReplies } from '../helpers/offline-fetch.preload.js';
import { replaceOnce, writeSources } from '../helpers/reference-sources.js';

const COMPLETE = writeSources();

describe('the script', () => {
  const ROOT = resolve(import.meta.dirname, '../..');
  const FRAMEWORK_FILE = 'src/data/framework.generated.ts';
  const M49_FILE = 'src/data/m49.generated.ts';

  let copy: string;

  beforeEach(() => {
    copy = realpathSync(mkdtempSync(join(tmpdir(), 'reference-data-')));
    for (const path of [
      '.gitignore', // The formatter reads it.
      'biome.json',
      'package.json',
      'scripts/build-reference-data.ts',
      'src/config',
      'src/data',
      'src/services',
      'tsconfig.json',
    ]) {
      cpSync(join(ROOT, path), join(copy, path), { recursive: true });
    }
    symlinkSync(join(ROOT, 'node_modules'), join(copy, 'node_modules'));
  });

  afterEach(() => {
    rmSync(copy, { force: true, recursive: true });
  });

  const readFiles = () => ({
    framework: readFileSync(join(copy, FRAMEWORK_FILE), 'utf8'),
    m49: readFileSync(join(copy, M49_FILE), 'utf8'),
  });

  const repliesOf = ({ coverage, framework, m49, structure }: Sources): OfflineReplies => ({
    'https://unstats.un.org/sdgs/metadata/': { body: framework, status: 200 },
    'https://unstats.un.org/unsd/methodology/m49/overview/': { body: m49, status: 200 },
    'https://data.un.org/WS/rest/dataflow/all/all/latest': {
      body: readFixture('dataflow.xml'),
      status: 200,
    },
    'https://data.un.org/WS/rest/datastructure/IAEG-SDGs/SDG/1.26?references=children': {
      body: structure,
      status: 200,
    },
    'https://data.un.org/WS/rest/availableconstraint/DF_SDG_GLH/..............': {
      body: coverage,
      status: 200,
    },
  });

  /** One run in the copy, against prepared replies only. */
  function run(
    replies: OfflineReplies,
    ...options: string[]
  ): Promise<{ readonly code: number; readonly stderr: string; readonly stdout: string }> {
    const file = join(copy, 'replies.json');
    writeFileSync(file, JSON.stringify(replies));
    const preload = join(ROOT, 'tests/helpers/offline-fetch.preload.ts');
    const args = ['--preload', preload, 'scripts/build-reference-data.ts', ...options];
    const env = { ...process.env, OFFLINE_REPLIES: file, SDG_SDMX_BASE_URL: '' };
    return new Promise((done) => {
      execFile('bun', args, { cwd: copy, env }, (error, stdout, stderr) => {
        done({ code: error ? Number(error.code) : 0, stderr, stdout });
      });
    });
  }

  const RENAMED: Sources = {
    ...COMPLETE,
    structure: replaceOnce(COMPLETE.structure, '>Kenya<', '>Republic of Kenya<'),
  };

  const LONG_AGO = '2020-01-01';

  /** Dates both files of the copy, so that a run on any day has another date to write. Each has one date. */
  function backdate(): void {
    for (const path of [FRAMEWORK_FILE, M49_FILE]) {
      const file = join(copy, path);
      const text = readFileSync(file, 'utf8');
      writeFileSync(file, replaceOnce(text, /\d{4}-\d{2}-\d{2}/, LONG_AGO));
    }
  }

  it('writes nothing when nothing changed, not even the date', async () => {
    backdate();
    const before = readFiles();
    for (const options of [[], ['--check']]) {
      const { code, stdout } = await run(repliesOf(COMPLETE), ...options);
      expect(stdout.trim()).toBe('Up to date.');
      expect(code).toBe(0);
      expect(readFiles()).toStrictEqual(before);
    }
  });

  it('writes the file that changed, says what did, and is then up to date', async () => {
    backdate();
    const before = readFiles();
    const { code, stdout } = await run(repliesOf(RENAMED));
    expect(code).toBe(0);
    expect(stdout).toMatch(/area 404\n.*"Kenya".*\n.*"Republic of Kenya"/);
    expect(stdout).toContain(M49_FILE);
    expect(stdout).not.toContain(FRAMEWORK_FILE);

    const after = readFiles();
    expect(after.framework).toBe(before.framework);
    expect(after.m49).toContain("{ m49: '404', name: 'Republic of Kenya' }");
    expect(after.m49).toMatch(/^export const M49_RETRIEVED = '\d{4}-\d{2}-\d{2}';$/m);
    expect(after.m49).not.toContain(LONG_AGO);
    expect(after.m49).toContain('https://unstats.un.org/unsd/methodology/m49/overview/');

    expect((await run(repliesOf(RENAMED))).stdout.trim()).toBe('Up to date.');
    expect(readFiles()).toStrictEqual(after);
  });

  it('with --check says what changed, writes nothing and fails', async () => {
    const before = readFiles();
    const { code, stdout } = await run(repliesOf(RENAMED), '--check');
    expect(code).toBe(1);
    expect(stdout).toContain('Republic of Kenya');
    expect(stdout).toContain(M49_FILE);
    expect(readFiles()).toStrictEqual(before);
  });

  it('writes nothing when a check fails, not even the file that is sound', async () => {
    const before = readFiles();
    const damaged = {
      ...RENAMED,
      framework: replaceOnce(COMPLETE.framework, /<h4>Goal 17\.[^<]*<\/h4>/, ''),
    };
    const { code, stderr } = await run(repliesOf(damaged));
    expect(code).toBe(1);
    expect(stderr).toContain('16 goals, not 17');
    expect(readFiles()).toStrictEqual(before);
  });

  it('writes nothing when a source does not answer', async () => {
    const before = readFiles();
    const url = 'https://unstats.un.org/unsd/methodology/m49/overview/';
    const { code, stderr } = await run({
      ...repliesOf(RENAMED),
      [url]: { body: 'Service Unavailable', status: 503 },
    });
    expect(code).toBe(1);
    expect(stderr).toContain(`${url} answered 503`);
    expect(readFiles()).toStrictEqual(before);
  });
});
