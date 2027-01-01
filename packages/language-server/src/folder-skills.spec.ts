import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { filesOf } from './folder-skills.js';

describe('the files to open for an import', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'prs-folder-skills-'));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  function write(...files: string[]): void {
    for (const file of files) {
      mkdirSync(dirname(join(root, file)), { recursive: true });
      writeFileSync(join(root, file), '');
    }
  }

  it('should be the file itself', () => {
    write('a.prs');

    expect(filesOf(join(root, 'a.prs'))).toEqual([join(root, 'a.prs')]);
  });

  it('should be the skills of a folder, but not the ones below a skill or in Git data', () => {
    write('SKILL.md', 'a/a.md', 'b/c/SKILL.md', 'b/c/d/SKILL.md', '.git/SKILL.md', 'e/f.md');

    expect(filesOf(root)).toEqual(
      ['SKILL.md', 'a/a.md', 'b/c/SKILL.md'].map((name) => join(root, name))
    );
  });

  it('should be nothing for a folder which is gone', () => {
    expect(filesOf(join(root, 'gone'))).toEqual([]);
  });

  it('should not be more than 50', () => {
    write(...Array.from({ length: 60 }, (_, index) => `s${index}/SKILL.md`));

    expect(filesOf(root)).toHaveLength(50);
  });

  it('should be the skills in the first folders when there are too many', () => {
    write('a/SKILL.md', 'z/SKILL.md');
    for (let index = 0; index < 500; index++) mkdirSync(join(root, `m${index}`));

    expect(filesOf(root)).toEqual([join(root, 'a/SKILL.md')]);
  });
});
