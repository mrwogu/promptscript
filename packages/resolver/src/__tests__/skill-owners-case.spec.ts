import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { SkillOwners } from '../skill-owners.js';

// As on a disk which does not keep upper and lower case apart, so this also runs on Linux
vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>();
  return {
    ...actual,
    existsSync: (path: string): boolean => path.endsWith('Node_Modules') || actual.existsSync(path),
  };
});

describe('SkillOwners with a path in another case', () => {
  let root: string;

  beforeAll(async () => {
    root = await realpath(await mkdtemp(join(tmpdir(), 'prs-owners-case-')));
    await mkdir(join(root, 'node_modules/base'), { recursive: true });
    await writeFile(join(root, 'node_modules/base/base.prs'), '');
  });

  afterAll(() => rm(root, { recursive: true, force: true }));

  it('should take the names from the disk', () => {
    const owners = new SkillOwners({
      projectRoot: root,
      localPath: join(root, '.promptscript'),
      registryPath: join(root, 'registry'),
      cacheDir: join(root, 'cache'),
      referenceRoots: [],
    });

    expect(owners.isForeign(join(root, 'Node_Modules/base/base.prs'))).toBe(true);
  });
});
