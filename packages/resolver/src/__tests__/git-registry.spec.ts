import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { existsSync, promises as fs } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { FileNotFoundError } from '@promptscript/core';
import { simpleGit } from 'simple-git';
import {
  GitRegistry,
  GitCloneError,
  GitAuthError,
  GitRefNotFoundError,
  createGitRegistry,
  isSemverRange,
  validateRemoteAccess,
  versionSatisfiesRange,
} from '../git-registry.js';
import { NULL_DEVICE } from '../vendor-manifest.js';

// Define mock object at module level
const mockGit = {
  init: vi.fn().mockResolvedValue(undefined),
  addRemote: vi.fn().mockResolvedValue(undefined),
  clone: vi.fn().mockResolvedValue(undefined),
  fetch: vi.fn().mockResolvedValue(undefined),
  checkout: vi.fn().mockResolvedValue(undefined),
  reset: vi.fn().mockResolvedValue(undefined),
  revparse: vi.fn().mockResolvedValue('abc123def456'),
  raw: vi.fn().mockResolvedValue(''),
  env: vi.fn().mockReturnThis(),
  listRemote: vi.fn().mockResolvedValue(''),
};

// Mock simple-git
vi.mock('simple-git', () => {
  return {
    simpleGit: vi.fn(() => mockGit),
  };
});

const originalPlatform = process.platform;

function setPlatform(platform: NodeJS.Platform): void {
  Object.defineProperty(process, 'platform', { value: platform, configurable: true });
}

/**
 * Ambient GIT_* variables change the environment and allow lists under test, and
 * on Windows the client options also name the Git binary.
 */
function isolateGit(): void {
  setPlatform('linux');
  for (const name of Object.keys(process.env)) {
    if (name.startsWith('GIT_') || name === 'SSH_ASKPASS') vi.stubEnv(name, undefined);
  }
}

function restoreGit(): void {
  vi.unstubAllEnvs();
  setPlatform(originalPlatform);
}

