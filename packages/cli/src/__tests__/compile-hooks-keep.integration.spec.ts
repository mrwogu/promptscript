import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { compileCommand } from '../commands/compile.js';

const TARGETS = [
  ['claude', '.claude/settings.json'],
  ['codex', '.codex/hooks.json'],
  ['gemini', '.gemini/settings.json'],
  ['cursor', '.cursor/hooks.json'],
  ['github', '.github/hooks/promptscript.json'],
  ['factory', '.factory/hooks.json'],
  ['windsurf', '.windsurf/hooks.json'],
  ['grok', '.grok/hooks/promptscript.json'],
] as const;

type Json = Record<string, unknown>;

let directory: string;

async function writeProject(target: string): Promise<void> {
  await writeFile(
    join(directory, 'promptscript.yaml'),
    JSON.stringify({
      id: 'hooks-keep',
      syntax: '1.0.0',
      targets: [{ [target]: { version: 'full' } }],
    })
  );
}

async function write(path: string, value: unknown): Promise<string> {
  const content = JSON.stringify(value);
  await mkdir(dirname(join(directory, path)), { recursive: true });
  await writeFile(join(directory, path), content);
  return content;
}

async function read(path: string): Promise<string> {
  return readFile(join(directory, path), 'utf8');
}

/** The event map of a hooks file. `.factory/hooks.json` is the map itself. */
function eventsOf(path: string, file: Json): Json {
  return (path === '.factory/hooks.json' ? file : file['hooks']) as Json;
}

function withEvents(path: string, events: Json): Json {
  return path === '.factory/hooks.json' ? events : { hooks: events };
}

/** The event which the project's hook goes to. */
async function generatedEvent(path: string): Promise<string> {
  await compileCommand({ cwd: directory });
  const [event] = Object.keys(eventsOf(path, JSON.parse(await read(path)) as Json));
  await rm(join(directory, path));
  return event!;
}

async function compileThrice(path: string): Promise<Json> {
  await compileCommand({ cwd: directory });
  await compileCommand({ cwd: directory });
  // A file which is only ours is written in the order of the formatter.
  const second = await read(path);
  await compileCommand({ cwd: directory });

  expect(process.exitCode).toBeUndefined();
  expect(await read(path)).toBe(second);
  return JSON.parse(second) as Json;
}

describe('compile with a hooks file of the user', () => {
  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'prs-hooks-keep-'));
    await mkdir(join(directory, '.promptscript'));
    await writeFile(
      join(directory, '.promptscript', 'project.prs'),
      '@meta { id: "hooks-keep" syntax: "1.0.0" }\n@identity { """\n  Helper.\n""" }\n' +
        '@hooks {\n  a: { event: "pre-tool-use" command: ["echo", "hi"] }\n}\n'
    );
    process.exitCode = undefined;
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    process.exitCode = undefined;
    await rm(directory, { recursive: true, force: true });
  });

  it.each(TARGETS)('should not replace an event which is not a list: %s', async (target, path) => {
    await writeProject(target);
    const event = await generatedEvent(path);
    const before = await write(path, withEvents(path, { [event]: { command: 'mine.sh' } }));

    await compileCommand({ cwd: directory, force: true });

    expect(process.exitCode).toBe(1);
    expect(vi.mocked(console.error).mock.calls.join('\n')).toContain(
      `"hooks.${event}" is not a list`
    );
    expect(await read(path)).toBe(before);
  });

  it.each(TARGETS)(
    'should keep what it does not know in each compile: %s',
    async (target, path) => {
      await writeProject(target);
      const event = await generatedEvent(path);
      const own = { text: 'mine', list: [{ matcher: 'Edit' }], words: ['mine'], map: { mine: 1 } };
      await write(path, withEvents(path, { ...own, [event]: [{ note: 'mine' }] }));

      const events = eventsOf(path, await compileThrice(path));

      expect(events).toMatchObject(own);
      expect(events[event]).toHaveLength(2);
      expect((events[event] as unknown[])[0]).toEqual({ note: 'mine' });
    }
  );

  it.each(TARGETS)('should treat a null event as absent: %s', async (target, path) => {
    await writeProject(target);
    const event = await generatedEvent(path);
    await write(path, withEvents(path, { [event]: null }));

    const events = eventsOf(path, await compileThrice(path));

    expect(events[event]).toHaveLength(1);
  });

  it('should keep a foreign key of .factory/hooks.json', async () => {
    await writeProject('factory');
    await write('.factory/hooks.json', { mine: 1 });

    expect(await compileThrice('.factory/hooks.json')).toMatchObject({ mine: 1 });
  });

  it('should treat null keys of a settings file as absent', async () => {
    await writeFile(
      join(directory, 'promptscript.yaml'),
      JSON.stringify({
        id: 'hooks-keep',
        syntax: '1.0.0',
        targets: [
          {
            claude: {
              settings: {
                permissions: { deny: ['WebFetch'] },
                env: { A: '1' },
                enabledPlugins: { 'a@b': true },
              },
            },
          },
        ],
      })
    );
    await write('.claude/settings.json', {
      hooks: null,
      permissions: null,
      env: null,
      enabledPlugins: null,
    });

    const settings = await compileThrice('.claude/settings.json');

    expect(settings).toMatchObject({
      permissions: { deny: ['WebFetch'] },
      env: { A: '1' },
      enabledPlugins: { 'a@b': true },
    });
    expect(eventsOf('.claude/settings.json', settings)['PreToolUse']).toHaveLength(1);
  });
});
