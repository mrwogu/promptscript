import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { GitRegistry } from '../git-registry.js';

function git(cwd: string, ...args: string[]): void {
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t.invalid', ...args], {
    cwd,
    stdio: 'ignore',
    env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
  });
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
});
