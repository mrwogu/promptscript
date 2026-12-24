import { describe, expect, it } from 'vitest';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GitCacheManager } from '../git-cache-manager.js';
import {
  assertGitRef,
  GitRefNameError,
  GitRegistry,
  validateRemoteAccess,
} from '../git-registry.js';

const url = 'https://host.invalid/org/repo';

describe('assertGitRef', () => {
  it.each([
    '',
    '-b',
    '--upload-pack=x',
    '+main',
    '.',
    '..',
    'a/../b',
    'a/./b',
    './a',
    'a//b',
    '/a',
    'a/',
    String.raw`a\b`,
    'a b',
    'a\u0001b',
    'a:b',
    '^1.0.0',
    '~1.0',
    'a*',
    'a?',
    'a[0]',
    'a@{1}',
  ])('should refuse %j', (ref) => {
    expect(() => assertGitRef(ref, url)).toThrow(GitRefNameError);
  });

  it.each([undefined, 'main', 'v1.0.0', 'feature/x', 'user/x@fix', 'my_branch', '1.x', '.hidden'])(
    'should accept %s',
    (ref) => {
      expect(() => assertGitRef(ref, url)).not.toThrow();
    }
  );
});

describe('GitRefNameError', () => {
  it.each(['^1.0.0', '~1.2.0', '>=1.0.0 <2.0.0'])('should name prs lock for %s', (ref) => {
    expect(() => assertGitRef(ref, url)).toThrow('Run `prs lock` to resolve a version range.');
  });

  it('should not name prs lock for another name', () => {
    expect(new GitRefNameError('-x', url).message).not.toContain('prs lock');
  });
});

describe('a version which is no ref name', () => {
  const registry = new GitRegistry({ url, cacheDir: join(tmpdir(), 'prs-no-such-cache') });

  it.each(['--upload-pack=x', '../../outside', 'a//b'])(
    'should stop fetch of the version %s before Git',
    async (version) => {
      await expect(registry.fetch(`base@${version}`)).rejects.toThrow('Invalid Git ref');
    }
  );

  it('should be reported by the check of a remote', async () => {
    const validation = await validateRemoteAccess(url, '-x');

    expect(validation).toMatchObject({ accessible: false });
    expect(validation.error).toContain('Invalid Git ref "-x"');
  });
});

describe('GitCacheManager.getCachePath', () => {
  const cache = new GitCacheManager({ cacheDir: '/cache/git' });

  it('should stay in the cache folder', () => {
    expect(
      cache.getCachePath(url, 'feature/x').startsWith(join('/cache/git', 'host.invalid'))
    ).toBe(true);
  });

  it('should refuse a ref which leaves the cache folder', () => {
    expect(() => cache.getCachePath(url, '../../../../outside')).toThrow('would leave the cache');
  });
});
