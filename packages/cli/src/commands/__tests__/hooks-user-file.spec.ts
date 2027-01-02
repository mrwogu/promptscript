import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { hooksCommand } from '../hooks.js';

const PRS_HOOK = { hooks: [{ type: 'command', command: 'prs hook pre-edit' }] };

describe('prs hooks with a settings file of the user', () => {
  const originalCwd = process.cwd();
  let directory: string;

  const file = (path: string): string => join(directory, path);
  const write = async (path: string, content: string): Promise<void> => {
    await mkdir(dirname(file(path)), { recursive: true });
    await writeFile(file(path), content);
  };
  const printed = (): string => vi.mocked(console.error).mock.calls.join('\n');

  beforeEach(async () => {
    directory = await realpath(await mkdtemp(join(tmpdir(), 'prs-hooks-file-')));
    process.chdir(directory);
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    process.exitCode = undefined;
    vi.restoreAllMocks();
    await rm(directory, { recursive: true, force: true });
  });

  it.each([
    ['claude', '.claude/settings.json', { hooks: 'mine' }, '"hooks" is not an object'],
    ['gemini', '.gemini/settings.json', { hooks: ['mine'] }, '"hooks" is not an object'],
    [
      'claude',
      '.claude/settings.json',
      { hooks: { PreToolUse: { mine: true } } },
      '"hooks.PreToolUse" is not a list',
    ],
    [
      'windsurf',
      '.windsurf/hooks.json',
      { hooks: { post_write_code: 'mine' } },
      '"hooks.post_write_code" is not a list',
    ],
    [
      'factory',
      '.factory/hooks.json',
      { PostToolUse: 'mine' },
      '"hooks.PostToolUse" is not a list',
    ],
  ])('should not replace a value on install: %s %s', async (tool, path, settings, problem) => {
    const before = JSON.stringify(settings);
    await write(path, before);

    await hooksCommand('install', tool);

    expect(process.exitCode).toBe(1);
    expect(printed()).toContain(problem);
    expect(await readFile(file(path), 'utf8')).toBe(before);
  });

  it.each([
    ['a list', { hooks: [PRS_HOOK] }],
    ['an event which is not a list', { hooks: { PreToolUse: [PRS_HOOK], PostToolUse: 'mine' } }],
  ])('should not replace a value on uninstall: %s', async (_, settings) => {
    const before = JSON.stringify(settings);
    await write('.claude/settings.json', before);

    await hooksCommand('uninstall', 'claude');

    expect(process.exitCode).toBe(1);
    expect(await readFile(file('.claude/settings.json'), 'utf8')).toBe(before);
  });

  it.each([{ hooks: null }, { hooks: { PostToolUse: null } }])(
    'should install for factory next to settings with a null: %j',
    async (settings) => {
      const before = JSON.stringify(settings);
      await write('.factory/settings.json', before);

      await hooksCommand('install', 'factory');

      expect(process.exitCode).toBeUndefined();
      expect(await readFile(file('.factory/hooks.json'), 'utf8')).toContain('hook pre-edit');
      expect(await readFile(file('.factory/settings.json'), 'utf8')).toBe(before);
    }
  );

  it.each(['install', 'uninstall'] as const)(
    'keeps a legacy Factory command in another event on %s',
    async (action) => {
      const own = { hooks: [{ type: 'command', command: 'prs hook post-edit' }] };
      await write('.factory/settings.json', JSON.stringify({ hooks: { preToolUse: [own] } }));

      await hooksCommand(action, 'factory');

      const events = JSON.parse(await readFile(file('.factory/hooks.json'), 'utf8')) as {
        PreToolUse: unknown[];
      };
      expect(events.PreToolUse[0]).toEqual(own);
      expect(events.PreToolUse).toHaveLength(action === 'install' ? 2 : 1);
    }
  );

  it('adds no second Factory hook from the old settings file', async () => {
    const own = { type: 'command', command: 'mine.sh' };
    const old = (action: string): object => ({
      type: 'command',
      command: `/usr/local/bin/prs hook ${action}`,
    });
    await hooksCommand('install', 'factory');
    const installed = JSON.parse(await readFile(file('.factory/hooks.json'), 'utf8')) as {
      PreToolUse: unknown[];
      PostToolUse: unknown[];
    };
    await write(
      '.factory/settings.json',
      JSON.stringify({
        hooks: {
          PreToolUse: [{ hooks: [old('pre-edit'), own, old('post-edit')] }],
          PostToolUse: [{ hooks: [old('post-edit')] }],
        },
      })
    );

    await hooksCommand('install', 'factory');

    expect(JSON.parse(await readFile(file('.factory/hooks.json'), 'utf8'))).toEqual({
      PreToolUse: [...installed.PreToolUse, { hooks: [own, old('post-edit')] }],
      PostToolUse: installed.PostToolUse,
    });
  });

  it('should install into and uninstall from a file with a byte order mark', async () => {
    await write('.claude/settings.json', '\uFEFF{"model":"mine"}');

    await hooksCommand('install', 'claude');
    const installed = await readFile(file('.claude/settings.json'), 'utf8');
    await write('.claude/settings.json', `\uFEFF${installed}`);
    await hooksCommand('uninstall', 'claude');

    expect(process.exitCode).toBeUndefined();
    expect(installed).toContain('prs hook pre-edit');
    const after = JSON.parse(await readFile(file('.claude/settings.json'), 'utf8')) as object;
    expect(after).toEqual({ model: 'mine' });
  });

  it.each([
    ['claude', '.claude/settings.json', { hooks: null }],
    ['cursor', '.cursor/hooks.json', { hooks: { afterFileEdit: null } }],
  ])('should treat null as absent on install: %s', async (tool, path, settings) => {
    await write(path, JSON.stringify(settings));

    await hooksCommand('install', tool);

    expect(process.exitCode).toBeUndefined();
    expect(await readFile(file(path), 'utf8')).toContain('prs hook post-edit');
  });

  it.each([
    ['claude', '.claude/settings.json'],
    ['gemini', '.gemini/settings.json'],
    ['windsurf', '.windsurf/hooks.json'],
    ['factory', '.factory/hooks.json'],
  ])('should leave no empty events after uninstall: %s', async (tool, path) => {
    await write(path, '{}');

    await hooksCommand('install', tool);
    const installed = await readFile(file(path), 'utf8');
    await hooksCommand('uninstall', tool);

    expect(installed).toContain('prs hook pre-edit');
    expect(installed).toContain('prs hook post-edit');
    expect(JSON.parse(await readFile(file(path), 'utf8'))).toEqual({});
  });

  it('should keep the events of the user on uninstall', async () => {
    const own = { Stop: [], PreToolUse: [{ hooks: [{ type: 'command', command: 'mine.sh' }] }] };
    await write('.claude/settings.json', JSON.stringify({ hooks: own }));

    await hooksCommand('install', 'claude');
    await hooksCommand('uninstall', 'claude');

    expect(JSON.parse(await readFile(file('.claude/settings.json'), 'utf8'))).toEqual({
      hooks: own,
    });
  });

  it.each([
    ['claude', '.claude/settings.json', 'PreToolUse', ''],
    ['claude', '.claude/settings.json', 'PreToolUse', '\uFEFF'],
    ['factory', '.factory/hooks.json', 'PreToolUse', ''],
    ['copilot', '.github/hooks/promptscript-vscode.json', 'PreToolUse', ''],
    ['gemini', '.gemini/settings.json', 'BeforeTool', ''],
    ['windsurf', '.windsurf/hooks.json', 'pre_write_code', ''],
  ])(
    'should keep a group with an own field on uninstall: %s %s %s %j',
    async (tool, path, event, mark) => {
      const own = { matcher: 'x', userMetadata: 'mine' };
      const settings = (hooks: unknown[]): object => {
        const events = { [event]: [{ ...own, hooks }] };
        return tool === 'factory' ? events : { hooks: events };
      };
      await write(path, mark + JSON.stringify(settings(PRS_HOOK.hooks)));

      await hooksCommand('uninstall', tool);

      expect(process.exitCode).toBeUndefined();
      expect(JSON.parse(await readFile(file(path), 'utf8'))).toEqual(settings([]));
    }
  );

  it('should give back the same text after install and uninstall', async () => {
    const hook = { hooks: [{ type: 'command', command: 'mine.sh' }] };
    const before = `${JSON.stringify(
      { z: 1, hooks: { PreToolUse: [hook], PostToolUse: [hook] }, y: 2 },
      null,
      2
    )}\n`;
    await write('.claude/settings.json', before);

    await hooksCommand('install', 'claude');
    await hooksCommand('uninstall', 'claude');

    expect(await readFile(file('.claude/settings.json'), 'utf8')).toBe(before);
  });

  it.each(['install', 'uninstall'])(
    'should leave a file with a comment as it is on %s',
    async (action) => {
      const before = '{ // mine\n "model": "x" }';
      await write('.claude/settings.json', before);

      await hooksCommand(action, 'claude');

      expect(process.exitCode).toBe(1);
      expect(printed()).toContain('it is not valid JSON');
      expect(await readFile(file('.claude/settings.json'), 'utf8')).toBe(before);
    }
  );
});