describe('GitRegistry', () => {
  let testCacheDir: string;
  let testRepoDir: string;

  beforeEach(async () => {
    vi.clearAllMocks();
    isolateGit();

    // Reset mock implementations, and the results no test has used
    mockGit.init.mockResolvedValue(undefined);
    mockGit.addRemote.mockResolvedValue(undefined);
    mockGit.clone.mockResolvedValue(undefined);
    mockGit.fetch.mockReset().mockResolvedValue(undefined);
    mockGit.checkout.mockReset().mockResolvedValue(undefined);
    mockGit.reset.mockResolvedValue(undefined);
    mockGit.revparse.mockResolvedValue('abc123def456');
    mockGit.raw.mockResolvedValue('');
    mockGit.env.mockReturnThis();
    mockGit.listRemote.mockResolvedValue('');

    // Create unique temp directories for each test
    const testId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    testCacheDir = join(tmpdir(), `prs-git-cache-test-${testId}`);
    testRepoDir = join(tmpdir(), `prs-git-repo-test-${testId}`);

    await fs.mkdir(testCacheDir, { recursive: true });
    await fs.mkdir(testRepoDir, { recursive: true });

    // Mock clone to create directory structure
    // Note: Registry directories are named with @ prefix (e.g., @company, @core)
    mockGit.clone.mockImplementation(async (_url: string, targetPath: string) => {
      await fs.mkdir(targetPath, { recursive: true });
      // Create a mock .git directory
      await fs.mkdir(join(targetPath, '.git'), { recursive: true });
      // Create some mock files with @ prefix matching real registry structure
      await fs.mkdir(join(targetPath, '@company'), { recursive: true });
      await fs.writeFile(join(targetPath, '@company', 'base.prs'), '@meta\nname = "base"');
      await fs.writeFile(join(targetPath, '@company', 'security.prs'), '@meta\nname = "security"');
    });
  });

  afterEach(async () => {
    restoreGit();
    // Clean up test directories
    for (const dir of [testCacheDir, testRepoDir]) {
      if (existsSync(dir)) {
        await fs.rm(dir, { recursive: true, force: true });
      }
    }
  });

  describe('constructor', () => {
    it('should create registry with default options', () => {
      const registry = new GitRegistry({
        url: 'https://github.com/org/repo.git',
        cacheDir: testCacheDir,
      });
      expect(registry).toBeInstanceOf(GitRegistry);
    });

    it('should normalize Git URLs', () => {
      const registry = new GitRegistry({
        url: 'git@github.com:org/repo.git',
        cacheDir: testCacheDir,
      });
      expect(registry).toBeInstanceOf(GitRegistry);
    });
  });

  describe('fetch', () => {
    it('should fetch a file from the registry', async () => {
      const registry = new GitRegistry({
        url: 'https://github.com/org/repo.git',
        cacheDir: testCacheDir,
      });

      const content = await registry.fetch('@company/base');
      expect(content).toContain('name = "base"');
    });

    it('should fetch a file with explicit .prs extension', async () => {
      const registry = new GitRegistry({
        url: 'https://github.com/org/repo.git',
        cacheDir: testCacheDir,
      });

      const content = await registry.fetch('@company/base.prs');
      expect(content).toContain('name = "base"');
    });

    it('should fetch a .md file without appending .prs', async () => {
      // Arrange — mock clone to create directory structure with a .md file
      mockGit.clone.mockImplementation(async (_url: string, targetPath: string) => {
        await fs.mkdir(targetPath, { recursive: true });
        await fs.mkdir(join(targetPath, '.git'), { recursive: true });
        await fs.mkdir(join(targetPath, '@company'), { recursive: true });
        await fs.writeFile(
          join(targetPath, '@company', 'SKILL.md'),
          '---\nname: my-skill\n---\nSkill body'
        );
      });

      const registry = new GitRegistry({
        url: 'https://github.com/org/repo.git',
        cacheDir: testCacheDir,
      });

      // Act — fetch with explicit .md extension
      const content = await registry.fetch('@company/SKILL.md');

      // Assert — should read the .md file directly, not look for SKILL.md.prs
      expect(content).toContain('name: my-skill');
      expect(content).toContain('Skill body');
    });

    it('should fetch a file with version tag', async () => {
      const registry = new GitRegistry({
        url: 'https://github.com/org/repo.git',
        cacheDir: testCacheDir,
      });

      // The mock will clone with the version as the ref
      const content = await registry.fetch('@company/base@v1.0.0');
      expect(content).toContain('name = "base"');
      expect(mockGit.clone).toHaveBeenCalledWith(
        expect.any(String),
        expect.any(String),
        expect.arrayContaining(['--branch=v1.0.0'])
      );
    });

    it('should throw FileNotFoundError for non-existent file', async () => {
      const registry = new GitRegistry({
        url: 'https://github.com/org/repo.git',
        cacheDir: testCacheDir,
      });

      await expect(registry.fetch('@company/nonexistent')).rejects.toThrow(FileNotFoundError);
    });

    it('should use subPath if configured', async () => {
      // Mock clone to create directory structure with subPath
      mockGit.clone.mockImplementation(async (_url: string, targetPath: string) => {
        await fs.mkdir(targetPath, { recursive: true });
        await fs.mkdir(join(targetPath, '.git'), { recursive: true });
        await fs.mkdir(join(targetPath, 'registry', '@company'), { recursive: true });
        await fs.writeFile(
          join(targetPath, 'registry', '@company', 'base.prs'),
          '@meta\nname = "base-in-subpath"'
        );
      });

      const registry = new GitRegistry({
        url: 'https://github.com/org/repo.git',
        path: 'registry',
        cacheDir: testCacheDir,
      });

      const content = await registry.fetch('@company/base');
      expect(content).toContain('name = "base-in-subpath"');
    });

    it('should use cached repository on second fetch', async () => {
      const registry = new GitRegistry({
        url: 'https://github.com/org/repo.git',
        cacheDir: testCacheDir,
        cache: { enabled: true, ttl: 3600000 },
      });

      // First fetch - should clone
      await registry.fetch('@company/base');
      expect(mockGit.clone).toHaveBeenCalledTimes(1);

      // Second fetch - should use cache
      await registry.fetch('@company/security');
      expect(mockGit.clone).toHaveBeenCalledTimes(1); // Still 1
    });
  });

  describe('exists', () => {
    it('should return true for existing file', async () => {
      const registry = new GitRegistry({
        url: 'https://github.com/org/repo.git',
        cacheDir: testCacheDir,
      });

      const exists = await registry.exists('@company/base');
      expect(exists).toBe(true);
    });

    it('should return false for non-existent file', async () => {
      const registry = new GitRegistry({
        url: 'https://github.com/org/repo.git',
        cacheDir: testCacheDir,
      });

      const exists = await registry.exists('@company/nonexistent');
      expect(exists).toBe(false);
    });

    it.each([
      ['https://github.com/org/repo.git', 'Network error', GitCloneError],
      ['https://github.com/org/repo.git', 'Authentication failed', GitAuthError],
      ['https://github.com/org/repo.git', "couldn't find remote ref main", GitRefNotFoundError],
      ['https://github.com/pathspec/repo.git', 'Network error', GitCloneError],
    ])('should throw the clone error for %s: %s', async (url, message, expected) => {
      mockGit.clone.mockRejectedValue(new Error(`${message} (${url})`));

      const registry = new GitRegistry({ url, cacheDir: testCacheDir });

      const error = await registry.exists('@company/base').catch((thrown: unknown) => thrown);
      expect(error).toBeInstanceOf(expected);
      expect((error as Error).name).toBe(expected.name);
    });

    it('should rethrow typed timeout errors', async () => {
      mockGit.clone.mockRejectedValueOnce(new Error('Network timeout'));

      const registry = new GitRegistry({
        url: 'https://github.com/org/repo.git',
        cacheDir: testCacheDir,
        timeout: 25,
      });

      await expect(registry.exists('@company/base')).rejects.toMatchObject({
        name: 'GitCloneError',
        message: expect.stringContaining('timed out after 25ms'),
      });
    });
  });

  describe('list', () => {
    it('should list files in a directory', async () => {
      const registry = new GitRegistry({
        url: 'https://github.com/org/repo.git',
        cacheDir: testCacheDir,
      });

      const files = await registry.list('@company');
      expect(files).toContain('base.prs');
      expect(files).toContain('security.prs');
    });

    it('should return empty array for non-existent directory', async () => {
      const registry = new GitRegistry({
        url: 'https://github.com/org/repo.git',
        cacheDir: testCacheDir,
      });

      const files = await registry.list('@nonexistent');
      expect(files).toEqual([]);
    });

    it('should throw the clone error', async () => {
      mockGit.clone.mockRejectedValueOnce(new Error('Network error'));

      const registry = new GitRegistry({
        url: 'https://github.com/org/repo.git',
        cacheDir: testCacheDir,
      });

      await expect(registry.list('@company')).rejects.toThrow(GitCloneError);
    });

    it('should rethrow typed timeout errors', async () => {
      mockGit.clone.mockRejectedValueOnce(new Error('Network timeout'));

      const registry = new GitRegistry({
        url: 'https://github.com/org/repo.git',
        cacheDir: testCacheDir,
        timeout: 25,
      });

      await expect(registry.list('@company')).rejects.toMatchObject({
        name: 'GitCloneError',
        message: expect.stringContaining('timed out after 25ms'),
      });
    });
  });

  describe('refresh', () => {
    it('should force re-clone on refresh', async () => {
      const registry = new GitRegistry({
        url: 'https://github.com/org/repo.git',
        cacheDir: testCacheDir,
      });

      // First fetch
      await registry.fetch('@company/base');
      expect(mockGit.clone).toHaveBeenCalledTimes(1);

      // Refresh
      await registry.refresh();
      expect(mockGit.clone).toHaveBeenCalledTimes(2);
    });
  });

  describe('getCommitHash', () => {
    it('should return current commit hash', async () => {
      const registry = new GitRegistry({
        url: 'https://github.com/org/repo.git',
        cacheDir: testCacheDir,
      });

      const hash = await registry.getCommitHash();
      expect(hash).toBe('abc123def456');
    });

    it('should report timeout while reading the current commit', async () => {
      mockGit.revparse
        .mockResolvedValueOnce('abc123def456')
        .mockRejectedValueOnce(new Error('operation timed out'));

      const registry = new GitRegistry({
        url: 'https://github.com/org/repo.git',
        cacheDir: testCacheDir,
      });

      await expect(registry.getCommitHash()).rejects.toMatchObject({
        name: 'GitCloneError',
        message: expect.stringContaining('timed out after'),
      });
      expect(mockGit.revparse).toHaveBeenCalledTimes(2);
    });

    it('should report timeout while caching the current commit', async () => {
      mockGit.revparse.mockRejectedValueOnce(new Error('operation timed out'));

      const registry = new GitRegistry({
        url: 'https://github.com/org/repo.git',
        cacheDir: testCacheDir,
      });

      await expect(registry.getCommitHash()).rejects.toMatchObject({
        name: 'GitCloneError',
        message: expect.stringContaining('timed out after'),
      });
      expect(mockGit.revparse).toHaveBeenCalledTimes(1);
    });

    it('should rethrow a non-timeout commit lookup error', async () => {
      mockGit.revparse
        .mockResolvedValueOnce('abc123def456')
        .mockRejectedValueOnce(new Error('revparse failed'));

      const registry = new GitRegistry({
        url: 'https://github.com/org/repo.git',
        cacheDir: testCacheDir,
      });

      await expect(registry.getCommitHash()).rejects.toThrow('revparse failed');
    });

    it('should preserve non-Error commit lookup failures', async () => {
      mockGit.revparse
        .mockResolvedValueOnce('abc123def456')
        .mockRejectedValueOnce('revparse failed');

      const registry = new GitRegistry({
        url: 'https://github.com/org/repo.git',
        cacheDir: testCacheDir,
      });

      await expect(registry.getCommitHash()).rejects.toBe('revparse failed');
    });

    it('should preserve non-Error current commit read failures', async () => {
      mockGit.revparse.mockRejectedValueOnce('current commit read failed');

      const registry = new GitRegistry({
        url: 'https://github.com/org/repo.git',
        cacheDir: testCacheDir,
      });

      await expect(registry.getCommitHash()).rejects.toBe('current commit read failed');
    });
  });

  describe('credentials in raw Git errors', () => {
    const url = 'http://tok3nvalue@git.example/org/repo.git';
    const failure = (): Error =>
      new Error(
        "fatal: could not read Password for 'http://tok3nvalue@git.example': terminal prompts disabled"
      );
    const registry = (): GitRegistry => new GitRegistry({ url, cacheDir: testCacheDir });
    /** `raw` calls succeed `before` times, then fail. */
    const failRaw = (before: number): void => {
      for (let call = 0; call < before; call++) mockGit.raw.mockResolvedValueOnce('');
      mockGit.raw.mockRejectedValue(failure());
    };
    const cases: [string, () => Promise<unknown>][] = [
      [
        'listTags',
        () => {
          mockGit.listRemote.mockRejectedValue(failure());
          return registry().listTags(url);
        },
      ],
      [
        'checkoutCommit config',
        () => {
          failRaw(0);
          return registry().checkoutCommit(testRepoDir, 'abc');
        },
      ],
      [
        'checkoutCommit fetch',
        () => {
          mockGit.fetch.mockRejectedValue(failure());
          return registry().checkoutCommit(testRepoDir, 'abc');
        },
      ],
      [
        'checkoutCommit checkout',
        () => {
          mockGit.checkout.mockRejectedValue(failure());
          return registry().checkoutCommit(testRepoDir, 'abc');
        },
      ],
      [
        'removeRemote',
        () => {
          failRaw(0);
          return registry().removeRemote(testRepoDir);
        },
      ],
      [
        'disableSparseCheckout',
        () => {
          failRaw(0);
          return registry().disableSparseCheckout(testRepoDir);
        },
      ],
      [
        'addSparsePaths',
        () => {
          failRaw(0);
          return registry().addSparsePaths(testRepoDir, ['a']);
        },
      ],
      [
        'getCommitHash',
        () => {
          mockGit.revparse.mockResolvedValueOnce('abc123def456').mockRejectedValueOnce(failure());
          return registry().getCommitHash();
        },
      ],
      [
        'getCommitHash of a new clone',
        () => {
          mockGit.revparse.mockRejectedValueOnce(failure());
          return registry().getCommitHash();
        },
      ],
    ];

    afterEach(() => {
      mockGit.raw.mockReset().mockResolvedValue('');
      mockGit.listRemote.mockReset().mockResolvedValue('');
      mockGit.revparse.mockReset().mockResolvedValue('abc123def456');
    });

    it.each(cases)('are redacted by %s', async (_name, run) => {
      const error = await run().then(
        () => undefined,
        (reason: unknown) => reason as Error
      );

      expect(error?.message).toContain('could not read Password');
      expect(error?.message).not.toContain('tok3nvalue');
      expect(error?.stack).not.toContain('tok3nvalue');
    });
  });

  describe('authentication', () => {
    it('should use token authentication', async () => {
      const registry = new GitRegistry({
        url: 'https://github.com/org/repo.git',
        cacheDir: testCacheDir,
        auth: {
          type: 'token',
          token: 'ghp_test_token',
        },
      });

      await registry.fetch('@company/base');

      expect(mockGit.clone).toHaveBeenCalledWith(
        'https://github.com/org/repo.git',
        expect.any(String),
        expect.any(Array)
      );
      expect(mockGit.env).toHaveBeenCalledWith(
        expect.objectContaining({ GIT_CONFIG_VALUE_1: 'Authorization: Basic Z2hwX3Rlc3RfdG9rZW46' })
      );
    });

    it('should use token from environment variable', async () => {
      process.env['TEST_GIT_TOKEN'] = 'env_token_value';

      const registry = new GitRegistry({
        url: 'https://github.com/org/repo.git',
        cacheDir: testCacheDir,
        auth: {
          type: 'token',
          tokenEnvVar: 'TEST_GIT_TOKEN',
        },
      });

      await registry.fetch('@company/base');

      expect(mockGit.clone).toHaveBeenCalledWith(
        'https://github.com/org/repo.git',
        expect.any(String),
        expect.any(Array)
      );
      expect(mockGit.env).toHaveBeenCalledWith(
        expect.objectContaining({
          GIT_CONFIG_VALUE_1: `Authorization: Basic ${Buffer.from('env_token_value:').toString('base64')}`,
        })
      );

      delete process.env['TEST_GIT_TOKEN'];
    });

    it('should configure SSH key for SSH auth', async () => {
      const registry = new GitRegistry({
        url: 'git@github.com:org/repo.git',
        cacheDir: testCacheDir,
        auth: {
          type: 'ssh',
          sshKeyPath: '/path/to/key',
        },
      });

      await registry.fetch('@company/base');

      expect(mockGit.clone).toHaveBeenCalledWith(
        'git@github.com:org/repo.git',
        expect.any(String),
        expect.any(Array)
      );
      expect(mockGit.env).toHaveBeenCalledWith(
        expect.objectContaining({ GIT_SSH_COMMAND: expect.stringContaining('/path/to/key') })
      );
      expect(mockGit.env).not.toHaveBeenCalledWith(
        expect.objectContaining({
          GIT_SSH_COMMAND: expect.stringContaining('StrictHostKeyChecking=no'),
        })
      );
      expect(simpleGit).toHaveBeenCalledWith(
        expect.objectContaining({
          allowEnvironment: [
            'GIT_ASKPASS',
            'GIT_LFS_SKIP_SMUDGE',
            'GIT_SSH_COMMAND',
            'GIT_TERMINAL_PROMPT',
          ],
          unsafe: { allowUnsafeConfigEnvCount: false, allowUnsafeSshCommand: true },
        })
      );
    });

    it('should disable interactive credential prompts to prevent hangs', async () => {
      const registry = new GitRegistry({
        url: 'https://github.com/org/repo.git',
        cacheDir: testCacheDir,
      });

      await registry.fetch('@company/base');

      expect(mockGit.env).toHaveBeenCalledWith(
        expect.objectContaining({ GIT_TERMINAL_PROMPT: '0' })
      );
      expect(mockGit.env).toHaveBeenCalledWith(
        expect.objectContaining({ GCM_INTERACTIVE: 'never' })
      );
    });

    it('should apply a hard timeout to every registry Git client', async () => {
      const registry = new GitRegistry({
        url: 'https://github.com/org/repo.git',
        cacheDir: testCacheDir,
        timeout: 25,
      });

      await registry.fetch('@company/base');

      expect(simpleGit).toHaveBeenCalledWith(
        expect.objectContaining({
          timeout: { block: 25, stdErr: false, stdOut: false },
        })
      );
    });
  });

  it('should use the default timeout for invalid timeout values', async () => {
    const registry = new GitRegistry({
      url: 'https://github.com/org/repo.git',
      cacheDir: testCacheDir,
      timeout: 0,
    });

    await registry.fetch('@company/base');

    expect(simpleGit).toHaveBeenCalledWith(
      expect.objectContaining({
        timeout: { block: 60_000, stdErr: false, stdOut: false },
      })
    );
  });

  describe('error handling', () => {
    it('should throw GitAuthError on authentication failure', async () => {
      mockGit.clone.mockRejectedValueOnce(new Error('Authentication failed'));

      const registry = new GitRegistry({
        url: 'https://github.com/org/repo.git',
        cacheDir: testCacheDir,
      });

      await expect(registry.fetch('@company/base')).rejects.toThrow(GitAuthError);
    });

    it('should throw GitRefNotFoundError when branch does not exist', async () => {
      mockGit.clone.mockRejectedValueOnce(new Error('Could not find remote branch nonexistent'));
      // Also fail the retry
      mockGit.fetch.mockRejectedValueOnce(new Error('Could not find remote branch nonexistent'));

      const registry = new GitRegistry({
        url: 'https://github.com/org/repo.git',
        ref: 'nonexistent',
        cacheDir: testCacheDir,
      });

      await expect(registry.fetch('@company/base')).rejects.toMatchObject({
        name: 'GitRefNotFoundError',
        cause: { message: 'Could not find remote branch nonexistent' },
      });
    });

    it('should throw GitCloneError on general clone failure', async () => {
      mockGit.clone.mockRejectedValueOnce(new Error('Network timeout'));

      const registry = new GitRegistry({
        url: 'https://github.com/org/repo.git',
        cacheDir: testCacheDir,
      });

      await expect(registry.fetch('@company/base')).rejects.toThrow(GitCloneError);
    });

    it('should retry clone without branch when branch not found and succeed', async () => {
      // First clone with branch fails
      mockGit.clone
        .mockRejectedValueOnce(new Error('Could not find remote branch feature'))
        .mockImplementationOnce(async (_url: string, targetPath: string) => {
          await fs.mkdir(targetPath, { recursive: true });
          await fs.mkdir(join(targetPath, '.git'), { recursive: true });
          await fs.mkdir(join(targetPath, '@company'), { recursive: true });
          await fs.writeFile(join(targetPath, '@company', 'base.prs'), '@meta\nname = "base"');
        });

      const registry = new GitRegistry({
        url: 'https://github.com/org/repo.git',
        ref: 'feature',
        cacheDir: testCacheDir,
      });

      const content = await registry.fetch('@company/base');
      expect(content).toContain('name = "base"');
      expect(mockGit.clone).toHaveBeenCalledTimes(2);
      expect(mockGit.fetch).toHaveBeenCalled();
      expect(mockGit.checkout).toHaveBeenCalledWith('feature');
    });

    it('should throw GitCloneError when retry clone fails with non-ref error', async () => {
      // First clone with branch fails with ref error
      mockGit.clone
        .mockRejectedValueOnce(new Error('Could not find remote branch feature'))
        .mockImplementationOnce(async (_url: string, targetPath: string) => {
          await fs.mkdir(targetPath, { recursive: true });
        });
      // Fetch fails with network error
      mockGit.fetch.mockRejectedValueOnce(new Error('Network timeout'));

      const registry = new GitRegistry({
        url: 'https://github.com/org/repo.git',
        ref: 'feature',
        cacheDir: testCacheDir,
      });

      await expect(registry.fetch('@company/base')).rejects.toThrow(GitCloneError);
    });

    it('should report timeout while recovering a missing branch', async () => {
      mockGit.clone
        .mockRejectedValueOnce(new Error('Could not find remote branch feature'))
        .mockImplementationOnce(async (_url: string, targetPath: string) => {
          await fs.mkdir(targetPath, { recursive: true });
        });
      mockGit.fetch.mockRejectedValueOnce(new Error('operation timed out'));

      const registry = new GitRegistry({
        url: 'https://github.com/org/repo.git',
        ref: 'feature',
        cacheDir: testCacheDir,
      });

      await expect(registry.fetch('@company/base')).rejects.toMatchObject({
        name: 'GitCloneError',
        message: expect.stringContaining('timed out after'),
      });
    });

    it('should report timeout from a configured fallback clone', async () => {
      mockGit.clone
        .mockRejectedValueOnce(new Error('Authentication failed'))
        .mockRejectedValueOnce(new Error('operation timed out'));

      const registry = new GitRegistry({
        url: 'https://github.com/org/repo.git',
        fallbackUrl: 'git@github.com:org/repo.git',
        cacheDir: testCacheDir,
      });

      await expect(registry.fetch('@company/base')).rejects.toMatchObject({
        name: 'GitCloneError',
        message: expect.stringContaining('timed out after'),
      });
      expect(mockGit.clone).toHaveBeenCalledTimes(2);
    });

    it('should detect permission denied as auth error', async () => {
      mockGit.clone.mockRejectedValueOnce(new Error('Permission denied (publickey)'));

      const registry = new GitRegistry({
        url: 'https://github.com/org/repo.git',
        cacheDir: testCacheDir,
      });

      await expect(registry.fetch('@company/base')).rejects.toThrow(GitAuthError);
    });

    it('should detect the Azure DevOps access error as auth error', async () => {
      mockGit.clone.mockRejectedValueOnce(
        new Error(
          'remote: TF401019: The Git repository with name or identifier r does not exist or you do ' +
            'not have permissions for the operation you are attempting.\n' +
            "fatal: repository 'https://dev.azure.com/o/p/_git/r/' not found"
        )
      );
      const registry = new GitRegistry({ url: 'https://dev.azure.com/o/p/_git/r' });

      await expect(registry.fetch('@company/base')).rejects.toThrow(GitAuthError);
    });

    it('should not take a time of 403 ms for an auth error', async () => {
      mockGit.clone.mockRejectedValueOnce(
        new Error('Failed to connect to example.com port 443 after 403 ms: Could not connect')
      );
      const registry = new GitRegistry({ url: 'https://github.com/org/repo.git' });

      await expect(registry.fetch('@company/base')).rejects.toThrow(GitCloneError);
    });

    it('should detect 403 as auth error', async () => {
      mockGit.clone.mockRejectedValueOnce(new Error('HTTP 403 Forbidden'));

      const registry = new GitRegistry({
        url: 'https://github.com/org/repo.git',
        cacheDir: testCacheDir,
      });

      await expect(registry.fetch('@company/base')).rejects.toThrow(GitAuthError);
    });

    it('should detect pathspec error as ref error', async () => {
      mockGit.clone.mockRejectedValueOnce(new Error("pathspec 'nonexistent' did not match any"));
      mockGit.fetch.mockRejectedValueOnce(new Error("pathspec 'nonexistent' did not match any"));

      const registry = new GitRegistry({
        url: 'https://github.com/org/repo.git',
        ref: 'nonexistent',
        cacheDir: testCacheDir,
      });

      await expect(registry.fetch('@company/base')).rejects.toThrow(GitRefNotFoundError);
    });

    it('should retry with fallbackUrl on auth error', async () => {
      // Primary URL fails with auth error, fallback succeeds
      mockGit.clone
        .mockRejectedValueOnce(new Error('Authentication failed'))
        .mockImplementationOnce(async (_url: string, targetPath: string) => {
          await fs.mkdir(targetPath, { recursive: true });
          await fs.mkdir(join(targetPath, '@company'), { recursive: true });
          await fs.writeFile(join(targetPath, '@company', 'base.prs'), '@meta\nname = "base"');
        });

      const registry = new GitRegistry({
        url: 'https://github.com/org/repo.git',
        fallbackUrl: 'git@github.com:org/repo.git',
        cacheDir: testCacheDir,
      });

      const content = await registry.fetch('@company/base');
      expect(content).toContain('name = "base"');
      expect(mockGit.clone).toHaveBeenCalledTimes(2);
    });

    it('should use the SSH key for an SSH fallback of an HTTPS registry', async () => {
      mockGit.clone
        .mockRejectedValueOnce(new Error('Authentication failed'))
        .mockImplementationOnce(async (_url: string, targetPath: string) => {
          await fs.mkdir(join(targetPath, '@company'), { recursive: true });
          await fs.writeFile(join(targetPath, '@company', 'base.prs'), '@meta\nname = "base"');
        });

      const registry = new GitRegistry({
        url: 'https://github.com/org/repo.git',
        fallbackUrl: 'git@github.com:org/repo.git',
        cacheDir: testCacheDir,
        auth: { type: 'ssh', sshKeyPath: '/path/to/key' },
      });

      await registry.fetch('@company/base');

      expect(mockGit.clone).toHaveBeenLastCalledWith(
        'git@github.com:org/repo.git',
        expect.any(String),
        expect.any(Array)
      );
      expect(simpleGit).not.toHaveBeenCalledWith(
        expect.objectContaining({
          allowEnvironment: ['GIT_ASKPASS', 'GIT_LFS_SKIP_SMUDGE', 'GIT_TERMINAL_PROMPT'],
        })
      );
      expect(mockGit.env).toHaveBeenCalledWith(
        expect.objectContaining({ GIT_SSH_COMMAND: "ssh -o IdentitiesOnly=yes -i '/path/to/key'" })
      );
    });

    it('should throw combined auth error when both primary and fallback fail', async () => {
      mockGit.clone
        .mockRejectedValueOnce(new Error('Authentication failed'))
        .mockRejectedValueOnce(new Error('Permission denied (publickey)'));

      const registry = new GitRegistry({
        url: 'https://github.com/org/repo.git',
        fallbackUrl: 'git@github.com:org/repo.git',
        cacheDir: testCacheDir,
      });

      await expect(registry.fetch('@company/base')).rejects.toThrow(GitAuthError);
      try {
        await registry.fetch('@company/base');
      } catch (err) {
        expect(err).toBeInstanceOf(GitAuthError);
        expect((err as GitAuthError).message).toContain('both');
      }
    });

    const PRIMARY = 'bot:pwsecret@gitlab/org/repo';

    it.each([
      ['the fallback is refused too', 'Permission denied (publickey)'],
      ['the fallback fails otherwise', `unable to access ${PRIMARY}`],
    ])('hides every password of a combined message when %s', async (_case, fallbackError) => {
      for (const clone of [
        (registry: GitRegistry): Promise<unknown> =>
          registry.cloneAtTag(PRIMARY, 'v1', join(testCacheDir, 'a'), 'git@host.example:o/r'),
        (registry: GitRegistry): Promise<unknown> =>
          registry.cloneSparse(PRIMARY, 'v1', join(testCacheDir, 'b'), 'x', 'git@host.example:o/r'),
        (registry: GitRegistry): Promise<unknown> => registry.fetch('file.prs'),
      ]) {
        mockGit.clone.mockReset();
        mockGit.clone
          .mockRejectedValueOnce(new Error('Authentication failed'))
          .mockRejectedValueOnce(new Error(fallbackError));
        const registry = new GitRegistry({
          url: PRIMARY,
          fallbackUrl: 'git@host.example:o/r',
          cacheDir: testCacheDir,
        });

        const error = await clone(registry).then(
          () => undefined,
          (err: unknown) => err
        );

        expect(error).toBeInstanceOf(Error);
        expect((error as Error).message).not.toContain('pwsecret');
      }
    });

    it('hides the password without a fallback and without a ref', async () => {
      const url = 'bot:pwsecret@gitlab/org/repo';
      const registry = new GitRegistry({ url, cacheDir: testCacheDir });
      const messageOf = (run: Promise<unknown>): Promise<string> =>
        run.then(
          () => '',
          (err: unknown) => (err as Error).message
        );

      mockGit.clone.mockRejectedValueOnce(new Error('Authentication failed'));
      const sparse = await messageOf(registry.cloneSparse(url, 'v1', join(testCacheDir, 'c'), 'x'));
      mockGit.clone
        .mockRejectedValueOnce(new Error('Authentication failed'))
        .mockRejectedValueOnce(new Error('unreachable'));
      const tagless = await messageOf(
        registry.cloneAtTag(url, undefined, join(testCacheDir, 'd'), 'git@host.example:o/r')
      );

      expect(sparse).toContain('Authentication failed for gitlab/org/repo');
      expect(tagless).toContain('at default branch');
      expect(`${sparse}${tagless}`).not.toContain('pwsecret');
    });

    it('should not try fallback on non-auth errors', async () => {
      mockGit.clone.mockRejectedValueOnce(new Error('Network timeout'));

      const registry = new GitRegistry({
        url: 'https://github.com/org/repo.git',
        fallbackUrl: 'git@github.com:org/repo.git',
        cacheDir: testCacheDir,
      });

      await expect(registry.fetch('@company/base')).rejects.toThrow(GitCloneError);
      expect(mockGit.clone).toHaveBeenCalledTimes(1);
    });

    it('should try fallback ref-error recovery when fallback clone hits ref error', async () => {
      // Primary: auth error → fallback: ref error → retry without branch
      mockGit.clone
        .mockRejectedValueOnce(new Error('Authentication failed'))
        .mockRejectedValueOnce(new Error('Could not find remote branch feature'))
        .mockImplementationOnce(async (_url: string, targetPath: string) => {
          await fs.mkdir(targetPath, { recursive: true });
          await fs.mkdir(join(targetPath, '@company'), { recursive: true });
          await fs.writeFile(join(targetPath, '@company', 'base.prs'), '@meta\nname = "base"');
        });

      const registry = new GitRegistry({
        url: 'https://github.com/org/repo.git',
        fallbackUrl: 'git@github.com:org/repo.git',
        ref: 'feature',
        cacheDir: testCacheDir,
      });

      const content = await registry.fetch('@company/base');
      expect(content).toContain('name = "base"');
      // 3 clone calls: primary (auth fail), fallback w/ branch (ref fail), fallback w/o branch
      expect(mockGit.clone).toHaveBeenCalledTimes(3);
    });

    it('should throw GitRefNotFoundError when fallback ref does not exist at all', async () => {
      // Primary: auth error → fallback: ref error → retry without branch → fetch also ref error
      mockGit.clone
        .mockRejectedValueOnce(new Error('Authentication failed'))
        .mockRejectedValueOnce(new Error('Could not find remote branch nonexistent'))
        .mockImplementationOnce(async (_url: string, targetPath: string) => {
          await fs.mkdir(targetPath, { recursive: true });
        });
      mockGit.fetch.mockRejectedValueOnce(new Error('Could not find remote branch nonexistent'));
      mockGit.checkout.mockRejectedValueOnce(new Error("pathspec 'nonexistent' did not match any"));

      const registry = new GitRegistry({
        url: 'https://github.com/org/repo.git',
        fallbackUrl: 'git@github.com:org/repo.git',
        ref: 'nonexistent',
        cacheDir: testCacheDir,
      });

      await expect(registry.fetch('@company/base')).rejects.toMatchObject({
        name: 'GitRefNotFoundError',
        cause: { message: 'Could not find remote branch nonexistent' },
      });
    });

    it('should throw GitCloneError when fallback ref-recovery fetch fails with non-ref error', async () => {
      // Primary: auth error → fallback: ref error → retry without branch → fetch: network error
      mockGit.clone
        .mockRejectedValueOnce(new Error('Authentication failed'))
        .mockRejectedValueOnce(new Error('Could not find remote branch feature'))
        .mockImplementationOnce(async (_url: string, targetPath: string) => {
          await fs.mkdir(targetPath, { recursive: true });
        });
      mockGit.fetch.mockRejectedValueOnce(new Error('Network timeout'));

      const registry = new GitRegistry({
        url: 'https://github.com/org/repo.git',
        fallbackUrl: 'git@github.com:org/repo.git',
        ref: 'feature',
        cacheDir: testCacheDir,
      });

      await expect(registry.fetch('@company/base')).rejects.toThrow(GitCloneError);
    });
  });

  describe('a ref whose name has a word of another error', () => {
    const PRIMARY = 'https://github.com/org/repo.git';
    const FALLBACK = 'git@github.com:org/repo.git';
    const REFS = ['fix-authentication', 'timeout-403', 'timeout', 'repository', 'v9'];

    const calls = {
      cloneAtTag: (registry: GitRegistry, ref: string, fallback?: string): Promise<unknown> =>
        registry.cloneAtTag(PRIMARY, ref, join(testCacheDir, 'tag'), fallback),
      cloneSparse: (registry: GitRegistry, ref: string, fallback?: string): Promise<unknown> =>
        registry.cloneSparse(PRIMARY, ref, join(testCacheDir, 'sparse'), 'src', fallback),
      fetch: (registry: GitRegistry): Promise<unknown> => registry.fetch('@company/base'),
    };
    const METHODS = Object.keys(calls) as (keyof typeof calls)[];
    const CASES = METHODS.flatMap((method) => REFS.map((ref) => [method, ref] as const));

    const registryFor = (ref: string, fallbackUrl?: string): GitRegistry =>
      new GitRegistry({
        url: PRIMARY,
        ref,
        cacheDir: testCacheDir,
        cache: { enabled: true, ttl: 1 },
        ...(fallbackUrl ? { fallbackUrl } : {}),
      });

    /** Git as it answers when the ref is not there, and `refused` for the first URL. */
    const mockMissingRef = (ref: string, refused?: string): void => {
      mockGit.clone.mockImplementation(async (url: string, _path: string, options: string[]) => {
        if (refused && url === PRIMARY) throw new Error(refused);
        if (options.some((option) => option.startsWith('--branch='))) {
          throw new Error(
            `warning: Could not find remote branch ${ref} to clone.\n` +
              `fatal: Remote branch ${ref} not found in upstream origin`
          );
        }
      });
      mockGit.fetch.mockRejectedValue(new Error(`fatal: couldn't find remote ref ${ref}`));
    };

    it.each(CASES)('is a missing ref on the first URL: %s %s', async (method, ref) => {
      mockMissingRef(ref);

      const attempt = calls[method](registryFor(ref, FALLBACK), ref, FALLBACK);

      await expect(attempt).rejects.toMatchObject({ code: 'PS2006', ref, url: PRIMARY });
      expect(mockGit.clone.mock.calls.every(([url]) => url === PRIMARY)).toBe(true);
    });

    it.each(CASES)('is a missing ref on the fallback: %s %s', async (method, ref) => {
      mockMissingRef(ref, 'remote: Repository not found.');

      const attempt = calls[method](registryFor(ref, FALLBACK), ref, FALLBACK);

      await expect(attempt).rejects.toMatchObject({ code: 'PS2006', ref, url: FALLBACK });
    });

    it.each(REFS)('is a missing ref when a cached copy is updated: %s', async (ref) => {
      const registry = registryFor(ref);
      await registry.fetch('@company/base');
      await new Promise((resolve) => setTimeout(resolve, 10));
      mockGit.clone.mockClear();
      mockMissingRef(ref);

      await expect(registry.fetch('@company/base')).rejects.toMatchObject({ code: 'PS2006', ref });

      // The failed update is followed by a new clone, for every name
      expect(mockGit.clone).toHaveBeenCalled();
    });

    it.each([
      ['fatal: Authentication failed', 'PS2005'],
      ['fatal: early EOF', 'PS2004'],
    ])('gives the error of the fetch of the ref from the fallback: %s', async (message, code) => {
      const ref = 'fix-authentication';
      mockMissingRef(ref, 'remote: Repository not found.');
      mockGit.fetch.mockReset().mockRejectedValue(new Error(message));

      const attempt = registryFor(ref, FALLBACK).fetch('@company/base');

      await expect(attempt).rejects.toMatchObject({ code, url: FALLBACK, cause: { message } });
    });

    it('gives the error of the fetch of the ref when it is only a text', async () => {
      mockMissingRef('v9', 'remote: Repository not found.');
      mockGit.fetch.mockReset().mockRejectedValue('early EOF');

      const attempt = registryFor('v9', FALLBACK).fetch('@company/base');

      await expect(attempt).rejects.toMatchObject({
        code: 'PS2004',
        message: 'Failed to clone repository: early EOF',
      });
    });

    it.each(CASES)('still gives the error of a refused login: %s %s', async (method, ref) => {
      mockGit.clone.mockRejectedValue(new Error('fatal: Authentication failed'));

      for (const fallback of [undefined, FALLBACK]) {
        const attempt = calls[method](registryFor(ref, fallback), ref, fallback);

        await expect(attempt).rejects.toMatchObject({
          code: 'PS2005',
          cause: { message: 'fatal: Authentication failed' },
        });
      }
    });
  });

  describe('stale cache handling', () => {
    it('should update stale cache by fetching updates', async () => {
      const registry = new GitRegistry({
        url: 'https://github.com/org/repo.git',
        cacheDir: testCacheDir,
        cache: { enabled: true, ttl: 1 }, // Very short TTL
      });

      // First fetch - creates cache
      await registry.fetch('@company/base');
      expect(mockGit.clone).toHaveBeenCalledTimes(1);

      // Wait for cache to become stale
      await new Promise((resolve) => setTimeout(resolve, 10));

      // Mock fetch to succeed (simulating update)
      mockGit.fetch.mockResolvedValue(undefined);
      mockGit.checkout.mockResolvedValue(undefined);
      mockGit.reset.mockResolvedValue(undefined);

      // Second fetch - should try to update stale cache
      await registry.fetch('@company/security');
      // Should not clone again, just update
      expect(mockGit.clone).toHaveBeenCalledTimes(1);
    });

    it('should re-clone when fetch update fails', async () => {
      const registry = new GitRegistry({
        url: 'https://github.com/org/repo.git',
        cacheDir: testCacheDir,
        cache: { enabled: true, ttl: 1 }, // Very short TTL
      });

      // First fetch - creates cache
      await registry.fetch('@company/base');
      expect(mockGit.clone).toHaveBeenCalledTimes(1);

      // Wait for cache to become stale
      await new Promise((resolve) => setTimeout(resolve, 10));

      // Mock fetch to fail
      mockGit.fetch.mockRejectedValueOnce(new Error('Network error'));

      // Second fetch - should re-clone after update fails
      await registry.fetch('@company/security');
      expect(mockGit.clone).toHaveBeenCalledTimes(2);
    });

    it('should clone again when the repository no longer has the ref', async () => {
      const registry = new GitRegistry({
        url: 'https://github.com/org/repo.git',
        cacheDir: testCacheDir,
        cache: { enabled: true, ttl: 1 },
      });

      // First fetch
      await registry.fetch('@company/base');

      await new Promise((resolve) => setTimeout(resolve, 10));

      // The copy still has the ref, but only the repository decides about it
      mockGit.fetch.mockRejectedValueOnce(new Error("couldn't find remote ref main"));

      await registry.fetch('@company/security');
      expect(mockGit.clone).toHaveBeenCalledTimes(2);
    });

    it('should preserve timeout errors while refreshing a stale cache', async () => {
      const registry = new GitRegistry({
        url: 'https://github.com/org/repo.git',
        cacheDir: testCacheDir,
        cache: { enabled: true, ttl: 1 },
      });

      await registry.fetch('@company/base');
      await new Promise((resolve) => setTimeout(resolve, 10));
      mockGit.fetch.mockRejectedValueOnce(new Error('operation timed out'));

      await expect(registry.fetch('@company/security')).rejects.toMatchObject({
        name: 'GitCloneError',
        message: expect.stringContaining('timed out'),
      });
      expect(mockGit.clone).toHaveBeenCalledTimes(1);
    });
  });

  describe('list with subPath', () => {
    it('should list files using resolveDirectoryPath with subPath', async () => {
      // Arrange — mock clone to create directory structure with subPath
      mockGit.clone.mockImplementation(async (_url: string, targetPath: string) => {
        await fs.mkdir(targetPath, { recursive: true });
        await fs.mkdir(join(targetPath, '.git'), { recursive: true });
        await fs.mkdir(join(targetPath, 'registry', '@company'), { recursive: true });
        await fs.writeFile(
          join(targetPath, 'registry', '@company', 'base.prs'),
          '@meta\nname = "base"'
        );
      });

      const registry = new GitRegistry({
        url: 'https://github.com/org/repo.git',
        path: 'registry',
        cacheDir: testCacheDir,
      });

      // Act — list with subPath configured
      const files = await registry.list('@company');

      // Assert
      expect(files).toContain('base.prs');
    });
  });

  describe('authentication edge cases', () => {
    it('should fall back to plain URL when token auth has no token or env var', async () => {
      // Arrange — auth type is 'token' but neither token nor tokenEnvVar is set
      const registry = new GitRegistry({
        url: 'https://github.com/org/repo.git',
        cacheDir: testCacheDir,
        auth: {
          type: 'token',
          // no token, no tokenEnvVar — resolveToken returns undefined
        },
      });

      // Act
      await registry.fetch('@company/base');

      // Assert — clone called with the plain URL (no token embedded)
      expect(mockGit.clone).toHaveBeenCalledWith(
        'https://github.com/org/repo.git',
        expect.any(String),
        expect.any(Array)
      );
    });
  });

  describe('createGitRegistry', () => {
    it('should create a GitRegistry instance', () => {
      const registry = createGitRegistry({
        url: 'https://github.com/org/repo.git',
        cacheDir: testCacheDir,
      });
      expect(registry).toBeInstanceOf(GitRegistry);
    });
  });
});

