import { describe, it, expect } from 'vitest';
import {
  isGitUrl,
  parseGitUrl,
  normalizeGitUrl,
  buildAuthenticatedUrl,
  getCacheKey,
  parseVersionedPath,
  isKnownGitHost,
  getWebUrl,
  redactUrl,
  redactRepoUrl,
  cacheIdentity,
} from '../git-url-utils.js';

describe('git-url-utils', () => {
  describe('isGitUrl', () => {
    it('should detect HTTPS GitHub URLs', () => {
      expect(isGitUrl('https://github.com/org/repo.git')).toBe(true);
      expect(isGitUrl('https://github.com/org/repo')).toBe(true);
    });

    it('should detect HTTPS GitLab URLs', () => {
      expect(isGitUrl('https://gitlab.com/org/repo.git')).toBe(true);
      expect(isGitUrl('https://gitlab.com/org/repo')).toBe(true);
    });

    it('should detect SSH URLs', () => {
      expect(isGitUrl('git@github.com:org/repo.git')).toBe(true);
      expect(isGitUrl('git@github.com:org/repo')).toBe(true);
      expect(isGitUrl('git@gitlab.com:org/repo.git')).toBe(true);
    });

    it('should detect git:// protocol URLs', () => {
      expect(isGitUrl('git://github.com/org/repo.git')).toBe(true);
    });

    it('should reject non-Git URLs', () => {
      expect(isGitUrl('https://example.com/api')).toBe(false);
      expect(isGitUrl('https://example.com/some/path')).toBe(false);
      expect(isGitUrl('http://localhost:3000')).toBe(false);
    });

    it('should accept unknown hosts with .git suffix', () => {
      expect(isGitUrl('https://custom-git.example.com/org/repo.git')).toBe(true);
    });

    it('should reject malformed URLs', () => {
      expect(isGitUrl('not-a-url')).toBe(false);
      expect(isGitUrl('')).toBe(false);
      expect(isGitUrl('git@')).toBe(false);
    });
  });

  describe('parseGitUrl', () => {
    it('should parse HTTPS URLs', () => {
      const parsed = parseGitUrl('https://github.com/org/repo.git');
      expect(parsed).toEqual({
        original: 'https://github.com/org/repo.git',
        protocol: 'https',
        host: 'github.com',
        owner: 'org',
        repo: 'repo',
      });
    });

    it('should parse HTTPS URLs without .git suffix', () => {
      const parsed = parseGitUrl('https://github.com/org/repo');
      expect(parsed).toEqual({
        original: 'https://github.com/org/repo',
        protocol: 'https',
        host: 'github.com',
        owner: 'org',
        repo: 'repo',
      });
    });

    it('should parse HTTPS URLs with port', () => {
      const parsed = parseGitUrl('https://git.example.com:8443/org/repo.git');
      expect(parsed).toEqual({
        original: 'https://git.example.com:8443/org/repo.git',
        protocol: 'https',
        host: 'git.example.com',
        owner: 'org',
        repo: 'repo',
        port: 8443,
      });
    });

    it('should parse SSH URLs', () => {
      const parsed = parseGitUrl('git@github.com:org/repo.git');
      expect(parsed).toEqual({
        original: 'git@github.com:org/repo.git',
        protocol: 'ssh',
        host: 'github.com',
        owner: 'org',
        repo: 'repo',
      });
    });

    it('should parse git:// protocol URLs', () => {
      const parsed = parseGitUrl('git://github.com/org/repo.git');
      expect(parsed).toEqual({
        original: 'git://github.com/org/repo.git',
        protocol: 'git',
        host: 'github.com',
        owner: 'org',
        repo: 'repo',
      });
    });

    it('should return null for invalid URLs', () => {
      expect(parseGitUrl('not-a-url')).toBeNull();
      expect(parseGitUrl('https://example.com')).toBeNull();
      expect(parseGitUrl('git@github.com')).toBeNull();
    });

    it('should handle HTTP URLs', () => {
      const parsed = parseGitUrl('http://github.com/org/repo.git');
      expect(parsed?.protocol).toBe('https'); // HTTP is treated as HTTPS in pattern
    });
  });

  describe('normalizeGitUrl', () => {
    it('should normalize SSH to HTTPS', () => {
      expect(normalizeGitUrl('git@github.com:org/repo.git')).toBe(
        'https://github.com/org/repo.git'
      );
    });

    it('should normalize git:// to HTTPS', () => {
      expect(normalizeGitUrl('git://github.com/org/repo.git')).toBe(
        'https://github.com/org/repo.git'
      );
    });

    it('should add .git suffix if missing', () => {
      expect(normalizeGitUrl('https://github.com/org/repo')).toBe(
        'https://github.com/org/repo.git'
      );
    });

    it('should preserve port in normalized URL', () => {
      expect(normalizeGitUrl('https://git.example.com:8443/org/repo.git')).toBe(
        'https://git.example.com:8443/org/repo.git'
      );
    });

    it('should return original for invalid URLs', () => {
      expect(normalizeGitUrl('not-a-url')).toBe('not-a-url');
    });
  });

  describe('buildAuthenticatedUrl', () => {
    it('should add token to HTTPS URL', () => {
      expect(buildAuthenticatedUrl('https://github.com/org/repo.git', 'token123')).toBe(
        'https://token123@github.com/org/repo.git'
      );
    });

    it('should preserve port in authenticated URL', () => {
      expect(buildAuthenticatedUrl('https://git.example.com:8443/org/repo.git', 'token123')).toBe(
        'https://token123@git.example.com:8443/org/repo.git'
      );
    });

    it('should not modify SSH URLs', () => {
      expect(buildAuthenticatedUrl('git@github.com:org/repo.git', 'token123')).toBe(
        'git@github.com:org/repo.git'
      );
    });

    it('should return original for invalid URLs', () => {
      expect(buildAuthenticatedUrl('not-a-url', 'token123')).toBe('not-a-url');
    });
  });

  describe('getCacheKey', () => {
    it('should generate cache key for URL', () => {
      const key = getCacheKey('https://github.com/org/repo.git');
      expect(key).toMatch(/^github\.com-org-repo-[a-f0-9]+$/);
    });

    it('should include ref in cache key', () => {
      const key = getCacheKey('https://github.com/org/repo.git', 'main');
      expect(key).toMatch(/^github\.com-org-repo-main-[a-f0-9]+$/);
    });

    it('should generate same key for same URL', () => {
      const key1 = getCacheKey('https://github.com/org/repo.git', 'main');
      const key2 = getCacheKey('https://github.com/org/repo.git', 'main');
      expect(key1).toBe(key2);
    });

    it('should generate different keys for different refs', () => {
      const key1 = getCacheKey('https://github.com/org/repo.git', 'main');
      const key2 = getCacheKey('https://github.com/org/repo.git', 'develop');
      expect(key1).not.toBe(key2);
    });

    it('should handle invalid URLs with hash fallback', () => {
      const key = getCacheKey('not-a-url');
      expect(key).toMatch(/^unknown-[a-f0-9]+$/);
    });
  });

  describe('parseVersionedPath', () => {
    it('should parse path with version', () => {
      expect(parseVersionedPath('@company/base@v1.0.0')).toEqual({
        path: '@company/base',
        version: 'v1.0.0',
      });
    });

    it('should parse path with semver version', () => {
      expect(parseVersionedPath('@company/base@1.2.3')).toEqual({
        path: '@company/base',
        version: '1.2.3',
      });
    });

    it('should parse path with prerelease version', () => {
      expect(parseVersionedPath('@company/base@v2.0.0-beta.1')).toEqual({
        path: '@company/base',
        version: 'v2.0.0-beta.1',
      });
    });

    it.each([
      ['team/@2024-x.prs', 'team/@2024-x.prs', undefined],
      ['@company/@2024', '@company/@2024', undefined],
      ['@company/base@feature/x', '@company/base', 'feature/x'],
    ])('should split %s by the rule of imports', (path, base, version) => {
      expect(parseVersionedPath(path)).toEqual({ path: base, version });
    });

    it('should handle path without version', () => {
      expect(parseVersionedPath('@company/base')).toEqual({
        path: '@company/base',
        version: undefined,
      });
    });

    it('should handle nested paths with version', () => {
      expect(parseVersionedPath('@company/team/base@v1.0.0')).toEqual({
        path: '@company/team/base',
        version: 'v1.0.0',
      });
    });

    it('should handle major-only version', () => {
      expect(parseVersionedPath('@company/base@v1')).toEqual({
        path: '@company/base',
        version: 'v1',
      });
    });
  });

  describe('isKnownGitHost', () => {
    it('should return true for known hosts', () => {
      expect(isKnownGitHost('github.com')).toBe(true);
      expect(isKnownGitHost('gitlab.com')).toBe(true);
      expect(isKnownGitHost('bitbucket.org')).toBe(true);
    });

    it('should return false for unknown hosts', () => {
      expect(isKnownGitHost('example.com')).toBe(false);
      expect(isKnownGitHost('custom-git.internal')).toBe(false);
    });
  });

  describe('getWebUrl', () => {
    it('should convert HTTPS URL to web URL', () => {
      expect(getWebUrl('https://github.com/org/repo.git')).toBe('https://github.com/org/repo');
    });

    it('should convert SSH URL to web URL', () => {
      expect(getWebUrl('git@github.com:org/repo.git')).toBe('https://github.com/org/repo');
    });

    it('should return original for invalid URLs', () => {
      expect(getWebUrl('not-a-url')).toBe('not-a-url');
    });
  });
});

