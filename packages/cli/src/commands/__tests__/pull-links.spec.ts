import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pullCommand } from '../pull.js';

describe.skipIf(process.platform === 'win32')('links and prs pull', () => {
  const originalCwd = process.cwd();
  let folder: string;
  let project: string;
  let outside: string;

  async function write(path: string, content: string): Promise<void> {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, content, 'utf-8');
  }

  async function link(path: string, target: string): Promise<void> {
    await mkdir(dirname(path), { recursive: true });
    await symlink(target, path);
  }

  async function pull(name: string): Promise<void> {
    await write(
      join(project, 'promptscript.yaml'),
      `version: '1'\ninherit: '@team/${name}'\nregistry:\n  path: ./registry\ntargets: [claude]\n`
    );
    await pullCommand({ force: true });
  }

  const pulled = (name: string): string =>
    join(project, '.promptscript', '.inherited', 'team', `${name}.prs`);

  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'prs-pull-links-'));
    project = join(folder, 'project');
    outside = join(folder, 'outside');
    await write(join(outside, 'secret.prs'), 'secret');
    await write(join(project, 'registry', 'team', 'base.prs'), 'base');
    await write(join(project, 'registry', '.git', 'config'), 'secret');
    process.chdir(project);
    process.exitCode = undefined;
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    process.exitCode = undefined;
    vi.restoreAllMocks();
    await rm(folder, { recursive: true, force: true });
  });

  it('reads a registry folder which is a link out of the project', async () => {
    await write(join(outside, 'reg', 'team', 'far.prs'), 'far');
    await link(join(outside, 'reg', 'team', 'bad.prs'), '../../secret.prs');
    await rm(join(project, 'registry'), { recursive: true });
    await link(join(project, 'registry'), join(outside, 'reg'));

    await pull('far');
    await pull('bad');

    expect(await readFile(pulled('far'), 'utf-8')).toContain('far');
    expect(existsSync(pulled('bad'))).toBe(false);
  });

  it.each([
    ['a file outside', '../../../outside/secret.prs'],
    ['the Git data of the folder', '../.git/config'],
  ])('does not copy through a link to %s', async (_what, target) => {
    await link(join(project, 'registry', 'team', 'x.prs'), target);

    await pull('x');

    expect(process.exitCode).toBe(1);
    expect(existsSync(pulled('x'))).toBe(false);
  });

  it('copies a file behind a link which stays in the folder', async () => {
    await link(join(project, 'registry', 'team', 'alias.prs'), 'base.prs');

    await pull('alias');

    expect(await readFile(pulled('alias'), 'utf-8')).toBe('base');
  });

  it.each([
    ['an existing file', 'secret.prs', 'secret'],
    ['a missing file', 'new.prs', undefined],
  ])('does not write through a link to %s', async (_what, name, content) => {
    await link(pulled('base'), join(outside, name));

    await pull('base');

    expect(process.exitCode).toBe(1);
    const found = existsSync(join(outside, name))
      ? await readFile(join(outside, name), 'utf-8')
      : undefined;
    expect(found).toBe(content);
  });

  it.each(['.promptscript', '.promptscript/.inherited', '.promptscript/.inherited/team'])(
    'does not write when %s is a link out of the project',
    async (linked) => {
      await link(join(project, linked), outside);

      await pull('base');

      expect(process.exitCode).toBe(1);
      expect(existsSync(join(outside, 'base.prs'))).toBe(false);
      expect(existsSync(join(outside, 'team'))).toBe(false);
      expect(existsSync(join(outside, '.inherited'))).toBe(false);
    }
  );
});
