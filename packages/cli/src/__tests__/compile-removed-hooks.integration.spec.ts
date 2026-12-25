import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compileCommand } from '../commands/compile.js';

const OWN_HOOK = { matcher: 'Edit', hooks: [{ type: 'command', command: 'mine.sh' }] };

let directory: string;

async function writeSource(hooks: boolean): Promise<void> {
  await writeFile(
    join(directory, '.promptscript', 'project.prs'),
    '@meta { id: "removed-hooks" syntax: "1.6.0" }\n@identity { """\n  Helper.\n""" }\n' +
      (hooks ? '@hooks {\n  a: { event: "post-tool-use" command: ["echo", "hi"] }\n}\n' : '')
  );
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

    beforeEach(async () => {
      await writeFile(
        join(directory, 'promptscript.yaml'),
        JSON.stringify({
          id: 'removed-hooks',
          syntax: '1.6.0',
          targets: [{ [target]: { version: 'full', ...options } }],
        })
      );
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
