import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { hooksCommand } from '../hooks.js';

type Entry = Record<string, unknown>;

/** Commands of the user which run the pre-edit hook. */
const OWN_CALLS = [
  'npx prs hook pre-edit',
  'npx -y --package=@promptscript/cli prs hook pre-edit',
  'cd app && prs hook pre-edit',
  'DEBUG=1 prs hook pre-edit',
  'prs hook pre-edit && mine.sh',
  '/Users/Jan Nowak/bin/prs hook pre-edit',
];

/** Commands which only mention the hook. */
const LOOKALIKES = ['/opt/myprs hookify', 'echo prs hook pre-edit', 'prs hook pre-editor'];

const TOOLS = [
  {
    tool: 'gemini',
    path: '.gemini/settings.json',
    event: 'BeforeTool',
    entry: (command: string): Entry => ({ hooks: [{ type: 'command', command }] }),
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
    await writeFile(join(directory, path), JSON.stringify({ hooks: { [event]: entries } }));
  };
  const read = async (): Promise<unknown[]> => {
    const settings = JSON.parse(await readFile(join(directory, path), 'utf8')) as {
      hooks: Record<string, unknown[]>;
    };
    return settings.hooks[event]!;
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
