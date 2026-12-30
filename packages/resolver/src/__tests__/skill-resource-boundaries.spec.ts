import { chmod, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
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
        'path escapes skill directory: docs/deep/x.md'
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

  describe('the files beside a SKILL.md which are over a limit', () => {
    const megabyte = 1_048_576;

    const discover = async (files: Record<string, string>, listed: readonly string[] = []) => {
      const directory = await mkdtemp(join(tmpdir(), 'skill-limits-'));
      temporaryDirectories.push(directory);
      for (const [name, content] of Object.entries(files)) {
        await writeFile(join(directory, name), content);
      }
      const warn = vi.fn<(message: string) => void>();
      const found = await discoverSkillResources(
        directory,
        { verbose: () => {}, debug: () => {}, warn },
        [],
        listed.map((name) => join(directory, name))
      );
      const kept = new Set(found.map(({ relativePath }) => relativePath));
      return {
        directory,
        warnings: warn.mock.calls.map(([message]) => message),
        kept,
        leftOut: Object.keys(files).filter((name) => !kept.has(name)),
      };
    };

    it('warns about each file which is too large', async () => {
      const { directory, warnings, kept } = await discover({
        'a.md': 'a',
        'big.csv': 'x'.repeat(megabyte + 1),
      });

      expect([...kept]).toEqual(['a.md']);
      expect(warnings).toEqual([
        `Skill folder ${directory}: left out 1 file, because a file can have at most 1 MB: big.csv`,
      ]);
    });

    it('warns about the files after the first 100, and names five of them', async () => {
      const { directory, warnings, kept, leftOut } = await discover(
        Object.fromEntries(Array.from({ length: 107 }, (_, index) => [`${index}.md`, 'x']))
      );

      expect(kept.size).toBe(100);
      expect(warnings).toHaveLength(1);
      const [start, names] = warnings[0]!.split(' files: ');
      expect(start).toBe(
        `Skill folder ${directory}: left out 7 files, because a skill can have at most 100`
      );
      expect(names).toMatch(/ and 2 more$/);
      const named = names!.replace(' and 2 more', '').split(', ');
      expect(named).toHaveLength(5);
      expect(leftOut).toEqual(expect.arrayContaining(named));
    });

    it('warns about the files after the first 10 MB', async () => {
      const { directory, warnings, leftOut } = await discover(
        Object.fromEntries(
          Array.from({ length: 11 }, (_, index) => [`${index}.csv`, 'x'.repeat(megabyte)])
        )
      );

      expect(leftOut).toHaveLength(1);
      expect(warnings).toEqual([
        `Skill folder ${directory}: left out 1 file, because the files of a skill can have at most 10 MB together: ${leftOut[0]}`,
      ]);
    });

    it('closes the list at a binary file over 10 MB, and names only the files after it', async () => {
      // One folder in another fixes the order: the files of a folder come before the ones below it
      const directory = await mkdtemp(join(tmpdir(), 'skill-limits-'));
      temporaryDirectories.push(directory);
      const below = join(directory, 'one', 'two');
      await mkdir(below, { recursive: true });
      for (let index = 0; index < 10; index++) {
        await writeFile(join(directory, `${index}.csv`), 'x'.repeat(megabyte * 0.95));
      }
      await writeFile(join(directory, 'one', 'image.png'), '\0'.repeat(megabyte));
      await writeFile(join(below, 'small.md'), 'x');
      const warn = vi.fn<(message: string) => void>();

      const found = await discoverSkillResources(directory, {
        verbose: () => {},
        debug: () => {},
        warn,
      });

      expect(found).toHaveLength(10);
      expect(warn.mock.calls).toEqual([
        [
          `Skill folder ${directory}: left out 1 file, because the files of a skill can have at most 10 MB together: one/two/small.md`,
        ],
      ]);
    });

    it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
      'counts an unreadable file toward the 10 MB',
      async () => {
        const directory = await mkdtemp(join(tmpdir(), 'skill-limits-'));
        temporaryDirectories.push(directory);
        await mkdir(join(directory, 'below'));
        for (let index = 0; index < 10; index++) {
          await writeFile(join(directory, `${index}.csv`), 'x'.repeat(megabyte));
        }
        await chmod(join(directory, '0.csv'), 0o000);
        await writeFile(join(directory, 'below', 'after.md'), 'x');
        const warn = vi.fn<(message: string) => void>();

        const found = await discoverSkillResources(directory, {
          verbose: () => {},
          debug: () => {},
          warn,
        });

        expect(found).toHaveLength(9);
        expect(warn.mock.calls).toEqual([
          [expect.stringMatching(/left out 1 file, .*: below\/after\.md$/)],
        ]);
      }
    );

    it('does not name a file which the skill lists', async () => {
      const names = Array.from({ length: 101 }, (_, index) => `${index}.md`);
      const { warnings, kept } = await discover(
        {
          ...Object.fromEntries(names.map((name) => [name, 'x'])),
          'big.csv': 'x'.repeat(megabyte + 1),
        },
        [...names, 'big.csv']
      );

      expect(kept.size).toBe(100);
      expect(warnings).toEqual([]);
    });

    it.skipIf(process.platform === 'win32')(
      'keeps the warning on one line when a file name has a line break',
      async () => {
        const { directory, warnings } = await discover({
          'big\n✓ Compilation successful.md': 'x'.repeat(megabyte + 1),
        });

        expect(warnings).toEqual([
          `Skill folder ${directory}: left out 1 file, because a file can have at most 1 MB: big?✓ Compilation successful.md`,
        ]);
      }
    );

    it('does not warn when a skill has exactly 100 files beside an ignored and a binary one', async () => {
      const { warnings, kept } = await discover({
        ...Object.fromEntries(Array.from({ length: 100 }, (_, index) => [`${index}.md`, 'x'])),
        'skipped.md': 'x',
        'image.png': '\0',
        '.skillignore': 'skipped.md',
      });

      expect(kept.size).toBe(100);
      expect(warnings).toEqual([]);
    });
  });
});