describe('validateRemoteAccess', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    isolateGit();
    mockGit.listRemote.mockResolvedValue('');
  });

  afterEach(restoreGit);

  it('should return accessible: true with commit hash when ls-remote succeeds', async () => {
    // Arrange
    const lsRemoteOutput = [
      'abc123def456789012345678901234567890abcd\tHEAD',
      'abc123def456789012345678901234567890abcd\trefs/heads/main',
    ].join('\n');
    mockGit.listRemote.mockResolvedValue(lsRemoteOutput);

    // Act
    const result = await validateRemoteAccess('https://github.com/org/repo.git');

    // Assert
    expect(result.accessible).toBe(true);
    expect(result.headCommit).toBe('abc123def456789012345678901234567890abcd');
    expect(result.error).toBeUndefined();
  });

  it('should return accessible: true with main branch commit when HEAD line absent', async () => {
    // Arrange — no HEAD line, only refs/heads/main
    const lsRemoteOutput = 'deadbeef1234567890123456789012345678abcd\trefs/heads/main\n';
    mockGit.listRemote.mockResolvedValue(lsRemoteOutput);

    // Act
    const result = await validateRemoteAccess('https://github.com/org/repo.git');

    // Assert
    expect(result.accessible).toBe(true);
    expect(result.headCommit).toBe('deadbeef1234567890123456789012345678abcd');
  });

  it('should resolve a requested ref', async () => {
    mockGit.listRemote.mockResolvedValue(
      [
        'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\trefs/tags/v2.0.0',
        'feedfacefeedfacefeedfacefeedfacefeedface\trefs/tags/v2.0.0^{}',
      ].join('\n')
    );

    const result = await validateRemoteAccess('https://github.com/org/repo.git', 'v2.0.0');

    expect(mockGit.listRemote).toHaveBeenCalledWith([
      '--',
      'https://github.com/org/repo.git',
      'v2.0.0',
      'v2.0.0^{}',
    ]);
    expect(result.headCommit).toBe('feedfacefeedfacefeedfacefeedfacefeedface');
  });

  it('should verify a requested commit with a targeted fetch', async () => {
    const commit = 'feedfacefeedfacefeedfacefeedfacefeedface';
    mockGit.revparse.mockResolvedValue(commit);

    const result = await validateRemoteAccess('https://github.com/org/repo.git', commit);

    expect(mockGit.addRemote).toHaveBeenCalledWith('origin', 'https://github.com/org/repo.git');
    expect(mockGit.fetch).toHaveBeenCalledWith(['origin', commit, '--depth=1']);
    expect(result.headCommit).toBe(commit);
  });

  it('should reject a requested commit when the fetched commit differs', async () => {
    const commit = 'feedfacefeedfacefeedfacefeedfacefeedface';
    mockGit.revparse.mockResolvedValue('deadbeefdeadbeefdeadbeefdeadbeefdeadbeef');

    const result = await validateRemoteAccess('https://github.com/org/repo.git', commit);

    expect(result).toEqual({ accessible: false, headCommit: undefined });
  });

  it('should use the first result when a requested ref has no peeled tag', async () => {
    mockGit.listRemote.mockResolvedValue(
      'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\trefs/tags/v2.0.0'
    );

    const result = await validateRemoteAccess('https://github.com/org/repo.git', 'v2.0.0');

    expect(result.headCommit).toBe('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
  });

  it('should fall back to master and then the first remote result', async () => {
    mockGit.listRemote.mockResolvedValue(
      'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb\trefs/heads/master'
    );
    await expect(validateRemoteAccess('https://github.com/org/repo.git')).resolves.toMatchObject({
      headCommit: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
    });

    mockGit.listRemote.mockResolvedValue(
      'cccccccccccccccccccccccccccccccccccccccc\trefs/heads/develop'
    );
    await expect(validateRemoteAccess('https://github.com/org/repo.git')).resolves.toMatchObject({
      headCommit: 'cccccccccccccccccccccccccccccccccccccccc',
    });
  });

  it('should return accessible: false with auth error message for authentication failures', async () => {
    // Arrange
    mockGit.listRemote.mockRejectedValue(
      new Error('Authentication failed: could not read from remote repository')
    );

    // Act
    const result = await validateRemoteAccess('https://github.com/org/private.git');

    // Assert
    expect(result.accessible).toBe(false);
    expect(result.error).toContain('Authentication failed');
    expect(result.error).toContain('https://github.com/org/private.git');
    expect(result.error).toContain('personal access token');
  });

  it('should return accessible: false with auth error message for 403 responses', async () => {
    // Arrange
    mockGit.listRemote.mockRejectedValue(new Error('remote: HTTP 403 Forbidden'));

    // Act
    const result = await validateRemoteAccess('https://github.com/org/repo.git');

    // Assert
    expect(result.accessible).toBe(false);
    expect(result.error).toContain('Authentication failed');
    expect(result.error).toContain('personal access token');
  });

  it('should return accessible: false with network error for connection failures', async () => {
    // Arrange
    mockGit.listRemote.mockRejectedValue(new Error('getaddrinfo ENOTFOUND github.com'));

    // Act
    const result = await validateRemoteAccess('https://github.com/org/repo.git');

    // Assert
    expect(result.accessible).toBe(false);
    expect(result.error).toContain('Failed to reach');
    expect(result.error).toContain('https://github.com/org/repo.git');
    expect(result.error).toContain('network');
  });

  it('should not classify timeout in a repository URL as a timeout', async () => {
    mockGit.listRemote.mockRejectedValue(
      new Error('Authentication failed for https://example.com/timeout-repo')
    );

    const result = await validateRemoteAccess('https://example.com/timeout-repo');

    expect(result.accessible).toBe(false);
    expect(result.error).toContain('Authentication failed');
    expect(result.error).not.toContain('Timed out');
  });

  it('should not classify a missing remote ref named timeout as a timeout', async () => {
    mockGit.listRemote.mockRejectedValue(new Error("Could not find remote ref 'timeout'"));

    const result = await validateRemoteAccess('https://github.com/org/repo.git', 'timeout');

    expect(result.accessible).toBe(false);
    expect(result.error).toContain('Failed to reach');
    expect(result.error).not.toContain('Timed out');
  });

  it('should bound a stalled ls-remote and report an actionable timeout', async () => {
    mockGit.listRemote.mockRejectedValue(new Error('block timeout reached'));

    const result = await validateRemoteAccess('https://github.com/org/repo.git', undefined, {
      timeout: 25,
    });

    expect(result.accessible).toBe(false);
    expect(result.error).toContain('Timed out after 25ms');
    expect(result.error).toContain('https://github.com/org/repo.git');
    expect(simpleGit).toHaveBeenCalledWith({
      timeout: { block: 25, stdErr: false, stdOut: false },
      config: [
        'core.autocrlf=false',
        'core.eol=lf',
        'core.longpaths=true',
        'clone.defaultRemoteName=origin',
        `core.hooksPath=${NULL_DEVICE}`,
        'core.fsmonitor=false',
      ],
      allowConfig: ['core.hooksPath', 'core.fsmonitor'],
      allowEnvironment: ['GIT_ASKPASS', 'GIT_LFS_SKIP_SMUDGE', 'GIT_TERMINAL_PROMPT'],
    });
    expect(mockGit.env).toHaveBeenCalledWith(expect.objectContaining({ GIT_TERMINAL_PROMPT: '0' }));
    expect(mockGit.env).toHaveBeenCalledWith(expect.objectContaining({ GCM_INTERACTIVE: 'never' }));
  });

  it('should bound a stalled commit probe and report an actionable timeout', async () => {
    const commit = 'feedfacefeedfacefeedfacefeedfacefeedface';
    mockGit.fetch.mockRejectedValue(new Error('block timeout reached'));

    const result = await validateRemoteAccess('https://github.com/org/repo.git', commit, {
      timeout: 25,
    });

    expect(result.accessible).toBe(false);
    expect(result.error).toContain('Timed out after 25ms');
    expect(result.error).toContain('https://github.com/org/repo.git');
    expect(simpleGit).toHaveBeenCalledWith(expect.any(String), {
      timeout: { block: 25, stdErr: false, stdOut: false },
      config: [
        'core.autocrlf=false',
        'core.eol=lf',
        'core.longpaths=true',
        'clone.defaultRemoteName=origin',
        `core.hooksPath=${NULL_DEVICE}`,
        'core.fsmonitor=false',
      ],
      allowConfig: ['core.hooksPath', 'core.fsmonitor'],
      allowEnvironment: ['GIT_ASKPASS', 'GIT_LFS_SKIP_SMUDGE', 'GIT_TERMINAL_PROMPT'],
    });
  });

  it('should classify ETIMEDOUT as a timeout before authentication', async () => {
    mockGit.listRemote.mockRejectedValue(
      Object.assign(new Error('Authentication failed while contacting remote'), {
        code: 'ETIMEDOUT',
      })
    );

    const result = await validateRemoteAccess('https://github.com/org/repo.git', undefined, {
      timeout: 25,
    });

    expect(result.accessible).toBe(false);
    expect(result.error).toContain('Timed out after 25ms');
    expect(result.error).not.toContain('Authentication failed');
  });

  it('should classify timeout codes nested in an error cause', async () => {
    const cause = Object.assign(new Error('remote authentication failed'), {
      code: 'ETIMEDOUT',
    });
    mockGit.listRemote.mockRejectedValue(new Error('remote probe failed', { cause }));

    const result = await validateRemoteAccess('https://github.com/org/repo.git', undefined, {
      timeout: 25,
    });

    expect(result.accessible).toBe(false);
    expect(result.error).toContain('Timed out after 25ms');
  });

  it('should ignore non-timeout causes during network error classification', async () => {
    const cause = new Error('connection reset');
    mockGit.listRemote.mockRejectedValue(new Error('remote probe failed', { cause }));

    const result = await validateRemoteAccess('https://github.com/org/repo.git');

    expect(result.accessible).toBe(false);
    expect(result.error).toContain('Failed to reach');
  });

  it('should normalize invalid validation timeout values', async () => {
    mockGit.listRemote.mockRejectedValue(new Error('block timeout reached'));

    const result = await validateRemoteAccess('https://github.com/org/repo.git', undefined, {
      timeout: Number.NaN,
    });

    expect(result.error).toContain('Timed out after 60000ms');
    expect(simpleGit).toHaveBeenCalledWith({
      timeout: { block: 60_000, stdErr: false, stdOut: false },
      config: [
        'core.autocrlf=false',
        'core.eol=lf',
        'core.longpaths=true',
        'clone.defaultRemoteName=origin',
        `core.hooksPath=${NULL_DEVICE}`,
        'core.fsmonitor=false',
      ],
      allowConfig: ['core.hooksPath', 'core.fsmonitor'],
      allowEnvironment: ['GIT_ASKPASS', 'GIT_LFS_SKIP_SMUDGE', 'GIT_TERMINAL_PROMPT'],
    });
  });
});

