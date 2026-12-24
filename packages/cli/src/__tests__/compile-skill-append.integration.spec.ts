import { describe, expect, it, vi } from 'vitest';
import { rm } from 'node:fs/promises';
import { compile, enterDirectory, read, useCompileHooks, write } from './skill-compile-harness.js';

const UNIVERSAL = '.agents/skills/alpha/SKILL.md';
const LOCAL = '.promptscript/skills/alpha/SKILL.md';
const SOURCE = '---\nname: alpha\ndescription: Alpha skill\n---\n\nBody\n';

/** A project with a text appended to a skill which no file declares. */
async function createProject(target: string): Promise<void> {
  await enterDirectory();
  await write(
    'promptscript.yaml',
    `id: t\nsyntax: '1.0.0'\ntargets:\n  - ${target}\n` +
      'includePromptScriptSkill: false\noutput:\n  markers: none\n'
  );
  await write(
    '.promptscript/project.prs',
    '@meta { id: "t" syntax: "1.0.0" }\n@identity { """You are a tester.""" }\n' +
      '@extend skills.alpha.content { """One""" }\n'
  );
}

const occurrences = (text: string): number => text.split('One').length - 1;

useCompileHooks();

describe('a skill with an appended text', () => {
  it('does not grow when only its generated copy is left', async () => {
    await createProject('codex');
    await write(LOCAL, SOURCE);
    await compile();
    await rm('.promptscript/skills', { recursive: true });

    await compile();
    await compile();
    await compile();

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
      if ('force' in options) {
        expect(codes).toEqual([1, 1, 1]);
        expect(error.mock.calls.join('\n')).toContain('.promptscript/skills');
      }
    }
  );

  it('is written for a target outside the directory of the SKILL.md', async () => {
    await createProject('claude');
    await write(UNIVERSAL, SOURCE);

    await compile();
    await compile();

    expect(occurrences(await read('.claude/skills/alpha/SKILL.md'))).toBe(1);
    expect(await read(UNIVERSAL)).toBe(SOURCE);
  });
});
