/**
 * A ref which `git clone --branch` cannot name, with real Git and a local repository.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { getGitCommand } from '../git-executable.js';
import { GitRefNotFoundError, GitRegistry } from '../git-registry.js';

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

  it.each(['old', 'side'])('reads the full hash of %s without the default branch', async (name) => {
    await expect(fetchAt(commits[name]!)).resolves.toBe(name);

    await expect(hasObject(commits['main']!)).resolves.toBe(false);
  });

  it.each([
    ['a short hash', () => commits['side']!.slice(0, 8)],
    ['a missing ref', () => 'no-such-ref'],
  ])('reports %s as not found', async (_name, ref) => {
    await expect(fetchAt(ref())).rejects.toThrow(GitRefNotFoundError);
  });
});
