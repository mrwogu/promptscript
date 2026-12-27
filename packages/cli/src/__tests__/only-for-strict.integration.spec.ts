import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { validateCommand } from '../commands/validate.js';
import { compile, enterDirectory, read, useCompileHooks, write } from './skill-compile-harness.js';

useCompileHooks();

async function project(targets: string[], source: string, config = ''): Promise<void> {
  await enterDirectory();
  const list = targets.map((name) => `  - ${name}\n`).join('');
  await write(
    'promptscript.yaml',
    `id: t\nsyntax: '1.8.0'\nincludePromptScriptSkill: false\ntargets:\n${list}${config}`
  );
  await write('.promptscript/project.prs', `@meta { id: "t" syntax: "1.8.0" }\n${source}\n`);
}

async function validate(options: Parameters<typeof validateCommand>[0]): Promise<unknown> {
  process.exitCode = undefined;
  await validateCommand(options);
  const code = process.exitCode;
  process.exitCode = undefined;
  return code;
}

const skill = (list: string): string =>
  `@skills { s: { description: "S" content: "Do." onlyFor: ${list} } }`;
/** This version writes its skills to the folder of Codex */
const CURSOR = 'cursor:\n      version: full';
const SKILL_FILE = '.agents/skills/s/SKILL.md';

describe('--strict with onlyFor', () => {
  it('fails before a write when a left-out target reads the file', async () => {
    await project(['codex', CURSOR], skill('["codex"]'));

    expect(await compile({ strict: true })).toBe(1);
    expect(existsSync(SKILL_FILE)).toBe(false);
    expect(await compile()).toBeUndefined();
    expect(existsSync(SKILL_FILE)).toBe(true);
  });

  it('fails in compile and validate when no configured target gets the entry', async () => {
    await project(['claude'], skill('["codex"]'));

    expect(await compile({ strict: true })).toBe(1);
    expect(await validate({ strict: true })).toBe(1);
    expect(await validate({})).toBeUndefined();
  });

  it('passes when the list fits', async () => {
    await project(['codex', CURSOR], skill('["codex", "cursor"]'));

    expect(await compile({ strict: true })).toBeUndefined();
    expect(await validate({ strict: true })).toBeUndefined();
  });
});

describe('onlyFor with the config', () => {
  it('stops a required guard which does not reach a configured target', async () => {
    await project(
      ['claude', 'cursor'],
      '@guards { g: { applyTo: ["a/**"] content: "G." onlyFor: ["claude"] } }',
      'validation:\n  requiredGuards: [g]\n'
    );

    expect(await compile()).toBe(1);
    expect(await validate({})).toBe(1);
  });

  it('limits a skill which only has a SKILL.md', async () => {
    await project(['claude', 'codex'], '@skills { found: { onlyFor: ["codex"] } }');
    await write(
      '.promptscript/skills/found/SKILL.md',
      '---\nname: found\ndescription: Found\n---\n\nFound text.\n'
    );

    expect(await compile({ strict: true })).toBeUndefined();
    expect(await read('.agents/skills/found/SKILL.md')).toContain('Found text.');
    expect(existsSync('.claude/skills/found/SKILL.md')).toBe(false);
  });
});
