import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { findStaleVendoredRepositories } from '../lock-vendor.js';

const COMMIT = 'a'.repeat(40);

describe('findStaleVendoredRepositories', () => {
  let root: string;

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'prs-stale-vendor-')));
    vi.spyOn(process, 'cwd').mockReturnValue(root);
    const entry = {
      version: 'v1.0.0',
      commit: COMMIT,
      integrity: `sha256-${'A'.repeat(43)}=`,
      path: 'github.com/company/base',
    };
    mkdirSync(join(root, '.promptscript/vendor'), { recursive: true });
    writeFileSync(
      join(root, '.promptscript/vendor/.vendor-manifest.json'),
      JSON.stringify({ version: 1, dependencies: { 'github.com/company/base': entry } })
    );
  });
  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });

  const stale = (repoUrl: string, commit: string): Promise<string[]> =>
    findStaleVendoredRepositories({
      version: 1,
      dependencies: { [repoUrl]: { version: 'v1.0.0', commit, integrity: 'sha256-x' } },
    });

  it.each(['github.com/company/base', 'https://github.com/company/base'])(
    'should find the entry of an older version for %s',
    async (repoUrl) => {
      expect(await stale(repoUrl, COMMIT)).toEqual([]);
    }
  );

  it('should report every repository when the manifest cannot be read', async () => {
    writeFileSync(join(root, '.promptscript/vendor/.vendor-manifest.json'), '{ "version": ');

    expect(await stale('https://github.com/company/base', COMMIT)).toEqual([
      'https://github.com/company/base',
    ]);
  });

  it('should report another commit and another repository', async () => {
    const url = 'https://github.com/company/base';

    expect(await stale(url, 'b'.repeat(40))).toEqual([url]);
    expect(await stale(`${url}-2`, COMMIT)).toEqual([`${url}-2`]);
  });
});
