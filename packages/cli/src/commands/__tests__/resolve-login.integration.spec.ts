import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveCommand } from '../resolve-cmd.js';

const TOKEN = 'S3cretTok';

describe('prs resolve of a path which can hold a login', () => {
  const originalCwd = process.cwd();
  let project: string;
  let output: string[];

  const run = async (path: string, format?: 'json'): Promise<string> => {
    output = [];
    await resolveCommand(path, format ? { format } : {});
    return output.join('\n');
  };

  beforeEach(async () => {
    project = await realpath(await mkdtemp(join(tmpdir(), 'prs-resolve-login-')));
    await mkdir(join(project, '.promptscript'));
    await writeFile(
      join(project, 'promptscript.yaml'),
      "id: p\nsyntax: '1.0.0'\ntargets: [claude]\nregistries:\n  '@a': https://github.com/acme/base\n"
    );
    process.chdir(project);
    const capture = (...args: unknown[]): void => {
      output.push(args.join(' '));
    };
    vi.spyOn(console, 'log').mockImplementation(capture);
    vi.spyOn(console, 'error').mockImplementation(capture);
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    process.exitCode = undefined;
    vi.restoreAllMocks();
    await rm(project, { recursive: true, force: true });
  });

  it.each([
    `@a/user/${TOKEN}@gitserver/o/r`,
    `@a/user/${TOKEN}@gitserver/o/r@1.0.0`,
    `@a/./user/${TOKEN}@gitserver/o/r`,
    `@a/x/../user/${TOKEN}@gitserver/o/r`,
    `@a/../user/${TOKEN}@gitserver/o/r`,
    `@a/user/${TOKEN}@gitserver.example.com/o/r`,
    `@a/user:${TOKEN}@gitserver/o/r`,
    `@a/o/r?token=${TOKEN}`,
    `./user/${TOKEN}@gitserver/o/r`,
  ])('shows no token of %s', async (path) => {
    for (const format of [undefined, 'json'] as const) {
      const shown = await run(path, format);
      expect(shown).not.toBe('');
      expect(shown).not.toContain(TOKEN);
    }
  });

  it.each([
    ['@a/team/base', 'team/base'],
    ['@a/team/base@1.2.0', 'team/base'],
    ['@a/team/base@main', 'team/base'],
    ['@a/base@release/1.0', 'base'],
    ['@a/skills/demo/SKILL.md', 'skills/demo/SKILL.md'],
  ])('prints %s unchanged', async (path, file) => {
    const shown = JSON.parse(await run(path, 'json')) as Record<string, string>;

    expect(shown).toMatchObject({ import: path, path: file });
    expect(shown['location']?.replaceAll('\\', '/')).toContain(`/${file}`);
    expect(await run(path)).toContain(`Path:     ${file}\n`);
  });

  it('prints a local path unchanged', async () => {
    const shown = JSON.parse(await run('./base', 'json')) as Record<string, string>;

    expect(shown['path']).toContain(join('.promptscript', 'base'));
    expect(shown['location']).toBe(shown['path']);
  });
});
