import { readFile, rm } from 'node:fs/promises';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  compile,
  configure,
  createRepository,
  enterProject,
  gitIn,
  leaveProject,
  lock,
  publish,
  readLockfile,
  writeEntry,
} from './lock-test-project.js';

const REPO = 'https://git.test/org/repo';
const SKILL = '.claude/skills/r/SKILL.md';

describe.skipIf(process.platform === 'win32')('phases which a registry file adds', () => {
  let served: string;
  let project: string;

  beforeEach(async () => {
    served = await createRepository('prs-phases-');
    project = await enterProject('prs-phases-project-');
    gitIn(project)(
      'config',
      '--file',
      'home/.gitconfig',
      `url.file://${served}/org/repo.insteadOf`,
      REPO
    );
    await configure(`  '@x': '${REPO}'`);
  });

  afterEach(async () => {
    await leaveProject(project);
    await rm(served, { recursive: true, force: true });
  });

  it.each(['1.2.0', '1.6.0'])('compiles them from the lockfile at syntax %s', async (syntax) => {
    const meta = (id: string): string => `@meta { id: "${id}" syntax: "${syntax}" }\n`;
    await publish(served, {
      'team/base.prs': `${meta('base')}@use ./r\n@extend skills {\n  @use ./ph\n}\n`,
      'team/r.prs': `${meta('r')}@skills {\n  r: { description: "Review" content: "Review body" }\n}\n`,
      'team/ph.prs': `${meta('ph')}@skills {\n  ph: { description: "Phase" content: "Phase body" references: ["./notes.md"] }\n}\n`,
      'team/notes.md': 'Notes of the phase\n',
    });
    await writeEntry('@inherit @x/team/base');

    await lock();
    await compile();
    const first = await readFile(SKILL, 'utf-8');
    await compile();

    expect(first).toContain('Review body');
    expect(first).toContain('Phase body');
    expect(await readFile(SKILL, 'utf-8')).toBe(first);
    expect(Object.keys((await readLockfile()).references ?? {}).join()).toContain('notes.md');
  });
});
