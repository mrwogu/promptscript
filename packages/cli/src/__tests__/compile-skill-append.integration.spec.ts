import { describe, expect, it, vi } from 'vitest';
import { existsSync } from 'node:fs';
import { rm, symlink } from 'node:fs/promises';
import { resolve } from 'node:path';
import { diffCommand } from '../commands/diff.js';
import { compile, enterDirectory, read, useCompileHooks, write } from './skill-compile-harness.js';

const UNIVERSAL = '.agents/skills/alpha/SKILL.md';
const LOCAL = '.promptscript/skills/alpha/SKILL.md';
const SOURCE = '---\nname: alpha\ndescription: Alpha skill\n---\n\nBody\n';

/** A project with a text appended to a skill which no file declares. */
async function createProject(target: string, text = 'One'): Promise<void> {
  await enterDirectory();
  await write(
    'promptscript.yaml',
    `id: t\nsyntax: '1.0.0'\ntargets:\n  - ${target}\n` +
      'includePromptScriptSkill: false\noutput:\n  markers: none\n'
  );
  await write(
    '.promptscript/project.prs',
    '@meta { id: "t" syntax: "1.0.0" }\n@identity { """You are a tester.""" }\n' +
      `@extend skills.alpha.content { """${text}""" }\n`
  );
}

const occurrences = (text: string): number => text.split('One').length - 1;

useCompileHooks();

describe('a skill with an appended text', () => {
  it('keeps its appended body until removal is confirmed with --force', async () => {
    await createProject('codex');
    await write(LOCAL, SOURCE);
    await compile();
    await rm('.promptscript/skills', { recursive: true });

    expect([await compile(), await compile()]).toEqual([undefined, undefined]);
    expect(occurrences(await read(UNIVERSAL))).toBe(1);

    expect(await compile({ force: true })).toBeUndefined();
    expect(existsSync(UNIVERSAL)).toBe(false);
  });

  it('does not grow when only its generated copy is left, with a file of the user', async () => {
    await createProject('codex');
    await write(LOCAL, SOURCE);
    const codes = [await compile()];
    await rm('.promptscript/skills', { recursive: true });
    await write('.agents/skills/alpha/notes.md', 'Mine.\n');

    codes.push(await compile(), await compile(), await compile());

    // The copy holds the text already, so writing it again is refused.
    expect(codes).toEqual([undefined, 1, 1, 1]);
    expect(occurrences(await read(UNIVERSAL))).toBe(1);
  });

  it.each([{}, { force: true }, { force: true, dryRun: true }])(
    'is not written into the SKILL.md it was read from: %o',
    async (options) => {
      await createProject('codex');
      await write(UNIVERSAL, SOURCE);
      const error = vi.mocked(console.error);
      error.mockClear();

      const codes = [await compile(options), await compile(options), await compile(options)];

      expect(await read(UNIVERSAL)).toBe(SOURCE);
      expect(codes).toEqual([1, 1, 1]);
      expect(error.mock.calls.join('\n')).toContain('No file was written. Move the whole skill');
    }
  );

  it('is not written with the phases of an inline @use either', async () => {
    await createProject('codex');
    await write(
      '.promptscript/phase.prs',
      '@meta { id: "f" syntax: "1.0.0" }\n@skills { phase: { description: "p" content: "One" } }\n'
    );
    await write(
      '.promptscript/project.prs',
      '@meta { id: "t" syntax: "1.0.0" }\n@identity { """You are a tester.""" }\n' +
        '@skills {\n  alpha: {}\n  @use ./phase\n}\n'
    );
    await write(UNIVERSAL, SOURCE);
    const error = vi.mocked(console.error);
    error.mockClear();

    const codes = [await compile(), await compile({ force: true })];

    expect(codes).toEqual([1, 1]);
    expect(await read(UNIVERSAL)).toBe(SOURCE);
    expect(error.mock.calls.join('\n')).toContain('the phases of an inline @use');
  });

  it.each(['\n', '\r\n'])(
    'compiles over the SKILL.md it was read from when the append is empty: %j',
    async (lineEnding) => {
      await createProject('codex', '');
      const source = SOURCE.replaceAll('\n', lineEnding);
      await write(UNIVERSAL, source);

      const codes = [await compile(), await compile({ force: true })];

      expect(codes).toEqual([undefined, undefined]);
      expect(await read(UNIVERSAL)).toBe(source);
    }
  );

  // compile stops at such a link before, and diff also looks at the file behind it
  it.each(['\n', '\r\n'])(
    'is no change for diff when the append is empty and a folder is a link: %j',
    async (lineEnding) => {
      await createProject('codex', '');
      await write('shared/skills/alpha/SKILL.md', SOURCE.replaceAll('\n', lineEnding));
      await symlink(resolve('shared'), '.agents', 'junction');
      const error = vi.mocked(console.error);
      error.mockClear();

      await diffCommand({ all: true });

      expect(error.mock.calls.join('\n')).toBe('');
      expect(process.exitCode).toBeUndefined();
    }
  );

  it('is written for a target outside the directory of the SKILL.md', async () => {
    await createProject('claude');
    await write(UNIVERSAL, SOURCE);

    const codes = [await compile(), await compile()];

    expect(codes).toEqual([undefined, undefined]);
    expect(occurrences(await read('.claude/skills/alpha/SKILL.md'))).toBe(1);
    expect(await read(UNIVERSAL)).toBe(SOURCE);
  });

  it.each([
    ['with one SKILL.md', ['base/']],
    ['with two SKILL.md files, for the one which is used', ['base/', '']],
  ])('warns once about another description of an inherited project %s', async (_name, projects) => {
    await createProject('claude');
    const file = (description: string): string => SOURCE.replace('Alpha skill', description);
    for (const project of projects) await write(project + LOCAL, file(`Alpha of ${project}`));
    await write(
      'base/.promptscript/project.prs',
      '@meta { id: "b" syntax: "1.0.0" }\n@skills { alpha: { description: "Prs" } }\n'
    );
    await write(
      '.promptscript/project.prs',
      '@meta { id: "t" syntax: "1.0.0" }\n@inherit ../base/.promptscript/project\n' +
        '@extend skills.alpha.content { """One""" }\n'
    );
    const warn = vi.mocked(console.warn);
    warn.mockClear();
    const log = vi.mocked(console.log);
    log.mockClear();

    await compile();

    const printed = [...warn.mock.calls, ...log.mock.calls].join('\n');
    const warned = [...printed.matchAll(/differs from (.+?SKILL\.md)/g)].map((match) => match[1]);
    const used = `${process.cwd()}/${projects.at(-1)}${LOCAL}`;
    expect(warned).toEqual([expect.stringContaining(used)]);
  });
});
