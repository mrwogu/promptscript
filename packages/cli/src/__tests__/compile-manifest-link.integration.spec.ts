import { lstat, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { compile, enterDirectory, read, useCompileHooks, write } from './skill-compile-harness.js';

const MANIFEST = '.promptscript-generated.json';
const platform = process.platform;
const disk = vi.hoisted(() => ({ isRefused: false }));

// The first rename of the manifest is refused, and the manifest is a link after it
vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>();
  return {
    ...actual,
    renameSync: (from: string, to: string) => {
      if (!disk.isRefused || !to.endsWith(MANIFEST)) return actual.renameSync(from, to);
      disk.isRefused = false;
      actual.copyFileSync(to, resolve('elsewhere.json'));
      actual.unlinkSync(to);
      actual.symlinkSync(resolve('elsewhere.json'), to);
      Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
      throw Object.assign(new Error('EPERM: rename'), { code: 'EPERM' });
    },
  };
});

useCompileHooks();

afterEach(() => {
  Object.defineProperty(process, 'platform', { value: platform, configurable: true });
});

it('does not replace a manifest which became a link while the rename waited', async () => {
  await enterDirectory();
  await write(
    'promptscript.yaml',
    `id: t\nsyntax: '1.6.0'\ntargets:\n  - claude\nincludePromptScriptSkill: false\n` +
      `output:\n  manifest: true\n`
  );
  await write('.promptscript/project.prs', `@meta { id: "t" syntax: "1.6.0" }\n`);
  expect(await compile()).toBeUndefined();
  const before = await read(MANIFEST);
  await write(
    '.promptscript/project.prs',
    `@meta { id: "t" syntax: "1.6.0" }\n@identity { """Tester.""" }\n`
  );
  disk.isRefused = true;

  expect(await compile()).toBeUndefined();

  expect(disk.isRefused).toBe(false);
  expect((await lstat(MANIFEST)).isSymbolicLink()).toBe(true);
  expect(await readFile('elsewhere.json', 'utf-8')).toBe(before);
  expect(vi.mocked(console.log).mock.calls.flat().join('\n')).toContain('it is a symbolic link');
});
