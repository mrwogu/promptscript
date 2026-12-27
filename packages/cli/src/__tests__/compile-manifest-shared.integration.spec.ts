import { describe, expect, it, vi } from 'vitest';
import { existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { diffCommand } from '../commands/diff.js';
import { compile, enterDirectory, useCompileHooks, write } from './skill-compile-harness.js';

useCompileHooks();

const settings = (entry: string, target: string, extra = ''): string =>
  `id: t\nsyntax: '1.6.0'\ninput:\n  entry: .promptscript/${entry}.prs\n` +
  `targets:\n  - ${target}\nincludePromptScriptSkill: false\n${extra}`;

const source = (blocks: string): string =>
  `@meta { id: "t" syntax: "1.6.0" }\n@identity { """Text.""" }\n${blocks}\n`;

const agent = (name: string): string =>
  `@agents { agent-${name}: { description: "Agent" content: """Text.""" } }`;

/** Two sources, each compiled by a config and by a build into the same directory. */
async function createProject(target: string, a: string, b: string): Promise<void> {
  await enterDirectory();
  const build = 'builds:\n  b:\n    entry: .promptscript/b.prs\n';
  await write('promptscript.yaml', settings('a', target, build));
  await write('b.yaml', settings('b', target));
  await write('.promptscript/a.prs', source(a));
  await write('.promptscript/b.prs', source(b));
}

const SHARED = [
  {
    file: '.codex/agents/agent-a.toml',
    target: 'codex:\n      version: full',
    a: agent('a'),
    b: agent('b'),
  },
  {
    file: '.codex/config.toml',
    target: 'codex:\n      version: full',
    a: '@mcpServers { srv: { transport: "stdio" command: ["srv"] } }',
    b: agent('b'),
  },
  {
    file: '.gemini/commands/a.toml',
    target: 'gemini:\n      version: full',
    a: '@shortcuts { "/a": { description: "Command" content: """One.\nTwo.""" } }',
    b: '@shortcuts { "/b": { description: "Command" content: """One.\nTwo.""" } }',
  },
  {
    file: '.factory/rules/standards/a.md',
    target: 'factory:\n      version: full\n      rulesMode: split',
    a: '@standards { a: ["One"] }',
    b: '@standards { b: ["One"] }',
  },
  {
    file: 'promptscript-out/a.json',
    target: 'bundle:\n      output: promptscript-out/index.json',
    a: '@prompts { a: { description: "A" user: "A." } }',
    b: '@prompts { b: { description: "B" user: "B." } }',
  },
];

describe('files which another config or build wrote into a managed directory', () => {
  it.each(SHARED)('stay: $file', async ({ file, target, a, b }) => {
    await createProject(target, a, b);
    expect(await compile()).toBeUndefined();
    expect(existsSync(file)).toBe(true);

    for (const run of [{ config: 'b.yaml' }, { build: 'b' }]) {
      expect(await compile(run)).toBeUndefined();
      expect(existsSync(file)).toBe(true);
    }

    vi.mocked(console.log).mockClear();
    await diffCommand({ format: 'json', build: 'b' });
    const report = JSON.parse(String(vi.mocked(console.log).mock.calls[0]?.[0])) as {
      changes: { path: string; kind: string }[];
    };
    expect(report.changes.filter(({ kind }) => kind === 'removed')).toEqual([]);
    // Its own config still removes it
    await write('.promptscript/a.prs', source(b));
    expect(await compile()).toBeUndefined();
    expect(existsSync(file)).toBe(false);
  });
});

describe('config files with the usual names side by side', () => {
  it.each([
    ['promptscript.yaml', 'promptscript.yml'],
    ['promptscript.yml', '.promptscriptrc.yaml'],
  ])('%s and %s keep the files of each other', async (first, second) => {
    await enterDirectory();
    await write('.promptscript/a.prs', source(''));
    await write(first, settings('a', 'claude'));
    expect(await compile()).toBeUndefined();
    await write(second, settings('a', 'cline'));

    expect(await compile({ config: second })).toBeUndefined();
    expect(existsSync('CLAUDE.md')).toBe(true);
    expect(await compile({ config: first })).toBeUndefined();

    expect(existsSync('.clinerules')).toBe(true);
    for (const config of [first, second]) {
      expect(await compile({ config, check: true })).toBeUndefined();
    }
  });

  it.each([
    ['promptscript.yaml', 'promptscript.yml'],
    ['promptscript.yml', 'promptscript.yaml'],
    ['promptscript.yml', '.promptscriptrc.yml'],
  ])('%s renamed to %s takes its files over', async (before, after) => {
    await enterDirectory();
    await write('.promptscript/a.prs', source(''));
    await write(before, settings('a', 'cline'));
    expect(await compile()).toBeUndefined();
    await rm(before);
    await write(after, settings('a', 'claude'));

    expect(await compile()).toBeUndefined();

    expect(existsSync('.clinerules')).toBe(false);
    expect(await compile({ check: true })).toBeUndefined();
  });
});
