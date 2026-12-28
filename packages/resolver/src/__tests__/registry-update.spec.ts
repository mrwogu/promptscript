import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, promises as fs } from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FolderInUseError, folderIdentity, folderKey, LOCK_PREFIX } from '../checkout-swap.js';
import { GitCacheManager, GIT_CACHE_META_FILE, type CacheMetadata } from '../git-cache-manager.js';
import { GitRegistry } from '../git-registry.js';
import { verifyGitRepositoryCheckout } from '../vendor-manifest.js';

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t.invalid', ...args], {
    cwd,
    encoding: 'utf-8',
    stdio: 'pipe',
    env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
  }).trim();
}

const deadPid = (): number => spawnSync(process.execPath, ['-e', '']).pid;

interface Internals {
  readCheckout<T>(ref: string, read: (folder: string) => Promise<T>): Promise<T>;
  fetchCommit(folder: string, ref: string): Promise<string>;
  cloneIntoCache(): Promise<string>;
  clone(): Promise<void>;
}

describe('the update of an expired registry', { timeout: 30_000 }, () => {
  let root: string;
  let repo: string;
  let cacheDir: string;
  let checkout: string;
  let first: string;

  const createRegistry = (ref = 'main', ttl?: number): GitRegistry =>
    new GitRegistry({ url: pathToFileURL(repo).href, ref, cacheDir, cache: { ttl } });
  const internals = (registry: GitRegistry): Internals => registry as unknown as Internals;

  async function publish(content: string): Promise<string> {
    for (const file of ['one.prs', 'two.prs']) await fs.writeFile(join(repo, file), content);
    git(repo, 'add', '.');
    git(repo, 'commit', '-qm', content);
    return git(repo, 'rev-parse', 'HEAD');
  }

  async function metadata(change: Partial<CacheMetadata> = {}): Promise<CacheMetadata> {
    const file = join(checkout, GIT_CACHE_META_FILE);
    const current = JSON.parse(await fs.readFile(file, 'utf-8')) as CacheMetadata;
    await fs.writeFile(file, JSON.stringify({ ...current, ...change }));
    return current;
  }
  const expire = (): Promise<CacheMetadata> => metadata({ lastUpdated: 1, createdAt: 1 });
  const identity = (): Promise<string | undefined> => folderIdentity(checkout);

  beforeEach(async () => {
    root = await fs.realpath(await fs.mkdtemp(join(tmpdir(), 'prs-update-')));
    repo = join(root, 'repo');
    cacheDir = join(root, 'cache');
    await fs.mkdir(repo);
    git(repo, 'init', '-q', '-b', 'main');
    first = await publish('old');
    await createRegistry().fetch('one');
    checkout = join(cacheDir, (await fs.readdir(cacheDir))[0]!);
    await expire();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await fs.rm(root, { recursive: true, force: true });
  });

  it('keeps the folder when there is nothing new', async () => {
    const before = await identity();

    expect(await createRegistry().fetch('one')).toBe('old');

    expect(await identity()).toBe(before);
    expect((await metadata()).lastUpdated).toBeGreaterThan(1);
    expect(await fs.readdir(cacheDir)).toHaveLength(1);
  });

  it('puts a new commit into a new folder, without a new clone', async () => {
    const before = await identity();
    const commit = await publish('new');
    const clone = vi.spyOn(internals(GitRegistry.prototype), 'clone');

    expect(await createRegistry().fetch('one')).toBe('new');

    expect(clone).not.toHaveBeenCalled();
    expect(await identity()).not.toBe(before);
    expect(await metadata()).toMatchObject({ commitHash: commit, createdAt: 1 });
    await verifyGitRepositoryCheckout(checkout, '.git', commit, new Set([GIT_CACHE_META_FILE]));
    expect(await fs.readdir(cacheDir)).toHaveLength(1);
  });

  it('clones again each time when the cache is off', async () => {
    await metadata({ lastUpdated: Date.now() });
    await publish('new');
    const registry = new GitRegistry({
      url: pathToFileURL(repo).href,
      cacheDir,
      cache: { enabled: false },
    });

    expect(await registry.fetch('one')).toBe('new');
    await publish('newer');
    expect(await registry.fetch('one')).toBe('newer');
  });

  it('follows a tag which was moved', async () => {
    git(repo, 'tag', 'v1');
    await createRegistry('v1').fetch('one');
    await publish('new');
    git(repo, 'tag', '-f', 'v1');

    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(await createRegistry('v1', 1).fetch('one')).toBe('new');
  });

  it.each([
    ['changed', () => fs.writeFile(join(checkout, 'one.prs'), 'half')],
    ['deleted', () => fs.rm(join(checkout, 'one.prs'))],
  ])('brings back a file which was %s', async (_name, damage) => {
    await damage();

    expect(await createRegistry().fetch('one')).toBe('old');
  });

  it('keeps the folders of a sparse checkout', async () => {
    await fs.mkdir(join(repo, 'left-out'));
    await fs.writeFile(join(repo, 'left-out/file'), 'x');
    await publish('new');
    git(checkout, 'sparse-checkout', 'set', 'wanted');

    await createRegistry().fetch('one');

    expect(git(checkout, 'sparse-checkout', 'list')).toBe('wanted');
    expect(existsSync(join(checkout, 'left-out'))).toBe(false);
  });

  it('leaves the old commit in place until the swap', async () => {
    const commit = await publish('new');

    expect(await internals(createRegistry()).fetchCommit(checkout, 'main')).toBe(commit);

    expect(git(checkout, 'rev-parse', 'HEAD')).toBe(first);
    expect(await fs.readFile(join(checkout, 'one.prs'), 'utf-8')).toBe('old');
    await verifyGitRepositoryCheckout(checkout, '.git', first, new Set([GIT_CACHE_META_FILE]));
  });

  it('gives a reader the files of one commit, also when the swap comes in between', async () => {
    await metadata({ lastUpdated: Date.now() });
    const seen: string[][] = [];

    const answer = await internals(createRegistry()).readCheckout('main', async (folder) => {
      const one = await fs.readFile(join(folder, 'one.prs'), 'utf-8');
      if (seen.length === 0) {
        await publish('new');
        await createRegistry('main', -1).fetch('one');
      }
      const two = await fs.readFile(join(folder, 'two.prs'), 'utf-8');
      seen.push([one, two]);
      return [one, two];
    });

    expect(seen).toEqual([
      ['old', 'new'],
      ['new', 'new'],
    ]);
    expect(answer).toEqual(['new', 'new']);
  });

  it('is done once by runs which start together', async () => {
    await publish('new');
    const update = vi.spyOn(internals(GitRegistry.prototype), 'fetchCommit');

    const answers = await Promise.all([1, 2, 3, 4].map(() => createRegistry().fetch('one')));

    expect(answers).toEqual(['new', 'new', 'new', 'new']);
    expect(update).toHaveBeenCalledTimes(1);
  });

  it('does not replace the copy of a run which has taken over its lock', async () => {
    await publish('new');
    const registry = createRegistry();
    const target = internals(registry);
    const clone = target.clone.bind(registry);
    const lock = join(cacheDir, `${LOCK_PREFIX}${folderKey(checkout)}`);
    vi.spyOn(target, 'fetchCommit').mockRejectedValue(new Error('no update'));
    vi.spyOn(target, 'clone').mockImplementation(async (...args: unknown[]) => {
      await (clone as (...args: unknown[]) => Promise<void>)(...args);
      await fs.writeFile(lock, 'other');
    });

    await expect(registry.fetch('one')).rejects.toThrow('was stopped for too long');

    expect(await fs.readFile(join(checkout, 'one.prs'), 'utf-8')).toBe('old');
    expect(await fs.readFile(lock, 'utf-8')).toBe('other');
  });

  it('says that another run has taken over when Git fails because of that', async () => {
    await publish('new');
    const registry = createRegistry();
    const target = internals(registry);
    const lock = join(cacheDir, `${LOCK_PREFIX}${folderKey(checkout)}`);
    vi.spyOn(target, 'fetchCommit').mockRejectedValue(new Error('no update'));
    vi.spyOn(target, 'clone').mockImplementation(async () => {
      await fs.writeFile(lock, 'other');
      throw new Error('spawn git ENOENT');
    });

    await expect(registry.fetch('one')).rejects.toThrow('was stopped for too long');
  });

  it('goes on after a run which was killed before its swap', async () => {
    await publish('new');
    const key = folderKey(checkout);
    await fs.cp(join(checkout, '.git'), join(cacheDir, `.prs-new-${key}-1/.git`), {
      recursive: true,
    });
    await fs.writeFile(
      join(cacheDir, `${LOCK_PREFIX}${key}`),
      JSON.stringify({ id: 'killed', pid: deadPid(), host: hostname() })
    );
    await fs.writeFile(join(checkout, '.git/index.lock'), '');

    expect(await createRegistry().fetch('one')).toBe('new');

    expect(await fs.readdir(cacheDir)).toHaveLength(1);
    expect(existsSync(join(checkout, '.git/index.lock'))).toBe(false);
  });

  describe('drops the data of replaced commits', () => {
    const UPDATES = 8;
    const allObjects = (): string[] =>
      git(checkout, 'cat-file', '--batch-all-objects', '--batch-check=%(objectname)').split('\n');
    const packs = async (): Promise<string[]> =>
      (await fs.readdir(join(checkout, '.git/objects/pack'))).filter((f) => f.endsWith('.pack'));
    const next = (): Promise<string> => publish(randomBytes(200).toString('hex'));
    const useCopyOf = (ref: string): void => {
      checkout = new GitCacheManager({ cacheDir }).getCachePath(pathToFileURL(repo).href, ref);
    };
    // Git keeps the objects of a small fetch one by one, and the pack of a large one
    const KINDS = [
      ['small', '1000'],
      ['large', '1'],
    ] as const;

    it.each(KINDS)('of a branch, for %s updates', async (_name, limit) => {
      git(checkout, 'config', 'fetch.unpackLimit', limit);
      const before = allObjects().length;
      const commits: string[] = [];

      for (let update = 1; update <= UPDATES; update++) {
        commits.push(await next());
        await expire();
        await createRegistry().fetch('one');
      }

      // Up to five packs stay, or each update would write all of them again
      const kept = commits.filter((commit) => allObjects().includes(commit));
      expect(kept.length).toBeLessThanOrEqual(limit === '1' ? 5 : 1);
      expect(kept).toContain(commits.at(-1));
      expect((await packs()).length).toBeLessThanOrEqual(5);
      expect(allObjects().length).toBeLessThanOrEqual((kept.length + 1) * before);
      git(checkout, 'fsck', '--strict');
      await verifyGitRepositoryCheckout(
        checkout,
        '.git',
        commits.at(-1)!,
        new Set([GIT_CACHE_META_FILE])
      );
    });

    it.each(['v1', 'release/one'])('of the moved ref %s', async (ref) => {
      const isTag = ref === 'v1';
      const move = (): string =>
        isTag ? git(repo, 'tag', '-fam', 'x', ref) : git(repo, 'branch', '-f', ref);
      move();
      await createRegistry(ref).fetch('one');
      useCopyOf(ref);
      const before = allObjects().length;
      let commit = '';

      for (let update = 1; update <= UPDATES; update++) {
        commit = await next();
        move();
        await expire();
        await createRegistry(ref).fetch('one');
      }

      expect(git(checkout, 'rev-parse', 'HEAD')).toBe(commit);
      // The copy keeps its first tag
      expect(allObjects().length).toBeLessThanOrEqual(2 * before);
      git(checkout, 'fsck', '--strict');
    });

    it('and still gives a run with a lockfile its older commit', async () => {
      await next();
      await createRegistry().fetch('one');
      await createRegistry().cloneAtCommit(first);
      expect(git(checkout, 'rev-parse', 'HEAD')).toBe(first);

      const latest = await next();
      await expire();
      await createRegistry().fetch('one');
      expect(git(checkout, 'rev-parse', 'HEAD')).toBe(latest);
      expect(allObjects()).not.toContain(first);

      await createRegistry().cloneAtCommit(first);
      await verifyGitRepositoryCheckout(checkout, '.git', first, new Set([GIT_CACHE_META_FILE]));
      expect(await fs.readFile(join(checkout, 'one.prs'), 'utf-8')).toBe('old');
    });

    it('and still fetches only what is new', async () => {
      await fs.writeFile(join(repo, 'large'), randomBytes(100_000));
      for (let update = 1; update <= UPDATES; update++) {
        await next();
        await expire();
        await createRegistry().fetch('one');
      }
      git(checkout, 'config', 'fetch.unpackLimit', '1');
      const before = new Set(await packs());

      await next();
      await internals(createRegistry()).fetchCommit(checkout, 'main');

      const added = (await packs()).filter((name) => !before.has(name));
      expect(added).toHaveLength(1);
      const { size } = await fs.stat(join(checkout, '.git/objects/pack', added[0]!));
      expect(size).toBeLessThan(2_000);
    });

    it('and leaves out what a stopped Git command was writing', async () => {
      const unfinished = ['pack/.tmp-1-pack-x.pack', 'pack/tmp_pack_x', '00/tmp_obj_x'];
      await fs.mkdir(join(checkout, '.git/objects/00'), { recursive: true });
      for (const name of unfinished) await fs.writeFile(join(checkout, '.git/objects', name), 'x');
      const commit = await next();

      await createRegistry().fetch('one');

      expect(git(checkout, 'rev-parse', 'HEAD')).toBe(commit);
      const left = unfinished.filter((name) => existsSync(join(checkout, '.git/objects', name)));
      expect(left).toEqual([]);
    });

    it
      .skipIf(process.platform === 'win32')
      .each(['.git', '.git/objects', '.git/objects/pack', '.git/objects/<of the object>'])(
      'but not behind a link at %s',
      async (name) => {
        await next();
        await createRegistry().fetch('one');
        // Nothing needs this object, so only the link keeps it
        const loose = git(checkout, 'hash-object', '-w', GIT_CACHE_META_FILE);
        const path = name.replace('<of the object>', loose.slice(0, 2));
        const linked = join(root, 'linked');
        await fs.rename(join(checkout, path), linked);
        await fs.symlink(linked, join(checkout, path));
        const commit = await next();
        await expire();

        await createRegistry().fetch('one');

        expect(git(checkout, 'rev-parse', 'HEAD')).toBe(commit);
        expect((await fs.lstat(join(checkout, path))).isSymbolicLink()).toBe(true);
        expect(allObjects()).toContain(loose);
      }
    );

    it('but does not fail when that is not possible', async () => {
      const commit = await next();
      git(checkout, 'config', 'core.repositoryFormatVersion', '1');
      git(checkout, 'config', 'extensions.preciousObjects', 'true');

      await createRegistry().fetch('one');

      expect(git(checkout, 'rev-parse', 'HEAD')).toBe(commit);
      expect(allObjects()).toContain(first);
    });
  });

  it('keeps the old copy when the repository cannot be reached', async () => {
    await fs.rename(repo, `${repo}-away`);

    await expect(createRegistry().fetch('one')).rejects.toThrow();

    expect(await fs.readFile(join(checkout, 'one.prs'), 'utf-8')).toBe('old');
    expect(await new GitCacheManager({ cacheDir }).list()).toHaveLength(1);
  });

  it('does not clone when another program uses the old copy', async () => {
    await publish('new');
    const registry = createRegistry();
    const target = internals(registry);
    vi.spyOn(target, 'cloneIntoCache').mockRejectedValue(
      new FolderInUseError(checkout, new Error('EBUSY'))
    );
    const clone = vi.spyOn(target, 'clone');

    await expect(registry.fetch('one')).rejects.toThrow('another program uses it');

    expect(target.cloneIntoCache).toHaveBeenCalledTimes(1);
    expect(clone).not.toHaveBeenCalled();
    expect(await fs.readFile(join(checkout, 'one.prs'), 'utf-8')).toBe('old');
  });
});
