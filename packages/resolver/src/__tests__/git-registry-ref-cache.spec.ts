import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { basename, join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { GitRegistry } from '../git-registry.js';
import { RegistryCache } from '../registry-cache.js';
import { Resolver } from '../resolver.js';

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t.invalid', ...args], {
    cwd,
    encoding: 'utf-8',
    stdio: 'pipe',
    env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
  });
}

/** The name `replaceFolder` gives a folder which it moves away. */
function oldFolderName(folder: string): string {
  const key = createHash('sha256').update(basename(folder)).digest('hex').slice(0, 8);
  return `.prs-old-${key}-1`;
}

describe('GitRegistry cache of a file:// repository', () => {
  let root: string;

  beforeAll(async () => {
    root = await fs.mkdtemp(join(tmpdir(), 'prs-ref-cache-'));
    const repo = join(root, 'repo');
    await fs.mkdir(repo);
    git(repo, 'init', '-b', 'main');
    for (const tag of ['v1.0.0', 'v1.1.0']) {
      await fs.writeFile(join(repo, 'file.prs'), tag);
      await fs.writeFile(
        join(repo, 'standards.prs'),
        `@meta { id: "standards" syntax: "1.0.0" }\n@context {\n  """\n  ${tag}\n  """\n}\n`
      );
      git(repo, 'add', '.');
      git(repo, 'commit', '-m', tag);
      git(repo, 'tag', tag);
    }
  });

  afterAll(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it('returns the content of the ref that is asked for', async () => {
    const url = pathToFileURL(join(root, 'repo')).href;
    const contentAt = async (ref: string): Promise<string> =>
      new GitRegistry({ url, ref, cacheDir: join(root, 'cache') }).fetch('file.prs');

    expect(await contentAt('v1.0.0')).toBe('v1.0.0');
    expect(await contentAt('v1.1.0')).toBe('v1.1.0');
  });

  it('clones a registry again for another locked commit', { timeout: 30_000 }, async () => {
    const url = pathToFileURL(join(root, 'repo')).href;
    const project = join(root, 'project.prs');
    await fs.writeFile(project, '@meta { id: "p" syntax: "1.0.0" }\n@use @acme/standards\n');
    const cacheDir = join(root, 'locked-resolver');
    const resolveAt = async (tag: string): Promise<string> => {
      const commit = git(join(root, 'repo'), 'rev-parse', tag).trim();
      const resolver = new Resolver({
        registryPath: root,
        localPath: root,
        registries: { '@acme': url },
        cacheDir,
        cache: false,
        lockfile: {
          version: 1,
          dependencies: { [url]: { version: 'latest', commit, integrity: 'sha256-test' } },
        },
      });
      const result = await resolver.resolve(project);
      expect(result.errors).toEqual([]);
      return JSON.stringify(result.ast);
    };

    expect(await resolveAt('v1.0.0')).toContain('v1.0.0');
    expect(await resolveAt('v1.1.0')).toContain('v1.1.0');
    const cached = new RegistryCache(cacheDir).getCachePath(url, 'latest');
    expect(git(cached, 'rev-parse', 'HEAD')).toBe(git(join(root, 'repo'), 'rev-parse', 'v1.1.0'));
  });

  describe('when it is cloned again', { timeout: 30_000 }, () => {
    const commitOf = (tag: string): string => git(join(root, 'repo'), 'rev-parse', tag).trim();
    const createRegistry = (name: string, ttl?: number): GitRegistry =>
      new GitRegistry({
        url: pathToFileURL(join(root, 'repo')).href,
        ref: 'v1.1.0',
        cacheDir: join(root, name),
        cache: { enabled: true, ttl },
      });
    const read = (folder: string): Promise<string> =>
      fs.readFile(join(folder, 'file.prs'), 'utf-8');

    it('puts the locked commit in the cache', async () => {
      const registry = createRegistry('locked');
      await registry.fetch('file.prs');

      const folder = await registry.cloneAtCommit(commitOf('v1.0.0'));

      expect(await read(folder)).toBe('v1.0.0');
      expect(await fs.readdir(join(root, 'locked'))).toHaveLength(1);
    });

    it('refreshes a copy which was cached before the clock went back', async () => {
      const registry = createRegistry('clock');
      const folder = await registry.cloneAtCommit(commitOf('v1.0.0'));
      const file = join(folder, '.prs-cache-meta.json');
      const metadata = JSON.parse(await fs.readFile(file, 'utf-8')) as Record<string, unknown>;
      await fs.writeFile(
        file,
        JSON.stringify({ ...metadata, lastUpdated: Date.now() + 60 * 60 * 1000 })
      );

      await registry.refresh();

      expect(await read(folder)).toBe('v1.1.0');
    });

    it.each(['cloneAtCommit', 'refresh', 'fetch'] as const)(
      'keeps the cached copy when %s cannot reach the repository',
      async (method) => {
        const registry = createRegistry(`offline-${method}`, method === 'fetch' ? -1 : undefined);
        const folder = await registry.cloneAtCommit(commitOf('v1.1.0'));
        await fs.rename(join(root, 'repo'), join(root, 'away'));
        try {
          const failed = {
            cloneAtCommit: () => registry.cloneAtCommit('a'.repeat(40)),
            refresh: () => registry.refresh(),
            fetch: () => registry.fetch('file.prs'),
          }[method]();

          await expect(failed).rejects.toThrow('file:///');
        } finally {
          await fs.rename(join(root, 'away'), join(root, 'repo'));
        }
        expect(await read(folder)).toBe('v1.1.0');
        expect(await fs.readdir(join(root, `offline-${method}`))).toHaveLength(1);
      }
    );

    it.each(['fetch', 'cloneAtCommit'] as const)(
      'takes back the copy of a stopped run (%s)',
      async (method) => {
        const cache = join(root, `stopped-${method}`);
        const registry = createRegistry(`stopped-${method}`);
        const folder = await registry.cloneAtCommit(commitOf('v1.1.0'));
        await fs.rename(folder, join(cache, oldFolderName(folder)));
        const commit = commitOf('v1.1.0');
        await fs.rename(join(root, 'repo'), join(root, 'away'));

        try {
          await (method === 'fetch' ? registry.fetch('file.prs') : registry.cloneAtCommit(commit));
        } finally {
          await fs.rename(join(root, 'away'), join(root, 'repo'));
        }
        expect(await read(folder)).toBe('v1.1.0');
        expect(await fs.readdir(cache)).toHaveLength(1);
      }
    );

    it('serves parallel runs', async () => {
      const runs = Array.from({ length: 4 }, () => createRegistry('parallel'));

      const contents = await Promise.all(runs.map((registry) => registry.fetch('file.prs')));
      const folders = await Promise.all(
        runs.map((registry) => registry.cloneAtCommit(commitOf('v1.0.0')))
      );

      expect(contents).toEqual(Array(4).fill('v1.1.0'));
      expect(await read(folders[0]!)).toBe('v1.0.0');
      expect(await fs.readdir(join(root, 'parallel'))).toHaveLength(1);
    });
  });
});
