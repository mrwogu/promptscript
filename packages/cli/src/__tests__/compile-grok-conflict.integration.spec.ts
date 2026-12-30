import { describe, expect, it, vi } from 'vitest';
import { compile, enterDirectory, read, useCompileHooks, write } from './skill-compile-harness.js';

const OWN_TEXT = '# My own notes\n';

async function projectWithOwnClaudeFile(targets: string): Promise<void> {
  await enterDirectory();
  await write(
    'promptscript.yaml',
    `id: t\nsyntax: '1.6.0'\n${targets}\nincludePromptScriptSkill: false\n`
  );
  await write(
    '.promptscript/project.prs',
    '@meta { id: "t" syntax: "1.6.0" }\n@identity { """Tester.""" }\n'
  );
  await write('CLAUDE.md', OWN_TEXT);
}

const errors = (): string => vi.mocked(console.error).mock.calls.flat().join('\n');
const printed = (): string =>
  [console.log, console.warn, console.error]
    .flatMap((method) => vi.mocked(method).mock.calls.flat())
    .join('\n');

useCompileHooks();

describe('a CLAUDE.md of the user and the grok target', () => {
  it('names version: simple before --force when grok has no version', async () => {
    await projectWithOwnClaudeFile('targets: [grok]');

    expect(await compile()).toBe(1);

    expect(errors()).toContain('version: simple');
    expect(errors().indexOf('version: simple')).toBeLessThan(errors().indexOf('--force'));
    expect(await read('CLAUDE.md')).toBe(OWN_TEXT);
  });

  it('is kept with version: simple', async () => {
    await projectWithOwnClaudeFile('targets:\n  - grok: { version: simple }');

    expect(await compile()).toBeUndefined();

    expect(await read('CLAUDE.md')).toBe(OWN_TEXT);
  });

  it('shows the same advice in a dry run', async () => {
    await projectWithOwnClaudeFile('targets: [grok]');

    await compile({ dryRun: true });

    expect(printed()).toContain('Would conflict');
    expect(printed()).toContain('version: simple');
  });

  it('reads the targets of the build profile', async () => {
    await projectWithOwnClaudeFile('targets: [github]\nbuilds:\n  g: { targets: [grok] }');

    expect(await compile({ build: 'g' })).toBe(1);

    expect(errors()).toContain('version: simple');
  });

  it.each([
    ['grok with a version', 'targets:\n  - grok: { version: full }'],
    ['the claude target', 'targets: [claude]'],
    ['grok before claude', 'targets: [grok, claude]'],
    ['grok after claude', 'targets: [claude, grok]'],
  ])('gives no advice about grok for %s', async (_name, targets) => {
    await projectWithOwnClaudeFile(targets);

    expect(await compile()).toBe(1);

    expect(errors()).toContain('--force');
    expect(errors()).not.toContain('version: simple');
  });
});
