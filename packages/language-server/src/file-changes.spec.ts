import { FileChangeType } from 'vscode-languageserver';
import { describe, expect, it } from 'vitest';
import { canMatter, isProjectFile } from './file-changes.js';

const { Changed, Created, Deleted } = FileChangeType;

describe('which changed files matter', () => {
  it.each<[string, FileChangeType]>([
    ['/work/a.prs', Changed],
    ['/work/all/one/SKILL.md', Changed],
    [String.raw`C:\work\promptscript.lock`, Changed],
    ['/work/.promptscriptrc.yml', Created],
    ['/work/parts', Deleted],
    ['/work/v1.0', Created],
    ['/work/.promptscript', Deleted],
  ])('should count %s', (path, type) => {
    expect(canMatter(path, type)).toBe(true);
  });

  it.each<[string, FileChangeType]>([
    ['/work/parts', Changed],
    ['/work/image.png', Deleted],
    ['/work/other.yaml', Changed],
    ['/work/node_modules/a/b.prs', Created],
    ['/work/.git/objects/ab', Created],
  ])('should not count %s', (path, type) => {
    expect(canMatter(path, type)).toBe(false);
  });

  it('should know the files which a project is made of', () => {
    const names = ['/a/x.prs', '/a/promptscript.yaml', '/a/my-promptscript.yaml', '/a/notes.md'];

    expect(names.map(isProjectFile)).toEqual([true, true, false, false]);
  });
});
