import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GENERATED_MANIFEST_FILE, hashContent } from '../generated-manifest.js';
import { trackSkillSources, type TrackedSkillSources } from '../skill-sources.js';

const directories: string[] = [];
const SKILL = '.agents/skills/alpha/SKILL.md';

/** A project whose universal SKILL.md is a generated copy. */
async function projectWithCopy(): Promise<string> {
  // Discovery reports real paths, and macOS links the temp folder.
  const root = await realpath(await mkdtemp(join(tmpdir(), 'promptscript-sources-')));
  directories.push(root);
  await mkdir(join(root, SKILL, '..'), { recursive: true });
  await writeFile(join(root, SKILL), 'Text.\n');
  const entry = { sha256: hashContent('Text.\n'), origin: 'copy' };
  await writeFile(
    join(root, GENERATED_MANIFEST_FILE),
    JSON.stringify({ version: 1, files: { [SKILL]: entry } })
  );
  return root;
}

afterEach(async () => {
  vi.restoreAllMocks();
  for (const directory of directories.splice(0)) {
    await rm(directory, { recursive: true, force: true });
  }
});

describe('the warning about a kept copy', () => {
  it.each<[string, number, (skills: TrackedSkillSources, root: string) => void]>([
    ['names a copy that is read', 1, () => undefined],
    [
      'drops a copy that an inline skill supersedes',
      0,
      (skills) => skills.hooks.onInlineSkill?.('alpha'),
    ],
    [
      'drops a copy that another source supersedes',
      0,
      (skills, root) => skills.hooks.onSkillSource?.(join(root, 'other.md'), 'alpha'),
    ],
  ])('%s', async (_, lines, supersede) => {
    const root = await projectWithCopy();
    await writeFile(join(root, 'other.md'), 'Other.\n');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const skills = await trackSkillSources(root);
    skills.hooks.onSkillSource?.(join(root, SKILL), 'alpha');

    supersede(skills, root);
    skills.warnKept();

    expect([...warn.mock.calls, ...log.mock.calls]).toHaveLength(lines);
  });
});
