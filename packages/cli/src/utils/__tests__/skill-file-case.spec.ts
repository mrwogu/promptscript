import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fixSkillFileCase } from '../skill-file-case.js';

describe('fixSkillFileCase', () => {
  let directory: string;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'prs-skill-case-'));
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it('renames a skill.md which the disk used for SKILL.md', async () => {
    await writeFile(join(directory, 'skill.md'), 'text');

    await fixSkillFileCase([join(directory, 'SKILL.md')]);

    expect(await readdir(directory)).toEqual(['SKILL.md']);
    expect(await readFile(join(directory, 'SKILL.md'), 'utf-8')).toBe('text');
  });

  it('leaves a right name and other files as they are', async () => {
    await mkdir(join(directory, 'a'));
    await writeFile(join(directory, 'a', 'SKILL.md'), 'text');
    await mkdir(join(directory, 'b'));
    await writeFile(join(directory, 'b', 'skill.md'), 'text');

    await fixSkillFileCase([join(directory, 'a', 'SKILL.md'), join(directory, 'b', 'notes.md')]);

    expect(await readdir(join(directory, 'a'))).toEqual(['SKILL.md']);
    expect(await readdir(join(directory, 'b'))).toEqual(['skill.md']);
  });

  it('does not fail for a folder which it can not list', async () => {
    await expect(
      fixSkillFileCase([join(directory, 'missing', 'SKILL.md')])
    ).resolves.toBeUndefined();
  });
});
