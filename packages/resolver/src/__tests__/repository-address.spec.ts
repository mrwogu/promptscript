import { describe, expect, it } from 'vitest';
import { expandAlias, findFallbackUrl, findRegistryEntry } from '../alias-resolver.js';
import {
  assertWholeUserPart,
  getCacheKey,
  normalizeGitUrl,
  repositoryAddress,
  redactRepoUrl,
  assertRepositoryAddress,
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

/** Refused: the user part stands where the host and the port do. */
const refused = [
  'https://u:pw/x@host.example/a',
  'HTTPS://u:pw/x@host.example/o/r',
  'git://u:pw/x@host.example/o/r',
  'ssh://u:pw/x@host.example/o/r',
  'https://u:p@ss:w/d@host.example/o/r',
  'https://u:pw/@host.example/o/r',
  'https://u:p#w@host.example/o/r',
  'https://u:p?w@host.example/o/r',
  'https://tok#en@host.example/o/r',
];

/** Accepted, and shortened in messages: it may hold a part of a user name or a token. */
const hidden = [
  'https://some.user:12/x@host.example/o/r',
  'some.user:12/x@host.example/o/r',
  'u:pw/x@host.example/o/r',
  'https://tok/en@host.example/o/r',
  'tok/en@host.example/o/r',
  'https://tok.x/y@intranet/o/r',
  'https://u:p@ss/w@host.example/o/r',
  'https://u:p@s.s/w@host.example/o/r',
  'https://tok.en/x@host.example/o/r',
  'https://intranet/a@b/x',
  'https://intranet/@scope.name/x',
  'https://host.example:443/@scope/x',
  'work:org/a@b/r',
  'git@host.example:a@b.com/x',
];

/** Accepted, and shown as they are. */
const shown = [
  'https://u:pw@host.example/o/r',
  'https://host.example:8443/o/r',
  'https://host.example/o/r@main',
  'https://host.example/o/r@v1.2.0.git',
  'https://host.example/@scope/x',
  'https://host.example/@scope.name',
  'https://intranet/o/r@v1',
  'https://token@host.example/o/r',
  'https://[::1]:8443/o/r',
  'https://github.com/o/r/a@b.md',
  'github.com/o/r/skills/a@b.md',
  'git@host.example:org/repo',
  'git@gitlab.corp:2024/repo',
  'ssh://git@host.example/a@b/r',
  'https://[::1]/o/r',
  'git@[::1]:o/r',
  'ssh://git@intranet/a@b.com/x',
  'ssh://git@host.example:22/o/r',
  'host.example/o/r/@scope/x',
  'file:///srv/a@b.com/x',
  '/srv/repos/a@b.com/x',
  './repos/me@host.example/r',
  '~/repos/a@b.com/x',
  String.raw`C:\repos\a@b.com\r`,
  'd:/repos/a@b.com/r',
  '@company/base@feature/x',
];

describe('assertWholeUserPart', () => {
  it.each(refused)('should refuse %s without showing the user part', (url) => {
    expect(() => assertWholeUserPart(url)).toThrow(
      /^Invalid Git repository URL: (\(not shown|[^@]*host\.example)/
    );
  });

  it.each([...hidden, ...shown])('should accept %s', (url) => {
    expect(() => assertWholeUserPart(url)).not.toThrow();
  });
});

describe('redactRepoUrl of a URL with "@" in its path', () => {
  it.each(refused.concat(hidden))('should not show what stands before the last @ of %s', (url) => {
    expect(redactRepoUrl(url)).not.toMatch(/@|pw|tok|some\.user/);
  });

  it.each(shown.filter((url) => !/:\/\/(token|u:pw)@|^ssh:\/\/git@/.test(url)))(
    'should show %s',
    (url) => {
      expect(redactRepoUrl(url)).toBe(url);
    }
  );
});

describe('redactRepoUrl of the SSH user git', () => {
  it('should not shorten the address', () => {
    expect(redactRepoUrl('ssh://git@intranet/a@b.com/x')).toBe('ssh://intranet/a@b.com/x');
  });
});

describe('repositoryAddress of the SSH form', () => {
  it.each([
    'git@host.example:a@b.com/x',
    'me@host.example:@scope.name/x',
    'git@gitlab.corp:2024/repo',
    'git@gitlab.corp:2024/group/repo',
    'me@host.example:2024/repo',
  ])('should keep %s as written', (url) => {
    expect(repositoryAddress(url)).toBe(url);
  });
});

describe('assertRepositoryAddress', () => {
  it.each([
    '-u',
    '--upload-pack=touch x;:',
    '--exec=x:y',
    '--config=core.sshCommand=x;a:b',
    'ext::sh -c x',
    'zz::whatever',
    'http::https://host.example/r',
    'EXT::sh',
    '1abc::x',
  ])('should refuse %s', (url) => {
    expect(() => assertRepositoryAddress(url)).toThrow(/^Invalid Git repository URL: /);
  });

  it.each(shown.concat(hidden))('should accept %s', (url) => {
    expect(() => assertRepositoryAddress(url)).not.toThrow();
  });
});

describe('a password in an address without a scheme', () => {
  it.each(['git@bot:pw@host.example:o/r', 'bot:pw@host.example:o/r'])(
    'should be refused with a way to log in, without the address: %s',
    (url) => {
      const check = (): void => assertRepositoryAddress(url);

      expect(check).toThrow(/SSH key, or an https:\/\/ URL with `auth\.tokenEnvVar`/);
      expect(check).not.toThrow(/bot|pw|host\.example/);
    }
  );

  it.each([
    'bot:pw@host.example/o/r',
    'bot:pw@host.example:8443/o/r',
    'bot@corp.example@host.example:o/r',
    'me@host.example:@scope/x',
    'git@host.example:o/r@v1',
    '[git@host.example:22]:o/r',
    'https://bot:pw@host.example:8443/o/r',
  ])('should not be seen in %s, which works', (url) => {
    expect(() => assertRepositoryAddress(url)).not.toThrow();
  });
});

describe('redactRepoUrl of one URL with a space', () => {
  it('should not show what stands before the last @', () => {
    expect(redactRepoUrl('https://tok/a b@host.example/o/r')).not.toContain('a b');
  });
});
