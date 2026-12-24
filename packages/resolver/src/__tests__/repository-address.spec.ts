import { describe, expect, it } from 'vitest';
import { expandAlias, findFallbackUrl, findRegistryEntry } from '../alias-resolver.js';
import {
  assertWholeUserPart,
  getCacheKey,
  normalizeGitUrl,
  repositoryAddress,
  shownRepoUrl,
} from '../git-url-utils.js';
import { stripLockfileCredentials } from '../lock-credentials.js';
import { RegistryCache } from '../registry-cache.js';

describe('repositoryAddress', () => {
  it.each([
    'github.com/org/repo',
    'git.example.com:8443/group/sub/repo',
    'token@github.com/org/repo',
  ])('should add https:// to %s', (url) => {
    expect(repositoryAddress(url)).toBe(`https://${url}`);
  });

  it.each([
    'https://github.com/org/repo',
    'http://git.example.com/org/repo',
    'file:///srv/repo.git',
    'ssh://git@github.com/org/repo',
    'git@github.com:org/repo',
    'github.com:org/repo',
    './repos/base',
    '/srv/repo.git',
    'github.com',
  ])('should leave %s as written', (url) => {
    expect(repositoryAddress(url)).toBe(url);
  });
});

describe('an address without https://', () => {
  const bare = 'github.com/org/repo';
  const full = `https://${bare}`;

  it('should name the same repository everywhere', () => {
    const cache = new RegistryCache('/cache');

    expect(normalizeGitUrl(bare)).toBe(normalizeGitUrl(full));
    expect(getCacheKey(bare, 'main')).toBe(getCacheKey(full, 'main'));
    expect(cache.getCachePath(bare, 'v1.0.0')).toBe(cache.getCachePath(full, 'v1.0.0'));
  });

  it.each([bare, `user:secret@${bare}`])(
    'should keep the form of the lockfile name %s without its user part',
    (url) => {
      const dependency = { version: 'v1.0.0', commit: 'a'.repeat(40), integrity: 'sha256-' };

      const stored = stripLockfileCredentials({ version: 1, dependencies: { [url]: dependency } });

      expect(Object.keys(stored.dependencies)).toEqual([bare]);
    }
  );

  it('should expand an alias to the address with https://', () => {
    const registries = { '@a': { url: bare, fallbackUrl: 'gitlab.com/org/repo', timeout: 5 } };

    expect(expandAlias('@a/x', registries)).toMatchObject({
      repoUrl: full,
      fallbackUrl: 'https://gitlab.com/org/repo',
    });
    expect(findFallbackUrl(full, registries)).toBe('https://gitlab.com/org/repo');
    expect(findRegistryEntry(full, registries)?.timeout).toBe(5);
  });
});

describe('assertWholeUserPart', () => {
  it.each([
    'https://u:pw/x@host.example/a',
    'HTTPS://u:pw/x@host.example/o/r',
    'https://some.user:12/x@host.example/o/r',
    'some.user:12/x@host.example/o/r',
    'u:pw/x@host.example/o/r',
    'https://tok/en@host.example/o/r',
    'tok/en@host.example/o/r',
    'git://u:pw/x@host.example/o/r',
    'ssh://u:pw/x@host.example/o/r',
    'https://u:p@ss/w@host.example/o/r',
    'https://u:p/w@ss@host.example/o/r',
    'https://u:p#w@host.example/o/r',
    'https://u:p?w@host.example/o/r',
    'https://tok#en@host.example/o/r',
    'https://u:pw/@host.example/o/r',
  ])('should refuse %s without showing the user part', (url) => {
    expect(() => assertWholeUserPart(url)).toThrow(
      /^Invalid Git repository URL: (\(not shown|[^@]*host\.example)/
    );
  });

  it.each([
    'https://u:pw@host.example/o/r',
    'https://host.example:8443/o/r',
    'https://host.example/o/r@main',
    'https://host.example/o/r@feature/x',
    'https://host.example/@scope/x',
    'https://host.example:443/@scope/x',
    'https://host.example:8443/o/r@v1.0.0',
    'https://intranet/o/r@v1',
    'https://token@host.example/o/r',
    'https://[::1]:8443/o/r',
    'git@host.example:org/repo',
    'git@host.example:org/repo@v1.0.0',
    'ssh://git@host.example:22/o/r',
    'host.example/o/r/@scope/x',
    'file:///srv/@scope/repo',
    './repos/me@host.example/r',
    String.raw`C:\repos\me@host.example\r`,
    '@company/base@feature/x',
  ])('should accept %s', (url) => {
    expect(() => assertWholeUserPart(url)).not.toThrow();
  });
});

describe('shownRepoUrl', () => {
  it.each([
    'https://tok.en/x@host.example/o/r',
    'tok.en/x@host.example/o/r',
    'https://u:p@s.s/w@host.example/o/r',
  ])('should not show what stands before the last @ of %s', (url) => {
    expect(shownRepoUrl(url)).toMatch(/^(https:\/\/)?host\.example\/o\/r$/);
  });

  it.each(['https://host.example/o/r@v1.0.0', 'https://host.example/@scope/x'])(
    'should show %s as it is',
    (url) => {
      expect(shownRepoUrl(url)).toBe(url);
    }
  );
});
