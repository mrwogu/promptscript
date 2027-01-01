import { readdir, readFile } from 'node:fs/promises';
import { parse } from 'node:path';
import { getAgentFieldStatus, listNativeAgentTargets, type KnownTarget } from '@promptscript/core';
import { describe, expect, it, vi } from 'vitest';
import { migrateCommand } from '../commands/migrate.js';
import { targetsWithoutLimits } from '../migrate-sources/agent-limits.js';
import { ConsoleOutput } from '../output/console.js';
import { compile, enterDirectory, useCompileHooks, write } from './skill-compile-harness.js';

const PROJECT = '@meta { id: "t" syntax: "1.6.0" }\n@identity { """You are a tester.""" }\n';
const LIMITS = {
  free: '',
  tools: 'tools: [Read]\n',
  empty: 'tools: []\n',
  denied: 'disallowedTools: [Bash]\n',
};

useCompileHooks();

const agent = (name: string, limit: string): string =>
  `---\nname: ${name}\ndescription: Reads\n${limit}---\n\nRead.\n`;

/** What compile writes for each agent, with the same name in all of them. */
async function writtenAgents(target: KnownTarget): Promise<Record<string, string>> {
  await enterDirectory();
  await write(
    'promptscript.yaml',
    `id: t\nsyntax: '1.6.0'\noutput: { markers: static }\ntargets:\n  - ${target}: { version: full }\n`
  );
  await write('.promptscript/project.prs', PROJECT);
  for (const [name, limit] of Object.entries(LIMITS)) {
    await write(`.promptscript/agents/${name}.md`, agent(name, limit));
  }
  expect(await compile()).toBeUndefined();
  const written: Record<string, string> = {};
  for (const path of await readdir('.', { recursive: true })) {
    const { name } = parse(path);
    if (path.startsWith('.promptscript') || !Object.hasOwn(LIMITS, name)) continue;
    written[name] = (await readFile(path, 'utf-8')).replaceAll(name, 'NAME');
  }
  return written;
}

describe('the limits of an agent', () => {
  // A new target is in this list as soon as the catalogue has it
  it.each(listNativeAgentTargets())('are known as %s writes them', async (target) => {
    const written = await writtenAgents(target);
    expect(Object.keys(written).sort()).toEqual(Object.keys(LIMITS).sort());
    const isWritten = (name: keyof typeof LIMITS): boolean => written[name] !== written['free'];
    const isInCatalogue = (field: 'tools' | 'disallowedTools'): boolean =>
      getAgentFieldStatus(target, field) !== 'not-supported';

    expect(isInCatalogue('tools')).toBe(isWritten('tools'));
    expect(isInCatalogue('disallowedTools')).toBe(isWritten('denied'));
    expect(!targetsWithoutLimits({ tools: ['Read'] }).includes(target)).toBe(isWritten('tools'));
    expect(!targetsWithoutLimits({ tools: [] }).includes(target)).toBe(isWritten('empty'));
    expect(!targetsWithoutLimits({ disallowedTools: ['Bash'] }).includes(target)).toBe(
      isWritten('denied')
    );
  });

  describe('which cursor and codex cannot write', () => {
    async function migrate(): Promise<string[]> {
      const warn = vi.spyOn(ConsoleOutput, 'warn').mockReturnValue();
      await migrateCommand({ static: true });
      const agents = warn.mock.calls.map(([text]) => text).filter((text) => /agent/i.test(text));
      expect(await compile()).toBeUndefined();
      return agents;
    }

    async function written(): Promise<string[]> {
      const files = await readdir('.', { recursive: true });
      return files
        .map((path) => path.replaceAll('\\', '/'))
        .filter((path) => /^\.(claude|codex|cursor).*some\./.test(path))
        .sort();
    }

    async function ruler(): Promise<void> {
      await enterDirectory();
      const config = 'default_agents = ["claude", "codex", "cursor"]\n[agents]\nenabled = true\n';
      await write('.ruler/ruler.toml', config);
      await write('.ruler/agents/some.md', agent('some', LIMITS.tools));
    }

    it('keep the agent of Ruler away from them', async () => {
      await ruler();

      expect(await migrate()).toEqual([
        'These agents are left out for codex and cursor: some. Their files limit what they may ' +
          'do, and PromptScript cannot write that limit there, so they could do more. ' +
          'promptscript.yaml has them in excludeAgents.',
      ]);
      expect(await written()).toEqual(['.claude/agents/some.md']);
    });

    it('keep it out of a project which has them as targets', async () => {
      await ruler();
      await write(
        'promptscript.yaml',
        "id: t\nsyntax: '1.6.0'\ntargets: [claude, codex, cursor]\n"
      );
      await write('.promptscript/project.prs', PROJECT);

      expect(await migrate()).toEqual([
        expect.stringContaining(
          'Agent some was left out: PromptScript cannot write its limits for codex, cursor,'
        ),
      ]);
      expect(await written()).toEqual([]);
    });

    it('keep the subagent of rulesync away from them', async () => {
      await enterDirectory();
      await write(
        'rulesync.jsonc',
        '{"targets":["claudecode","codexcli","cursor"],"features":["*"]}'
      );
      const sections = 'codexcli:\n  tools: [Read]\ncursor:\n  tools: [Read]\n';
      await write('.rulesync/subagents/some.md', agent('some', sections));

      expect(await migrate()).toContain(
        'Agent some was left out for codex and cursor: PromptScript cannot write its limits ' +
          'there, so it could do more.'
      );
      expect(await written()).toEqual(['.claude/agents/some.md']);
    });
  });
});
