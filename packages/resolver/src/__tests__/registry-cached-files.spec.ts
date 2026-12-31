import { execFileSync, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Logger } from '@promptscript/core';
import { withCheckoutLock } from '../checkout-lock.js';
import { folderKey, LOCK_PREFIX } from '../checkout-swap.js';
import { GitRegistry } from '../git-registry.js';
import { RegistryCache } from '../registry-cache.js';
import { Resolver } from '../resolver.js';
import { editorWithEveryFile } from './editor-text.js';

const lookups = vi.hoisted((): string[] => []);

vi.mock('../vendor-manifest.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../vendor-manifest.js')>();
  return {
    ...actual,
    hasFilesOfFolder: (directory: string, folder: string): Promise<boolean> => {
      lookups.push(folder);
      return actual.hasFilesOfFolder(directory, folder);
    },
  };
});

const skill = (name: string): string => `---\nname: ${name}\ndescription: d\n---\nBODY-${name}\n`;

const BASE = '@meta { id: "b" syntax: "1.7.0" }\n@identity { """BASE""" }\n';

describe.each([
  ['with the text on the disk', undefined],
  ['with the text of an editor', editorWithEveryFile('KEPT')],
])('the files of a cached copy, %s', (_text, unsavedText) => {
  let root: string;
  let served: string;
  let url: string;
  let checkout: string;
  let resolver: Resolver;

  const git = (directory: string, ...args: string[]): string =>
    execFileSync(
      'git',
      [
        '-C',
        directory,
        // Else Git for Windows writes other line ends than the resolver
        ...['core.autocrlf=false', 'user.name=t', 'user.email=t@example.com'].flatMap((value) => [
          '-c',
          value,
        ]),
        ...args,
      ],
      { encoding: 'utf-8', stdio: 'pipe' }
    ).trim();

  const createResolver = (timeout?: number, logger?: Logger, readOnly = false): Resolver =>
    new Resolver({
      registryPath: join(root, 'registry'),
      localPath: root,
      registries: { '@x': timeout === undefined ? url : { url, timeout } },
      cacheDir: join(root, 'cache'),
      cache: false,
      logger,
      readOnly,
      unsavedText,
    });

  const resolve = (...paths: string[]): Promise<{ errors: string; output: string }> =>
    resolveWith(resolver, 'project.prs', ...paths);

  async function resolveWith(
    used: Resolver,
    file: string,
    ...paths: string[]
  ): Promise<{ errors: string; output: string }> {
    const uses = paths.map((path) => `@use @x/${path}`).join('\n');
    writeFileSync(join(root, file), `@meta { id: "t" syntax: "1.7.0" }\n${uses}\n`);
    const result = await used.resolve(join(root, file));
    return {
      errors: result.errors.map((error) => error.message).join('\n'),
      output: JSON.stringify(result.canonicalAst),
    };
  }

  const lockFile = (): string => join(dirname(checkout), `${LOCK_PREFIX}${folderKey(checkout)}`);

  /** The lock of a command whose process is gone. */
  const leaveLock = (): void =>
    writeFileSync(
      lockFile(),
      JSON.stringify({
        id: 'killed',
        pid: spawnSync(process.execPath, ['-e', '']).pid,
        host: hostname(),
      })
    );

  /** Put a copy with only these folders into the cache. */
  async function cacheCopy(version: string, ...folders: string[]): Promise<void> {
    const cache = new RegistryCache(join(root, 'cache'));
    checkout = cache.getCachePath(url, version);
    mkdirSync(dirname(checkout), { recursive: true });
    git(root, 'clone', '-q', '--sparse', url, checkout);
    if (folders.length > 0) git(checkout, 'sparse-checkout', 'set', ...folders);
    else git(checkout, 'sparse-checkout', 'disable');
    await cache.set(url, version, 'unknown');
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'prs-cached-files-'));
    served = join(root, 'served');
    for (const name of ['a', 'b', 'c']) {
      mkdirSync(join(served, 'skills', name, 'sub'), { recursive: true });
      writeFileSync(join(served, 'skills', name, 'SKILL.md'), skill(name));
      writeFileSync(join(served, 'skills', name, 'sub', 'extra.txt'), `EXTRA-${name}`);
      writeFileSync(join(served, 'skills', name, 'base.prs'), BASE);
    }
    git(served, 'init', '-q');
    git(served, 'add', '-A');
    git(served, 'commit', '-qm', 't');
    url = pathToFileURL(served).href;
    resolver = createResolver();
    lookups.length = 0;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });

  it('should be looked up once for all imports of a folder', async () => {
    await cacheCopy('latest', 'skills');

    const first = await resolve('skills/a', 'skills/b', 'skills/c/SKILL.md');
    const lookupsOfFirst = [...lookups];
    resolver.invalidate([join(root, 'project.prs')]);
    await resolve('skills/a');

    expect(first.errors).toBe('');
    expect(lookupsOfFirst).toEqual(['skills']);
    expect(lookups).toEqual(['skills', 'skills']);
  });

  it('should be of the version which a range finds, when no lockfile names one', async () => {
    const lineOf = (body: string): string => skill('a').replace('BODY-a', body);
    for (const version of ['v1.0.0', 'v1.2.0', 'v2.0.0']) {
      writeFileSync(join(served, 'skills/a/SKILL.md'), lineOf(`BODY-${version}`));
      git(served, 'commit', '-qam', version);
      git(served, 'tag', version);
    }

    const { errors, output } = await resolve('skills/a/SKILL.md@^1.0.0');

    expect(errors).toBe('');
    expect(output).toContain('BODY-v1.2.0');
    expect(output).not.toContain('BODY-v2.0.0');
  });

  it('should be looked up again after a new clone', async () => {
    await cacheCopy('latest');
    rmSync(join(checkout, 'skills/b/sub/extra.txt'));

    const { errors } = await resolve('skills/a/SKILL.md', 'skills/b/SKILL.md', 'skills/a/SKILL.md');

    expect(errors).toBe('');
    expect(existsSync(join(checkout, 'skills/a/sub/extra.txt'))).toBe(true);
    expect(existsSync(join(checkout, 'skills/b/sub/extra.txt'))).toBe(true);
    expect(lookups.filter((folder) => folder === 'skills/a')).toHaveLength(2);
  });

  it('should be fetched after another command has changed the copy', async () => {
    await cacheCopy('latest', 'skills/a');
    const lockFile = join(checkout, '.git/info/sparse-checkout.lock');
    writeFileSync(lockFile, '');
    setTimeout(() => rmSync(lockFile), 1000);

    const { errors, output } = await resolve('skills/b/SKILL.md');

    expect(errors).toBe('');
    expect(output).toContain('BODY-b');
    expect(existsSync(join(checkout, 'skills/a/sub/extra.txt'))).toBe(true);
    expect(existsSync(join(checkout, 'skills/b/sub/extra.txt'))).toBe(true);
  }, 30000);

  describe('which a skill at the root refers to', () => {
    const refers = (name: string): string =>
      '@meta { id: "r" syntax: "1.7.0" }\n' +
      `@skills { ${name}: { description: "d" content: "c" references: ["./${name}-refs/r.md"] } }\n`;

    beforeEach(async () => {
      for (const name of ['one', 'two']) {
        mkdirSync(join(served, `${name}-refs`));
        writeFileSync(join(served, `${name}-refs/r.md`), 'r');
        writeFileSync(join(served, `${name}.prs`), refers(name));
      }
      git(served, 'add', '-A');
      git(served, 'commit', '-qm', 't2');
      await cacheCopy('latest', 'skills/a');
    });

    it('should be fetched after another command has changed the copy', async () => {
      const lockFile = join(checkout, '.git/info/sparse-checkout.lock');
      writeFileSync(lockFile, '');
      setTimeout(() => rmSync(lockFile), 1000);

      const { errors } = await resolve('one');

      expect(errors).toBe('');
      expect(existsSync(join(checkout, 'one-refs/r.md'))).toBe(true);
    }, 30000);

    it('should be added again when another command has undone it', async () => {
      const addPaths = vi.spyOn(GitRegistry.prototype, 'addSparsePaths');
      addPaths.mockImplementationOnce(async () => undefined);

      await resolve('one');

      expect(addPaths).toHaveBeenCalledTimes(2);
      expect(existsSync(join(checkout, 'one-refs/r.md'))).toBe(true);
    }, 30000);

    it('should be named in the log when they stay away', async () => {
      const addPaths = vi.spyOn(GitRegistry.prototype, 'addSparsePaths').mockResolvedValue();
      const verbose = vi.fn();
      const logger: Logger = { verbose, debug: vi.fn(), warn: vi.fn() };

      await resolveWith(createResolver(undefined, logger), 'project.prs', 'one');

      expect(addPaths).toHaveBeenCalledTimes(3);
      expect(verbose).toHaveBeenCalledWith(expect.stringContaining('lacks files of one-refs'));
    }, 30000);

    it('should be there for commands which start together', async () => {
      const names = ['one', 'two', 'one', 'two'];

      const results = await Promise.all(
        names.map((name, index) => resolveWith(createResolver(), `project-${index}.prs`, name))
      );

      expect(results.map(({ errors }) => errors)).toEqual(names.map(() => ''));
      expect(existsSync(join(checkout, 'one-refs/r.md'))).toBe(true);
      expect(existsSync(join(checkout, 'two-refs/r.md'))).toBe(true);
    }, 60000);
  });

  it.each([
    ['fetched them', false],
    ['taken over and fetched them', true],
  ])('should not be fetched again when another command has %s', async (_name, hasTakenOver) => {
    await cacheCopy('latest', 'skills/a');
    const lockFile = join(checkout, '.git/info/sparse-checkout.lock');
    const addPaths = vi.spyOn(GitRegistry.prototype, 'addSparsePaths');
    addPaths.mockImplementationOnce(async () => {
      git(checkout, 'sparse-checkout', 'add', 'skills/b');
      if (hasTakenOver) rmSync(join(dirname(checkout), `${LOCK_PREFIX}${folderKey(checkout)}`));
      throw new Error(`fatal: Unable to create '${lockFile}': File exists.`);
    });

    const { errors, output } = await resolve('skills/b/SKILL.md');

    expect(errors).toBe('');
    expect(output).toContain('BODY-b');
    expect(addPaths).toHaveBeenCalledTimes(1);
  });

  it('should be complete for commands which start together without a copy', async () => {
    const names = ['a', 'b', 'c', 'a', 'b', 'c'];

    const results = await Promise.all(
      names.map((name, index) =>
        resolveWith(createResolver(), `project-${index}.prs`, `skills/${name}/SKILL.md`)
      )
    );

    for (const [index, { errors, output }] of results.entries()) {
      expect(errors).toBe('');
      expect(output).toContain(`EXTRA-${names[index]}`);
    }
  }, 60000);

  it('should be waited for once when a lock file was left behind', async () => {
    await cacheCopy('latest', 'skills/a');
    writeFileSync(join(checkout, '.git/info/sparse-checkout.lock'), '');
    resolver = createResolver(4000);
    const addPaths = vi.spyOn(GitRegistry.prototype, 'addSparsePaths');

    await resolve('skills/b/SKILL.md').catch(() => undefined);
    const callsOfFirst = addPaths.mock.calls.length;
    const { errors } = await resolve('skills/c/SKILL.md');

    expect(callsOfFirst).toBeGreaterThan(1);
    expect(addPaths).toHaveBeenCalledTimes(callsOfFirst + 1);
    const lockFile = join(checkout, '.git', 'info/sparse-checkout.lock');
    expect(errors).toContain(`no other Git command runs, then delete this file: ${lockFile}`);
    expect(existsSync(lockFile)).toBe(true);
  }, 60000);

  describe('after a command which was killed while it added a folder', () => {
    beforeEach(async () => {
      await cacheCopy('latest', 'skills/a', 'skills/b');
      writeFileSync(join(checkout, '.git/prs-changing'), 'skills/a\n');
      writeFileSync(join(checkout, 'skills/b/sub/extra.txt'), 'HALF');
      leaveLock();
    });

    it('should come from a new clone', async () => {
      const { errors } = await resolve('skills/b/SKILL.md');

      expect(errors).toBe('');
      expect(readFileSync(join(checkout, 'skills/b/sub/extra.txt'), 'utf-8')).toBe('EXTRA-b');
      expect(existsSync(join(checkout, '.git/prs-changing'))).toBe(false);
      expect(existsSync(lockFile())).toBe(false);
    }, 30000);

    it('should not be read by a read-only import', async () => {
      const { errors } = await resolveWith(
        createResolver(undefined, undefined, true),
        'project.prs',
        'skills/b/SKILL.md'
      );

      expect(errors).toContain('does not have all files of skills/b/SKILL.md. Read-only');
    }, 30000);

    it.each([
      ['standards', false],
      ['standards.prs', false],
      ['standards', true],
    ])('should be read at once from %s at the root (read-only: %s)', async (path, readOnly) => {
      writeFileSync(join(checkout, 'standards.prs'), BASE);
      renameSync(served, join(root, 'away'));

      const { errors, output } = await resolveWith(
        createResolver(undefined, undefined, readOnly),
        'project.prs',
        path
      );

      expect(errors).toBe('');
      expect(output).toContain('BASE');
    });

    it.each([false, true])(
      'should be read at once from the other folders (read-only: %s)',
      async (readOnly) => {
        renameSync(served, join(root, 'away'));
        const startedAt = Date.now();

        const { errors, output } = await resolveWith(
          createResolver(undefined, undefined, readOnly),
          'project.prs',
          'skills/a/SKILL.md'
        );

        expect(errors).toBe('');
        expect(output).toContain('EXTRA-a');
        expect(Date.now() - startedAt).toBeLessThan(2500);
      }
    );
  });

  it('should be read at once when a killed command left its lock', async () => {
    await cacheCopy('latest', 'skills');
    leaveLock();
    const startedAt = Date.now();

    const { errors } = await resolve('skills/a', 'skills/b', 'skills/c/SKILL.md');

    expect(errors).toBe('');
    expect(Date.now() - startedAt).toBeLessThan(2500);
  });

  it('should not count as complete after an error in the middle', async () => {
    await cacheCopy('latest', 'skills/a');
    vi.spyOn(GitRegistry.prototype, 'addSparsePaths').mockImplementationOnce(async () => {
      git(checkout, 'sparse-checkout', 'add', 'skills/b');
      writeFileSync(join(checkout, 'skills/b/sub/extra.txt'), 'HALF');
      throw new Error('timed out');
    });

    const failed = await resolve('skills/b/SKILL.md');
    const { errors, output } = await resolve('skills/b/SKILL.md');

    expect(failed.errors).toContain('timed out');
    expect(errors).toBe('');
    expect(output).toContain('EXTRA-b');
  });

  it('should not count as complete when another command has taken over', async () => {
    await cacheCopy('latest', 'skills/a');
    const add = GitRegistry.prototype.addSparsePaths;
    vi.spyOn(GitRegistry.prototype, 'addSparsePaths').mockImplementationOnce(async function (
      this: GitRegistry,
      ...args
    ) {
      await add.apply(this, args);
      writeFileSync(join(checkout, 'skills/b/sub/extra.txt'), 'HALF');
      rmSync(lockFile());
    });

    const { errors, output } = await resolve('skills/b/SKILL.md');

    expect(errors).toBe('');
    expect(output).toContain('EXTRA-b');
  });

  it('should be fetched again when another command has replaced the copy without them', async () => {
    await cacheCopy('latest', 'skills');
    const before = await resolve('skills');
    renameSync(checkout, join(root, 'old'));
    await cacheCopy('latest', 'skills/a');

    const { errors, output } = await resolve('skills');

    expect(errors).toBe('');
    expect(before.output).toContain('EXTRA-b');
    expect(output).toContain('EXTRA-b');
  });

  it('should be read after another command has written all of them', async () => {
    await cacheCopy('latest', 'skills/a', 'skills/b');
    const file = join(checkout, 'skills/b/SKILL.md');
    const marker = join(checkout, '.git/prs-changing');
    let isLocked = false;
    const other = withCheckoutLock(checkout, 60_000, async () => {
      writeFileSync(marker, 'skills/a\n');
      writeFileSync(file, '---\nname: b\n');
      isLocked = true;
      await new Promise((done) => setTimeout(done, 500));
      writeFileSync(file, skill('b'));
      rmSync(marker);
    });
    await vi.waitFor(() => expect(isLocked).toBe(true));

    const { output } = await resolve('skills/b/SKILL.md');
    await other;

    expect(output).toContain('BODY-b');
  });

  it('should be waited for in a folder with the name of a file at the root', async () => {
    mkdirSync(join(served, 'react'));
    writeFileSync(join(served, 'react.prs'), BASE);
    writeFileSync(join(served, 'react/hooks.prs'), BASE.replace('BASE', 'HOOKS'));
    git(served, 'add', '-A');
    git(served, 'commit', '-qm', 'react');
    await cacheCopy('latest', 'skills/a', 'react');
    const file = join(checkout, 'react/hooks.prs');
    const marker = join(checkout, '.git/prs-changing');
    let isLocked = false;
    const other = withCheckoutLock(checkout, 60_000, async () => {
      writeFileSync(marker, 'skills/a\n');
      writeFileSync(file, BASE.replace('BASE', 'HALF'));
      isLocked = true;
      await new Promise((done) => setTimeout(done, 500));
      writeFileSync(file, BASE.replace('BASE', 'HOOKS'));
      rmSync(marker);
    });
    await vi.waitFor(() => expect(isLocked).toBe(true));

    const { errors, output } = await resolve('react/hooks');
    await other;

    expect(errors).toBe('');
    expect(output).toContain('HOOKS');
  });

  it('should be there when another command fetches all files at the same time', async () => {
    await cacheCopy('latest', 'skills/a');
    vi.spyOn(GitRegistry.prototype, 'isSparseCheckout').mockImplementationOnce(async () => {
      git(checkout, 'sparse-checkout', 'disable');
      return true;
    });

    const { errors, output } = await resolve('skills/b/SKILL.md');

    expect(errors).toBe('');
    expect(output).toContain('BODY-b');
    expect(existsSync(join(checkout, 'skills/c/sub/extra.txt'))).toBe(true);
  }, 30000);

  it('should not be waited for without write access', async () => {
    await cacheCopy('latest', 'skills/a');
    const addPaths = vi
      .spyOn(GitRegistry.prototype, 'addSparsePaths')
      .mockRejectedValue(new Error("fatal: Unable to create 'x.lock': Permission denied"));

    const { errors } = await resolve('skills/b/SKILL.md');

    expect(errors).toContain('Permission denied');
    expect(addPaths).toHaveBeenCalledTimes(1);
  });

  it('should not be fetched for a complete import without an extension', async () => {
    await cacheCopy('latest', 'skills/a');
    const addPaths = vi.spyOn(GitRegistry.prototype, 'addSparsePaths');

    const { errors, output } = await resolve('skills/a/base');

    expect(errors).toBe('');
    expect(output).toContain('BASE');
    expect(addPaths).not.toHaveBeenCalled();
  });

  it('should be fetched for a folder at the root', async () => {
    await cacheCopy('latest', 'skills/a');

    const { errors, output } = await resolve('skills');

    expect(errors).toBe('');
    expect(output).toContain('BODY-b');
    expect(git(checkout, 'sparse-checkout', 'list')).toBe('skills');
  });

  it('should be named in the error when they cannot be fetched', async () => {
    await cacheCopy('latest');
    rmSync(join(checkout, 'skills/b/sub/extra.txt'));
    renameSync(served, join(root, 'away'));

    const { errors } = await resolve('skills/b/SKILL.md');

    expect(errors).toContain('does not have all files of skills/b/SKILL.md');
    expect(errors).toMatch(/and they cannot be fetched: \w+/);
    expect(existsSync(join(checkout, 'skills/b/SKILL.md'))).toBe(true);
  });

  it('should keep the folders of other imports in a new clone', async () => {
    const commit = git(served, 'rev-parse', 'HEAD');
    await cacheCopy(commit, 'skills/a', 'skills/b');
    git(checkout, 'commit', '-q', '--allow-empty', '-m', 'other');

    const { errors } = await resolve(`skills/b/SKILL.md@${commit}`);

    expect(errors).toBe('');
    expect(git(checkout, 'rev-parse', 'HEAD')).toBe(commit);
    expect(existsSync(join(checkout, 'skills/a/sub/extra.txt'))).toBe(true);
    expect(existsSync(join(checkout, 'skills/c/sub/extra.txt'))).toBe(false);
  });

  it('should all be kept in a new clone after an import which can use any file', async () => {
    writeFileSync(join(served, 'top.md'), skill('top'));
    git(served, 'add', '-A');
    git(served, 'commit', '-qm', 'top');
    const commit = git(served, 'rev-parse', 'HEAD');
    await cacheCopy(commit);
    const first = await resolve(`top.md@${commit}`);
    git(checkout, 'commit', '-q', '--allow-empty', '-m', 'other');

    const second = await resolve(`skills/b/SKILL.md@${commit}`);

    expect(first.errors).toBe('');
    expect(second.errors).toBe('');
    expect(git(checkout, 'rev-parse', 'HEAD')).toBe(commit);
    for (const name of ['a', 'b', 'c']) {
      expect(existsSync(join(checkout, `skills/${name}/sub/extra.txt`))).toBe(true);
    }
  }, 30000);

  it('should come from a new clone when Git cannot read the copy', async () => {
    await cacheCopy('latest');
    writeFileSync(join(checkout, '.git/HEAD'), 'ref: refs/heads/gone\n');
    writeFileSync(join(checkout, 'skills/b/SKILL.md'), skill('stale'));

    const { errors, output } = await resolve('skills/b/SKILL.md');

    expect(errors).toBe('');
    expect(output).toContain('BODY-b');
    expect(output).not.toContain('BODY-stale');
    expect(git(checkout, 'rev-parse', 'HEAD')).toBe(git(served, 'rev-parse', 'HEAD'));
  }, 30000);

  it('should be looked up again after the cache is cleared', async () => {
    await cacheCopy('latest', 'skills/a');
    await resolve('skills/a/SKILL.md');
    rmSync(join(checkout, 'skills/a/sub/extra.txt'));

    resolver.clearCache();
    const { errors } = await resolve('skills/a/SKILL.md');

    expect(errors).toBe('');
    expect(existsSync(join(checkout, 'skills/a/sub/extra.txt'))).toBe(true);
  }, 30000);

  it('should not be waited for after an error which is not about a lock', async () => {
    await cacheCopy('latest', 'skills/a');
    const addPaths = vi
      .spyOn(GitRegistry.prototype, 'addSparsePaths')
      .mockRejectedValue(new Error('fatal: unable to access the remote'));

    const { errors } = await resolve('skills/b/SKILL.md');

    expect(errors).toContain('cannot be fetched: fatal: unable to access the remote');
    expect(addPaths).toHaveBeenCalledTimes(1);
  }, 30000);

  it('should not get a folder with the name of a missing file at the root', async () => {
    await cacheCopy('latest', 'skills/a');

    const { errors } = await resolve('missing.prs');

    expect(errors).toContain("'missing.prs' does not exist");
    expect(git(checkout, 'sparse-checkout', 'list')).toBe('skills/a');
  }, 30000);

  it('should be missed by a read-only import of the whole repository', async () => {
    await cacheCopy('latest', 'skills/a');
    const cacheDir = join(root, 'cache');
    // Only an import by address can name the root of a repository
    const hosted = new RegistryCache(cacheDir).getCachePath('https://github.com/x/y', 'latest');
    mkdirSync(dirname(hosted), { recursive: true });
    renameSync(checkout, hosted);
    const entry = join(root, 'project.prs');
    writeFileSync(entry, '@meta { id: "t" syntax: "1.7.0" }\n@use github.com/x/y\n');

    const { errors } = await new Resolver({
      registryPath: join(root, 'registry'),
      localPath: root,
      cacheDir,
      readOnly: true,
      unsavedText,
    }).resolve(entry);

    expect(errors.map((error) => error.message).join('\n')).toContain(
      'does not have all files of the repository. Read-only'
    );
    expect(existsSync(join(hosted, 'skills/b'))).toBe(false);
  }, 30000);
});
