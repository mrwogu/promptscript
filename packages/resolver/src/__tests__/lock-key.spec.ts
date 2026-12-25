import { describe, expect, it } from 'vitest';
import {
  formerLockName,
  lockRepositoryUrl,
  restoreLockfileCredentials,
} from '../lock-credentials.js';

const entry = { version: 'latest', commit: 'a'.repeat(40), integrity: 'sha256-pending' };
const restored = (urls: string[]): string[] =>
  Object.keys(
    restoreLockfileCredentials({ version: 1, dependencies: { 'b.com/x': entry } }, urls)
      .dependencies
  );

describe('the lockfile key of git@host:path', () => {
  it.each(['git@host.example:a@b.com/x', 'git@host.example:@scope.name/x'])(
    'should keep %s whole',
    (url) => {
      expect(lockRepositoryUrl(url)).toBe(url);
    }
  );

  it('should still drop a token from the query', () => {
    expect(lockRepositoryUrl('git@host.example:a@b.com/x?token=s3cret')).not.toContain('s3cret');
  });

  it.each(['git@host.example:o/r', 'https://host.example/a@b.com/x', 'b.com/x'])(
    'should have no former name for %s',
    (url) => {
      expect(formerLockName(url)).toBeUndefined();
    }
  );

  it('should give an entry under the former name the configured URL', () => {
    expect(restored(['git@one.example:a@b.com/x'])).toEqual(['git@one.example:a@b.com/x']);
  });

  it('should leave a former name which two repositories had', () => {
    expect(restored(['git@one.example:a@b.com/x', 'git@two.example:c@b.com/x'])).toEqual([
      'b.com/x',
    ]);
  });

  it('should leave a bare key to its own repository when the other one has an entry', () => {
    const own = 'git@one.example:a@b.com/x';
    const lockfile = { version: 1 as const, dependencies: { [own]: entry, 'b.com/x': entry } };

    const { dependencies } = restoreLockfileCredentials(lockfile, [own]);

    expect(Object.keys(dependencies)).toEqual([own, 'b.com/x']);
  });
});
