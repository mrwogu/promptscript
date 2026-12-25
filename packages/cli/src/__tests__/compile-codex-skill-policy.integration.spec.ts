import { existsSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { diffCommand } from '../commands/diff.js';
import {
  compile,
  enterDirectory,
  expectSettled,
  read,
  useCompileHooks,
  write,
} from './skill-compile-harness.js';

const DIRECTORY = '.agents/skills/alpha';
const POLICY = `${DIRECTORY}/agents/openai.yaml`;
const MINE = 'interface:\n  display_name: Mine\n';
const MINE_WITH_POLICY = `${MINE}policy:\n  allow_implicit_invocation: false\n`;

const setting = (isDisabled: boolean): Promise<void> =>
  write(
    '.promptscript/project.prs',
    '@meta { id: "t" syntax: "1.0.0" }\n@identity { """You are a tester.""" }\n' +
      '@skills { alpha: { description: "Alpha" content: "Text." ' +
      `disableModelInvocation: ${isDisabled} } }\n`
  );

async function createProject(output = ''): Promise<void> {
  await enterDirectory();
  await write(
    'promptscript.yaml',
    `id: t\nsyntax: '1.0.0'\ntargets:\n  - codex\nincludePromptScriptSkill: false\n${output}`
  );
  await setting(false);
}

const keptWarnings = (): string[] =>
  vi
    .mocked(console.log)
    .mock.calls.concat(vi.mocked(console.warn).mock.calls)
    .map((call) => call.join(' '))
    .filter((line) => line.includes('Kept') && line.includes('openai.yaml'));

useCompileHooks();

describe('agents/openai.yaml of a skill', () => {
  describe.each([
    ['without a manifest', ''],
    ['with a manifest', 'output:\n  manifest: true\n'],
    ['without markers', 'output:\n  markers: none\n'],
  ])('%s', (_name, output) => {
    it('should be written and removed with the setting', async () => {
      await createProject(output);
      await setting(true);
      await expectSettled();
      expect(await read(POLICY)).toContain('allow_implicit_invocation: false');

      await setting(false);
      await expectSettled();

      expect(existsSync(POLICY)).toBe(false);
    });

    it('should stay when the user wrote it into the folder of a generated skill', async () => {
      await createProject(output);
      await compile();
      await write(POLICY, MINE);
      await setting(true);

      expect(await compile()).toBeUndefined();

      expect(await read(POLICY)).toBe(MINE);
      expect(keptWarnings()).toHaveLength(1);
      expect(keptWarnings()[0]).toContain('disableModelInvocation: true');
      expect(await compile({ check: true })).toBeUndefined();
      expect(await diffCommand({ check: true, pager: false })).toBeUndefined();
      expect(process.exitCode).toBeUndefined();

      await setting(false);
      expect(await compile()).toBeUndefined();
      expect(await read(POLICY)).toBe(MINE);
    });

    it('should be replaced with --force', async () => {
      await createProject(output);
      await compile();
      await write(POLICY, MINE);
      await setting(true);

      expect(await compile({ force: true })).toBeUndefined();

      expect(await read(POLICY)).toContain('promptscript-generated');
    });
  });

  it.each([
    ['in lines', MINE_WITH_POLICY],
    ['in one line', `${MINE}policy: { allow_implicit_invocation: false }\n`],
  ])('should have no warning when the file of the user has the policy: %s', async (_name, mine) => {
    await createProject();
    await compile();
    await write(POLICY, mine);
    await setting(true);

    expect(await compile()).toBeUndefined();

    expect(await read(POLICY)).toBe(mine);
    expect(keptWarnings()).toEqual([]);
  });

  it('should be replaced when the config has overwrite', async () => {
    await createProject('output:\n  overwrite: true\n');
    await compile();
    await write(POLICY, MINE);
    await setting(true);

    await expectSettled();

    expect(await read(POLICY)).toContain('promptscript-generated');
  });
});
