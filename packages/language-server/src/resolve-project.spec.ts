import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { projectPlaceOf } from './project-place.js';
import { readProjectSettings } from './project-settings.js';
import { resolveProject, type ProjectResult } from './resolve-project.js';

const META = '@meta { id: "t" syntax: "1.6.0" }\n';

describe('resolving a project', () => {
  let base: string;
  let root: string;

  beforeEach(() => {
    base = realpathSync.native(mkdtempSync(join(tmpdir(), 'prs-resolve-')));
    root = join(base, 'work');
    mkdirSync(root);
  });

  afterEach(() => {
    rmSync(base, { recursive: true, force: true });
  });

  function resolve(
    files: Record<string, string>,
    texts: Record<string, string> = {}
  ): Promise<ProjectResult> {
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, name)), { recursive: true });
      writeFileSync(join(root, name), text);
    }
    const open = Object.entries(texts).map(([name, text]) => [join(root, name), text] as const);
    const place = projectPlaceOf(join(root, 'main.prs'), [root])!;
    return resolveProject({ place, texts: new Map(open) }, readProjectSettings);
  }

  it('should read the files of all entries', async () => {
    const result = await resolve({
      'promptscript.yaml': 'builds: { a: { entry: main.prs }, b: { entry: other.prs } }',
      'main.prs': `${META}@use ./part\n`,
      'other.prs': META,
      'part.prs': META,
    });

    expect(result.errors).toEqual([]);
    expect(result.sources.toSorted()).toEqual(
      ['main.prs', 'other.prs', 'part.prs'].map((name) => join(root, name))
    );
    expect(result).toMatchObject({ unverified: [], isComplete: true });
  });

  it('should use the unsaved text, and say an error of two entries once', async () => {
    const result = await resolve(
      {
        'promptscript.yaml': 'builds: { a: { entry: main.prs }, b: { entry: other.prs } }',
        'main.prs': `${META}@use ./part\n`,
        'other.prs': `${META}@use ./part\n`,
        'part.prs': META,
      },
      { 'part.prs': `${META}\n@use ./missing\n` }
    );

    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]?.message).toContain('missing.prs');
  });

  it('should see a file which was added since the last call', async () => {
    const files = { 'promptscript.yaml': 'input: { entry: main.prs }', 'main.prs': '' };
    const main = { ...files, 'main.prs': `${META}@use ./part\n` };

    expect((await resolve(main)).errors).toHaveLength(1);
    expect((await resolve({ 'part.prs': META })).errors).toEqual([]);
  });

  it.skipIf(process.platform === 'win32')(
    'should not read an entry which leads out of the workspace',
    async () => {
      writeFileSync(join(base, 'other.prs'), `${META}@use ./missing\n`);
      symlinkSync(join(base, 'other.prs'), join(root, 'main.prs'));

      const result = await resolve({ 'promptscript.yaml': 'input: { entry: main.prs }' });

      expect(result).toMatchObject({ sources: [], errors: [] });
    }
  );
});
