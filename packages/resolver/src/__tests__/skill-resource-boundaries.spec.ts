import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const fsMocks = vi.hoisted(() => ({
  realpath: vi.fn(),
}));

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('fs/promises')>();
  fsMocks.realpath.mockImplementation(actual.realpath);
  return {
    ...actual,
    realpath: fsMocks.realpath,
  };
});

import { discoverSkillResources, resolveSkillReferences, resolveSkillScripts } from '../skills.js';

describe('skill resource filesystem boundaries', () => {
  const temporaryDirectories: string[] = [];

  afterEach(async () => {
    fsMocks.realpath.mockClear();
    await Promise.all(
      temporaryDirectories
        .splice(0)
        .map((directory) => rm(directory, { recursive: true, force: true }))
    );
  });

  it('translates reference realpath failures into not found errors', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'skill-reference-realpath-'));
    temporaryDirectories.push(directory);
    await writeFile(join(directory, 'guide.md'), 'Guide');
    fsMocks.realpath.mockImplementationOnce(async () => {
      throw new Error('filesystem race');
    });

    await expect(resolveSkillReferences(['guide.md'], directory)).rejects.toThrow(
      'Reference file not found: guide.md'
    );
  });

  it('translates script realpath failures into not found errors', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'skill-script-realpath-'));
    temporaryDirectories.push(directory);
    await writeFile(join(directory, 'run.sh'), 'echo run');
    fsMocks.realpath.mockImplementationOnce(async () => {
      throw new Error('filesystem race');
    });

    await expect(resolveSkillScripts(['run.sh'], directory)).rejects.toThrow(
      'Script file not found: run.sh'
    );
  });

  describe.each([
    ['references', resolveSkillReferences],
    ['scripts', resolveSkillScripts],
  ])('the Git folders in %s', (kind, load) => {
    it.each(['.git', '.promptscript-git', '.PromptScript-Git. ', 'GIT~1', '.git::$DATA'])(
      'refuses the folder %s',
      async (folder) => {
        const directory = await mkdtemp(join(tmpdir(), 'skill-git-'));
        temporaryDirectories.push(directory);

        await expect(load([`${folder}/x.md`], directory)).rejects.toThrow(
          `Unsafe path in ${kind}: ${folder}/x.md - the .git folder is not allowed`
        );
      }
    );

    it.each(['.git', '.promptscript-git'])('refuses a linked folder of %s', async (folder) => {
      const directory = await mkdtemp(join(tmpdir(), 'skill-git-'));
      temporaryDirectories.push(directory);
      await mkdir(join(directory, folder, 'deep'), { recursive: true });
      await writeFile(join(directory, folder, 'deep/x.md'), 'x');
      await symlink(join(directory, folder), join(directory, 'docs'));

      await expect(load(['docs/deep/x.md'], directory)).rejects.toThrow(
        `Unsafe path in ${kind}: docs/deep/x.md - the .git folder is not allowed`
      );
    });

    it('takes names which only look alike, and other linked folders', async () => {
      const directory = await mkdtemp(join(tmpdir(), 'skill-git-'));
      temporaryDirectories.push(directory);
      await mkdir(join(directory, '.github/git'), { recursive: true });
      await writeFile(join(directory, '.github/git/x.md'), 'x');
      await writeFile(join(directory, '.gitignore'), 'y');
      await symlink(join(directory, '.github'), join(directory, 'docs'));

      const loaded = await load(['docs/git/x.md', '.gitignore'], directory);

      expect(loaded.map(({ content }) => content)).toEqual(['x', 'y']);
    });
  });

  describe('the Git folders beside a SKILL.md', () => {
    const names = async (directory: string): Promise<string[]> =>
      (await discoverSkillResources(directory)).map(({ relativePath }) => relativePath);

    it.each(['.git', '.GIT', '.promptscript-git', '.PromptScript-Git', 'GIT~1'])(
      'leaves out the folder %s',
      async (folder) => {
        const directory = await mkdtemp(join(tmpdir(), 'skill-git-'));
        temporaryDirectories.push(directory);
        await mkdir(join(directory, 'sub', folder, 'deep'), { recursive: true });
        await writeFile(join(directory, 'sub', folder, 'config'), 'x');
        await writeFile(join(directory, 'sub', folder, 'deep/x.md'), 'x');
        await writeFile(join(directory, 'sub/a.md'), 'a');
        await symlink(join(directory, 'sub', folder), join(directory, 'docs'));
        await symlink(join(directory, 'sub', folder, 'config'), join(directory, 'b.md'));

        expect(await names(directory)).toEqual([join('sub', 'a.md')]);
      }
    );

    it('leaves out the file of a linked worktree', async () => {
      const directory = await mkdtemp(join(tmpdir(), 'skill-git-'));
      temporaryDirectories.push(directory);
      await writeFile(join(directory, '.git'), 'gitdir: x');
      await writeFile(join(directory, 'a.md'), 'a');

      expect(await names(directory)).toEqual(['a.md']);
    });
  });
});
