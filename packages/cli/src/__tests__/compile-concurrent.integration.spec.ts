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
const otherRun = vi.hoisted(() => ({ isFirst: false }));

vi.mock('../utils/managed-output-cleanup.js', async (importOriginal) => {
  const actual = await importOriginal<typeof Cleanup>();
  const taken = (path: string): boolean => otherRun.isFirst && path.endsWith('references/r.md');
  return {
    ...actual,
    createHookOutputSafely: async (...args: Parameters<typeof actual.createHookOutputSafely>) => {
      const created = await actual.createHookOutputSafely(...args);
      return !taken(args[0]) && created;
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
  otherRun.isFirst = false;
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

const output = (): string => vi.mocked(console.log).mock.calls.flat().join('\n');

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
