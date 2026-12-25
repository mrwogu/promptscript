import { describe, expect, it, vi } from 'vitest';
import { rm } from 'node:fs/promises';
import { compile, enterDirectory, read, useCompileHooks, write } from './skill-compile-harness.js';

function configure(target: string, manifest = false): Promise<void> {
  return write(
    'promptscript.yaml',
    `id: t\nsyntax: '1.6.0'\ntargets:\n  - ${target}\nincludePromptScriptSkill: false\n` +
      `output:\n  markers: static\n${manifest ? '  manifest: true\n' : ''}`
  );
}

const project = (server: string): Promise<void> =>
  write(
    '.promptscript/project.prs',
    `@meta { id: "t" syntax: "1.6.0" }\n@identity { """Tester.""" }\n` +
      `@mcpServers { ${server}: { transport: "stdio" command: ["${server}"] } }\n`
  );

const errors = (): string => vi.mocked(console.error).mock.calls.flat().join('\n');

async function compileTwice(target: string, manifest: boolean): Promise<void> {
  await enterDirectory();
  await configure(target, manifest);
  await project('first');
  expect(await compile()).toBeUndefined();
  await project('second');
}

useCompileHooks();

describe.each([
  ['claude', '.mcp.json'],
  ['codex', '.codex/mcp.json'],
  ['factory', '.factory/mcp.json'],
  ['gemini', '.gemini/mcp_config.json'],
  ['github', '.vscode/mcp.json'],
])('a changed MCP file of %s', (target, file) => {
  it('is refused with the cause, and the way out works', async () => {
    await compileTwice(target, false);

    expect(await compile()).toBe(1);
    expect(errors()).toContain('JSON files cannot carry a marker');
    expect(errors()).toContain('`output.manifest: true`');

    await configure(target, true);
    await rm(file);
    expect(await compile()).toBeUndefined();

    await project('third');
    expect(await compile()).toBeUndefined();
    expect(await read(file)).toContain('third');
  });
});

describe('a manifest turned on before the change', () => {
  it('records the unchanged file, so no --force is needed', async () => {
    await enterDirectory();
    await configure('claude');
    await project('first');
    await compile();
    await configure('claude', true);
    await compile();
    await project('second');

    expect(await compile()).toBeUndefined();
  });
});

describe('a dry run over an own JSON file without a record', () => {
  it('does not say that PromptScript did not generate it', async () => {
    await compileTwice('claude', false);
    vi.mocked(console.log).mockClear();

    await compile({ dryRun: true });

    const output = vi.mocked(console.log).mock.calls.flat().join('\n');
    expect(output).toContain('.mcp.json (PromptScript cannot tell if it generated this file)');
  });
});

describe('compile --check over an own JSON file without a record', () => {
  it('ends with the way out', async () => {
    await compileTwice('claude', false);

    expect(await compile({ check: true })).toBe(1);

    const last = String(vi.mocked(console.error).mock.calls.at(-1)?.join(' '));
    expect(last).toContain('.mcp.json');
    expect(last).toContain('`output.manifest: true`');
  });
});

describe('a listed JSON file which the user edited', () => {
  it('gets no advice once the manifest is off again', async () => {
    await compileTwice('claude', true);
    await configure('claude');
    await write('.mcp.json', '{}\n');

    expect(await compile()).toBe(1);

    expect(errors()).not.toContain('JSON files cannot carry a marker');
  });

  it('is refused without advice about the manifest', async () => {
    await compileTwice('claude', true);
    await write('.mcp.json', '{}\n');

    expect(await compile()).toBe(1);

    expect(errors()).not.toContain('JSON files cannot carry a marker');
    expect(errors()).not.toContain('no record of it');
  });
});
