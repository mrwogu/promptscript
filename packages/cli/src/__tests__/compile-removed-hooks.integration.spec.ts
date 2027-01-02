import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stripVTControlCharacters } from 'node:util';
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

const messages = (): string[] =>
  vi
    .mocked(console.log)
    .mock.calls.map(([line]) => String(line))
    .filter((line) => / hooks from /.test(line))
    .map((line) =>
      stripVTControlCharacters(line)
        .trim()
        .replace(/from .*[\\/](?=\.(?:claude|factory))/, 'from ')
    )
    .map((line) => line.replaceAll('\\', '/'));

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
      await compileCommand({ cwd: directory, build: 'b' });
      await compileCommand({ cwd: directory, build: 'b', check: true });
      process.chdir(directory);
      await diffCommand({ build: 'b', check: true, pager: false });
      await diffCommand({ build: 'b', check: true, format: 'json' });

      const after = JSON.stringify(await read());
      expect(after).toMatch(/promptscript-generated:(?:build:a:)?a"/);
      expect(JSON.stringify(before)).toContain('promptscript-generated:a');
      expect(process.exitCode).toBeUndefined();
    });

    it('should keep the hooks when the build which has them runs last', async () => {
      await writeBuilds({ b: { entry: '.promptscript/none.prs' }, c: {} });
      const before = await read();

      await compileCommand({ cwd: directory, build: 'b' });
      const afterFirst = JSON.stringify(await read());
      await compileCommand({ cwd: directory, build: 'c' });
      const afterSecond = JSON.stringify(await read());
      await compileCommand({ cwd: directory, allBuilds: true });
      const afterAll = JSON.stringify(await read());

      expect(JSON.stringify(before)).toContain('promptscript-generated:a');
      expect(afterFirst).toContain('promptscript-generated:a');
      expect(afterSecond).not.toMatch(/promptscript-generated:a"/);
      expect(afterSecond).toContain('promptscript-generated:build:c:a');
      expect(afterAll).not.toMatch(/promptscript-generated:a"/);
      expect(afterAll).toContain('promptscript-generated:build:c:a');
      expect(process.exitCode).toBeUndefined();
    });

    describe('the names of the removed hooks', () => {
      /** What a dry run, a compile and a second compile say. */
      const compileTwice = async (options: object = {}): Promise<string[][]> => {
        const said: string[][] = [];
        for (const dryRun of [true, false, false]) {
          vi.mocked(console.log).mockClear();
          await compileCommand({ cwd: directory, ...options, dryRun });
          said.push(messages());
        }
        expect(process.exitCode).toBeUndefined();
        return said;
      };
      const saidOnce = [
        [`[dry-run] Would remove hooks from ${path}: a`],
        [`Removed hooks from ${path}: a`],
        [],
      ];

      it('should be there when the hook is not in @hooks any more', async () => {
        await writeSource(false);

        expect(await compileTwice()).toEqual(saidOnce);
      });

      it('should be there when another hook replaces it', async () => {
        await writeFile(
          join(directory, '.promptscript', 'project.prs'),
          sourceText(true).replace('  a: {', '  other: {')
        );

        expect(await compileTwice()).toEqual(saidOnce);
        expect(JSON.stringify(await read())).toContain('promptscript-generated:other');
      });

      it.each([
        ['with a key of the user', { mine: 'MINE' }],
        ['with only hooks', {}],
      ])(
        'should keep another compile’s hooks when no settings file is written, %s',
        async (_name, own) => {
          const { hooks } = await read();
          await writeFile(join(directory, path), JSON.stringify({ ...own, hooks }));
          const targets = [{ [target]: { version: 'full', ...options, settings: undefined } }];
          await writeBuilds({ b: { entry: '.promptscript/none.prs', targets } });
          const before = await read();

          expect(await compileTwice({ build: 'b' })).toEqual([[], [], []]);
          expect(await read()).toEqual(before);
        }
      );

      it('should be there when a second config removes it', async () => {
        const config = await readFile(join(directory, 'promptscript.yaml'), 'utf8');
        const second = JSON.parse(config) as { input: object };
        second.input = { entry: '.promptscript/none.prs' };
        await writeFile(join(directory, 'second.yaml'), JSON.stringify(second));

        const said = await compileTwice({ config: 'second.yaml' });

        expect(said).toEqual(saidOnce);
        expect(await read()).not.toHaveProperty('hooks');
      });

      it('should not be there when the hook stays', async () => {
        expect(await compileTwice()).toEqual([[], [], []]);
      });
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

    it('should keep hooks from two builds that share the settings file', async () => {
      await writeFile(
        join(directory, '.promptscript', 'a.prs'),
        sourceText(true).replace('  a: {', '  hook-a: {')
      );
      await writeFile(
        join(directory, '.promptscript', 'b.prs'),
        sourceText(true).replace('  a: {', '  hook-b: {').replace('echo", "hi"', 'echo", "b"')
      );
      await writeBuilds({
        a: { entry: '.promptscript/a.prs' },
        b: { entry: '.promptscript/b.prs' },
      });

      await compileCommand({ cwd: directory, build: 'a' });
      await compileCommand({ cwd: directory, build: 'b' });
      const afterB = JSON.stringify(await read());
      await compileCommand({ cwd: directory, allBuilds: true });
      expect(process.exitCode).toBeUndefined();
      await compileCommand({ cwd: directory, build: 'a' });
      expect(process.exitCode).toBeUndefined();
      await compileCommand({ cwd: directory, build: 'a', check: true });
      expect(process.exitCode).toBeUndefined();
      await compileCommand({ cwd: directory, build: 'b' });
      expect(process.exitCode).toBeUndefined();
      await compileCommand({ cwd: directory, build: 'b', check: true });
      process.chdir(directory);
      await diffCommand({ build: 'b', check: true, pager: false });
      await diffCommand({ build: 'b', check: true, format: 'json' });

      const shared = JSON.stringify(await read());
      expect(afterB).toContain('promptscript-generated:build:a:hook-a');
      expect(afterB).toContain('promptscript-generated:build:b:hook-b');
      expect(shared).toBe(afterB);
      expect(process.exitCode).toBeUndefined();
    });

    it('should keep event key order when two builds own different events', async () => {
      await writeFile(
        join(directory, '.promptscript', 'a.prs'),
        sourceText(true).replace('  a: {', '  hook-a: {').replace('post-tool-use', 'pre-tool-use')
      );
      await writeFile(
        join(directory, '.promptscript', 'b.prs'),
        sourceText(true).replace('  a: {', '  hook-b: {')
      );
      await writeBuilds({
        a: { entry: '.promptscript/a.prs' },
        b: { entry: '.promptscript/b.prs' },
      });

      await compileCommand({ cwd: directory, build: 'a' });
      expect(process.exitCode).toBeUndefined();
      await compileCommand({ cwd: directory, build: 'b' });
      expect(process.exitCode).toBeUndefined();
      const afterB = await read();
      const eventOrder = Object.keys(afterB.hooks!);
      expect(eventOrder).toEqual(expect.arrayContaining(['PreToolUse', 'PostToolUse']));

      await compileCommand({ cwd: directory, build: 'a' });
      expect(process.exitCode).toBeUndefined();
      await compileCommand({ cwd: directory, build: 'a', check: true });
      expect(process.exitCode).toBeUndefined();
      await compileCommand({ cwd: directory, build: 'b' });
      expect(process.exitCode).toBeUndefined();
      await compileCommand({ cwd: directory, build: 'b', check: true });
      process.chdir(directory);
      await diffCommand({ build: 'b', check: true, pager: false });
      expect(process.exitCode).toBeUndefined();
      await diffCommand({ build: 'b', check: true, format: 'json' });

      expect(Object.keys((await read()).hooks!)).toEqual(eventOrder);
      expect(process.exitCode).toBeUndefined();
    });

    it('should keep prefix-similar build names apart', async () => {
      await writeFile(
        join(directory, '.promptscript', 'app.prs'),
        sourceText(true).replace('  a: {', '  app-hook: {')
      );
      await writeFile(
        join(directory, '.promptscript', 'app-web.prs'),
        sourceText(true).replace('  a: {', '  web-hook: {')
      );
      await writeBuilds({
        app: { entry: '.promptscript/app.prs' },
        'app-web': { entry: '.promptscript/app-web.prs' },
      });

      await compileCommand({ cwd: directory, build: 'app' });
      await compileCommand({ cwd: directory, build: 'app-web' });
      const shared = JSON.stringify(await read());

      expect(shared).toContain('promptscript-generated:build:app:app-hook');
      expect(shared).toContain('promptscript-generated:build:app-web:web-hook');
    });

    it('should remove only the stale hook of the active build', async () => {
      await writeFile(
        join(directory, '.promptscript', 'a.prs'),
        sourceText(true).replace('  a: {', '  hook-a: {')
      );
      await writeFile(
        join(directory, '.promptscript', 'b.prs'),
        sourceText(true).replace('  a: {', '  hook-b: {')
      );
      await writeBuilds({
        a: { entry: '.promptscript/a.prs' },
        b: { entry: '.promptscript/b.prs' },
      });
      await compileCommand({ cwd: directory, build: 'a' });
      await compileCommand({ cwd: directory, build: 'b' });
      const before = await read();
      const [event] = Object.keys(before.hooks!);
      before.hooks![event!]!.unshift(OWN_HOOK);
      await writeFile(join(directory, path), JSON.stringify(before));
      await writeFile(join(directory, '.promptscript', 'a.prs'), sourceText(false));

      vi.mocked(console.log).mockClear();
      await compileCommand({ cwd: directory, build: 'a' });
      const after = await read();

      expect(messages()).toEqual([`Removed hooks from ${path}: hook-a`]);
      expect(JSON.stringify(after)).toContain('promptscript-generated:build:b:hook-b');
      expect(JSON.stringify(after)).not.toContain('promptscript-generated:build:a:hook-a');
      expect(after.hooks![event!]).toEqual(
        expect.arrayContaining([OWN_HOOK, expect.objectContaining({ matcher: '.*' })])
      );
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

  describe.each([
    ['claude', '.claude/settings.json', { settings: { env: { A: '1' } } }],
    [
      'factory',
      '.factory/settings.json',
      { hooksFile: 'settings.json', settings: { model: 'mine' } },
    ],
  ])('%s upgrade from 2.1.0 unscoped markers', (target, path, options) => {
    const legacy = (names: string[]): string =>
      JSON.stringify({
        hooks: {
          PostToolUse: names.map((name) => ({
            matcher: 'Edit',
            hooks: [
              {
                type: 'command',
                command: `echo ${name} # promptscript-generated:${name}`,
              },
            ],
          })),
        },
      });

    const writeNamed = async (builds: object, hooks: string): Promise<void> => {
      await writeFile(join(directory, '.promptscript', 'project.prs'), sourceText(false));
      await writeFile(
        join(directory, 'promptscript.yaml'),
        JSON.stringify({
          id: 'removed-hooks',
          syntax: '1.6.0',
          builds,
        })
      );
      await writeFile(join(directory, '.promptscript', 'a.prs'), hooks);
    };

    it('should take over matching hooks and drop a removed legacy hook when it is the only writer', async () => {
      const hooks =
        '@meta { id: "removed-hooks" syntax: "1.6.0" }\n@identity { """\n  Helper.\n""" }\n' +
        '@hooks {\n  keep: { event: "post-tool-use" command: ["echo", "keep"] }\n}\n';
      await writeNamed({ a: { entry: '.promptscript/a.prs', targets: [{ [target]: { version: 'full', ...options } }] } }, hooks);
      await mkdir(join(directory, path.split('/')[0]!), { recursive: true });
      await writeFile(join(directory, path), legacy(['keep', 'gone']));

      await compileCommand({ cwd: directory, build: 'a' });
      const after = await readFile(join(directory, path), 'utf8');
      expect(after).toContain('promptscript-generated:build:a:keep');
      expect(after).not.toMatch(/promptscript-generated:keep"/);
      expect(after).not.toContain('promptscript-generated:gone');
      expect(after.match(/promptscript-generated:build:a:keep/g)).toHaveLength(1);

      await writeFile(
        join(directory, '.promptscript', 'a.prs'),
        hooks.replace(/@hooks \{[\s\S]*\}\n/, '')
      );
      await compileCommand({ cwd: directory, build: 'a' });
      const removed = await readFile(join(directory, path), 'utf8');
      expect(removed).not.toContain('promptscript-generated:build:a:keep');
      expect(process.exitCode).toBeUndefined();
    });

    it('should take over only matching legacy hooks when another build shares the file', async () => {
      const hook = (name: string): string =>
        '@meta { id: "removed-hooks" syntax: "1.6.0" }\n@identity { """\n  Helper.\n""" }\n' +
        `@hooks {\n  ${name}: { event: "post-tool-use" command: ["echo", "${name}"] }\n}\n`;
      await writeFile(join(directory, '.promptscript', 'a.prs'), hook('hook-a'));
      await writeFile(join(directory, '.promptscript', 'b.prs'), hook('hook-b'));
      await writeFile(
        join(directory, 'promptscript.yaml'),
        JSON.stringify({
          id: 'removed-hooks',
          syntax: '1.6.0',
          targets: [{ [target]: { version: 'full', ...options } }],
          builds: {
            a: { entry: '.promptscript/a.prs' },
            b: { entry: '.promptscript/b.prs' },
          },
        })
      );
      await mkdir(join(directory, path.split('/')[0]!), { recursive: true });
      await writeFile(join(directory, path), legacy(['hook-a', 'hook-b']));

      await compileCommand({ cwd: directory, build: 'a' });
      const afterA = await readFile(join(directory, path), 'utf8');
      expect(afterA).toContain('promptscript-generated:build:a:hook-a');
      expect(afterA).not.toMatch(/promptscript-generated:hook-a"/);
      expect(afterA).toMatch(/promptscript-generated:hook-b"/);

      await compileCommand({ cwd: directory, build: 'b' });
      const afterB = await readFile(join(directory, path), 'utf8');
      expect(afterB).toContain('promptscript-generated:build:a:hook-a');
      expect(afterB).toContain('promptscript-generated:build:b:hook-b');
      expect(afterB).not.toMatch(/promptscript-generated:hook-b"/);
      expect(process.exitCode).toBeUndefined();
    });
  });

  it('should keep another Factory build unscoped settings hook when the destinations differ', async () => {
    const hook = (name: string): string =>
      '@meta { id: "removed-hooks" syntax: "1.6.0" }\n@identity { """\n  Helper.\n""" }\n' +
      `@hooks {\n  ${name}: { event: "post-tool-use" command: ["echo", "${name}"] }\n}\n`;
    await writeFile(join(directory, '.promptscript', 'a.prs'), hook('hook-a'));
    await writeFile(join(directory, '.promptscript', 'b.prs'), hook('hook-b'));
    await writeFile(
      join(directory, 'promptscript.yaml'),
      JSON.stringify({
        id: 'removed-hooks',
        syntax: '1.6.0',
        builds: {
          a: {
            entry: '.promptscript/a.prs',
            targets: [{ factory: { hooksFile: 'settings.json' } }],
          },
          b: { entry: '.promptscript/b.prs', targets: ['factory'] },
        },
      })
    );
    await mkdir(join(directory, '.factory'), { recursive: true });
    await writeFile(
      join(directory, '.factory', 'settings.json'),
      JSON.stringify({
        hooks: {
          PostToolUse: ['hook-a', 'hook-b'].map((name) => ({
            matcher: 'Edit',
            hooks: [{ type: 'command', command: `echo ${name} # promptscript-generated:${name}` }],
          })),
        },
      })
    );

    await compileCommand({ cwd: directory, build: 'b' });
    const settings = await readFile(join(directory, '.factory', 'settings.json'), 'utf8').catch(
      () => ''
    );
    const hooks = await readFile(join(directory, '.factory', 'hooks.json'), 'utf8').catch(() => '');
    const kept = `${settings}\n${hooks}`;
    expect(kept).toMatch(/promptscript-generated:hook-a"/);
    expect(kept).toContain('promptscript-generated:build:b:hook-b');
    expect(process.exitCode).toBeUndefined();
  });
});
