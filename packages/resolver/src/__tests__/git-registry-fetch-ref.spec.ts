/**
 * A ref which `git clone --branch` cannot name, with real Git and a local repository.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { getGitCommand } from '../git-executable.js';
import {
  assertGitRef,
  GitRefNameError,
  GitRefNotFoundError,
  GitRegistry,
  validateRemoteAccess,
} from '../git-registry.js';

describe.each(['sha1', 'sha256'])('GitRegistry refs of a %s repository', (format) => {
  let root: string;
  let cacheDir: string;
  let url: string;
  /** The commit of each ref, with its name as the content of `a.prs`. */
  const commits: Record<string, string> = {};

  const run = (directory: string, ...args: string[]): string =>
    execFileSync(getGitCommand(), ['-C', directory, ...args], { stdio: 'pipe' })
      .toString()
      .trim();
  const git = (...args: string[]): string => run(join(root, 'work'), ...args);

  const commit = async (name: string): Promise<void> => {
    await fs.writeFile(join(root, 'work', 'a.prs'), name);
    git('add', '.');
    git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-m', name);
    commits[name] = git('rev-parse', 'HEAD');
  };

  const fetchAt = (ref: string): Promise<string> =>
    new GitRegistry({ url, ref, cacheDir }).fetch('a.prs');

  /** Whether the clone of the cache has the object. */
  const hasObject = async (object: string): Promise<boolean> => {
    const [clone] = await fs.readdir(cacheDir);
    try {
      run(join(cacheDir, clone!), 'cat-file', '-e', object);
      return true;
    } catch {
      return false;
    }
  };

  beforeAll(async () => {
    root = await fs.mkdtemp(join(tmpdir(), 'prs-fetch-ref-'));
    run(root, 'init', '--initial-branch=main', `--object-format=${format}`, 'work');
    await commit('old');
    git('tag', 'v1.0.0');
    git('checkout', '-b', 'side');
    await commit('side');
    git('checkout', 'main');
    await commit('main');
    url = pathToFileURL(join(root, 'work')).href;
  });

  afterAll(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  beforeEach(async () => {
    cacheDir = await fs.mkdtemp(join(root, 'cache-'));
  });

  it.each([
    ['a branch', 'side', 'side'],
    ['a tag', 'v1.0.0', 'old'],
  ])('reads %s', async (_name, ref, content) => {
    await expect(fetchAt(ref)).resolves.toBe(content);
  });

  it.runIf(format === 'sha1')(
    'reports a missing full hash as not found before a lock',
    async () => {
      const missing = 'a'.repeat(40);

      await expect(validateRemoteAccess(url, missing)).resolves.toEqual({
        accessible: false,
        error: `Git ref not found: ${missing} in ${url}`,
      });
    }
  );

  it.each(['HEAD', 'refs/heads/main'])('reads %s', async (ref) => {
    await expect(fetchAt(ref)).resolves.toBe('main');
  });

  it.each(['old', 'side'])('reads the full hash of %s without the default branch', async (name) => {
    await expect(fetchAt(commits[name]!)).resolves.toBe(name);

    await expect(hasObject(commits['main']!)).resolves.toBe(false);
  });

  it.each([
    ['a short hash', () => commits['side']!.slice(0, 8)],
    ['a missing ref', () => 'no-such-ref'],
    ['a missing full hash', () => 'a'.repeat(commits['side']!.length)],
  ])('reports %s as not found', async (_name, ref) => {
    await expect(fetchAt(ref())).rejects.toThrow(GitRefNotFoundError);
  });
});

describe('GitRegistry refs which are not a name', () => {
  const url = 'https://git.invalid/org/repo.git';
  let root: string;

  beforeAll(async () => {
    root = await fs.mkdtemp(join(tmpdir(), 'prs-ref-name-'));
  });

  afterAll(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it.each(['^1.0.0', '~1.0.0', '>=1.0.0 <2.0.0'])('names prs lock for the range %s', (ref) => {
    expect(() => assertGitRef(ref, url)).toThrow('Run `prs lock` to resolve a version range.');
  });

  it.each(['', '-n', 'a..b'])('does not name prs lock for %j', (ref) => {
    expect(() => assertGitRef(ref, url)).toThrow(/commit hash\.$/);
  });

  it.each([
    '',
    '-n',
    '--depth=5',
    '+side',
    'side:',
    'refs/heads/*',
    '^1.0.0',
    '~1.0',
    'main?',
    'a[b',
    String.raw`a\b`,
    'a..b',
    'main@{1}',
    'two words',
    'line\nbreak',
    'bell\u0007',
  ])('refuses %j before Git runs', async (ref) => {
    const registry = new GitRegistry({ url, ref, cacheDir: join(root, 'cache') });
    const target = join(root, 'target');

    for (const run of [
      () => registry.getCommitHash(),
      () => registry.cloneAtTag(url, ref, target),
      () => registry.cloneSparse(url, ref, target, 'skills'),
      () => registry.checkoutCommit(target, ref),
    ]) {
      await expect(run()).rejects.toThrow(GitRefNameError);
    }
    await expect(validateRemoteAccess(url, ref)).resolves.toEqual({
      accessible: false,
      error: expect.stringContaining(`Invalid Git ref ${JSON.stringify(ref)}`),
    });
    await expect(fs.readdir(root)).resolves.toEqual([]);
  });
});

describe('GitRegistry in a cache folder inside a repository', () => {
  let outer: string;

  /** Every file of the outer repository, with its content. */
  const snapshot = async (): Promise<Record<string, string>> => {
    const entries = await fs.readdir(join(outer, '.git'), { recursive: true, withFileTypes: true });
    const files = entries
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name));
    return Object.fromEntries(
      await Promise.all(files.map(async (file) => [file, await fs.readFile(file, 'base64')]))
    );
  };

  beforeAll(async () => {
    outer = await fs.mkdtemp(join(tmpdir(), 'prs-outer-repo-'));
    execFileSync(getGitCommand(), ['init', outer], { stdio: 'pipe' });
    await fs.mkdir(join(outer, 'cache', 'entry'), { recursive: true });
    await fs.symlink(join(outer, 'cache', 'entry'), `${outer}-link`, 'junction');
    vi.stubEnv('GIT_CEILING_DIRECTORIES', tmpdir());
  });

  afterAll(async () => {
    vi.unstubAllEnvs();
    await fs.rm(`${outer}-link`, { force: true });
    await fs.rm(outer, { recursive: true, force: true });
  });

  it.each([
    ['a folder', () => join(outer, 'cache', 'entry')],
    ['a link to a folder', () => `${outer}-link`],
  ])('does not use it for %s without its own repository', async (_name, folder) => {
    const before = await snapshot();
    const registry = new GitRegistry({ url: 'https://git.invalid/org/repo.git' });

    await expect(registry.checkoutCommit(folder(), 'a'.repeat(40))).rejects.toThrow(
      'not in a git directory'
    );

    await expect(snapshot()).resolves.toEqual(before);
  });
});
