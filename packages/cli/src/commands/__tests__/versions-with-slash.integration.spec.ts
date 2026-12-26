import { existsSync } from 'node:fs';
import { cp, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  compile,
  configure,
  createRepository,
  enterProject,
  gitIn,
  leaveProject,
  publish,
  writeEntry,
} from './lock-test-project.js';

const files = (name: string): Record<string, string> => ({
  'SKILL.md': `---\nname: ${name}\ndescription: d\n---\n\ntext of ${name}\n`,
  [`docs/${name}.md`]: name,
});

describe('versions of a repository with a slash in the name', () => {
  let project: string;
  let served: string;

  /** Commit the files to a branch of the repository. */
  async function publishBranch(branch: string, name: string): Promise<void> {
    await rm(join(served, 'work/docs'), { recursive: true, force: true });
    await publish(served, files(name));
    gitIn(join(served, 'work'))('push', '-q', join(served, 'org/repo.git'), `HEAD:${branch}`);
  }

  beforeEach(async () => {
    project = await enterProject('prs-slash-versions-');
    served = await createRepository('prs-slash-versions-git-');
    await writeFile(
      'home/.gitconfig',
      `[url "file://${served}/"]\n  insteadOf = https://git.test/\n`
    );
    await configure("  '@r': https://git.test/org/repo");
    await publishBranch('refs/tags/rel', 'one');
    await publishBranch('refs/heads/rel/next', 'two');
  });

  afterEach(async () => {
    await leaveProject(project);
    await rm(served, { recursive: true, force: true });
  });

  const output = async (skill: string): Promise<string[]> => {
    const names = await readdir(join('.claude/skills', skill), { recursive: true });
    return names.filter((name) => !name.endsWith('.json')).sort((a, b) => a.localeCompare(b));
  };

  const compileVersion = async (version: string): Promise<void> => {
    await writeEntry(`@use git.test/org/repo@${version}`);
    await compile();
  };

  it('should not get into the skill of another version', async () => {
    await compileVersion('rel');
    await compileVersion('rel/next');
    await compileVersion('rel');

    expect(await output('one')).toEqual(['docs', 'docs/one.md', 'SKILL.md']);
  });

  it('should not read the folders of an older version', async () => {
    const old = 'home/.promptscript/cache/repositories/git.test/org/repo/rel';
    await cp(join(served, 'work'), old, { recursive: true });
    await writeFile(
      join(old, '.prs-registry-meta.json'),
      JSON.stringify({ commit: 'unknown', cachedAt: Date.now() })
    );
    await writeFile(join(old, 'docs/old.md'), 'old');

    await compileVersion('rel');

    expect(await output('one')).toEqual(['docs', 'docs/one.md', 'SKILL.md']);
    expect(existsSync(join(old, 'docs/old.md'))).toBe(true);
  });
});
