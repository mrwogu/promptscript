import type { Lockfile } from '@promptscript/core';
import { describe, expect, it } from 'vitest';
import {
  findLockedDependency,
  hasLockfileCredentials,
  lockRepositoryUrl,
  repositoryKey,
  restoreLockfileCredentials,
  sameRepositoryUrls,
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
    'git@github.com/org/repo',
  ])('keeps %s', (url) => {
    expect(lockRepositoryUrl(url)).toBe(url);
  });

  it.each([
    ['https://bot:pwsecret@host.example/org/repo', 'https://host.example/org/repo'],
    ['https://token123@host.example/org/repo', 'https://host.example/org/repo'],
    ['bot:pwsecret@host.example/org/repo', 'host.example/org/repo'],
    ['ssh://git:pwsecret@host.example/org/repo', 'ssh://host.example/org/repo'],
    ['ssh://deploy@host.example/org/repo', 'ssh://host.example/org/repo'],
    ['token123@host.example/org/repo', 'host.example/org/repo'],
    ['token123@127.0.0.1:8080/org/repo', '127.0.0.1:8080/org/repo'],
    ['https://host.example/r?private_token=abc123', 'https://host.example/r?private_token=***'],
    ['deploy@host.example:org/repo.git', 'ssh://host.example/org/repo.git'],
    ['deploy@host.example:/srv/repo.git', 'ssh://host.example/srv/repo.git'],
    ['ssh://git@host.example/r?private_token=abc123', 'ssh://git@host.example/r?private_token=***'],
    ['git@host.example:r?private_token=abc123', 'git@host.example:r?private_token=***'],
  ])('stores %s as %s', (url, stored) => {
    expect(lockRepositoryUrl(url)).toBe(stored);
    expect(lockRepositoryUrl(stored)).toBe(stored);
  });
});

