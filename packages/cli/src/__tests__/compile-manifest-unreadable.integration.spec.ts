import { readdir } from 'node:fs/promises';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type * as Promises from 'node:fs/promises';
import { compile, enterDirectory, read, useCompileHooks, write } from './skill-compile-harness.js';

const MANIFEST = '.promptscript-generated.json';
const OTHER_RUN = JSON.stringify({
  version: 1,
  files: { 'other.md': { sha256: 'x', target: 'claude', project: 'b.yaml' } },
});
const platform = process.platform;

const disk = vi.hoisted(() => ({
  /** What another run writes when the first rename of the manifest is refused */
  otherRun: undefined as string | undefined,
  /** How many of the next reads of the manifest fail, for each way to read it */
  failingSync: 0,
  failingAsync: 0,
  /** Counts down, the read which gets to 0 fails */
  untilFailure: Infinity,
}));

const refused = (): Error => Object.assign(new Error('EACCES: open'), { code: 'EACCES' });

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>();
  return {
    ...actual,
    renameSync: (from: string, to: string) => {
      if (disk.otherRun === undefined || !to.endsWith(MANIFEST)) {
        return actual.renameSync(from, to);
      }
      actual.writeFileSync(to, disk.otherRun);
      disk.otherRun = undefined;
      Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
      throw Object.assign(new Error('EPERM: rename'), { code: 'EPERM' });
    },
    readFileSync: (...args: Parameters<typeof actual.readFileSync>) => {
      const isBlocked = disk.otherRun === undefined && String(args[0]).endsWith(MANIFEST);
      if (isBlocked && disk.failingSync > 0) {
        disk.failingSync -= 1;
        throw refused();
      }
      return actual.readFileSync(...args);
    },
  };
});

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof Promises>();
  return {
    ...actual,
    readFile: async (...args: Parameters<typeof actual.readFile>) => {
      if (disk.otherRun !== undefined || !String(args[0]).endsWith(MANIFEST)) {
        return actual.readFile(...args);
      }
      disk.untilFailure -= 1;
      if (disk.untilFailure === 0) throw refused();
      if (disk.failingAsync > 0) {
        disk.failingAsync -= 1;
        throw refused();
      }
      return actual.readFile(...args);
    },
  };
});

useCompileHooks();

beforeEach(async () => {
  await enterDirectory();
  await write(
    'promptscript.yaml',
    `id: t\nsyntax: '1.6.0'\ntargets:\n  - claude\nincludePromptScriptSkill: false\n` +
      `output:\n  manifest: true\n`
  );
  await write('b.yaml', 'id: b\n');
  await write('.promptscript/project.prs', `@meta { id: "t" syntax: "1.6.0" }\n`);
});

afterEach(() => {
  Object.defineProperty(process, 'platform', { value: platform, configurable: true });
  Object.assign(disk, {
    otherRun: undefined,
    failingSync: 0,
    failingAsync: 0,
    untilFailure: Infinity,
  });
});

const listed = async (): Promise<string[]> =>
  Object.keys((JSON.parse(await read(MANIFEST)) as { files: object }).files);

it('keeps the entries of a run which created the manifest during a pause', async () => {
  Object.assign(disk, { otherRun: OTHER_RUN, failingSync: 1, failingAsync: 1 });

  expect(await compile()).toBeUndefined();

  expect(await listed()).toEqual(['CLAUDE.md', 'other.md']);
});

it('ends with an error when that manifest stays unreadable', async () => {
  Object.assign(disk, { otherRun: OTHER_RUN, failingSync: Infinity, failingAsync: Infinity });

  expect(await compile()).toBe(1);

  Object.assign(disk, { failingSync: 0, failingAsync: 0 });
  expect(vi.mocked(console.error).mock.calls.flat().join('\n')).toContain(
    `${MANIFEST} cannot be read`
  );
  expect(await read(MANIFEST)).toBe(OTHER_RUN);
  expect((await readdir('.')).filter((name) => name.endsWith('.tmp'))).toEqual([]);
});

it('keeps the entries of other runs whichever read of the manifest fails', async () => {
  let failed = 0;
  for (let hasFailed = true; hasFailed;) {
    await write(MANIFEST, OTHER_RUN);
    disk.untilFailure = failed + 1;

    await compile({ force: true });

    hasFailed = disk.untilFailure <= 0;
    if (hasFailed) failed += 1;
    disk.untilFailure = Infinity;
    expect(await listed()).toContain('other.md');
  }

  expect(failed).toBeGreaterThan(2);
});
