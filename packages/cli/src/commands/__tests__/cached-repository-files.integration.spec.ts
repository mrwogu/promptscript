import { existsSync } from 'node:fs';
import { readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { type Server } from 'node:http';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { RegistryCache } from '@promptscript/resolver';
import { compileCommand } from '../compile.js';
import {
  clearOutput,
  compile,
  configure,
  createRepository,
  enterProject,
  gitIn,
  leaveProject,
  listen,
  lock,
  printed,
  publish,
} from './lock-test-project.js';

const OUTPUT = '.claude/skills/r/extra.txt';

describe.skipIf(process.platform === 'win32')('the files of a cached repository', () => {
  let served: string;
  let server: Server;
  let project: string;
  let checkout: string;

  beforeEach(async () => {
    served = await createRepository('prs-cached-files-served-');
    await publish(
      served,
      {
        'skills/r/SKILL.md': '---\nname: r\ndescription: R\n---\n\nBody\n',
        'skills/r/extra.txt': 'extra\n',
        'skills/r/parts/one.prs': '@meta { id: "one" syntax: "1.7.0" }\n',
        'skills/r/more/two.txt': 'two\n',
        'other/deep/file.txt': 'not imported\n',
      },
      '1.0.0'
    );
    const listening = await listen(served);
    server = listening.server;
    project = await enterProject('prs-cached-files-project-');
    const url = `http://${listening.host}/org/repo.git`;
    await configure(`  '@x': '${url}'`);
    await importPaths('skills/r');
    await lock();
    await compile();
    const cache = new RegistryCache(join(project, 'home/.promptscript/cache'));
    checkout = cache.getCachePath(url, '1.0.0');
    expect(existsSync(join(checkout, 'skills/r/extra.txt'))).toBe(true);
    await rm('.claude', { recursive: true });
  });

  afterEach(async () => {
    await leaveProject(project);
    server.close();
    await rm(served, { recursive: true, force: true });
  });

  async function importPaths(...paths: string[]): Promise<void> {
    const uses = paths.map((path) => `@use @x/${path}@1.0.0\n`).join('');
    await writeFile('.promptscript/project.prs', `@meta { id: "p" syntax: "1.7.0" }\n${uses}`);
  }

  it('should come back when one is missing', async () => {
    await rm(join(checkout, 'skills/r/extra.txt'));

    await compile();

    expect(await readFile(OUTPUT, 'utf-8')).toBe('extra\n');
  });

  it('should stay when the repository cannot be cloned again', async () => {
    await rm(join(checkout, 'skills/r/extra.txt'));
    server.close();
    clearOutput();

    await compileCommand({ force: true });

    expect(process.exitCode, printed()).toBe(1);
    expect(existsSync(join(checkout, 'skills/r/SKILL.md'))).toBe(true);
    expect(await readdir(dirname(checkout))).toEqual(['1.0.0']);
  });

  describe.each([true, false])('of an imported Markdown file (lockfile: %s)', (locked) => {
    beforeEach(async () => {
      await importPaths('skills/r/SKILL.md');
      await rm(checkout, { recursive: true });
      if (locked) await lock();
      else await rm('promptscript.lock');
      await compile();
      await rm('.claude', { recursive: true });
    });

    it('should come back when Git does not list one as deleted', async () => {
      gitIn(checkout)('update-index', '--skip-worktree', 'skills/r/extra.txt');
      await rm(join(checkout, 'skills/r/extra.txt'));

      await compile();

      expect(await readFile(OUTPUT, 'utf-8')).toBe('extra\n');
    });

    it('should come back when the Git index is missing', async () => {
      await rm(join(checkout, '.git/index'));
      await rm(join(checkout, 'skills/r/extra.txt'));

      await compile();

      expect(await readFile(OUTPUT, 'utf-8')).toBe('extra\n');
    });

    it('should not be left out of the output without network', async () => {
      await rm(join(checkout, '.git/index'));
      await rm(join(checkout, 'skills/r/extra.txt'));
      server.close();
      clearOutput();

      await compileCommand({ force: true });

      expect(process.exitCode === 1 || existsSync(OUTPUT), printed()).toBe(true);
      expect(existsSync(join(checkout, 'skills/r/SKILL.md'))).toBe(true);
    });

    it('should be complete when another import has fetched a subfolder', async () => {
      await rm(checkout, { recursive: true });
      await importPaths('skills/r/parts/one', 'skills/r/SKILL.md');
      if (locked) await lock();

      await compile();

      expect(await readFile('.claude/skills/r/more/two.txt', 'utf-8')).toBe('two\n');
      expect(existsSync(join(checkout, 'other/deep/file.txt'))).toBe(false);
    });

    it('should have the references when another import has fetched a subfolder', async () => {
      await rm(checkout, { recursive: true });
      await publish(
        served,
        {
          'skills/g/SKILL.md':
            '---\nname: g\ndescription: G\nreferences: [docs/guide.md]\n---\n\nBody\n',
          'skills/g/docs/guide.md': 'guide\n',
          'skills/g/sub/one.prs': '@meta { id: "one" syntax: "1.7.0" }\n',
        },
        '1.1.0'
      );
      await importPaths('skills/g/sub/one', 'skills/g/SKILL.md');
      const entry = '.promptscript/project.prs';
      await writeFile(entry, (await readFile(entry, 'utf-8')).replaceAll('@1.0.0', '@1.1.0'));
      if (locked) await lock();

      await compile();

      expect(await readFile('.claude/skills/g/docs/guide.md', 'utf-8')).toContain('guide');
    });
  });

  it('should be cloned by commands which run at the same time', async () => {
    await rm(checkout, { recursive: true });
    clearOutput();

    await Promise.all([1, 2, 3].map(() => compileCommand({ dryRun: true })));

    expect(process.exitCode ?? 0, printed()).toBe(0);
    expect(existsSync(join(checkout, 'skills/r/extra.txt'))).toBe(true);
    expect(await readdir(dirname(checkout))).toEqual(['1.0.0']);
  });

  it('should not be cloned again for a folder which nothing imports', async () => {
    expect(existsSync(join(checkout, 'other/deep/file.txt'))).toBe(false);
    server.close();

    await compile();

    expect(await readFile(OUTPUT, 'utf-8')).toBe('extra\n');
  });
});
