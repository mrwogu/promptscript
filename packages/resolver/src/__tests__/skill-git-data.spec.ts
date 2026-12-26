import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { discoverSkillResources, resolveSkillReferences, resolveSkillScripts } from '../skills.js';

const FOLDERS = ['.git', '.GIT', '.promptscript-git', 'git~1'];

describe('the listed files of a skill and the folders of Git data', () => {
  let directory: string;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'skill-git-data-'));
  });

  afterEach(() => rm(directory, { recursive: true, force: true }));

  it.each(FOLDERS)('should give no reference and no script of %s', async (folder) => {
    await mkdir(join(directory, folder));
    await writeFile(join(directory, folder, 'config'), 'x');
    await symlink(folder, join(directory, 'docs'), 'dir');

    for (const path of [`${folder}/config`, 'docs/config']) {
      await expect(resolveSkillReferences([path], directory)).rejects.toThrow(
        `Reference path escapes skill directory: ${path}`
      );
      await expect(resolveSkillScripts([path], directory)).rejects.toThrow(
        `Script path escapes skill directory: ${path}`
      );
    }
  });

  // `vendor sync` keeps the Git data of a vendored repository under another name
  it.each(FOLDERS)('should give no resource of %s', async (folder) => {
    await mkdir(join(directory, folder));
    await writeFile(join(directory, folder, 'config'), 'x');
    await writeFile(join(directory, 'a.md'), 'a');

    const resources = await discoverSkillResources(directory);

    expect(resources.map(({ relativePath }) => relativePath)).toEqual(['a.md']);
  });

  it('should give the usual references and scripts', async () => {
    await mkdir(join(directory, '.github'));
    await writeFile(join(directory, '.github/a.md'), 'a');
    await writeFile(join(directory, '.gitignore'), 'b');

    const references = await resolveSkillReferences(['.github/a.md', '.gitignore'], directory);
    const scripts = await resolveSkillScripts(['.github/a.md'], directory);

    expect(references.map(({ content }) => content)).toEqual(['a', 'b']);
    expect(scripts.map(({ relativePath }) => relativePath)).toEqual(['scripts/a.md']);
  });
});
