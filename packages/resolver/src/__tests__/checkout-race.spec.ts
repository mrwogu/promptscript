import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { promises as fs, renameSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { FileNotFoundError } from '@promptscript/core';
import { readReplaceable } from '../checkout-swap.js';
import { GitCacheManager, GIT_CACHE_META_FILE, type CacheMetadata } from '../git-cache-manager.js';
import { GitRegistry } from '../git-registry.js';

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t.invalid', ...args], {
    cwd,
    encoding: 'utf-8',
    stdio: 'pipe',
    env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
  });
}

/** The name which a swap gives to the folder it replaces. */
function oldPath(folder: string): string {
  const key = createHash('sha256').update(basename(folder)).digest('hex').slice(0, 8);
  return join(dirname(folder), `.prs-old-${key}-1`);
}

/** Move a folder away as a swap does, which is the moment without a folder. */
async function moveAway(folder: string): Promise<void> {
  await fs.rename(folder, oldPath(folder));
}

describe('a cached checkout which another run replaces', { timeout: 30_000 }, () => {
  let root: string;
  let repo: string;
  let cacheDir: string;

  beforeEach(async () => {
    root = await fs.realpath(await fs.mkdtemp(join(tmpdir(), 'prs-race-')));
    repo = join(root, 'repo');
    cacheDir = join(root, 'cache');
    for (const file of ['a/one.prs', 'b/two.prs']) {
      await fs.mkdir(dirname(join(repo, file)), { recursive: true });
      await fs.writeFile(join(repo, file), file);
    }
    git(repo, 'init', '-b', 'main');
    git(repo, 'add', '.');
    git(repo, 'commit', '-m', 'one');
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await fs.rm(root, { recursive: true, force: true });
  });

  const createRegistry = (ttl?: number): GitRegistry =>
    new GitRegistry({
      url: pathToFileURL(repo).href,
      ref: 'main',
      cacheDir,
      cache: { enabled: true, ttl },
    });

  const cached = async (): Promise<string> => {
    const names = await fs.readdir(cacheDir);
    expect(names).toHaveLength(1);
    return join(cacheDir, names[0]!);
  };

  describe('during a read', () => {
    /** Hide the folder when the registry has just located it, for the first `times` reads. */
    const interrupt = (registry: GitRegistry, times: number): { located: number } => {
      const seen = { located: 0 };
      const target = registry as unknown as { ensureCloned(ref: string): Promise<string> };
      const locate = target.ensureCloned.bind(registry);
      target.ensureCloned = async (ref) => {
        const folder = await locate(ref);
        if (seen.located++ < times) await moveAway(folder);
        return folder;
      };
      return seen;
    };

    it.each([
      ['fetch', (r: GitRegistry) => r.fetch('a/one'), 'a/one.prs'],
      ['exists', (r: GitRegistry) => r.exists('a/one'), true],
      ['list', (r: GitRegistry) => r.list('a'), ['one.prs']],
    ] as const)('is read again by %s', async (_name, read, expected) => {
      const registry = createRegistry();
      await registry.fetch('a/one');
      const seen = interrupt(registry, 2);

      expect(await read(registry)).toEqual(expected);
      expect(seen.located).toBe(3);
    });

    const checks = [
      ['fetch', (r: GitRegistry) => r.fetch('a/one'), 'a/one.prs'],
      ['exists', (r: GitRegistry) => r.exists('a/one'), true],
      ['list', (r: GitRegistry) => r.list('a'), ['one.prs']],
    ] as const;

    it.each(checks)('is an error of %s when the folder is never there', async (_name, read) => {
      const registry = createRegistry();
      await registry.fetch('a/one');
      interrupt(registry, 3);

      await expect(read(registry)).rejects.toThrow('or other commands replace it');
    });

    /** Let the file system refuse the first read, whose path is too long for it. */
    const refuse = (registry: GitRegistry, onRefuse: (folder: string) => void): void => {
      const target = registry as unknown as Record<
        string,
        (folder: string, path: string) => string
      >;
      let isFirst = true;
      for (const name of ['resolveFilePath', 'resolveDirectoryPath']) {
        const resolvePath = target[name]!.bind(registry);
        target[name] = (folder, path) => {
          if (!isFirst) return resolvePath(folder, path);
          isFirst = false;
          onRefuse(folder);
          return join(folder, 'x'.repeat(5000));
        };
      }
    };

    it.each(checks)('is read again by %s after an error', async (_name, read, expected) => {
      const registry = createRegistry();
      await registry.fetch('a/one');
      const seen = interrupt(registry, 0);
      refuse(registry, (folder) => renameSync(folder, oldPath(folder)));

      expect(await read(registry)).toEqual(expected);
      expect(seen.located).toBe(2);
    });

    it.skipIf(process.platform === 'win32').each(checks)(
      'gives the error of %s at once when no other run replaces it',
      async (_name, read) => {
        const registry = createRegistry();
        await registry.fetch('a/one');
        const seen = interrupt(registry, 0);
        refuse(registry, () => undefined);

        await expect(read(registry)).rejects.toThrow('ENAMETOOLONG');
        expect(seen.located).toBe(1);
      }
    );

    it('is read again for the commit', async () => {
      const registry = createRegistry();
      await registry.fetch('a/one');
      interrupt(registry, 1);

      expect(await registry.getCommitHash()).toBe(git(repo, 'rev-parse', 'HEAD').trim());
    });

    it('reports a file which is really missing after one read', async () => {
      const registry = createRegistry();
      await registry.fetch('a/one');
      const seen = interrupt(registry, 0);

      await expect(registry.fetch('a/none')).rejects.toThrow(FileNotFoundError);
      expect(await registry.exists('a/none')).toBe(false);
      expect(await registry.list('none')).toEqual([]);
      expect(seen.located).toBe(3);
    });

    it('does not return the part of a folder which was replaced', async () => {
      const folder = join(root, 'folder');
      await fs.mkdir(folder);
      const answers = ['a part', 'all'];

      const answer = await readReplaceable(
        async () => folder,
        async () => {
          if (answers.length === 2) {
            await fs.rename(folder, `${folder}-old`);
            await fs.mkdir(folder);
          }
          return answers.shift();
        }
      );

      expect(answer).toBe('all');
    });

    it('returns no answer for a missing folder when it must settle', async () => {
      const folder = join(root, 'none');
      const read = (mustSettle: boolean): Promise<string> =>
        readReplaceable(
          async () => folder,
          async () => 'answer',
          mustSettle
        );

      expect(await read(false)).toBe('answer');
      await expect(read(true)).rejects.toThrow(`or other commands replace it: ${folder}`);
    });

    it('gives up with the last error', async () => {
      let reads = 0;

      const read = readReplaceable(
        async () => join(root, 'none'),
        () => Promise.reject(new Error(`read ${++reads}`))
      );

      await expect(read).rejects.toThrow('read 3');
    });

    it('does not take the last error for an answer when it must settle', async () => {
      const folder = join(root, 'none');
      const failure = new FileNotFoundError('a/one');

      const read = readReplaceable(
        async () => folder,
        () => Promise.reject(failure),
        true
      );

      await expect(read).rejects.toThrow(`or other commands replace it: ${folder}`);
      await expect(read).rejects.toMatchObject({ cause: failure });
    });
  });

  describe('after a look which found nothing usable', () => {
    /** Let another run add its copy while this run looks for the `look`th time. */
    const publishDuring = (look: number, publish: () => Promise<unknown>): void => {
      const get = GitCacheManager.prototype.get;
      let looks = 0;
      vi.spyOn(GitCacheManager.prototype, 'get').mockImplementation(async function (
        this: GitCacheManager,
        url,
        ref,
        folder
      ) {
        const entry = await get.call(this, url, ref, folder);
        if (folder === undefined && ++looks === look) await publish();
        return entry;
      });
    };
    const writtenAt = async (folder: string, time: number): Promise<void> => {
      const file = join(folder, GIT_CACHE_META_FILE);
      const metadata = JSON.parse(await fs.readFile(file, 'utf-8')) as CacheMetadata;
      await fs.writeFile(file, JSON.stringify({ ...metadata, lastUpdated: time }));
    };

    it.each([
      ['an empty cache', 1, 0],
      ['an empty cache', 2, 0],
      ['an empty cache, with a time from before the look', 2, 60_000],
      ['a stale copy', 1, 0],
      ['a stale copy', 2, 0],
      ['a stale copy, with a time from before the look', 2, 60_000],
    ])('keeps the copy of another run: %s, look %i, age %i', async (name, look, age) => {
      const ttl = 24 * 60 * 60 * 1000;
      const isStale = name.includes('stale');
      if (isStale) {
        await createRegistry().fetch('a/one');
        await writtenAt(await cached(), Date.now() - 2 * ttl);
      }
      const registry = createRegistry(ttl);
      // Else the stale copy is updated without a clone
      vi.spyOn(
        registry as unknown as { updateCopy(): Promise<string> },
        'updateCopy'
      ).mockRejectedValue(new Error('no update'));
      let published = 0n;
      publishDuring(look, async () => {
        await createRegistry(ttl).refresh();
        await writtenAt(await cached(), Date.now() - age);
        published = (await fs.stat(await cached(), { bigint: true })).ino;
      });

      expect(await registry.fetch('a/one')).toBe('a/one.prs');

      expect(published).not.toBe(0n);
      expect((await fs.stat(await cached(), { bigint: true })).ino).toBe(published);
    });

    it('still replaces a fresh copy on refresh', async () => {
      const registry = createRegistry();
      await registry.fetch('a/one');
      const before = (await fs.stat(await cached(), { bigint: true })).ino;

      await registry.refresh();

      expect((await fs.stat(await cached(), { bigint: true })).ino).not.toBe(before);
    });
  });
});
