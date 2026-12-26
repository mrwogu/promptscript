import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SkillOwners } from '../skill-owners.js';

const at = (path: string): string => resolve('/nowhere', path);

describe('SkillOwners of files outside the project', () => {
  const owners = new SkillOwners({
    projectRoot: at('app'),
    localPath: at('app/.promptscript'),
    registryPath: at('registry'),
    cacheDir: at('cache'),
    referenceRoots: [],
  });

  it.each([
    at('other/base.prs'),
    resolve('/.promptscript/base.prs'),
    at('app/node_modules/@co/base/base.prs'),
  ])('should not count %s as a source of the project', (file) => {
    expect(owners.isForeign(file)).toBe(true);
  });

  it('should give the packages of one scope their own owners', () => {
    const seal = { file: at('app/node_modules/@co/base/base.prs'), sealed: true };
    const skill = { __sealedBy: [seal] };

    expect(owners.sealsOfOthers(skill, at('app/node_modules/@co/other/s.prs'))).toEqual([seal]);
    expect(owners.sealsOfOthers(skill, at('app/node_modules/@co/base/s.prs'))).toEqual([]);
  });
});

describe('SkillOwners of vendored and cached repositories', () => {
  let root: string;

  beforeEach(async () => {
    root = await realpath(await mkdtemp(join(tmpdir(), 'prs-owners-')));
  });

  afterEach(() => rm(root, { recursive: true, force: true }));

  async function ownersOf(folders: string[]): Promise<SkillOwners> {
    for (const folder of folders) await mkdir(join(root, folder), { recursive: true });
    return new SkillOwners({
      projectRoot: join(root, 'app'),
      localPath: join(root, 'app/.promptscript'),
      registryPath: join(root, 'registry'),
      cacheDir: join(root, 'cache'),
      vendorDir: join(root, 'vendor'),
      referenceRoots: [],
    });
  }

  it.each([
    ['nested groups of the vendor folder', 'vendor/host/team/sub', '', '.promptscript-git'],
    ['one owner with an account key', 'cache/repositories/_k/host/team', '1.0.0', '.git'],
    [
      'a repository with another depth',
      'cache/repositories/_nested',
      '1.0.0',
      '.prs-registry-meta.json',
    ],
  ])('should tell apart two repositories: %s', async (_name, group, version, marker) => {
    const owners = await ownersOf(['one', 'two'].map((name) => join(group, name, version, marker)));
    const file = (name: string, path: string): string => join(root, group, name, version, path);
    const seal = { file: file('two', 'base.prs'), sealed: true };

    expect(owners.sealsOfOthers({ __sealedBy: [seal] }, file('one', 's/SKILL.md'))).toEqual([seal]);
    expect(owners.sealsOfOthers({ __sealedBy: [seal] }, file('two', 's/SKILL.md'))).toEqual([]);
  });

  it('should keep the folders inside a vendored repository together', async () => {
    const repository = 'vendor/host/team/one';
    const owners = await ownersOf([
      `${repository}/.promptscript-git`,
      `${repository}/sub/.promptscript-git`,
    ]);
    const seal = { file: join(root, repository, 'base.prs'), sealed: true };

    expect(
      owners.sealsOfOthers({ __sealedBy: [seal] }, join(root, repository, 'sub/s/SKILL.md'))
    ).toEqual([]);
  });

  it('should count the versions of a cached repository as one', async () => {
    const repository = 'cache/repositories/host/team/one';
    const owners = await ownersOf(['1.0.0', '2.0.0'].map((v) => `${repository}/${v}/.git`));
    const seal = { file: join(root, repository, '1.0.0/base.prs'), sealed: true };

    expect(
      owners.sealsOfOthers({ __sealedBy: [seal] }, join(root, repository, '2.0.0/s/SKILL.md'))
    ).toEqual([]);
  });
});