describe('redactUrl', () => {
  it.each([
    ['https://bot:dummy@host.example/r', 'https://host.example/r'],
    ['https://bot:du@mmy@host.example/r', 'https://host.example/r'],
    ['https://host.example/a@b', 'https://host.example/a@b'],
    ['git@host.example:org/r', 'git@host.example:org/r'],
    ['bot:pw@host.example:7603/org/A.git', 'host.example:7603/org/A.git'],
    ['bot:p@w@host.example/org/r', 'host.example/org/r'],
    ['bot:pw@127.0.0.1/org/r', '127.0.0.1/org/r'],
    ['bot:pw@localhost/org/r', 'localhost/org/r'],
    ['url=bot:pw@gitserver:80/r', 'url=gitserver:80/r'],
    ['Failed (bot:pw@host.example/r).', 'Failed (host.example/r).'],
    ['"@x": "bot:pw@host.example/r"', '"@x": "host.example/r"'],
    ['user@host.example', 'user@host.example'],
    ['user@host.example/r', 'user@host.example/r'],
    ['user:@host.example/r', 'user:@host.example/r'],
    ['mailto:user@host.example', 'mailto:user@host.example'],
    ['@scope/pkg', '@scope/pkg'],
    ['npm:@scope/pkg', 'npm:@scope/pkg'],
    ['npm:pkg@1.0.0/file', 'npm:pkg@1.0.0/file'],
    ['github.com/org/repo@v1.0.0', 'github.com/org/repo@v1.0.0'],
  ])('redacts %s', (url, expected) => {
    expect(redactUrl(url)).toBe(expected);
  });
});

