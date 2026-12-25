import { readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import type { Server } from 'node:http';
import { join } from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { compileCommand } from '../compile.js';
import {
  clearOutput,
  compile,
  createRepository,
  enterProject,
  gitIn,
  leaveProject,
  listen,
  lock,
  printed,
  publish,
  writeConfig,
  writeEntry,
} from './lock-test-project.js';

const home = vi.hoisted(() => ({ folder: '' }));

// The path of this cache is built from the home folder when the resolver is loaded
vi.mock('node:os', async (importOriginal) => {
  const original = await importOriginal<typeof import('node:os')>();
  const { mkdtempSync } = await import('node:fs');
  home.folder ||= mkdtempSync(`${original.tmpdir()}/prs-default-cache-home-`);
  return { ...original, homedir: () => home.folder };
});

const base = (text: string): string =>
  `@meta { id: "b" syntax: "1.0.0" }\n@identity { """${text}""" }\n`;

describe.skipIf(process.platform === 'win32')('the cache of the default registry', () => {
  let cache: string;
  let served: string;
  let server: Server;
  let host: string;
  let project: string;
  let cachedFile: string;

  const configureRegistry = (ttl: number): Promise<void> =>
    writeConfig(
      'registry:',
      '  git:',
      `    url: 'http://${host}/org/repo.git'`,
      '    ref: v1.0.0',
      '  cache:',
      `    ttl: ${ttl}`
    );

  /** Compile, and keep the cache only. */
  const fillCache = async (): Promise<void> => {
    await compile();
    const [folder] = await readdir(cache);
    cachedFile = join(cache, folder!, '@org/base.prs');
    expect(await readFile(cachedFile, 'utf-8')).toContain('first text');
    await rm('CLAUDE.md');
  };

  const expectCloneError = async (): Promise<void> => {
    clearOutput();
    await compileCommand({ force: true });
    expect(process.exitCode, printed()).toBe(1);
    expect(printed()).toContain('Failed to clone registry from');
    await expect(readFile('CLAUDE.md')).rejects.toThrow('ENOENT');
  };

  const outages: Record<string, () => Promise<unknown>> = {
    'a deleted tag': async () => gitIn(join(served, 'org/repo.git'))('tag', '-d', 'v1.0.0'),
    'a missing repository': () => rename(join(served, 'org'), join(served, 'away')),
  };
  const damages: Record<string, () => Promise<unknown>> = {
    changed: () => writeFile(cachedFile, base('other text')),
    missing: () => rm(cachedFile),
  };
  const cases = Object.keys(outages).flatMap((outage) =>
    Object.keys(damages).map((damage) => [outage, damage] as const)
  );

  beforeEach(async () => {
    cache = join(home.folder, '.promptscript/.cache/git');
    served = await createRepository('prs-default-cache-served-');
    await publish(served, { '@org/base.prs': base('first text') }, 'v1.0.0');
    ({ server, host } = await listen(served));
    project = await enterProject('prs-default-cache-project-');
    await writeEntry('@inherit @org/base');
    await configureRegistry(3_600_000);
  });

  afterEach(async () => {
    await leaveProject(project);
    server.close();
    await rm(served, { recursive: true, force: true });
    await rm(cache, { recursive: true, force: true });
  });

  afterAll(() => rm(home.folder, { recursive: true, force: true }));

  it.each(cases)('is not used with a lockfile: %s, %s file', async (outage, damage) => {
    await lock();
    await fillCache();
    await damages[damage]!();
    await outages[outage]!();

    await expectCloneError();
  });

  it.each(cases)('is not used without a lockfile: %s, %s file', async (outage, damage) => {
    await fillCache();
    await damages[damage]!();
    await outages[outage]!();
    await configureRegistry(-1);

    await expectCloneError();
  });

  it.each(Object.keys(outages))('is used when it matches the lockfile: %s', async (outage) => {
    await lock();
    await fillCache();
    await outages[outage]!();
    await configureRegistry(-1);

    await compile();

    expect(await readFile('CLAUDE.md', 'utf-8')).toContain('first text');
  });

  it('names the ref and the URL of a deleted tag, and the setting to check', async () => {
    await outages['a deleted tag']!();

    await expectCloneError();

    expect(printed()).toContain(`Git ref not found: v1.0.0 in http://${host}/org/repo.git`);
    expect(printed()).toContain('Please check registry.git.ref.');
    expect(printed()).not.toContain('network');
  });

  describe('with a skill which comes only from the registry', () => {
    const skillFile = (name: string): Promise<string> =>
      readFile(join('.claude/skills/r', name), 'utf-8');

    beforeEach(async () => {
      await publish(
        served,
        {
          '@skills/r/SKILL.md': '---\nname: r\ndescription: d\n---\n\nskill text\n',
          '@skills/r/extra.txt': 'extra text\n',
        },
        'v2.0.0'
      );
      gitIn(join(served, 'org/repo.git'))('tag', '-f', 'v1.0.0', 'v2.0.0');
      await writeEntry('@skills { r: {} }');
    });

    it('does not write an empty skill when the repository is missing', async () => {
      await compile();
      expect(await skillFile('SKILL.md')).toContain('skill text');
      await rm('.claude', { recursive: true });
      await rm('CLAUDE.md', { force: true });
      await outages['a missing repository']!();
      await configureRegistry(-1);

      await expectCloneError();

      await expect(skillFile('SKILL.md')).rejects.toThrow('ENOENT');
    });

    it.each(['a skip-worktree bit', 'no index'])(
      'has all files of the commit: a missing file and %s',
      async (state) => {
        await lock();
        await compile();
        const [name] = await readdir(cache);
        const folder = join(cache, name!);
        const extra = join(folder, '@skills/r/extra.txt');
        const damage = async (): Promise<void> => {
          if (state === 'no index') await rm(join(folder, '.git/index'));
          else gitIn(folder)('update-index', '--skip-worktree', '@skills/r/extra.txt');
          await rm(extra);
        };

        await damage();
        await compile();

        expect(await readFile(extra, 'utf-8')).toBe('extra text\n');
        expect(await skillFile('extra.txt')).toBe('extra text\n');

        await damage();
        await rm('CLAUDE.md', { force: true });
        await outages['a missing repository']!();

        await expectCloneError();
      }
    );
  });

  it.each(Object.keys(outages))('reports %s when there is no copy', async (outage) => {
    await writeEntry('@identity { """own text""" }');
    await outages[outage]!();

    await expectCloneError();
  });
});
