import { readdir, rm, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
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

describe('the files of a skill in a vendored repository', () => {
  let project: string;
  let served: string;

  beforeEach(async () => {
    project = await enterProject('prs-vendored-skill-');
    served = await createRepository('prs-vendored-skill-git-');
  });

  afterEach(async () => {
    await leaveProject(project);
    await rm(served, { recursive: true, force: true });
  });

  it('should be only the ones of the repository', async () => {
    await publish(
      served,
      { 'SKILL.md': '---\nname: root\ndescription: d\n---\n\ntext\n', 'docs/a.md': 'a' },
      'v1.0.0'
    );
    await writeFile(
      'home/.gitconfig',
      `[url "${pathToFileURL(served).href}/"]\n  insteadOf = https://git.test/\n`
    );
    await configure("  '@r': https://git.test/org/repo");
    await writeEntry('@use git.test/org/repo@v1.0.0');
    await lock();
    await succeeds(() => vendorSyncCommand({}));
    await rm('home/.promptscript', { recursive: true });

    await compile();

    const files = await readdir('.claude/skills/root', { recursive: true });
    expect(new Set(files.map((file) => file.replaceAll('\\', '/')))).toEqual(
      new Set(['SKILL.md', 'docs', 'docs/a.md'])
    );
  });
});