describe('getCacheKey with credentials in the URL', () => {
  it('keeps them out of the key and keeps accounts apart', () => {
    const first = getCacheKey('https://dummytoken@host.example/org/r', 'main');
    const second = getCacheKey('https://othertoken@host.example/org/r', 'main');
    const anonymous = getCacheKey('https://host.example/org/r', 'main');

    expect(first).not.toContain('dummytoken');
    expect(new Set([first, second, anonymous]).size).toBe(3);
    expect(getCacheKey('https://dummytoken@host.example/org/r', 'main')).toBe(first);
  });
});

// Passwords with characters that also end or separate words in a message.
const PASSWORDS = ['pa=ss', 'pa(ss', 'pa,ss', 'pa"ss', "pa'ss", 'pa`ss', 'pa@ss', 'p%40a%2Css'];

describe('redactRepoUrl', () => {
  it.each([...PASSWORDS, 'pa=ss,x"y', 'pa ss'])('removes the password %s', (password) => {
    for (const scheme of ['', 'https://', 'ssh://']) {
      expect(redactRepoUrl(`${scheme}bot:${password}@host.example/org/r`)).toBe(
        `${scheme}host.example/org/r`
      );
    }
  });

  it.each([
    'git@host.example:org/r',
    'git@host.example:org/r@v1',
    '@scope/pkg',
    'npm:@scope/pkg',
    'npm:pkg@1.0.0/x',
    'user@host.example/r',
    'mailto:user@host.example',
    'https://host.example/a@b',
    'key=value',
    '/local/path/a:b@host.example/r',
  ])('leaves %s as it is', (value) => {
    expect(redactRepoUrl(value)).toBe(value);
  });
});

describe('redactUrl with separators in the password', () => {
  it.each(PASSWORDS)('removes the password %s from a message', (password) => {
    for (const scheme of ['', 'https://']) {
      const url = `${scheme}bot:${password}@host.example/org/r`;

      expect(redactUrl(`Failed (${url}) at once`)).toBe(
        `Failed (${scheme}host.example/org/r) at once`
      );
      expect(redactUrl(`url=${url}`)).toBe(`url=${scheme}host.example/org/r`);
    }
  });

  it.each(['{"url":"bot:pa=ss@host.example/r"}', 'a,b,bot:pa,ss@host.example/r'])(
    'removes the password from %s',
    (text) => {
      expect(redactUrl(text)).not.toContain('ss@');
    }
  );

  it.each(['a=b,c=d', '{"to":"user@host.example/r"}', 'email=user@host.example/r'])(
    'leaves %s as it is',
    (text) => {
      expect(redactUrl(text)).toBe(text);
    }
  );
});

