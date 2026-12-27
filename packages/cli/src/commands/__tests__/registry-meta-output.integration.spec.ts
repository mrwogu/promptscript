import { readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { diffCommand } from '../diff.js';
import { vendorSyncCommand } from '../vendor.js';
import {
  compile,
  configure,
  createRepository,
  enterProject,
  leaveProject,
  lock,
  publish,
  succeeds,
  writeEntry,
} from './lock-test-project.js';

const FILES = { 'SKILL.md': '---\nname: root\ndescription: d\n---\n\ntext\n', 'docs/a.md': 'a' };

describe('the output of a skill at the root of a registry repository', () => {
  let project: string;
  let served: string;

  beforeEach(async () => {
    project = await enterProject('prs-registry-meta-');
    served = await createRepository('prs-registry-meta-git-');
    await writeFile(
      'home/.gitconfig',
      `[url "file://${served}/"]\n  insteadOf = https://git.test/\n`
    );
    await configure("  '@r': https://git.test/org/repo");
  });

  afterEach(async () => {
    await leaveProject(project);
    await rm(served, { recursive: true, force: true });
  });

  const output = async (): Promise<string[]> => {
    const names = await readdir('.claude/skills/root', { recursive: true });
    return names.sort((a, b) => a.localeCompare(b));
  };

  it.each([
    ['a URL', 'git.test/org/repo@v1.0.0'],
    ['an alias', '@r/SKILL.md@v1.0.0'],
  ])('should have only files of the repository, with %s', async (_name, path) => {
    await publish(served, FILES, 'v1.0.0');
    await writeEntry(`@use ${path}`);

    await compile();
    const unlocked = await output();
    await lock();
    const lockfile = await readFile('promptscript.lock', 'utf-8');
    await compile();
    const cached = await output();
    const diff = await succeeds(() => diffCommand({ full: true }));
    await lock();
    const again = await readFile('promptscript.lock', 'utf-8');
    await succeeds(() => vendorSyncCommand({}));
    await rm('home/.promptscript', { recursive: true });
    await compile();
    const vendored = await output();

    const expected = ['docs', 'docs/a.md', 'SKILL.md'];
    expect({ unlocked, cached, vendored }).toEqual({
      unlocked: expected,
      cached: expected,
      vendored: expected,
    });
    expect(diff).not.toContain('meta.json');
    expect(again).toBe(lockfile);
  });
});
