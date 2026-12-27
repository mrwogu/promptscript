import { expect, it, vi } from 'vitest';
import type * as Manifest from '../utils/generated-manifest.js';
import type * as Lock from '../utils/manifest-lock.js';
import { compile, enterDirectory, read, useCompileHooks, write } from './skill-compile-harness.js';

const MANIFEST = '.promptscript-generated.json';

/** What other runs do while this one has read the manifest and not written it yet. */
const others = vi.hoisted((): (() => Promise<void>)[] => []);

vi.mock('../utils/generated-manifest.js', async (importOriginal) => {
  const actual = await importOriginal<typeof Manifest>();
  const buildGeneratedManifest: typeof actual.buildGeneratedManifest = async (...args) => {
    const files = await actual.buildGeneratedManifest(...args);
    await others.shift()?.();
    return files;
  };
  return { ...actual, buildGeneratedManifest };
});

// No run gets the lock, for example in a temporary folder which cannot be written
vi.mock('../utils/manifest-lock.js', (): Partial<typeof Lock> => ({
  withManifestLock: (_root, change) => change(),
}));

useCompileHooks();

async function addEntry(path: string): Promise<void> {
  const text = await read(MANIFEST).catch(() => '{"version":1,"files":{}}');
  const manifest = JSON.parse(text) as { version: 1; files: Record<string, unknown> };
  manifest.files[path] = { sha256: 'x', target: 'claude', project: 'b.yaml' };
  await write(MANIFEST, JSON.stringify(manifest));
}

const listed = async (): Promise<string[]> =>
  Object.keys((JSON.parse(await read(MANIFEST)) as { files: object }).files);

const source = (text: string): string =>
  `@meta { id: "t" syntax: "1.6.0" }\n@identity { """${text}""" }\n`;

async function createProject(): Promise<void> {
  await enterDirectory();
  await write(
    'promptscript.yaml',
    `id: t\nsyntax: '1.6.0'\ntargets:\n  - claude\nincludePromptScriptSkill: false\n`
  );
  await write('b.yaml', 'id: b\n');
  await write('.promptscript/project.prs', source('one'));
}

it('keeps the entries which other runs write without the lock', async () => {
  await createProject();
  others.push(
    () => addEntry('first.md'),
    () => addEntry('second.md')
  );
  expect(await compile()).toBeUndefined();
  expect(await listed()).toEqual(['CLAUDE.md', 'first.md', 'second.md']);

  await write('.promptscript/project.prs', source('two'));
  others.push(() => addEntry('third.md'));
  expect(await compile()).toBeUndefined();

  expect(await listed()).toEqual(['CLAUDE.md', 'first.md', 'second.md', 'third.md']);
  expect(await compile({ check: true })).toBeUndefined();
});
