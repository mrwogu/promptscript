import { describe, expect, it, vi } from 'vitest';
import { existsSync, lstatSync } from 'node:fs';
import { mkdir, mkdtemp, realpath, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { diffCommand } from '../commands/diff.js';
import { compile, enterDirectory, read, useCompileHooks, write } from './skill-compile-harness.js';

const SOURCE = '---\nname: x\ndescription: Does x.\n---\n\nDo x.\n';
const LINK = '.claude/skills/x';
const SKILL = '.agents/skills/x/SKILL.md';
const NOTE = 'Kept linked skills in .claude/skills, the tool reads them from .agents/skills: x';

const output = (): string =>
  [console.log, console.error, console.warn]
    .flatMap((method) => vi.mocked(method).mock.calls.flat())
    .join('\n');

/** On Windows a junction is always absolute, and needs no rights. */
async function link(target: string, path = LINK): Promise<void> {
  const parent = join(path, '..');
  await mkdir(parent, { recursive: true });
  const isAbsolute = target.startsWith('/') || /^[A-Za-z]:/.test(target);
  const onWindows = process.platform === 'win32' && !isAbsolute;
  await symlink(onWindows ? join(await realpath(parent), target) : target, path, 'junction');
}

async function project(prs = ''): Promise<void> {
  await enterDirectory();
  await write(
    'promptscript.yaml',
    "id: t\nsyntax: '1.6.0'\ntargets:\n  - claude\nincludePromptScriptSkill: false\n"
  );
  await write(
    '.promptscript/project.prs',
    `@meta { id: "t" syntax: "1.6.0" }\n@identity { """Tester.""" }\n${prs}`
  );
  await write(SKILL, SOURCE);
}

useCompileHooks();

describe('compile with a skill folder which is a link', () => {
  it('leaves the folder of an installed skill as it is and says so once', async () => {
    await project();
    await link('../../.agents/skills/x');

    expect(await compile()).toBeUndefined();

    expect(output().split(NOTE)).toHaveLength(2);
    expect(output()).not.toContain('another text');
    expect(await read('CLAUDE.md')).toContain('Tester.');
    expect(await compile({ force: true })).toBeUndefined();
    expect(lstatSync(LINK).isSymbolicLink()).toBe(true);
    expect(await read(SKILL)).toBe(SOURCE);
    expect(await compile({ check: true })).toBeUndefined();
  });

  it('takes the layout of Prettier for no other text', async () => {
    await project();
    const source = SOURCE.replace('Do x.', '1. Do x.\n1. Do y.\n\n* Do *z*.');
    await write(SKILL, source);
    await link('../../.agents/skills/x');

    expect(await compile()).toBeUndefined();

    expect(output()).toContain(NOTE);
    expect(output()).not.toContain('another text');
  });

  it('gives up the record of a folder which became a link', async () => {
    await project();
    expect(await compile()).toBeUndefined();
    expect(await read('.promptscript-generated.json')).toContain('.claude/skills/x/SKILL.md');
    await rm(LINK, { recursive: true });
    await link('../../.agents/skills/x');

    expect(await compile()).toBeUndefined();

    expect(output()).not.toContain('Delete it');
    expect(await read(SKILL)).toBe(SOURCE);
    expect(await read('.promptscript-generated.json')).not.toContain('.claude/skills/x');
    expect(await compile({ check: true })).toBeUndefined();
  });

  it('shows no difference for it in prs diff', async () => {
    await project();
    await link('../../.agents/skills/x');
    await compile();
    vi.mocked(console.log).mockClear();

    await diffCommand({ check: true, pager: false });

    expect(process.exitCode).toBeUndefined();
    expect(output()).toContain(NOTE);
    expect(output()).not.toContain('modified');
  });

  it('warns when the skill in the link has another text', async () => {
    await project('@extend skills.x { description: "Does x and y." }\n');
    await link('../../.agents/skills/x');

    expect(await compile()).toBeUndefined();

    expect(output()).toContain('another text than the project: .claude/skills/x.');
    expect(await read(SKILL)).toBe(SOURCE);
  });

  describe('still stops for', () => {
    const outside: string[] = [];

    async function outsideFolder(): Promise<string> {
      const directory = await realpath(await mkdtemp(join(tmpdir(), 'linked-skills-outside-')));
      outside.push(directory);
      return directory;
    }

    async function expectRefused(): Promise<void> {
      expect(await compile({ force: true })).toBe(1);
      expect(output()).toContain('traverses a symbolic link');
      expect(existsSync('CLAUDE.md')).toBe(false);
      expect(await read(SKILL)).toBe(SOURCE);
      for (const directory of outside.splice(0)) await rm(directory, { recursive: true });
    }

    it('a link which leads out of the project', async () => {
      await project();
      const target = join(await outsideFolder(), 'skills/x');
      await write(join(target, 'SKILL.md'), SOURCE);
      await link(target);

      await expectRefused();
    });

    it('a link which leads out over a second link', async () => {
      await project();
      const target = join(await outsideFolder(), 'skills/x');
      await write(join(target, 'SKILL.md'), SOURCE);
      await link(target, 'a/skills/x');
      await link('../../a/skills/x');

      await expectRefused();
    });

    it('a link which comes back over a folder outside', async () => {
      await project();
      const between = join(await outsideFolder(), 'skills/x');
      await link(await realpath('.agents/skills/x'), between);
      await link(between, 'a/skills/x');
      await link('../../a/skills/x');

      await expectRefused();
    });

    it('a link of the whole skills folder', async () => {
      await project();
      await link('../.agents/skills', '.claude/skills');

      await expectRefused();
    });

    it('a link to another skill', async () => {
      await project();
      await write('.agents/skills/y/SKILL.md', SOURCE.replace('name: x', 'name: y'));
      await link('../../.agents/skills/y');

      await expectRefused();
    });

    it('a link to a folder which is no skill', async () => {
      await project();
      await mkdir('b/skills/x', { recursive: true });
      await link('../../b/skills/x');

      await expectRefused();
    });

    it('a linked file in a real skill folder', async () => {
      await project();
      await mkdir(LINK, { recursive: true });
      await symlink('../../../.agents/skills/x/SKILL.md', join(LINK, 'SKILL.md'), 'file');

      await expectRefused();
    });
  });
});

describe('compile with metadata of a skill which is no string', () => {
  const TAGS = SOURCE.replace('---\n\n', 'metadata:\n  tags: [a, b]\n  owner: me\n---\n\n');

  it.each([
    ['.agents/skills/x/SKILL.md', ''],
    ['.promptscript/skills/x/SKILL.md', ''],
    ['.promptscript/shared/x.md', '@use ./shared/x.md\n'],
    ['.promptscript/shared/x/SKILL.md', '@use ./shared\n'],
  ])('warns once for %s and keeps the value in the copy', async (path, use) => {
    await project();
    await rm('.agents', { recursive: true });
    await write(
      '.promptscript/project.prs',
      `@meta { id: "t" syntax: "1.6.0" }\n${use}@identity { """Tester.""" }\n`
    );
    await write(path, TAGS);

    expect(await compile()).toBeUndefined();

    expect(output().split('metadata value "tags" is not a string')).toHaveLength(2);
    expect(output()).toContain(`${path}:5: metadata`);
    expect(await read('.claude/skills/x/SKILL.md')).toContain('tags: [a, b]');
  });
});
