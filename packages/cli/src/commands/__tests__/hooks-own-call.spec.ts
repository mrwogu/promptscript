import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { hooksCommand } from '../hooks.js';

type Entry = Record<string, unknown>;

/** Commands of the user which run the pre-edit hook. */
const OWN_CALLS = [
  'node_modules/.bin/prs hook pre-edit',
  '/repo/node_modules/.bin/prs hook pre-edit',
  '/home/dev/.local/share/pnpm/prs hook pre-edit',
  '/usr/local/bin/promptscript hook pre-edit',
  'npx prs hook pre-edit',
  "bash -c 'prs hook pre-edit; echo ready'",
  'sh -lc "echo ready && prs hook pre-edit"',
  "zsh -c 'echo ready | prs hook pre-edit'",
  'npx -y --package=@promptscript/cli prs hook pre-edit',
  'cd app && prs hook pre-edit',
  'DEBUG=1 prs hook pre-edit',
  'prs hook pre-edit && mine.sh',
  '/Users/Jan Nowak/bin/prs hook pre-edit',
];

/** Commands which only mention the hook. */
const LOOKALIKES = [
  '/opt/myprs hookify',
  'echo prs hook pre-edit',
  'prs hook pre-editor',
  'prs hook pre-edit.js',
  'echo "hello; prs hook pre-edit"',
  'bash -c \'echo "hello; prs hook pre-edit"\'',
  String.raw`bash -c "echo \"hello; prs hook pre-edit\""`,
  "sh -c 'prs hook post-edit; echo ready'",
];

const grouped = (command: string): Entry => ({ hooks: [{ type: 'command', command }] });

const TOOLS = [
  { tool: 'claude', path: '.claude/settings.json', event: 'PreToolUse', entry: grouped },
  { tool: 'factory', path: '.factory/hooks.json', event: 'PreToolUse', entry: grouped },
  {
    tool: 'copilot',
    path: '.github/hooks/promptscript-vscode.json',
    event: 'PreToolUse',
    entry: grouped,
  },
  { tool: 'windsurf', path: '.windsurf/hooks.json', event: 'pre_write_code', entry: grouped },
  {
    tool: 'gemini',
    path: '.gemini/settings.json',
    event: 'BeforeTool',
    entry: grouped,
  },
  {
    tool: 'cursor',
    path: '.cursor/hooks.json',
    event: 'beforeFileEdit',
    entry: (command: string): Entry => ({ command: ['bash', '-c', command] }),
  },
];

describe.each(TOOLS)('prs hooks next to an own command: $tool', ({ tool, path, event, entry }) => {
  const originalCwd = process.cwd();
  let directory: string;

  const write = async (entries: unknown[]): Promise<void> => {
    await mkdir(dirname(join(directory, path)), { recursive: true });
    const hooks = { [event]: entries };
    await writeFile(join(directory, path), JSON.stringify(tool === 'factory' ? hooks : { hooks }));
  };
  const read = async (): Promise<unknown[]> => {
    const settings = JSON.parse(await readFile(join(directory, path), 'utf8')) as Entry;
    const hooks = tool === 'factory' ? settings : (settings['hooks'] as Entry | undefined);
    return (hooks?.[event] ?? []) as unknown[];
  };

  beforeEach(async () => {
    directory = await realpath(await mkdtemp(join(tmpdir(), 'prs-hooks-call-')));
    process.chdir(directory);
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    vi.restoreAllMocks();
    await rm(directory, { recursive: true, force: true });
  });

  it.each(OWN_CALLS)('should add no second hook and keep %s', async (command) => {
    await write([entry(command)]);

    await hooksCommand('install', tool);
    const installed = await read();
    await hooksCommand('uninstall', tool);

    expect(installed).toEqual([entry(command)]);
    expect(await read()).toEqual([entry(command)]);
  });

  it('keeps a post-edit command in the pre-edit event and adds pre-edit', async () => {
    const own = entry('prs hook post-edit');
    await write([own]);

    await hooksCommand('install', tool);
    const installed = await read();
    await hooksCommand('uninstall', tool);

    expect(installed).toHaveLength(2);
    expect(JSON.stringify(installed[1])).toContain('prs hook pre-edit');
    expect(await read()).toEqual([own]);
  });

  it('reports a user command on install and uninstall', async () => {
    await write([entry('npx prs hook pre-edit')]);

    for (const action of ['install', 'uninstall'] as const) {
      vi.mocked(console.log).mockClear();
      await hooksCommand(action, tool);
      expect(console.log).toHaveBeenCalledWith(
        expect.stringContaining(`kept your command for ${event}`)
      );
    }
  });

  it.each([
    '/usr/lib/node_modules/@promptscript/cli/bin/prs.js',
    'C:\\Users\\dev\\node_modules\\@promptscript\\cli\\bin\\prs.js',
  ])('removes the old CLI hook installed with %s', async (binary) => {
    await write([entry(`${binary} hook pre-edit`)]);

    await hooksCommand('uninstall', tool);

    expect(await read()).toEqual([]);
  });

  it.each(LOOKALIKES)('should add the hook next to %s', async (command) => {
    await write([entry(command)]);

    await hooksCommand('install', tool);
    const installed = await read();
    await hooksCommand('uninstall', tool);

    expect(installed).toHaveLength(2);
    expect(await read()).toEqual([entry(command)]);
  });

  it('should add the hook next to an entry without a command', async () => {
    await write([null, 42, { command: 7 }]);

    await hooksCommand('install', tool);

    expect(await read()).toHaveLength(4);
  });
});
