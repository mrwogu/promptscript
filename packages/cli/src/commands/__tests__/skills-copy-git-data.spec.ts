import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { skillsAddCommand } from '../skills.js';

const SKILL = '---\nname: my-skill\ndescription: Use it when you need it.\n---\n\ntext\n';
const COPY = '.promptscript/skills/my-skill';

describe('skills add --copy of a folder with links', () => {
  const cwd = process.cwd();
  let project: string;

  beforeEach(async () => {
    project = await mkdtemp(join(tmpdir(), 'prs-copy-git-'));
    process.chdir(project);
    vi.spyOn(console, 'log').mockImplementation(() => {});
    await mkdir('.promptscript', { recursive: true });
    await writeFile('.promptscript/project.prs', '@meta { id: "p" syntax: "1.2.0" }\n');
    await mkdir('my-skill/.git', { recursive: true });
    await mkdir('my-skill/lib', { recursive: true });
    await writeFile('my-skill/.git/config', 'x');
    await writeFile('my-skill/lib/a.md', 'a');
    await writeFile('my-skill/SKILL.md', SKILL);
    await symlink('.git', 'my-skill/docs', 'dir');
    await symlink('.git/config', 'my-skill/config.txt', 'file');
    await symlink('lib', 'my-skill/shared', 'dir');
    await mkdir('my-skill/sub/meta', { recursive: true });
    await writeFile('my-skill/sub/meta/config', 'x');
    await symlink('meta', 'my-skill/sub/.git', 'dir');
  });

  afterEach(async () => {
    process.chdir(cwd);
    vi.restoreAllMocks();
    await rm(project, { recursive: true, force: true });
  });

  it('should copy the content of links, but no Git data', async () => {
    await skillsAddCommand('./my-skill', { copy: true });

    expect(existsSync(`${COPY}/lib/a.md`)).toBe(true);
    expect(existsSync(`${COPY}/shared/a.md`)).toBe(true);
    for (const path of ['.git', 'docs', 'config.txt', 'sub/.git']) {
      expect(existsSync(`${COPY}/${path}`)).toBe(false);
    }
  });
});
