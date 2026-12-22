import type { Lockfile } from '@promptscript/core';
import { describe, expect, it } from 'vitest';
import {
  hasLockfileCredentials,
  lockRepositoryUrl,
  restoreLockfileCredentials,
  stripLockfileCredentials,
} from '../lock-credentials.js';

const COMMIT = 'a'.repeat(40);
const pin = { version: 'latest', commit: COMMIT, integrity: 'sha256-x' };

describe('lockRepositoryUrl', () => {
  it.each([
    'github.com/org/repo',
    'https://github.com/org/repo.git',
    'git@github.com:org/repo.git',
    'ssh://git@host.example:2222/org/repo',
    'file:///srv/repo.git',
  ])('keeps %s', (url) => {
    expect(lockRepositoryUrl(url)).toBe(url);
  });

  it.each([
    ['https://bot:pwsecret@host.example/org/repo', 'https://host.example/org/repo'],
    ['https://token123@host.example/org/repo', 'https://host.example/org/repo'],
    ['bot:pwsecret@host.example/org/repo', 'host.example/org/repo'],
    ['ssh://git:pwsecret@host.example/org/repo', 'ssh://host.example/org/repo'],
    ['ssh://deploy@host.example/org/repo', 'ssh://host.example/org/repo'],
    ['deploy@host.example:org/repo.git', 'ssh://host.example/org/repo.git'],
    ['deploy@host.example:/srv/repo.git', 'ssh://host.example/srv/repo.git'],
  ])('stores %s as %s', (url, stored) => {
    expect(lockRepositoryUrl(url)).toBe(stored);
    expect(lockRepositoryUrl(stored)).toBe(stored);
  });
});

describe('lockfile credentials', () => {
  const url = 'https://bot:pwsecret@host.example/org/repo';
  const fallback = 'deploy@host.example:org/repo';
  const clean = 'https://host.example/org/repo';
  const cleanFallback = 'ssh://host.example/org/repo';
  const lockfile: Lockfile = {
    version: 1,
    dependencies: {
      [url]: { ...pin, gitUrl: fallback, skills: [`${url}/SKILL.md`] },
      'github.com/org/other': pin,
    },
    references: { [`${url}\0a.md\0latest`]: { hash: 'sha256-y', lockedAt: 'now' } },
  };

  it('strips keys, fallback URLs, skills and references', () => {
    const stored = stripLockfileCredentials(lockfile);

    expect(JSON.stringify(stored)).not.toMatch(/pwsecret|deploy/);
    expect(stored.dependencies[clean]).toEqual({
      ...pin,
      gitUrl: cleanFallback,
      skills: [`${clean}/SKILL.md`],
    });
    expect(Object.keys(stored.references ?? {})).toEqual([`${clean}\0a.md\0latest`]);
    expect(hasLockfileCredentials(lockfile)).toBe(true);
    expect(hasLockfileCredentials(stored)).toBe(false);
  });

  it('takes the URLs of the config back', () => {
    const restored = restoreLockfileCredentials(stripLockfileCredentials(lockfile), [
      url,
      fallback,
    ]);

    expect(restored.dependencies[url]?.gitUrl).toBe(fallback);
    expect(Object.keys(restored.references ?? {})).toEqual([`${url}\0a.md\0latest`]);
  });

  it('replaces an old password with the one in the config', () => {
    const changed = 'https://bot:other@host.example/org/repo';

    const restored = restoreLockfileCredentials(lockfile, [changed]);

    expect(Object.keys(restored.dependencies)).toContain(changed);
  });

  it('keeps one entry for keys that differ only in credentials', () => {
    const stored = stripLockfileCredentials({
      version: 1,
      dependencies: { [url]: pin, [clean]: { ...pin, version: 'v2' } },
    });

    expect(stored).toEqual({ version: 1, dependencies: { [clean]: pin } });
  });

  it('takes the first of two config URLs that differ only in credentials', () => {
    const second = 'https://bot:other@host.example/org/repo';

    const restored = restoreLockfileCredentials({ version: 1, dependencies: { [clean]: pin } }, [
      url,
      second,
    ]);

    expect(Object.keys(restored.dependencies)).toEqual([url]);
    const own = restoreLockfileCredentials({ version: 1, dependencies: { [second]: pin } }, [
      url,
      second,
    ]);
    expect(Object.keys(own.dependencies)).toEqual([second]);
    expect(restored.references).toBeUndefined();
    expect(hasLockfileCredentials({ version: 1, dependencies: {} })).toBe(false);
  });
});
