import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { compileCommand } from '../commands/compile.js';
import { LogLevel, setContext } from '../output/console.js';
import { diffCommand } from '../commands/diff.js';

let directory: string;

/** Everything the command printed. */
function printed(): string {
  return [console.log, console.warn, console.error]
    .flatMap((log) => vi.mocked(log).mock.calls)
    .map((call) => call.join(' '))
    .join('\n');
}

async function writeConfig(config: object): Promise<void> {
  await writeFile(
    join(directory, 'promptscript.yaml'),
    JSON.stringify({ id: 'settings-merge', syntax: '1.0.0', ...config })
  );
}

async function writeProject(permissions: unknown, settings: object = {}): Promise<void> {
  await writeConfig({ targets: [{ claude: { settings: { ...settings, permissions } } }] });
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

  it.each<[string, unknown, unknown, unknown]>([
    ['list in the config', { allow: ['Read'] }, { allow: null }, { allow: ['Read'] }],
    ['list in the file', { allow: null }, { allow: ['Read'] }, { allow: ['Read'] }],
    ['value for the permissions of the file', null, { deny: ['Read'] }, { deny: ['Read'] }],
  ])('should take an empty %s as no rules', async (_, existing, permissions, expected) => {
    await writeProject(permissions);
    await writeSettings({ permissions: existing });

    await compileCommand({ cwd: directory });

    expect(process.exitCode).toBeUndefined();
    expect(await readSettings()).toEqual({ permissions: expected });
  });

  it('should take an empty list of the file as no rules with --force', async () => {
    await writeProject({ deny: ['WebFetch'] });
    await writeSettings({ permissions: { deny: null } });

    await compileCommand({ cwd: directory, force: true });

    expect(process.exitCode).toBeUndefined();
    expect(await readSettings()).toEqual({ permissions: { deny: ['WebFetch'] } });
  });

  describe('note about allow rules which are only in the file', () => {
    const notes = (): string[] =>
      vi
        .mocked(console.log)
        .mock.calls.map((call) => stripVTControlCharacters(String(call[0])))
        .filter((line) => line.includes(' of .claude/settings.json which '));

    afterEach(() => setContext({ logLevel: LogLevel.Normal }));

    it.each<[string, unknown]>([
      ['a shorter list', { allow: ['Read'] }],
      ['an empty list', { allow: null }],
      ['only deny rules', { deny: ['WebFetch'] }],
      ['empty permissions', {}],
      ['permissions without a value', null],
    ])('should name them on each compile for %s', async (_, permissions) => {
      await writeProject({ allow: ['Read', 'Bash(rm *)'] });
      await compileCommand({ cwd: directory });
      expect(notes()).toEqual([]);
      await writeProject(permissions);

      await compileCommand({ cwd: directory });
      await compileCommand({ cwd: directory, check: true });

      const expected = JSON.stringify(permissions).includes('"Read"')
        ? 'Kept 1 allow rule of .claude/settings.json which is not in promptscript.yaml: Bash(rm *)'
        : 'Kept 2 allow rules of .claude/settings.json which are not in promptscript.yaml: Read, Bash(rm *)';
      expect(notes()).toHaveLength(2);
      for (const note of notes()) expect(note).toContain(`ℹ ${expected}`);
      expect(process.exitCode).toBeUndefined();
    });

    it('should name them for empty permissions next to another setting', async () => {
      await writeSettings({ permissions: { allow: ['Read'] } });
      await writeProject({}, { model: 'opus' });

      await compileCommand({ cwd: directory });

      expect(notes()).toHaveLength(1);
      expect(notes()[0]).toContain('Kept 1 allow rule of .claude/settings.json');
      expect(await readSettings()).toEqual({ permissions: { allow: ['Read'] }, model: 'opus' });
    });

    it('should count a rule once when the file has it twice', async () => {
      await writeSettings({ permissions: { allow: ['A', 'A', 'B'] } });
      await writeProject({ allow: ['Read'] });

      await compileCommand({ cwd: directory, check: true });
      await compileCommand({ cwd: directory });

      expect(notes()).toHaveLength(2);
      for (const note of notes()) expect(note).toMatch(/Kept 2 allow rules of .*: A, B$/);
    });

    it('should say nothing for empty permissions without a rule or a file', async () => {
      await writeProject({});
      await compileCommand({ cwd: directory });
      expect(existsSync(settingsPath())).toBe(false);
      await writeSettings({ permissions: { deny: ['Read'] } });
      await compileCommand({ cwd: directory });

      expect(notes()).toEqual([]);
    });

    const claude = (allow: unknown, config: object = {}): object => ({
      claude: { ...config, settings: { permissions: { allow } } },
    });

    it.each(['simple', 'multifile'])(
      'should say nothing for version %s, which writes no settings',
      async (version) => {
        await writeSettings({ permissions: { allow: ['Read', 'Mine'] } });
        await writeConfig({ targets: [claude(['Read'], { version })] });

        await compileCommand({ cwd: directory });

        expect(notes()).toEqual([]);
        expect(await readSettings()).toEqual({ permissions: { allow: ['Read', 'Mine'] } });
      }
    );

    it.each<[string, number]>([
      ['hooks', 1],
      ['skills,hooks', 1],
      ['skills', 0],
      ['main', 0],
    ])('should follow the resource selection %s', async (resources, count) => {
      await writeSettings({ permissions: { allow: ['Read', 'Mine'] } });
      await writeProject({ allow: ['Read'] });

      await compileCommand({ cwd: directory, resources: resources.split(',') });

      expect(notes()).toHaveLength(count);
      for (const note of notes()) expect(note).toMatch(/Kept 1 allow rule of .*: Mine$/);
    });

    it('should compile when a build which does not run has a broken target list', async () => {
      await writeSettings({ permissions: { allow: ['Read', 'Mine'] } });
      await writeConfig({ targets: [claude(['Read'])], builds: { x: { targets: 'codex' } } });

      await compileCommand({ cwd: directory });

      expect(process.exitCode).toBeUndefined();
      expect(notes()).toHaveLength(1);
      expect(notes()[0]).toMatch(/Kept 1 allow rule of .*: Mine$/);
      expect(existsSync(join(directory, 'CLAUDE.md'))).toBe(true);
    });

    it('should name a rule without the credentials of its URL', async () => {
      await writeSettings({
        permissions: { allow: ['Bash(git clone https://me:hunter2@example.com/repo.git)'] },
      });
      await writeProject({ allow: ['Read'] });

      await compileCommand({ cwd: directory });

      expect(notes()[0]).toMatch(/: Bash\(git clone https:\/\/example\.com\/repo\.git\)$/);
      expect(printed()).not.toContain('hunter2');
    });

    it('should know the rules of each Claude target', async () => {
      await writeSettings({ permissions: { allow: ['A', 'B', 'C', 'Mine'] } });
      await writeConfig({
        targets: [claude(['A']), claude(['B']), claude(['C'], { version: 'simple' })],
      });

      await compileCommand({ cwd: directory });
      await compileCommand({ cwd: directory, target: 'claude' });

      expect(notes()).toHaveLength(2);
      for (const note of notes()) expect(note).toMatch(/Kept 1 allow rule of .*: Mine$/);
    });

    it('should know the rules of the other builds', async () => {
      await writeSettings({ permissions: { allow: ['A', 'B', 'Mine'] } });
      await writeConfig({
        targets: [claude(['A'])],
        builds: { other: { targets: [claude(['B'])] }, silent: { targets: ['claude'] } },
      });

      await compileCommand({ cwd: directory, build: 'silent' });
      expect(notes()).toEqual([]);
      await compileCommand({ cwd: directory, build: 'other' });

      expect(notes()).toHaveLength(1);
      expect(notes()[0]).toMatch(/Kept 1 allow rule of .*: Mine$/);
    });

    it('should read the settings of the output directory', async () => {
      await writeSettings({ permissions: { allow: ['Root'] } });
      await mkdir(join(directory, 'out', '.claude'), { recursive: true });
      await writeFile(
        join(directory, 'out', '.claude', 'settings.json'),
        JSON.stringify({ permissions: { allow: ['Out'] } })
      );
      await writeConfig({
        targets: [claude(['Read'], { output: 'docs/CLAUDE.md' })],
        output: { baseDir: 'out' },
      });

      await compileCommand({ cwd: directory });

      expect(notes()).toHaveLength(1);
      expect(notes()[0]).toMatch(/Kept 1 allow rule of .*: Out$/);
    });

    it('should name them in a dry run and write nothing', async () => {
      const content = await writeSettings({ permissions: { allow: ['Mine'] } });
      await writeProject({ allow: ['Read'] });

      await compileCommand({ cwd: directory, dryRun: true });

      expect(notes()).toHaveLength(1);
      expect(await readFile(settingsPath(), 'utf8')).toBe(content);
    });

    it('should name three rules at most, on one line, also in strict mode', async () => {
      await writeSettings({ permissions: { allow: ['A', 'B\n\u001b[31m', 'C', 'D', 'E'] } });
      await writeProject({ allow: ['Read'] });

      await compileCommand({ cwd: directory, strict: true });

      expect(notes()).toHaveLength(1);
      expect(notes()[0]).toMatch(/: A, B\[31m, C and 2 more/);
      expect(process.exitCode).toBeUndefined();
    });

    it('should say nothing for other lists, in quiet mode or without permissions', async () => {
      await writeSettings({ permissions: { allow: ['Read'], deny: ['WebFetch'] } });
      await writeProject({ allow: ['Read'] });
      await compileCommand({ cwd: directory });
      await writeProject(undefined);
      await compileCommand({ cwd: directory });
      await writeProject({ allow: [] });
      setContext({ logLevel: LogLevel.Quiet });
      await compileCommand({ cwd: directory });

      expect(notes()).toEqual([]);
    });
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

    expect(printed()).toContain('(it does not hold a JSON object. --force replaces all of it)');
  });
});