describe('credentials of an ssh URL and of a host without a dot', () => {
  it('keeps the cache name of an ssh URL that has a user name only', () => {
    const url = 'ssh://git@host.example/org/group/r';

    expect(cacheIdentity(url)).toEqual({ url });
  });

  it.each([
    'ssh://bot:pwsecret@host.example/org/r',
    'ssh://git@x:pwsecret@host.example/org/r',
    'ssh://git@x@host.example/org/r',
    'https://bot@host.example/org/r',
  ])('keeps %s apart by account', (url) => {
    expect(cacheIdentity(url).accountKey).toMatch(/^auth-[a-f0-9]{12}$/);
  });

  it('redacts a URL whose host has no dot and no port', () => {
    expect(redactRepoUrl('bot:pwsecret@gitlab/org/r')).toBe('gitlab/org/r');
    expect(cacheIdentity('bot:pwsecret@gitlab/org/r').url).toBe('gitlab/org/r');
  });
});

describe('getCacheKey of a URL that is not parsed', () => {
  it.each([
    'file:///srv/repo.git',
    'ssh://git@host.example/org/r',
    'https://gitlab.com/group/sub/r.git',
  ])('gives each ref of %s its own key', (url) => {
    expect(getCacheKey(url, 'v1.0.0')).not.toBe(getCacheKey(url, 'v1.1.0'));
    expect(getCacheKey(url, 'feature/x')).not.toContain('/');
  });
});

describe('redactRepoUrl of a value with something before the scheme', () => {
  it.each([
    [' https://u:pw@host.example/r', 'https://host.example/r'],
    ['\thttps://u:p w@host.example/r\n', 'https://host.example/r'],
    ['http::https://u:pw@host.example/r', 'http::https://host.example/r'],
    ['http::https://u:p w@host.example/r', 'http::https://host.example/r'],
    ['//u:pw@host.example/r', '//host.example/r'],
    ['-u https://u:pw@host.example/r', '-u https://host.example/r'],
    ['bot::pw@host.example/r', 'host.example/r'],
    [
      'https://host.example/r?m=https://u:pw@mirror.example/r',
      'https://host.example/r?m=https://mirror.example/r',
    ],
  ])('redacts %s', (value, expected) => {
    expect(redactRepoUrl(value)).toBe(expected);
  });
});

describe('redactUrl of a word that holds more than one address', () => {
  it.each([
    ['a/b,bot:pw@host.example/r', 'a/b,host.example/r'],
    ['a/b,bot:pa=ss@host.example/r', 'a/b,host.example/r'],
    ['x=https://h.example/r,bot:pw@host.example/r', 'x=https://h.example/r,host.example/r'],
    ['bot:pw@one.example/r,bot:pa,ss@two.example/r', 'one.example/r,two.example/r'],
    ['x/(bot:pa"ss@host.example/r', 'x/(host.example/r'],
    ['a/b:c(bot:pw@host.example/r', 'a/b:c(host.example/r'],
  ])('redacts %s', (text, expected) => {
    expect(redactUrl(text)).toBe(expected);
  });

  it('stays fast on a long word', () => {
    const words = ['a:', 'a,', 'a/', 'a@', '//', 'a:b@c.io,', ':1', '.a'].map((part) =>
      part.repeat(20_000)
    );
    const started = Date.now();

    for (const word of words) {
      redactUrl(word);
      redactRepoUrl(word);
    }

    expect(Date.now() - started).toBeLessThan(2000);
  });
});

// Everything that was redacted before single URLs got their own function.
describe('inputs that stay redacted', () => {
  it.each([
    'https://bot:PW@host.example/r',
    'https://bot:P@W@host.example/r',
    'https://PW@host.example/r',
    ' https://bot:PW@host.example/r',
    'http::https://bot:PW@host.example/r',
    '__registry__:https://bot:PW@host.example/r',
    'see https://bot:PW@host.example/r and more',
    'bot:PW@host.example/r',
    'bot:P@W@host.example:7603/org/A.git',
    'bot:PW@127.0.0.1/r',
    'bot:PW@localhost/r',
    'url=bot:PW@gitserver:80/r',
    'Failed (bot:PW@host.example/r).',
    '"@x": "bot:PW@host.example/r"',
    "'bot:PW@host.example/r'",
    'a,bot:PW@host.example/r',
    'a/b,bot:PW@host.example/r',
    'x=https://h.example/r,bot:PW@host.example/r',
    'x:y=bot:PW@host.example/r',
    'bot:pa=ss:PW@host.example/r',
  ])('%s', (input) => {
    for (const redact of [redactUrl, redactRepoUrl]) {
      expect(redact(input)).not.toMatch(/PW|P@W|bot:pa/);
    }
  });
});
