import { describe, expect, it } from 'vitest';
import type { Lockfile } from '@promptscript/core';
import { findLockedReference } from '../lock-credentials.js';

const HTTPS = 'https://github.com/org/y.git';
const SCP = 'git@GitHub.com:org/y';

const lockfile = (second: { commit?: string; hash?: string; version?: string } = {}): Lockfile => {
  const { commit = 'a', hash = 'sha256-1', version = 'v1' } = second;
  return {
    version: 1,
    dependencies: {
      [HTTPS]: { version: 'v1', commit: 'a', integrity: 'i' },
      [SCP]: { version, commit, integrity: 'i' },
    },
    references: { [`${SCP}\0r.md\0${version}`]: { hash, lockedAt: 'now' } },
  };
};

const both = (hash: string): Lockfile => {
  const lock = lockfile({ hash });
  lock.references![`${HTTPS}\0r.md\0v1`] = { hash: 'sha256-1', lockedAt: 'now' };
  return lock;
};

describe('findLockedReference', () => {
  it('finds the hash which another spelling of the repository recorded', () => {
    expect(findLockedReference(lockfile(), HTTPS, 'r.md', 'v1')).toBe(`${SCP}\0r.md\0v1`);
  });

  it('prefers the spelling which was asked for', () => {
    expect(findLockedReference(both('sha256-1'), HTTPS, 'r.md', 'v1')).toBe(`${HTTPS}\0r.md\0v1`);
  });

  it.each([
    ['another commit', lockfile({ commit: 'b' }), HTTPS, 'r.md'],
    ['another version', lockfile({ version: 'v2' }), HTTPS, 'r.md'],
    ['another file', lockfile(), HTTPS, 'other.md'],
    ['another repository', lockfile(), 'https://github.com/org/z', 'r.md'],
    ['a lockfile without references', { version: 1, dependencies: {} }, HTTPS, 'r.md'],
  ])('does not take the hash of %s', (_name, lock, url, path) => {
    expect(findLockedReference(lock, url, path, 'v1')).toBeUndefined();
  });

  it('fails when two spellings record different hashes of one commit', () => {
    expect(() => findLockedReference(both('sha256-2'), HTTPS, 'r.md', 'v1')).toThrow(
      /different hashes/
    );
  });
});