describe('versionSatisfiesRange', () => {
  it('should accept equivalent prefixed versions and compatible ranges', () => {
    expect(versionSatisfiesRange('v1.2.0', '1.2.0')).toBe(true);
    expect(versionSatisfiesRange('1.2.0', '^1.0.0')).toBe(true);
    expect(versionSatisfiesRange('v2.0.0', '^1.0.0')).toBe(false);
    expect(versionSatisfiesRange('v0.9.0', '^0.1.0')).toBe(false);
  });

  it('should distinguish semver ranges from numeric refs and commit hashes', () => {
    expect(isSemverRange('1.x')).toBe(true);
    expect(isSemverRange('v1.x')).toBe(true);
    expect(versionSatisfiesRange('v1.2.0', 'v1.x')).toBe(true);
    expect(isSemverRange('^1.2.3')).toBe(true);
    expect(isSemverRange('1.x.3')).toBe(false);
    expect(isSemverRange('123-feature')).toBe(false);
    expect(isSemverRange('1234567890abcdef1234567890abcdef12345678')).toBe(false);
  });

  it('should recognize wildcard, tilde, compound, and comparator ranges', () => {
    expect(isSemverRange('')).toBe(true);
    expect(isSemverRange('*')).toBe(true);
    expect(isSemverRange('1.2.3')).toBe(true);
    expect(isSemverRange('~1.2.3')).toBe(true);
    expect(isSemverRange('>=1.0.0 <2.0.0')).toBe(true);
    expect(isSemverRange('>=invalid')).toBe(false);
  });

  it('should enforce exact zero-major caret bounds', () => {
    expect(versionSatisfiesRange('0.0.5', '^0.0.5')).toBe(true);
    expect(versionSatisfiesRange('0.0.6', '^0.0.5')).toBe(false);
  });
});