describe('repositoryKey', () => {
  it.each([
    'host.example/org/repo',
    'host.example/org/repo/',
    'https://host.example/org/repo.git',
    'http://bot:pwsecret@host.example/org/repo',
    'git://host.example/org/repo.git',
    'git@host.example:org/repo.git',
    'deploy@host.example:org/repo.git',
    'ssh://git@host.example/org/repo',
  ])('is the same for %s', (url) => {
    expect(repositoryKey(url)).toBe('host.example/org/repo');
  });

  it('tells repositories apart', () => {
    expect(repositoryKey('https://host.example/org/other')).not.toBe(
      repositoryKey('https://host.example/org/repo')
    );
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

  const other = 'https://bot:other@host.example/org/repo';

  it('merges entries that differ only in credentials and have the same pin', () => {
    const stored = stripLockfileCredentials({
      version: 1,
      dependencies: {
        [url]: { ...pin, skills: ['a'] },
        [other]: { ...pin, source: 'md', gitUrl: fallback, skills: ['b'] },
      },
    });

    expect(stored.dependencies).toEqual({
      [clean]: { ...pin, source: 'md', gitUrl: cleanFallback, skills: ['a', 'b'] },
    });
  });

  it.each([
    ['version', { ...pin, version: 'v2' }],
    ['commit', { ...pin, commit: 'b'.repeat(40) }],
  ])('refuses two entries of one repository with a different %s', (_name, second) => {
    const lockfile = { version: 1, dependencies: { [url]: pin, [other]: second } };

    expect(() => stripLockfileCredentials(lockfile)).toThrow(/two entries.*prs lock/);
    expect(() => stripLockfileCredentials(lockfile)).not.toThrow(/pwsecret|other/);
  });

  it('reports a conflict to the caller, which gets no pin to trust', () => {
    const conflicts: string[] = [];

    const stored = stripLockfileCredentials(
      {
        version: 1,
        dependencies: {
          [url]: pin,
          [other]: { ...pin, version: 'v2' },
          'bot:third@host.example/org/repo': pin,
          [clean]: { ...pin, version: 'v3' },
        },
      },
      (message) => conflicts.push(message)
    );

    expect(stored.dependencies[clean]).toBeUndefined();
    expect(conflicts.length).toBeGreaterThan(0);
  });

  it('keeps the entry with skills when only one of two has them', () => {
    const owner = { ...pin, version: 'v2', source: 'md' as const, skills: ['a'] };
    const conflicts: string[] = [];

    const stored = stripLockfileCredentials(
      { version: 1, dependencies: { [url]: pin, [other]: owner } },
      (message) => conflicts.push(message)
    );

    expect(stored.dependencies[clean]).toEqual(owner);
    expect(conflicts).toHaveLength(1);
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

describe('sameRepositoryUrls', () => {
  it('lists every registry URL that differs only in credentials', () => {
    const key = 'https://a:one@host.example/org/repo';
    const other = 'https://b:two@host.example/org/repo';

    expect(
      sameRepositoryUrls(key, {
        '@a': key,
        '@b': { url: other },
        '@c': 'https://host.example/org/else',
      })
    ).toEqual([key, other]);
    expect(sameRepositoryUrls(key)).toEqual([key]);
  });
});

describe('entries without skills', () => {
  it('merge into one without a skills list', () => {
    const stored = stripLockfileCredentials({
      version: 1,
      dependencies: {
        'https://a:one@host.example/org/repo': pin,
        'https://b:two@host.example/org/repo': pin,
      },
    });

    expect(stored.dependencies).toEqual({ 'https://host.example/org/repo': pin });
  });
});

describe('findLockedDependency', () => {
  const other = { ...pin, version: '9.0.0' };
  const https = 'https://host.example/org/repo';
  const ssh = 'ssh://git@host.example/org/repo';
  const scp = 'git@host.example:org/repo';

  it.each([
    [https, other],
    [ssh, pin],
    ['https://bot:pw@host.example/org/repo', other],
  ])('takes the entry that stores the URL %s', (url, expected) => {
    const dependencies = { [ssh]: pin, [https]: other };

    expect(findLockedDependency(dependencies, url)?.[1]).toEqual(expected);
  });

  it('takes another way to write the URL when their pins agree', () => {
    expect(findLockedDependency({ [ssh]: pin, [https]: pin }, scp)).toEqual([ssh, pin]);
  });

  it('stops when other ways to write the URL have different pins', () => {
    expect(() => findLockedDependency({ [ssh]: pin, [https]: other }, scp)).toThrow(
      /two entries.*different pins.*Run `prs lock`/
    );
  });

  it('names prs lock also when one of them holds skills, as that repairs it', () => {
    const skills = { ...other, skills: ['host.example/org/repo/a/SKILL.md'] };

    expect(() => findLockedDependency({ [ssh]: pin, [https]: skills }, scp)).toThrow(
      /Run `prs lock`/
    );
  });

  it('tells a command that resolves again instead of stopping', () => {
    const messages: string[] = [];

    const found = findLockedDependency({ [ssh]: pin, [https]: other }, scp, {
      onConflict: (message) => messages.push(message),
    });

    expect(found).toBeUndefined();
    expect(messages).toEqual([expect.stringContaining('different pins')]);
  });

  it('finds an md entry of the path and an entry by its clone URL', () => {
    const md = { ...pin, source: 'md' as const };

    expect(findLockedDependency({ [`${https}/a`]: md }, ssh, { path: 'a' })?.[1]).toEqual(md);
    expect(
      findLockedDependency({ alias: { ...pin, gitUrl: ssh } }, ssh, { gitUrl: true })?.[0]
    ).toBe('alias');
    expect(findLockedDependency({ [https]: pin }, 'https://host.example/org/none')).toBeUndefined();
  });
});

it('names prs skills update when a refused pair holds skills', () => {
  const lockfile = {
    version: 1,
    dependencies: {
      'https://a:one@host.example/org/repo': { ...pin, skills: ['host.example/org/repo/x'] },
      'https://b:two@host.example/org/repo': { ...pin, version: '9.0.0', skills: ['y'] },
    },
  };

  expect(() => stripLockfileCredentials(lockfile)).toThrow(/Run `prs skills update`/);
});
