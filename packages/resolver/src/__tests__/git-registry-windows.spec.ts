import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { simpleGit } from 'simple-git';
import { GitRegistry, validateRemoteAccess } from '../git-registry.js';

const GIT_PATH = 'C:\\Program Files (x86)\\Git\\cmd\\git.exe';

const mockGit = {
  clone: vi.fn().mockResolvedValue(undefined),
  env: vi.fn().mockReturnThis(),
  listRemote: vi.fn().mockResolvedValue(''),
};

vi.mock('simple-git', () => ({ simpleGit: vi.fn(() => mockGit) }));
vi.mock('../git-executable.js', () => ({ getGitCommand: (): string => GIT_PATH }));

const originalPlatform = process.platform;

function setPlatform(platform: NodeJS.Platform): void {
  Object.defineProperty(process, 'platform', { value: platform, configurable: true });
}

describe('git clients on Windows', () => {
  let directory: string;

  beforeEach(async () => {
    vi.clearAllMocks();
    directory = await mkdtemp(join(tmpdir(), 'prs-git-windows-'));
    setPlatform('win32');
  });

  afterEach(async () => {
    setPlatform(originalPlatform);
    await rm(directory, { recursive: true, force: true });
  });

  const expected = expect.objectContaining({
    binary: GIT_PATH,
    unsafe: expect.objectContaining({ allowUnsafeCustomBinary: true }),
  });

  it('runs the registry client with the absolute path of Git', async () => {
    const registry = new GitRegistry({
      url: 'https://github.com/org/repo.git',
      cacheDir: directory,
    });

    await registry.cloneAtTag('https://github.com/org/repo.git', undefined, join(directory, 'c'));

    expect(simpleGit).toHaveBeenCalledWith(expected);
  });

  it('validates remote access with the absolute path of Git', async () => {
    await validateRemoteAccess('https://github.com/org/repo.git');

    expect(simpleGit).toHaveBeenCalledWith(expected);
  });
});
