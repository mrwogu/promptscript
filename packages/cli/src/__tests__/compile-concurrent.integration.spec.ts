import { createHash } from 'node:crypto';
import { chmod, readFile, rename, stat, symlink, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { expect, it, vi } from 'vitest';
import type * as Cleanup from '../utils/managed-output-cleanup.js';
import {
  compile,
  enterDirectory,
  read,
  skillFile,
  useCompileHooks,
  write,
} from './skill-compile-harness.js';

const MANIFEST = '.promptscript-generated.json';
const RESOURCE = '.claude/skills/alpha/references/r.md';

/** While set, another run writes the resource just before this run can. */
const otherRun = vi.hoisted(() => ({
  isFirst: false,
  file: 'references/r.md',
  stamp: '',
  linksFolder: false,
}));

vi.mock('../utils/managed-output-cleanup.js', async (importOriginal) => {
  const actual = await importOriginal<typeof Cleanup>();
  // The paths have backslashes on Windows
  const taken = (path: string): boolean =>
    otherRun.isFirst && path.replaceAll('\\', '/').endsWith(otherRun.file);
  // The other run can put a different timestamp in the marker
  const restamp = async (path: string): Promise<void> => {
    if (!otherRun.stamp) return;
    const text = await readFile(path, 'utf8');
    await writeFile(path, text.replace(/\d{4}-\d{2}-\d{2}T[\d:.]+Z/, otherRun.stamp));
  };
  // The folder of the file can become a link while the run is busy
  const linkFolder = async (path: string): Promise<void> => {
    if (!otherRun.linksFolder) return;
    const folder = dirname(path);
    await rename(folder, resolve('moved'));
    await symlink(resolve('moved'), folder, 'junction');
  };
  return {
    ...actual,
    createHookOutputSafely: async (...args: Parameters<typeof actual.createHookOutputSafely>) => {
      const created = await actual.createHookOutputSafely(...args);
      if (!taken(args[0])) return created;
      await restamp(args[0]);
      await linkFolder(args[0]);
      return false;
    },
    rewriteHookOutputIfUnchanged: async (
      ...args: Parameters<typeof actual.rewriteHookOutputIfUnchanged>
    ) => {
      const rewritten = await actual.rewriteHookOutputIfUnchanged(...args);
      return !taken(args[0]) && rewritten;
    },
  };
});

useCompileHooks();

async function createProject(): Promise<void> {
  Object.assign(otherRun, {
    isFirst: false,
    file: 'references/r.md',
    stamp: '',
    linksFolder: false,
  });
  await enterDirectory();
  await write(
    'promptscript.yaml',
    `id: t\nsyntax: '1.6.0'\ntargets:\n  - claude\nincludePromptScriptSkill: false\n` +
      `output:\n  manifest: true\n`
  );
  await write('.promptscript/project.prs', `@meta { id: "t" syntax: "1.6.0" }\n`);
  await write('.promptscript/skills/alpha/SKILL.md', skillFile('First.'));
  await write('.promptscript/skills/alpha/references/r.md', 'one\n');
}

const listed = async (): Promise<string[]> =>
  Object.keys((JSON.parse(await read(MANIFEST)) as { files: object }).files);

const output = (): string =>
  vi.mocked(console.log).mock.calls.flat().join('\n').replaceAll('\\', '/');

it('lists a skill resource which another run created first', async () => {
  await createProject();
  otherRun.isFirst = true;

  expect(await compile()).toBeUndefined();

  expect(await listed()).toContain(RESOURCE);
  expect(output()).toMatch(/○ .*references\/r\.md/);
});

it('lists a skill resource which another run rewrote first', async () => {
  await createProject();
  expect(await compile()).toBeUndefined();
  await write('.promptscript/skills/alpha/references/r.md', 'two\n');
  // The entry of the resource is gone, as when this run is the first to list it
  const manifest = JSON.parse(await read(MANIFEST)) as { files: Record<string, unknown> };
  delete manifest.files[RESOURCE];
  await write(MANIFEST, JSON.stringify(manifest));
  vi.mocked(console.log).mockClear();
  otherRun.isFirst = true;

  // Without the entry, only --force rewrites the resource
  expect(await compile({ force: true })).toBeUndefined();

  expect(await read(RESOURCE)).toContain('two');
  expect(await listed()).toContain(RESOURCE);
  expect(output()).toMatch(/○ .*references\/r\.md/);
});

it('records the hash of the file which another run left on disk', async () => {
  await createProject();
  Object.assign(otherRun, {
    isFirst: true,
    file: 'CLAUDE.md',
    stamp: '2000-01-01T00:00:00.000Z',
  });

  expect(await compile()).toBeUndefined();

  const found = await read('CLAUDE.md');
  expect(found).toContain(otherRun.stamp);
  const { files } = JSON.parse(await read(MANIFEST)) as {
    files: Record<string, { sha256: string }>;
  };
  expect(files['CLAUDE.md']?.sha256).toBe(createHash('sha256').update(found).digest('hex'));
});

it('does not accept a file behind a folder which became a link', async () => {
  await createProject();
  Object.assign(otherRun, { isFirst: true, linksFolder: true });

  expect(await compile()).toBe(1);

  expect(await listed()).not.toContain(RESOURCE);
});

// Windows has no executable bit
it.skipIf(process.platform === 'win32')(
  'does not list a script of which another run only changed the mode',
  async () => {
    const script = '.claude/skills/alpha/scripts/run.sh';
    await createProject();
    await write(
      '.promptscript/skills/alpha/SKILL.md',
      '---\nname: alpha\ndescription: Alpha skill\nscripts:\n  - scripts/run.sh\n---\n\nFirst.\n'
    );
    await write('.promptscript/skills/alpha/scripts/run.sh', '#!/bin/sh\n');
    await chmod('.promptscript/skills/alpha/scripts/run.sh', 0o755);
    expect(await compile()).toBeUndefined();
    const manifest = JSON.parse(await read(MANIFEST)) as { files: Record<string, unknown> };
    expect(manifest.files[script]).toBeDefined();
    delete manifest.files[script];
    await write(MANIFEST, JSON.stringify(manifest));
    await chmod(script, 0o644);
    Object.assign(otherRun, { isFirst: true, file: 'scripts/run.sh' });
    vi.mocked(console.log).mockClear();

    expect(await compile()).toBeUndefined();

    expect((await stat(script)).mode & 0o111).not.toBe(0);
    expect(output()).toMatch(/○ .*scripts\/run\.sh/);

    expect(await listed()).not.toContain(script);
  }
);
