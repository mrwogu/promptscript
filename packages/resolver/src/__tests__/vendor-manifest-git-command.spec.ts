import { afterEach, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { chmod, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ResolveError } from '@promptscript/core';
import { getGitCommand } from '../git-executable.js';
import { VENDOR_GIT_DIR, verifyVendoredGitRepository } from '../vendor-manifest.js';

vi.mock('../git-executable.js', () => ({ getGitCommand: vi.fn() }));

const directories: string[] = [];

async function createTempDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'prs-git-command-'));
  directories.push(directory);
  return directory;
}

async function createVendoredRepository(): Promise<{ directory: string; commit: string }> {
  const directory = await createTempDirectory();
  const git = (...args: string[]): string =>
    execFileSync('git', ['-C', directory, ...args], {
      encoding: 'utf-8',
      env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
    }).trim();
  git('init');
  await writeFile(join(directory, 'base.prs'), '@meta { id: "base" }\n');
  git('add', '.');
  git('-c', 'user.name=Tests', '-c', 'user.email=tests@example.com', 'commit', '-m', 'fixture');
  const commit = git('rev-parse', 'HEAD');
  await rename(join(directory, '.git'), join(directory, VENDOR_GIT_DIR));
  return { directory, commit };
}

afterEach(async () => {
  vi.mocked(getGitCommand).mockReset();
  for (const directory of directories.splice(0)) {
    await rm(directory, { recursive: true, force: true });
  }
});

describe.skipIf(process.platform === 'win32')('vendor verification Git command', () => {
  it('runs every Git process with the resolved command', async () => {
    const { directory, commit } = await createVendoredRepository();
    const wrapperDirectory = await createTempDirectory();
    const log = join(wrapperDirectory, 'calls.log');
    const wrapper = join(wrapperDirectory, 'resolved-git');
    const realGit = execFileSync('which', ['git'], { encoding: 'utf-8' }).trim();
    await writeFile(wrapper, `#!/bin/sh\necho "$*" >> '${log}'\nexec '${realGit}' "$@"\n`);
    await chmod(wrapper, 0o755);
    vi.mocked(getGitCommand).mockReturnValue(wrapper);

    await verifyVendoredGitRepository(directory, commit);

    const calls = await readFile(log, 'utf-8');
    for (const subcommand of ['config', 'rev-parse', 'ls-tree', 'hash-object']) {
      expect(calls).toContain(subcommand);
    }
  });

  it('reports a missing Git as such, not as an invalid Git config', async () => {
    const { directory, commit } = await createVendoredRepository();
    vi.mocked(getGitCommand).mockImplementation(() => {
      throw new ResolveError('git was not found in any absolute PATH entry.');
    });

    await expect(verifyVendoredGitRepository(directory, commit)).rejects.toThrow(
      'git was not found in any absolute PATH entry.'
    );
  });
});

describe('vendor Git environment on Windows', () => {
  const originalPlatform = process.platform;

  afterEach(() => {
    Object.defineProperty(process, 'platform', { value: originalPlatform, configurable: true });
    vi.resetModules();
  });

  it('reads no config from the Windows null device', async () => {
    Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
    vi.resetModules();

    const { NULL_DEVICE } = await import('../vendor-manifest.js');

    expect(NULL_DEVICE).toBe('NUL');
  });
});
