import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { discoverSkillResources } from '../skills.js';

describe('the links of a skill folder', () => {
  let directory: string;

  const file = async (path: string): Promise<void> => {
    await mkdir(join(directory, path, '..'), { recursive: true });
    await writeFile(join(directory, path), path);
  };

  const found = async (): Promise<string[]> =>
    (await discoverSkillResources(directory)).map(({ relativePath }) => relativePath);

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'linked-skill-'));
  });

  afterEach(() => rm(directory, { recursive: true, force: true }));

  // Node 26 enters linked folders in a recursive readdir, older versions do not
  it('should give no files of a linked folder', async () => {
    await file('.git/config');
    await file('lib/a.md');
    await symlink('.git', join(directory, 'docs'), 'dir');
    await symlink('lib', join(directory, 'shared'), 'dir');
    await symlink('..', join(directory, 'lib/up'), 'dir');

    expect(await found()).toEqual([join('lib', 'a.md')]);
  });

  it('should give no linked file', async () => {
    await file('a.md');
    await symlink('a.md', join(directory, 'b.md'), 'file');

    expect(await found()).toEqual(['a.md']);
  });

  // The order decides which files are left out when a limit is reached
  it('should give the files of a folder before the ones below it, last folder first', async () => {
    for (const path of ['z.md', 'a/1.md', 'a/deep/2.md', 'b/3.md']) await file(path);

    expect(await found()).toEqual(['z.md', 'b/3.md', 'a/1.md', 'a/deep/2.md'].map((p) => join(p)));
  });
});
