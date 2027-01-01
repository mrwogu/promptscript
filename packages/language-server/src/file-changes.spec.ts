import { FileChangeType } from 'vscode-languageserver';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, onTestFinished } from 'vitest';
import { canMatter } from './file-changes.js';

const isUsed = (folder: string): boolean => folder === '/work/parts.old';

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
    ['/work/parts.old', Deleted],
    ['/work/promptscript.yaml', Changed],
  ])('should count %s', (path, type) => {
    expect(canMatter(path, type, isUsed)).toBe(true);
  });

  it.each<[string, FileChangeType]>([
    ['/work/parts', Changed],
    ['/work/image.png', Deleted],
    ['/work/other.yaml', Changed],
    ['/work/my-promptscript.yaml', Changed],
    ['/work/parts.old', Changed],
    ['/work/gone.old', Created],
    ['/work/node_modules/a/b.prs', Created],
    ['/work/.git/objects/ab', Created],
  ])('should not count %s', (path, type) => {
    expect(canMatter(path, type, isUsed)).toBe(false);
  });

  it('should count a new folder with a dot in its name, but not such a file', () => {
    const root = mkdtempSync(join(tmpdir(), 'prs-changes-'));
    onTestFinished(() => rmSync(root, { recursive: true, force: true }));
    mkdirSync(join(root, 'parts.old'));
    writeFileSync(join(root, 'image.png'), '');

    const counts = ['parts.old', 'image.png'].map((name) =>
      canMatter(join(root, name), Created, isUsed)
    );

    expect(counts).toEqual([true, false]);
  });
});
