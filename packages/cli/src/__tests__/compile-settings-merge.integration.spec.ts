import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compileCommand } from '../commands/compile.js';
import { diffCommand } from '../commands/diff.js';

let directory: string;

/** Everything the command printed. */
function printed(): string {
  return [console.log, console.warn, console.error]
    .flatMap((log) => vi.mocked(log).mock.calls)
    .map((call) => call.join(' '))
    .join('\n');
}

async function writeProject(permissions: unknown): Promise<void> {
  await writeFile(
    join(directory, 'promptscript.yaml'),
    JSON.stringify({
      id: 'settings-merge',
      syntax: '1.0.0',
      targets: [{ claude: { settings: { permissions } } }],
    })
  );
}

function settingsPath(): string {
  return join(directory, '.claude', 'settings.json');
}

async function writeSettings(settings: unknown): Promise<string> {
  const content = JSON.stringify(settings);
  await writeFile(settingsPath(), content);
  return content;
}

async function readSettings(): Promise<unknown> {
  return JSON.parse(await readFile(settingsPath(), 'utf8')) as unknown;
}

describe('compile with a settings file of the user', () => {
  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'prs-settings-merge-'));
    await mkdir(join(directory, '.promptscript'));
    await mkdir(join(directory, '.claude'));
    await writeFile(
      join(directory, '.promptscript', 'project.prs'),
      '@meta { id: "settings-merge" syntax: "1.0.0" }\n@identity { """\n  Helper.\n""" }\n'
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

  it('should keep the permission rules of the user, before its own', async () => {
    await writeProject({
      allow: ['Bash(ls)', 'Read'],
      ask: ['WebFetch'],
      deny: ['Bash(rm *)'],
      additionalDirectories: ['../docs'],
    });
    await writeSettings({
      permissions: {
        allow: ['Read'],
        ask: ['Bash(git push *)'],
        deny: ['Read(./.env)'],
        additionalDirectories: ['../lib'],
        defaultMode: 'plan',
      },
    });

    await compileCommand({ cwd: directory });
    const first = await readFile(settingsPath(), 'utf8');
    await compileCommand({ cwd: directory });

    expect(process.exitCode).toBeUndefined();
    expect(await readFile(settingsPath(), 'utf8')).toBe(first);
    expect(await readSettings()).toEqual({
      permissions: {
        allow: ['Read', 'Bash(ls)'],
        ask: ['Bash(git push *)', 'WebFetch'],
        deny: ['Read(./.env)', 'Bash(rm *)'],
        additionalDirectories: ['../lib', '../docs'],
        defaultMode: 'plan',
      },
    });
  });

  it('should keep a rule which was removed from the config', async () => {
    await writeProject({ deny: ['Bash(rm *)', 'WebFetch'] });
    await compileCommand({ cwd: directory });
    await writeProject({ deny: ['WebFetch'] });

    await compileCommand({ cwd: directory });

    expect(await readSettings()).toEqual({ permissions: { deny: ['Bash(rm *)', 'WebFetch'] } });
  });

  it.each<[string, unknown, unknown]>([
    ['a list of the file is a text', { permissions: { deny: 'Read' } }, { deny: ['WebFetch'] }],
    ['a list of the file has a number', { permissions: { deny: [1] } }, { deny: ['WebFetch'] }],
    ['the permissions of the file are a list', { permissions: [] }, { deny: ['WebFetch'] }],
    ['a list of the config is a text', { permissions: { deny: ['Read'] } }, { deny: 'WebFetch' }],
    ['a list of the config has a number', { permissions: {} }, { allow: [1] }],
    ['the permissions of the config are a text', { permissions: {} }, 'none'],
  ])('should write no file when %s', async (_, settings, permissions) => {
    await writeProject(permissions);
    const before = await writeSettings(settings);

    await compileCommand({ cwd: directory, force: true });

    expect(process.exitCode).toBe(1);
    expect(await readFile(settingsPath(), 'utf8')).toBe(before);
    expect(existsSync(join(directory, 'CLAUDE.md'))).toBe(false);
  });

  it.each(['hooks', 'env', 'enabledPlugins'])(
    'should name the key "%s" of the file when it is not an object',
    async (key) => {
      await writeFile(
        join(directory, 'promptscript.yaml'),
        JSON.stringify({
          id: 'settings-merge',
          syntax: '1.0.0',
          targets: [{ claude: { settings: { env: { A: '1' }, enabledPlugins: { 'a@b': true } } } }],
        })
      );
      const before = await writeSettings({ [key]: 'text' });

      await compileCommand({ cwd: directory, force: true });

      expect(process.exitCode).toBe(1);
      expect(printed()).toContain(`"${key}" is not an object`);
      expect(await readFile(settingsPath(), 'utf8')).toBe(before);
      expect(existsSync(join(directory, 'CLAUDE.md'))).toBe(false);
    }
  );

  it('should merge a file with a byte order mark and write it without one', async () => {
    await writeProject({ deny: ['WebFetch'] });
    await writeFile(settingsPath(), '\uFEFF{"permissions":{"deny":["Read"]}}');

    await compileCommand({ cwd: directory });

    expect(process.exitCode).toBeUndefined();
    expect(await readFile(settingsPath(), 'utf8')).toMatch(/^\{/);
    expect(await readSettings()).toEqual({ permissions: { deny: ['Read', 'WebFetch'] } });
  });

  it.each([
    ['compile', {}],
    ['a dry run', { dryRun: true }],
  ])('should say on %s why the file could not be read, without its text', async (_, options) => {
    await writeProject({ deny: ['WebFetch'] });
    const before = '{ // SECRET\n "permissions": {} }';
    await writeFile(settingsPath(), before);

    await compileCommand({ cwd: directory, ...options });

    expect(printed()).toContain('could not be read as JSON: syntax error');
    expect(printed()).toContain('--force replaces all of it');
    expect(printed()).not.toContain('SECRET');
    expect(await readFile(settingsPath(), 'utf8')).toBe(before);
  });

  it('should say the same for prs diff', async () => {
    await writeProject({ deny: ['WebFetch'] });
    await writeFile(settingsPath(), '["x"]');

    // `prs diff` reads the project of the working folder.
    const before = process.cwd();
    process.chdir(directory);
    try {
      await diffCommand({ pager: false, format: 'json' });
    } finally {
      process.chdir(before);
    }

    expect(printed()).toContain(
      'could not be read as JSON: it does not hold a JSON object. --force replaces all of it'
    );
  });
});
