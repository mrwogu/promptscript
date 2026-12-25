import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { discoverNativeContent } from '../auto-discovery.js';
import { isGitFolder, isInGitFolder } from '../git-folders.js';
import { Resolver } from '../resolver.js';
import { discoverSkillResources } from '../skills.js';

const FOLDERS = ['.git', '.GIT', '.promptscript-git', '.PromptScript-Git', 'git~1'];
const SKILL = '---\nname: x\ndescription: d\n---\n\ntext\n';

describe('the folders of Git data', () => {
  let directory: string;

  beforeEach(async () => {
    directory = await realpath(await mkdtemp(join(tmpdir(), 'git-folders-')));
  });

  afterEach(() => rm(directory, { recursive: true, force: true }));

  it.each([...FOLDERS, '.git.', '.git ', '.git::$DATA'])('should have the name %s', (name) => {
    expect(isGitFolder(name)).toBe(true);
    expect(isInGitFolder(`a/${name}/config`)).toBe(true);
    expect(isInGitFolder(`a\\${name}\\config`)).toBe(true);
  });

  it.each(['git', '.github', '.gitignore', 'git~', 'my.git', ''])(
    'should not have the name %j',
    (name) => {
      expect(isGitFolder(name)).toBe(false);
    }
  );

  it.each(FOLDERS)('should give no files to a skill: %s', async (folder) => {
    await mkdir(join(directory, 'sub', folder, 'deep'), { recursive: true });
    await writeFile(join(directory, 'sub', folder, 'config'), 'x');
    await writeFile(join(directory, 'sub', folder, 'deep/x.md'), 'x');
    await writeFile(join(directory, 'sub/a.md'), 'a');
    await symlink(join(directory, 'sub', folder), join(directory, 'docs'));
    await symlink(join(directory, 'sub', folder, 'config'), join(directory, 'b.md'));

    const found = await discoverSkillResources(directory);

    expect(found.map(({ relativePath }) => relativePath)).toEqual([join('sub', 'a.md')]);
  });

  it.each(FOLDERS)('should give no skills to a folder import: %s', async (folder) => {
    for (const path of [folder, 'good']) {
      await mkdir(join(directory, 'lib', path), { recursive: true });
      await writeFile(join(directory, 'lib', path, 'SKILL.md'), SKILL.replace('x', path));
    }
    const entry = join(directory, 'project.prs');
    await writeFile(entry, '@meta { id: "p" syntax: "1.2.0" }\n@use ./lib\n');

    const { ast, errors } = await new Resolver({
      registryPath: directory,
      localPath: directory,
    }).resolve(entry);
    const discovered = await discoverNativeContent(join(directory, 'lib'));

    expect(errors).toEqual([]);
    for (const program of [ast, discovered]) {
      const content = program?.blocks.find(({ name }) => name === 'skills')?.content;
      expect(Object.keys((content as { properties?: object })?.properties ?? {})).toEqual(['good']);
    }
  });

  describe('the files which a cache writes', () => {
    const names = ['.prs-cache-meta.json', '.prs-registry-meta.json'];
    const found = async (): Promise<string[]> =>
      (await discoverSkillResources(directory)).map(({ relativePath }) => relativePath).sort();

    beforeEach(async () => {
      await mkdir(join(directory, 'docs'));
      for (const name of names) {
        await writeFile(join(directory, name), '{}');
        await writeFile(join(directory, 'docs', name), '{}');
      }
    });

    it('should not belong to a skill at the root of a checkout', async () => {
      await mkdir(join(directory, '.git'));

      expect(await found()).toEqual(names.map((name) => join('docs', name)));
    });

    it('should belong to it in a vendored copy, which has only committed files', async () => {
      await mkdir(join(directory, '.promptscript-git'));

      expect(await found()).toEqual([...names, ...names.map((name) => join('docs', name))]);
    });
  });
});
