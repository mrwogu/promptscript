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
  /** How many renames of the manifest are refused after that, each with one failed read */
  refusals: 0,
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
      if (!to.endsWith(MANIFEST) || (disk.otherRun === undefined && disk.refusals === 0)) {
        return actual.renameSync(from, to);
      }
      if (disk.otherRun === undefined) {
        disk.refusals -= 1;
        disk.failingSync = 1;
      } else {
        actual.writeFileSync(to, disk.otherRun);
        disk.otherRun = undefined;
      }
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
    refusals: 0,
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

it('keeps a new entry of the same config and target which came during a pause', async () => {
  expect(await compile()).toBeUndefined();
  const manifest = JSON.parse(await read(MANIFEST)) as { files: Record<string, object> };
  const own = manifest.files['CLAUDE.md'];
  await write(
    '.promptscript/project.prs',
    `@meta { id: "t" syntax: "1.6.0" }\n@identity { """Tester.""" }\n`
  );
  await write('OTHER.md', 'other');
  disk.otherRun = JSON.stringify({ ...manifest, files: { ...manifest.files, 'OTHER.md': own } });

  expect(await compile()).toBeUndefined();

  expect(await listed()).toEqual(['CLAUDE.md', 'OTHER.md']);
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

it.each([
  ['of a newer release', '{"version":2,"files":{"other.md":{}}}', 'newer version', true],
  ['with a merge conflict', '<<<<<<< ours\n{}\n', 'merge conflict', false],
])(
  'does not replace a manifest %s which came during a pause',
  async (_name, text, error, force) => {
    disk.otherRun = text;

    expect(await compile({ force })).toBe(1);

    expect(vi.mocked(console.error).mock.calls.flat().join('\n')).toContain(error);
    expect(await read(MANIFEST)).toBe(text);
  }
);

it('replaces a corrupt manifest which came during a pause with --force', async () => {
  disk.otherRun = '<<<<<<< ours\n{}\n';

  expect(await compile({ force: true })).toBeUndefined();

  expect(await listed()).toEqual(['CLAUDE.md']);
});

/** Each look at the clock is this much later, so no spec waits for real. */
function speedUpClock(milliseconds: number): void {
  let now = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => (now += milliseconds));
  vi.spyOn(Atomics, 'wait').mockReturnValue('timed-out');
}

it('ends with an error when the manifest stays in use', async () => {
  Object.assign(disk, { otherRun: OTHER_RUN, refusals: 200 });
  speedUpClock(100);

  expect(await compile()).toBe(1);

  expect(vi.mocked(console.error).mock.calls.flat().join('\n')).toContain(
    `${MANIFEST} was changed or in use all the time`
  );
  expect(await read(MANIFEST)).toBe(OTHER_RUN);
  expect((await readdir('.')).filter((name) => name.endsWith('.tmp'))).toEqual([]);
});

it('starts again a few times also when the time is over', async () => {
  Object.assign(disk, { otherRun: OTHER_RUN, refusals: 4 });
  speedUpClock(6000);

  expect(await compile()).toBeUndefined();

  expect(await listed()).toEqual(['CLAUDE.md', 'other.md']);
});

it('keeps the entries of other runs whichever read of the manifest fails', async () => {
  let failed = 0;
  let stopped = 0;
  for (let hasFailed = true; hasFailed;) {
    await write(MANIFEST, OTHER_RUN);
    disk.untilFailure = failed + 1;

    const code = await compile({ force: true });

    hasFailed = disk.untilFailure <= 0;
    if (hasFailed) failed += 1;
    disk.untilFailure = Infinity;
    if (code === 1) stopped += 1;
    else expect(code).toBeUndefined();
    expect(await listed()).toEqual(code === 1 ? ['other.md'] : ['CLAUDE.md', 'other.md']);
  }

  // Only the check at the start stops the run, each other read is tried again or not needed
  expect(stopped).toBe(1);
  expect(failed).toBeGreaterThan(2);
});
