import { describe, expect, it } from 'vitest';
import { expandAlias, findFallbackUrl, findRegistryEntry } from '../alias-resolver.js';
import {
  assertWholeUserPart,
  getCacheKey,
  normalizeGitUrl,
  repositoryAddress,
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
  it.each(['https://u:pw/x@host.example/a', 'HTTPS://u:pw/x@host.example/o/r'])(
    'should refuse %s without showing the user part',
    (url) => {
      expect(() => assertWholeUserPart(url)).toThrow(/URL: https:\/\/host\.example/i);
    }
  );

  it.each([
    'https://u:pw@host.example/o/r',
    'https://host.example:8443/o/r',
    'https://host.example/o/r@main',
    'https://token@host.example/o/r',
    'git@host.example:org/repo',
    'file:///srv/@scope/repo',
  ])('should accept %s', (url) => {
    expect(() => assertWholeUserPart(url)).not.toThrow();
  });
});
