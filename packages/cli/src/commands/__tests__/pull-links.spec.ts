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

  const pulled = (): string => join(project, '.promptscript', '.inherited', 'team', 'base.prs');

  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'prs-pull-links-'));
    project = join(folder, 'project');
    outside = join(folder, 'outside');
    await write(join(outside, 'keep.txt'), 'keep');
    await write(join(project, 'registry', 'team', 'base.prs'), 'base');
    await write(
      join(project, 'promptscript.yaml'),
      "version: '1'\ninherit: '@team/base'\nregistry:\n  path: ./registry\ntargets: [claude]\n"
    );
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

  it('does not write over a file behind a link', async () => {
    await link(pulled(), join(outside, 'keep.txt'));

    await pullCommand({ force: true });

    expect(await readFile(join(outside, 'keep.txt'), 'utf-8')).toBe('keep');
    expect(process.exitCode).toBe(1);
  });

  it('does not create a file behind a link without a target', async () => {
    await link(pulled(), join(outside, 'new.prs'));

    await pullCommand({});

    expect(existsSync(join(outside, 'new.prs'))).toBe(false);
    expect(process.exitCode).toBe(1);
  });

  it.each([
    ['the folder of pulled files', ['.inherited'], ['team', 'base.prs']],
    ['a folder below it', ['.inherited', 'team'], ['base.prs']],
  ])('does not write through a link which replaces %s', async (_what, linked, rest) => {
    await link(join(project, '.promptscript', ...linked), outside);

    await pullCommand({ force: true });

    expect(existsSync(join(outside, ...rest))).toBe(false);
    expect(process.exitCode).toBe(1);
  });
});
