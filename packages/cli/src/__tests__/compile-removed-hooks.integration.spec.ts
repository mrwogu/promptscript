import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compileCommand } from '../commands/compile.js';
import { diffCommand } from '../commands/diff.js';

const OWN_HOOK = { matcher: 'Edit', hooks: [{ type: 'command', command: 'mine.sh' }] };

const originalCwd = process.cwd();
let directory: string;

const sourceText = (hooks: boolean): string =>
  '@meta { id: "removed-hooks" syntax: "1.6.0" }\n@identity { """\n  Helper.\n""" }\n' +
  (hooks ? '@hooks {\n  a: { event: "post-tool-use" command: ["echo", "hi"] }\n}\n' : '');

async function writeSource(hooks: boolean): Promise<void> {
  await writeFile(join(directory, '.promptscript', 'project.prs'), sourceText(hooks));
}

type Settings = Record<string, unknown> & { hooks?: Record<string, unknown[]> };

describe('compile after @hooks was removed, with settings in the config', () => {
  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'prs-removed-hooks-'));
    await mkdir(join(directory, '.promptscript'));
    process.exitCode = undefined;
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    vi.restoreAllMocks();
    process.exitCode = undefined;
    await rm(directory, { recursive: true, force: true });
  });

  describe.each([
    ['claude', '.claude/settings.json', { settings: { env: { A: '1' } } }],
    [
      'factory',
      '.factory/settings.json',
      { hooksFile: 'settings.json', settings: { model: 'mine' } },
    ],
  ])('%s', (target, path, options) => {
    const read = async (): Promise<Settings> =>
      JSON.parse(await readFile(join(directory, path), 'utf8')) as Settings;

    /** The config with builds, and an entry without hooks for one of them. */
    const writeBuilds = async (builds?: object): Promise<void> => {
      await writeFile(join(directory, '.promptscript', 'none.prs'), sourceText(false));
      await writeFile(
        join(directory, 'promptscript.yaml'),
        JSON.stringify({
          id: 'removed-hooks',
          syntax: '1.6.0',
          targets: [{ [target]: { version: 'full', ...options } }],
          builds,
        })
      );
    };

    beforeEach(async () => {
      await writeBuilds();
      await writeSource(true);
      await compileCommand({ cwd: directory });
      expect(JSON.stringify(await read())).toContain('promptscript-generated:a');
    });

    it('should remove its hooks, and hooks when none is left', async () => {
      const rest = await read();
      delete rest.hooks;
      await writeSource(false);

      await compileCommand({ cwd: directory });

      expect(await read()).toEqual(rest);
    });

    it.each([
      ['another build', { a: {}, b: { entry: '.promptscript/none.prs' } }],
      ['the top-level targets', { b: { entry: '.promptscript/none.prs' } }],
    ])('should keep the hooks which %s wrote', async (_name, builds) => {
      await writeBuilds(builds);
      const before = await read();

      await compileCommand({ cwd: directory, build: 'b' });
      await compileCommand({ cwd: directory, allBuilds: true });
      await compileCommand({ cwd: directory, build: 'b', check: true });
      process.chdir(directory);
      await diffCommand({ build: 'b', check: true, pager: false });
      await diffCommand({ build: 'b', check: true, format: 'json' });

      expect(await read()).toEqual(before);
      expect(process.exitCode).toBeUndefined();
    });

    it('should keep the hooks when the build which has them runs last', async () => {
      await writeBuilds({ b: { entry: '.promptscript/none.prs' }, c: {} });
      const before = await read();

      await compileCommand({ cwd: directory, build: 'b' });
      const afterFirst = await read();
      await compileCommand({ cwd: directory, build: 'c' });
      const afterSecond = await read();
      await compileCommand({ cwd: directory, allBuilds: true });

      expect([afterFirst, afterSecond, await read()]).toEqual([before, before, before]);
      expect(process.exitCode).toBeUndefined();
    });

    it('should keep the hooks of another build which has no settings', async () => {
      const { settings, ...rest } = options as { settings: object };
      const targets = [{ [target]: { version: 'full', ...rest } }];
      await writeBuilds({ a: { targets }, b: { entry: '.promptscript/none.prs' } });
      await rm(join(directory, path));

      await compileCommand({ cwd: directory, build: 'a' });
      const hooks = (await read()).hooks;
      await compileCommand({ cwd: directory, build: 'b' });

      expect(hooks).toBeDefined();
      expect(await read()).toEqual({ ...settings, hooks });
      expect(process.exitCode).toBeUndefined();
    });

    it.each([
      ['has its own folder', { output: 'other' }],
      ['writes for another tool', { targets: ['cursor'] }],
    ])('should remove its hooks when the other build %s', async (_name, build) => {
      await writeBuilds({ b: build });
      await writeSource(false);

      await compileCommand({ cwd: directory });

      expect(await read()).not.toHaveProperty('hooks');
    });

    it('should keep a group with an own field', async () => {
      const before = await read();
      const [event] = Object.keys(before.hooks!);
      const own = { ...(before.hooks![event!]![0] as object), userMetadata: 'mine' };
      await writeFile(
        join(directory, path),
        JSON.stringify({ ...before, hooks: { [event!]: [own] } })
      );
      await writeSource(false);

      await compileCommand({ cwd: directory });

      expect(await read()).toEqual({
        ...before,
        hooks: { [event!]: [{ ...own, hooks: [] }] },
      });
      expect(process.exitCode).toBeUndefined();
    });

    it('should keep the hooks and keys of the user', async () => {
      const before = await read();
      const [event] = Object.keys(before.hooks!);
      before.hooks![event!]!.unshift(OWN_HOOK);
      before.hooks!['Stop'] = [];
      await writeFile(join(directory, path), JSON.stringify({ ...before, mine: 'MINE' }));
      await writeSource(false);

      await compileCommand({ cwd: directory });
      const after = await readFile(join(directory, path), 'utf8');
      await compileCommand({ cwd: directory });

      expect(await read()).toEqual({
        ...before,
        mine: 'MINE',
        hooks: { [event!]: [OWN_HOOK], Stop: [] },
      });
      expect(await readFile(join(directory, path), 'utf8')).toBe(after);
      expect(process.exitCode).toBeUndefined();
    });
  });
});
