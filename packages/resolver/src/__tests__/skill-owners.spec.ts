import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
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
