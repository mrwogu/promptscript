import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  GitRefNotFoundError,
  GitRegistry,
  isSemverRange,
  versionSatisfiesRange,
} from '../git-registry.js';

describe('a range with a version which is not full', () => {
  it.each([
    ['^1', '1.0.0', true],
    ['^1', '2.0.0', false],
    ['^1.2', '1.1.9', false],
    ['^0.2', '0.2.9', true],
    ['^0.2', '0.3.0', false],
    ['^0.0', '0.0.9', true],
    ['^0', '0.9.0', true],
    ['~1', '1.9.0', true],
    ['~1.2', '1.2.9', true],
    ['~1.2', '1.3.0', false],
    ['>=1.2', '1.2.0', true],
    ['>1.2', '1.2.9', false],
    ['>1.2', '1.3.0', true],
    ['<=1.2', '1.2.9', true],
    ['<1.2', '1.2.0', false],
    ['=1.2', '1.2.5', true],
    ['1.2', '1.2.5', true],
    ['1.2', '1.3.0', false],
    ['>=1 <2', '1.5.0', true],
    ['^1', '1.5.0-beta.1', false],
  ])('should say for %s and %s: %s', (range, version, matches) => {
    expect(isSemverRange(range)).toBe(true);
    expect(versionSatisfiesRange(version, range)).toBe(matches);
  });
});

describe('a text which is no range', () => {
  it.each(['^main', '~next', '>=stable', '>=1\n<2', 'feature/1.x'])(
    'should not match a version: %j',
    (range) => {
      expect(isSemverRange(range)).toBe(false);
      expect(versionSatisfiesRange('1.0.0', range)).toBe(false);
    }
  );
});

describe('the version of a Git repository', () => {
  let repository: string;
  let url: string;

  beforeAll(async () => {
    repository = await mkdtemp(join(tmpdir(), 'prs-versions-'));
    const git = (...args: string[]): void => {
      execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t.invalid', ...args], {
        cwd: repository,
        stdio: 'pipe',
      });
    };
    git('init', '--quiet', '--initial-branch=main');
    git('commit', '--quiet', '--allow-empty', '-m', 'c');
    for (const tag of ['v1.0.0', '1.0.0', 'v1.1.0-beta.2', 'v1.1.0-beta.10', 'v2.0.0']) {
      git('tag', tag);
    }
    git('branch', 'v3');
    url = pathToFileURL(repository).href;
  });

  afterAll(async () => {
    await rm(repository, { recursive: true, force: true });
  });

  const find = (version: string): Promise<string | null> =>
    new GitRegistry({ url }).resolveVersion(url, version);

  it.each([
    ['1.0.0', '1.0.0'],
    ['v1.0.0', 'v1.0.0'],
    ['^1.1.0-beta.1', 'v1.1.0-beta.10'],
    ['*', 'v2.0.0'],
    ['v3', 'v3'],
    ['3.0.0', null],
    ['^3.0.0', null],
  ])('should take for %s: %s', async (version, expected) => {
    expect(await find(version)).toBe(expected);
  });

  it('should refuse a version which the repository does not have', async () => {
    const registry = new GitRegistry({ url });

    await expect(registry.findVersion('^1.1.0-beta.1')).resolves.toBe('v1.1.0-beta.10');
    await expect(registry.findVersion('3.0.0')).rejects.toBeInstanceOf(GitRefNotFoundError);
  });

  it.each([undefined, { type: 'token' as const, token: 'made-up-token' }])(
    'should ask the fallback address when the first one fails, with auth %o',
    async (auth) => {
      const missing = pathToFileURL(join(repository, 'missing')).href;
      const registry = new GitRegistry({ url: missing, ...(auth && { auth }) });

      await expect(registry.findVersion('v2.0.0', missing, url)).resolves.toBe('v2.0.0');
      await expect(registry.findVersion('v2.0.0')).rejects.toThrow();
    }
  );

  it('should take a stable tag for a range which names no pre-release', async () => {
    expect(['1.0.0', 'v1.0.0']).toContain(await find('^1.0.0'));
    expect(versionSatisfiesRange('v1.1.0-beta.2', '^1.0.0')).toBe(false);
  });
});