describe('Git error messages', () => {
  it.each(['bot:pwsecret@gitlab/org/r', 'https://bot:pw secret@host.example/org/r'])(
    'hide the password of the URL they are about, %s',
    (url) => {
      const error = new GitCloneError(`Failed to clone ${url}`, url);

      expect(error.message).not.toContain('secret');
    }
  );

  it('keeps a message that has no URL to be about', () => {
    expect(new GitCloneError('Failed to clone', '').message).toBe('Failed to clone');
  });
});

// Git before 2.31 does not read GIT_CONFIG_COUNT
describe('redirects turned off with -c too', () => {
  const URL = 'https://example.com/org/repo.git';
  const LOGIN_URL = 'https://bot:dummy-secret@example.com/org/repo.git';
  let testCacheDir: string;

  beforeEach(async () => {
    vi.clearAllMocks();
    isolateGit();
    mockGit.listRemote.mockResolvedValue('');
    testCacheDir = await fs.mkdtemp(join(tmpdir(), 'prs-redirect-args-'));
  });

  afterEach(async () => {
    restoreGit();
    await fs.rm(testCacheDir, { recursive: true, force: true });
  });

  const given = (): string[] =>
    vi
      .mocked(simpleGit)
      .mock.calls.flatMap((call) => (call as unknown as [{ config: string[] }])[0].config);

  const redirects = (): string[] => given().filter((entry) => /followRedirects/.test(entry));

  it('does so for an address with a login, without the login', async () => {
    await new GitRegistry({ url: LOGIN_URL, cacheDir: testCacheDir }).listTags(LOGIN_URL);

    expect(redirects()).toContain('http.followRedirects=false');
    expect(redirects()).toContain(`http.${URL}.followRedirects=false`);
    expect(given().join(' ')).not.toContain('dummy-secret');
  });

  it('does so for the URL of a token, and keeps the header out', async () => {
    const auth = { type: 'token' as const, token: 'dummy-token' };

    await new GitRegistry({ url: URL, cacheDir: testCacheDir, auth }).listTags(URL);

    expect(redirects()).toContain(`http.${URL}.followRedirects=false`);
    expect(redirects()).not.toContain('http.followRedirects=false');
    expect(given().join(' ')).not.toMatch(/extraHeader|Authorization/);
  });

  it('does so for the check of the access', async () => {
    await validateRemoteAccess(LOGIN_URL);

    expect(redirects()).toContain('http.followRedirects=false');
    expect(given().join(' ')).not.toContain('dummy-secret');
  });

  it('leaves a public address alone', async () => {
    await new GitRegistry({ url: URL, cacheDir: testCacheDir }).listTags(URL);
    await validateRemoteAccess(URL);

    expect(given().length).toBeGreaterThan(0);
    expect(redirects()).toEqual([]);
  });

  it('leaves out a key which -c can not take', async () => {
    const url = `${LOGIN_URL}?a=b`;

    await validateRemoteAccess(url);

    expect(redirects()).toContain('http.followRedirects=false');
    expect(redirects().filter((entry) => entry.includes('?'))).toEqual([]);
  });
});
