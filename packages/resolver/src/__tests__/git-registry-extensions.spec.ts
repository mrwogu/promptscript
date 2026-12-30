/**
 * Tests for the extended GitRegistry methods:
 *   cloneAtTag, listTags, resolveVersion, cloneSparse
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { existsSync, promises as fs } from 'node:fs';
import { join } from 'node:path';
import { inspect } from 'node:util';
import { tmpdir } from 'node:os';
import {
  GitRegistry,
  GitRefNotFoundError,
  GitCloneError,
  GitAuthError,
  GIT_TIMEOUT_ENV_VAR,
} from '../git-registry.js';
import { NULL_DEVICE } from '../vendor-manifest.js';
import { simpleGit } from 'simple-git';
import { RegistryCache } from '../registry-cache.js';

// ---------------------------------------------------------------------------
// Mock simple-git
// ---------------------------------------------------------------------------

const mockGit = {
  clone: vi.fn().mockResolvedValue(undefined),
  fetch: vi.fn().mockResolvedValue(undefined),
  checkout: vi.fn().mockResolvedValue(undefined),
  reset: vi.fn().mockResolvedValue(undefined),
  revparse: vi.fn().mockResolvedValue('abc123def456'),
  listRemote: vi.fn().mockResolvedValue(''),
  raw: vi.fn().mockResolvedValue(''),
  env: vi.fn().mockReturnThis(),
};

vi.mock('simple-git', () => ({
  simpleGit: vi.fn(() => mockGit),
}));

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeRegistry(testCacheDir: string): GitRegistry {
  return new GitRegistry({
    url: 'https://github.com/org/repo.git',
    cacheDir: testCacheDir,
  });
}

/** Build a fake ls-remote --tags output */
function buildLsRemoteOutput(tags: string[]): string {
  return tags.map((tag) => `abc123\trefs/tags/${tag}`).join('\n');
}

// ---------------------------------------------------------------------------
// Test suite
// ---------------------------------------------------------------------------

const originalPlatform = process.platform;

describe('GitRegistry — extended methods', () => {
  let testCacheDir: string;
  let registry: GitRegistry;

  beforeEach(async () => {
    vi.clearAllMocks();
    // Ambient GIT_* variables change the environment and allow lists under test,
    // and on Windows the client options also name the Git binary.
    Object.defineProperty(process, 'platform', { value: 'linux', configurable: true });
    for (const name of Object.keys(process.env)) {
      if (name.startsWith('GIT_') || name === 'SSH_ASKPASS') vi.stubEnv(name, undefined);
    }

    mockGit.clone.mockResolvedValue(undefined);
    mockGit.fetch.mockResolvedValue(undefined);
    mockGit.checkout.mockResolvedValue(undefined);
    mockGit.reset.mockResolvedValue(undefined);
    mockGit.revparse.mockResolvedValue('abc123def456');
    mockGit.listRemote.mockResolvedValue('');
    mockGit.raw.mockResolvedValue('');
    mockGit.env.mockReturnThis();

    const testId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    testCacheDir = join(tmpdir(), `prs-git-ext-test-${testId}`);
    await fs.mkdir(testCacheDir, { recursive: true });

    registry = makeRegistry(testCacheDir);
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    Object.defineProperty(process, 'platform', { value: originalPlatform, configurable: true });
    if (existsSync(testCacheDir)) {
      await fs.rm(testCacheDir, { recursive: true, force: true });
    }
  });

  // -------------------------------------------------------------------------
  // cloneAtTag
  // -------------------------------------------------------------------------

  describe('cloneAtTag()', () => {
    it('clones with --depth=1 --branch=<tag> --single-branch flags', async () => {
      // Arrange
      const targetDir = join(testCacheDir, 'clone-target');

      // Act
      await registry.cloneAtTag('https://github.com/org/repo.git', 'v1.2.3', targetDir);

      // Assert
      expect(mockGit.clone).toHaveBeenCalledWith('https://github.com/org/repo.git', targetDir, [
        '--depth=1',
        '--branch=v1.2.3',
        '--single-branch',
      ]);
    });

    it('clones the default branch when no tag is provided', async () => {
      const targetDir = join(testCacheDir, 'default-target');

      await registry.cloneAtTag('https://github.com/org/repo.git', undefined, targetDir);

      expect(mockGit.clone).toHaveBeenCalledWith('https://github.com/org/repo.git', targetDir, [
        '--depth=1',
      ]);
    });

    it('uses configured token authentication for an explicit clone', async () => {
      const authenticatedRegistry = new GitRegistry({
        url: 'https://github.com/org/repo.git',
        cacheDir: testCacheDir,
        auth: { type: 'token', token: 'test-token' },
      });
      const targetDir = join(testCacheDir, 'authenticated-target');

      await authenticatedRegistry.cloneAtTag(
        'https://github.com/org/repo.git',
        'v1.0.0',
        targetDir
      );

      expect(mockGit.clone).toHaveBeenCalledWith('https://github.com/org/repo.git', targetDir, [
        '--depth=1',
        '--branch=v1.0.0',
        '--single-branch',
      ]);
      expect(mockGit.env).toHaveBeenCalledWith(expect.objectContaining({ GIT_CONFIG_COUNT: '3' }));
      expect(mockGit.env).toHaveBeenCalledWith(
        expect.objectContaining({
          GIT_CONFIG_KEY_1: 'http.https://github.com/org/repo.git.extraHeader',
        })
      );
      expect(mockGit.env).toHaveBeenCalledWith(
        expect.objectContaining({ GIT_CONFIG_VALUE_1: 'Authorization: Basic dGVzdC10b2tlbjo=' })
      );
      expect(simpleGit).toHaveBeenCalledWith(
        expect.objectContaining({
          allowEnvironment: [
            'GIT_ASKPASS',
            'GIT_CONFIG_COUNT',
            'GIT_CONFIG_KEY_0',
            'GIT_CONFIG_KEY_1',
            'GIT_CONFIG_KEY_2',
            'GIT_CONFIG_VALUE_0',
            'GIT_CONFIG_VALUE_1',
            'GIT_CONFIG_VALUE_2',
            'GIT_LFS_SKIP_SMUDGE',
            'GIT_TERMINAL_PROMPT',
          ],
          unsafe: { allowUnsafeConfigEnvCount: true, allowUnsafeSshCommand: false },
        })
      );
    });

    it('removes an existing target directory before cloning', async () => {
      // Arrange
      const targetDir = join(testCacheDir, 'existing-dir');
      await fs.mkdir(targetDir, { recursive: true });
      await fs.writeFile(join(targetDir, 'old-file.txt'), 'stale');

      // Act
      await registry.cloneAtTag('https://github.com/org/repo.git', 'v1.0.0', targetDir);

      // Assert — clone was called (old dir wiped and recreated)
      expect(mockGit.clone).toHaveBeenCalledTimes(1);
    });

    it('throws GitRefNotFoundError when tag does not exist', async () => {
      // Arrange
      mockGit.clone.mockRejectedValueOnce(new Error('Could not find remote branch v9.9.9'));

      // Act / Assert
      await expect(
        registry.cloneAtTag('https://github.com/org/repo.git', 'v9.9.9', join(testCacheDir, 't'))
      ).rejects.toMatchObject({
        name: 'GitRefNotFoundError',
        cause: { message: 'Could not find remote branch v9.9.9' },
      });
    });

    it('throws GitCloneError on generic clone failure', async () => {
      // Arrange
      mockGit.clone.mockRejectedValueOnce(new Error('Network timeout'));

      // Act / Assert
      await expect(
        registry.cloneAtTag('https://github.com/org/repo.git', 'v1.0.0', join(testCacheDir, 't'))
      ).rejects.toThrow(GitCloneError);
    });

    it('reports timeout before authentication when Git supplies ETIMEDOUT', async () => {
      // Arrange
      mockGit.clone.mockRejectedValueOnce(
        Object.assign(new Error('Authentication failed while contacting remote'), {
          code: 'ETIMEDOUT',
        })
      );

      // Act / Assert
      let error: unknown;
      try {
        await registry.cloneAtTag(
          'https://github.com/org/repo.git',
          'v1.0.0',
          join(testCacheDir, 'timeout-target'),
          'git@github.com:org/repo.git'
        );
      } catch (caught) {
        error = caught;
      }
      expect(error).toBeInstanceOf(GitCloneError);
      expect(error).not.toBeInstanceOf(GitAuthError);
      expect(mockGit.clone).toHaveBeenCalledTimes(1);
    });
  });

  // -------------------------------------------------------------------------
  // cloneAtTag — sparse cone (issue #455)
  // -------------------------------------------------------------------------

  describe('cloneAtTag() — sparse cone', () => {
    it('clones with partial-clone flags and sets the sparse cone', async () => {
      // Arrange
      const targetDir = join(testCacheDir, 'sparse-cone-target');

      // Act
      await registry.cloneAtTag(
        'https://github.com/org/repo.git',
        'v1.2.3',
        targetDir,
        undefined,
        'skills'
      );

      // Assert
      expect(mockGit.clone).toHaveBeenCalledWith('https://github.com/org/repo.git', targetDir, [
        '--depth=1',
        '--branch=v1.2.3',
        '--single-branch',
        '--filter=blob:none',
        '--sparse',
      ]);
      expect(mockGit.raw).toHaveBeenCalledWith(['sparse-checkout', 'set', 'skills']);
    });

    it('keeps plain shallow flags when no sparse cone is given', async () => {
      const targetDir = join(testCacheDir, 'plain-cone-target');

      await registry.cloneAtTag(
        'https://github.com/org/repo.git',
        undefined,
        targetDir,
        undefined,
        undefined
      );

      expect(mockGit.clone).toHaveBeenCalledWith('https://github.com/org/repo.git', targetDir, [
        '--depth=1',
      ]);
      expect(mockGit.raw).not.toHaveBeenCalledWith(
        expect.arrayContaining(['sparse-checkout', 'set'])
      );
    });

    it.each([
      ['the server rejects partial clones', 'fatal: filtering not recognized by server'],
      ['the local Git lacks --filter', "error: unknown option `filter=blob:none'"],
    ])('falls back to a plain clone when %s', async (_reason, failure) => {
      const targetDir = join(testCacheDir, 'unsupported-filter-target');
      mockGit.clone.mockRejectedValueOnce(new Error(failure)).mockResolvedValueOnce(undefined);

      await registry.cloneAtTag(
        'https://github.com/org/repo.git',
        undefined,
        targetDir,
        undefined,
        'skills'
      );

      expect(mockGit.clone).toHaveBeenCalledTimes(2);
      expect(mockGit.clone).toHaveBeenLastCalledWith('https://github.com/org/repo.git', targetDir, [
        '--depth=1',
      ]);
      expect(mockGit.raw).not.toHaveBeenCalledWith(
        expect.arrayContaining(['sparse-checkout', 'set'])
      );
    });

    it('propagates unrelated clone errors from a sparse clone', async () => {
      const targetDir = join(testCacheDir, 'sparse-error-target');
      mockGit.clone.mockRejectedValueOnce(new Error('fatal: Authentication failed'));

      await expect(
        registry.cloneAtTag(
          'https://github.com/org/repo.git',
          undefined,
          targetDir,
          undefined,
          'skills'
        )
      ).rejects.toThrow('Authentication failed for');
      expect(mockGit.clone).toHaveBeenCalledTimes(1);
    });
  });

  // -------------------------------------------------------------------------
  // sparse checkout helpers
  // -------------------------------------------------------------------------

  describe('sparse checkout helpers', () => {
    it('detects sparse checkouts via core.sparseCheckout', async () => {
      mockGit.raw.mockResolvedValueOnce('true');
      await expect(registry.isSparseCheckout(testCacheDir)).resolves.toBe(true);
      expect(mockGit.raw).toHaveBeenCalledWith(['config', 'core.sparseCheckout']);

      mockGit.raw.mockResolvedValueOnce('false\n');
      await expect(registry.isSparseCheckout(testCacheDir)).resolves.toBe(false);
    });

    it('treats a missing core.sparseCheckout as non-sparse', async () => {
      mockGit.raw.mockRejectedValueOnce(new Error('exit code 1'));
      await expect(registry.isSparseCheckout(testCacheDir)).resolves.toBe(false);
    });

    it('adds sparse paths', async () => {
      await registry.addSparsePaths(testCacheDir, ['skills', 'docs']);
      expect(mockGit.raw).toHaveBeenCalledWith(['sparse-checkout', 'add', 'skills', 'docs']);
    });

    it('skips empty and root paths when adding sparse paths', async () => {
      await registry.addSparsePaths(testCacheDir, ['', '.']);
      expect(mockGit.raw).not.toHaveBeenCalledWith(
        expect.arrayContaining(['sparse-checkout', 'add'])
      );
    });

    it('emulates add with list + set when add is unsupported', async () => {
      mockGit.raw
        .mockRejectedValueOnce(new Error("unknown subcommand: `add'"))
        .mockResolvedValueOnce('existing/dir\n')
        .mockResolvedValueOnce('');

      await registry.addSparsePaths(testCacheDir, ['skills']);

      expect(mockGit.raw).toHaveBeenCalledWith([
        'sparse-checkout',
        'set',
        'existing/dir',
        'skills',
      ]);
    });

    it('disables sparse checkout on demand', async () => {
      await registry.disableSparseCheckout(testCacheDir);
      expect(mockGit.raw).toHaveBeenCalledWith(['sparse-checkout', 'disable']);
    });

    it('wraps disable-sparse timeouts in GitCloneError', async () => {
      mockGit.raw.mockRejectedValueOnce(new Error('git raw timed out'));

      await expect(registry.disableSparseCheckout(testCacheDir)).rejects.toThrow(
        'Git operation timed out after 60000ms'
      );
    });

    it('rethrows non-timeout disable-sparse errors as-is', async () => {
      mockGit.raw.mockRejectedValueOnce(new Error('not a git repository'));

      await expect(registry.disableSparseCheckout(testCacheDir)).rejects.toThrow(
        'not a git repository'
      );
    });

    it('rethrows the original error when the add fallback also fails', async () => {
      mockGit.raw
        .mockRejectedValueOnce(new Error("unknown subcommand: `add'"))
        .mockRejectedValueOnce(new Error('not a sparse checkout'));

      await expect(registry.addSparsePaths(testCacheDir, ['skills'])).rejects.toThrow(
        "unknown subcommand: `add'"
      );
    });

    it('wraps fallback-set timeouts in GitCloneError', async () => {
      mockGit.raw
        .mockRejectedValueOnce(new Error("unknown subcommand: `add'"))
        .mockRejectedValueOnce(new Error('git raw timed out'));

      await expect(registry.addSparsePaths(testCacheDir, ['skills'])).rejects.toThrow(
        'Git operation timed out after 60000ms'
      );
    });
  });

  // -------------------------------------------------------------------------
  // PROMPTSCRIPT_GIT_TIMEOUT (issue #455)
  // -------------------------------------------------------------------------

  describe('PROMPTSCRIPT_GIT_TIMEOUT', () => {
    afterEach(() => {
      delete process.env[GIT_TIMEOUT_ENV_VAR];
    });

    it('overrides the default timeout', async () => {
      process.env[GIT_TIMEOUT_ENV_VAR] = '12345';
      const envRegistry = new GitRegistry({
        url: 'https://github.com/org/repo.git',
        cacheDir: testCacheDir,
      });
      const targetDir = join(testCacheDir, 'env-timeout-target');

      await envRegistry.cloneAtTag('https://github.com/org/repo.git', undefined, targetDir);

      expect(simpleGit).toHaveBeenCalledWith({
        timeout: { block: 12_345, stdErr: false, stdOut: false },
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
        unsafe: { allowUnsafeConfigEnvCount: false, allowUnsafeSshCommand: false },
      });
    });

    it('loses to an explicit option timeout', async () => {
      process.env[GIT_TIMEOUT_ENV_VAR] = '12345';
      const explicitRegistry = new GitRegistry({
        url: 'https://github.com/org/repo.git',
        cacheDir: testCacheDir,
        timeout: 999,
      });
      const targetDir = join(testCacheDir, 'env-timeout-explicit-target');

      await explicitRegistry.cloneAtTag('https://github.com/org/repo.git', undefined, targetDir);

      expect(simpleGit).toHaveBeenCalledWith({
        timeout: { block: 999, stdErr: false, stdOut: false },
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
        unsafe: { allowUnsafeConfigEnvCount: false, allowUnsafeSshCommand: false },
      });
    });

    it('ignores invalid values', async () => {
      process.env[GIT_TIMEOUT_ENV_VAR] = 'not-a-number';
      const envRegistry = new GitRegistry({
        url: 'https://github.com/org/repo.git',
        cacheDir: testCacheDir,
      });
      const targetDir = join(testCacheDir, 'env-timeout-invalid-target');

      await envRegistry.cloneAtTag('https://github.com/org/repo.git', undefined, targetDir);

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
        unsafe: { allowUnsafeConfigEnvCount: false, allowUnsafeSshCommand: false },
      });
    });

    it('names the timeout knobs in timeout error messages', async () => {
      const slowRegistry = new GitRegistry({
        url: 'https://github.com/org/repo.git',
        cacheDir: testCacheDir,
        timeout: 25,
      });
      mockGit.clone.mockRejectedValueOnce(new Error('git clone timed out after 25ms'));
      const targetDir = join(testCacheDir, 'timeout-hint-target');

      let caught: Error | undefined;
      try {
        await slowRegistry.cloneAtTag('https://github.com/org/repo.git', undefined, targetDir);
      } catch (error) {
        caught = error instanceof Error ? error : new Error(String(error));
      }

      expect(caught).toBeInstanceOf(GitCloneError);
      expect(caught?.message).toContain(GIT_TIMEOUT_ENV_VAR);
      expect(caught?.message).toContain("'timeout'");
    });
  });

  // -------------------------------------------------------------------------
  // listTags
  // -------------------------------------------------------------------------

  describe('listTags()', () => {
    it('returns parsed semver tags from ls-remote output', async () => {
      // Arrange
      mockGit.listRemote.mockResolvedValueOnce(buildLsRemoteOutput(['v1.0.0', 'v1.1.0', 'v2.0.0']));

      // Act
      const tags = await registry.listTags('https://github.com/org/repo.git');

      // Assert
      expect(tags).toContain('v1.0.0');
      expect(tags).toContain('v1.1.0');
      expect(tags).toContain('v2.0.0');
    });

    it('filters out non-semver tags', async () => {
      // Arrange
      mockGit.listRemote.mockResolvedValueOnce(
        buildLsRemoteOutput(['v1.0.0', 'latest', 'release-2024', 'v2.0.0-beta.1'])
      );

      // Act
      const tags = await registry.listTags('https://github.com/org/repo.git');

      // Assert
      expect(tags).toContain('v1.0.0');
      expect(tags).toContain('v2.0.0-beta.1');
      expect(tags).not.toContain('latest');
      expect(tags).not.toContain('release-2024');
    });

    it('deduplicates tags (strips ^{} peeled refs)', async () => {
      // Arrange — peeled annotated tag refs appear twice
      const lsRemoteOutput = ['abc123\trefs/tags/v1.0.0', 'def456\trefs/tags/v1.0.0^{}'].join('\n');
      mockGit.listRemote.mockResolvedValueOnce(lsRemoteOutput);

      // Act
      const tags = await registry.listTags('https://github.com/org/repo.git');

      // Assert
      expect(tags.filter((t) => t === 'v1.0.0')).toHaveLength(1);
    });

    it('returns cached tags when cache is fresh', async () => {
      // Arrange
      const cacheBaseDir = join(testCacheDir, 'tag-cache');
      const cache = new RegistryCache(cacheBaseDir);
      const repoUrl = 'https://github.com/org/repo.git';
      await cache.setTagsMeta(repoUrl, ['v1.0.0', 'v2.0.0']);

      // Act
      const tags = await registry.listTags(repoUrl, cache);

      // Assert — listRemote was NOT called because cache is fresh
      expect(mockGit.listRemote).not.toHaveBeenCalled();
      expect(tags).toEqual(['v1.0.0', 'v2.0.0']);
    });

    it('calls ls-remote and writes to cache on cache miss', async () => {
      // Arrange
      const cacheBaseDir = join(testCacheDir, 'tag-cache2');
      const cache = new RegistryCache(cacheBaseDir);
      const repoUrl = 'https://github.com/org/repo.git';
      mockGit.listRemote.mockResolvedValueOnce(buildLsRemoteOutput(['v3.0.0']));

      // Act
      const tags = await registry.listTags(repoUrl, cache);

      // Assert
      expect(mockGit.listRemote).toHaveBeenCalledTimes(1);
      expect(mockGit.listRemote).toHaveBeenCalledWith(['--tags', '--', repoUrl]);
      expect(tags).toContain('v3.0.0');

      // Verify cache was populated
      const cached = await cache.getTagsMeta(repoUrl);
      expect(cached?.tags).toContain('v3.0.0');
    });

    it('reports timeout from ls-remote before returning tags', async () => {
      mockGit.listRemote.mockRejectedValueOnce(new Error('operation timed out'));

      await expect(registry.listTags('https://github.com/org/repo.git')).rejects.toMatchObject({
        name: 'GitCloneError',
        message: expect.stringContaining('timed out after'),
      });
    });

    it('rethrows non-timeout ls-remote errors unchanged', async () => {
      const failure = new Error('remote unavailable');
      mockGit.listRemote.mockRejectedValueOnce(failure);

      await expect(registry.listTags('https://github.com/org/repo.git')).rejects.toBe(failure);
    });

    it('normalizes non-Error ls-remote failures before timeout detection', async () => {
      mockGit.listRemote.mockRejectedValueOnce('remote unavailable');

      await expect(registry.listTags('https://github.com/org/repo.git')).rejects.toBe(
        'remote unavailable'
      );
    });
  });

  // -------------------------------------------------------------------------
  // resolveVersion
  // -------------------------------------------------------------------------

  describe('resolveVersion()', () => {
    beforeEach(() => {
      mockGit.listRemote.mockResolvedValue(
        buildLsRemoteOutput(['v1.0.0', 'v1.1.0', 'v1.2.0', 'v2.0.0', 'v2.1.0'])
      );
    });

    it('resolves caret range to highest compatible version', async () => {
      // Act
      const resolved = await registry.resolveVersion('https://github.com/org/repo.git', '^1.0.0');

      // Assert
      expect(resolved).toBe('v1.2.0');
    });

    it('resolves tilde range to highest patch version', async () => {
      // Act
      const resolved = await registry.resolveVersion('https://github.com/org/repo.git', '~1.1.0');

      // Assert
      expect(resolved).toBe('v1.1.0');
    });

    it('resolves exact version', async () => {
      // Act
      const resolved = await registry.resolveVersion('https://github.com/org/repo.git', '2.0.0');

      // Assert
      expect(resolved).toBe('v2.0.0');
    });

    it('resolves compound comparator range', async () => {
      // Act
      const resolved = await registry.resolveVersion(
        'https://github.com/org/repo.git',
        '>=2.0.0 <2.1.0'
      );

      // Assert
      expect(resolved).toBe('v2.0.0');
    });

    it('resolves the highest version satisfying every range', async () => {
      const resolved = await registry.resolveVersion('https://github.com/org/repo.git', [
        '^1.0.0',
        '>=1.1.0',
      ]);

      expect(resolved).toBe('v1.2.0');
    });

    it('applies caret bounds for zero-major versions', async () => {
      mockGit.listRemote.mockResolvedValue(
        buildLsRemoteOutput(['v0.1.0', 'v0.1.5', 'v0.2.0', 'v0.9.0'])
      );

      const resolved = await registry.resolveVersion('https://github.com/org/repo.git', '^0.1.0');

      expect(resolved).toBe('v0.1.5');
    });

    it('returns null when no tag satisfies the range', async () => {
      // Act
      const resolved = await registry.resolveVersion('https://github.com/org/repo.git', '^9.0.0');

      // Assert
      expect(resolved).toBeNull();
    });

    it('resolves with explicit = operator (exact match comparator)', async () => {
      // Act — exercises the `return cmp === 0` path in satisfiesRange
      const resolved = await registry.resolveVersion('https://github.com/org/repo.git', '=1.1.0');

      // Assert
      expect(resolved).toBe('v1.1.0');
    });

    it('returns null for completely invalid range syntax', async () => {
      // Act — exercises the final `return false` fallthrough in satisfiesRange
      const resolved = await registry.resolveVersion(
        'https://github.com/org/repo.git',
        '!!!invalid!!!'
      );

      // Assert
      expect(resolved).toBeNull();
    });
  });

  // -------------------------------------------------------------------------
  // cloneSparse
  // -------------------------------------------------------------------------

  describe('cloneSparse()', () => {
    it('clones with sparse checkout flags and sets sparse path', async () => {
      // Arrange
      const targetDir = join(testCacheDir, 'sparse-target');

      // Act
      await registry.cloneSparse(
        'https://github.com/org/repo.git',
        'v1.0.0',
        targetDir,
        'registry/'
      );

      // Assert — initial clone with sparse flags
      expect(mockGit.clone).toHaveBeenCalledWith('https://github.com/org/repo.git', targetDir, [
        '--depth=1',
        '--branch=v1.0.0',
        '--single-branch',
        '--filter=blob:none',
        '--sparse',
      ]);

      // Assert — sparse-checkout set called with path
      expect(mockGit.raw).toHaveBeenCalledWith(['sparse-checkout', 'set', 'registry/']);
    });

    it('removes an existing target directory before cloning', async () => {
      // Arrange
      const targetDir = join(testCacheDir, 'sparse-existing');
      await fs.mkdir(targetDir, { recursive: true });
      await fs.writeFile(join(targetDir, 'stale.txt'), 'old content');

      // Act
      await registry.cloneSparse('https://github.com/org/repo.git', 'main', targetDir, 'src/');

      // Assert
      expect(mockGit.clone).toHaveBeenCalledTimes(1);
    });

    it('throws GitRefNotFoundError when ref does not exist', async () => {
      // Arrange
      mockGit.clone.mockRejectedValueOnce(new Error("couldn't find remote ref v9.9.9"));

      // Act / Assert
      await expect(
        registry.cloneSparse(
          'https://github.com/org/repo.git',
          'v9.9.9',
          join(testCacheDir, 'sparse-t'),
          'src/'
        )
      ).rejects.toMatchObject({
        name: 'GitRefNotFoundError',
        cause: { message: "couldn't find remote ref v9.9.9" },
      });
    });

    it('throws GitCloneError on generic failure', async () => {
      // Arrange
      mockGit.clone.mockRejectedValueOnce(new Error('Connection refused'));

      // Act / Assert
      await expect(
        registry.cloneSparse(
          'https://github.com/org/repo.git',
          'main',
          join(testCacheDir, 'sparse-t2'),
          'src/'
        )
      ).rejects.toThrow(GitCloneError);
    });

    it('reports timeout from the initial sparse clone', async () => {
      mockGit.clone.mockRejectedValueOnce(new Error('operation timed out'));

      await expect(
        registry.cloneSparse(
          'https://github.com/org/repo.git',
          'main',
          join(testCacheDir, 'sparse-timeout'),
          'src/'
        )
      ).rejects.toMatchObject({
        name: 'GitCloneError',
        message: expect.stringContaining('timed out after'),
      });
    });
  });

  // -------------------------------------------------------------------------
  // fallbackUrl — cloneAtTag
  // -------------------------------------------------------------------------

  describe('the cause of a clone error', () => {
    it('has the message and the code of the Git error', async () => {
      const gitError = Object.assign(new Error('fatal: early EOF'), {
        code: 'EPIPE',
        task: { method: 'clone' },
      });
      mockGit.clone.mockRejectedValue(gitError);

      const error: unknown = await registry
        .cloneAtTag('https://github.com/org/repo.git', 'v1.0.0', join(testCacheDir, 'cause'))
        .catch((thrown: unknown) => thrown);

      expect(error).toMatchObject({
        code: 'PS2004',
        cause: { message: 'fatal: early EOF', code: 'EPIPE' },
      });
      expect(Object.keys((error as Error).cause as Error)).toEqual(['code']);
    });
  });

  describe('cloneAtTag() — fallbackUrl', () => {
    /** Assert a two-step clone failure: primary fails, fallback fails too. */
    async function expectFallbackFailure(
      primaryError: string,
      fallbackError: string,
      message: string
    ): Promise<void> {
      mockGit.clone
        .mockRejectedValueOnce(new Error(primaryError))
        .mockRejectedValueOnce(new Error(fallbackError));

      await expect(
        registry.cloneAtTag(
          'https://github.com/org/repo.git',
          'v1.0.0',
          join(testCacheDir, 'fb-failure'),
          'git@github.com:org/repo.git'
        )
      ).rejects.toThrow(message);
    }

    it('retries with fallback URL when a private primary hides access as not found', async () => {
      mockGit.clone
        .mockRejectedValueOnce(new Error('Repository not found'))
        .mockResolvedValueOnce(undefined);

      await registry.cloneAtTag(
        'https://github.com/org/repo.git',
        'v1.0.0',
        join(testCacheDir, 'hidden-private-repo'),
        'git@github.com:org/repo.git'
      );

      expect(mockGit.clone).toHaveBeenNthCalledWith(
        2,
        'git@github.com:org/repo.git',
        expect.any(String),
        ['--depth=1', '--branch=v1.0.0', '--single-branch']
      );
    });

    it('retries with fallback URL when there is no repository, which is no auth error', async () => {
      const noRepository =
        "fatal: '/srv/repo' does not appear to be a git repository\n" +
        'fatal: Could not read from remote repository.';

      await expectFallbackFailure(noRepository, noRepository, 'Failed to clone git@github.com');

      expect(mockGit.clone).toHaveBeenCalledTimes(2);
    });

    it('retries with fallback URL on auth error', async () => {
      // Arrange — primary URL fails with auth error, fallback succeeds
      mockGit.clone
        .mockRejectedValueOnce(new Error('Authentication failed'))
        .mockResolvedValueOnce(undefined);

      // Act
      await registry.cloneAtTag(
        'https://github.com/org/repo.git',
        'v1.0.0',
        join(testCacheDir, 'fb1'),
        'git@github.com:org/repo.git'
      );

      // Assert — called twice: once with primary, once with fallback
      expect(mockGit.clone).toHaveBeenCalledTimes(2);
      expect(mockGit.clone).toHaveBeenNthCalledWith(
        1,
        'https://github.com/org/repo.git',
        expect.any(String),
        expect.arrayContaining(['--branch=v1.0.0'])
      );
      expect(mockGit.clone).toHaveBeenNthCalledWith(
        2,
        'git@github.com:org/repo.git',
        expect.any(String),
        expect.arrayContaining(['--branch=v1.0.0'])
      );
    });

    it('throws combined GitAuthError when both URLs fail with auth', async () => {
      // Arrange — both primary and fallback fail with auth errors
      mockGit.clone
        .mockRejectedValueOnce(new Error('Authentication failed'))
        .mockRejectedValueOnce(new Error('Permission denied (publickey)'));

      // Act / Assert
      await expect(
        registry.cloneAtTag(
          'https://github.com/org/repo.git',
          'v1.0.0',
          join(testCacheDir, 'fb2'),
          'git@github.com:org/repo.git'
        )
      ).rejects.toThrow(GitAuthError);

      // Verify error message mentions both URLs
      try {
        await registry.cloneAtTag(
          'https://github.com/org/repo.git',
          'v1.0.0',
          join(testCacheDir, 'fb2b'),
          'git@github.com:org/repo.git'
        );
      } catch (err) {
        expect(err).toBeInstanceOf(GitAuthError);
        expect((err as GitAuthError).message).toContain('both');
      }
    });

    it('does not retry with fallback on non-auth error', async () => {
      // Arrange — primary fails with non-auth error
      mockGit.clone.mockRejectedValueOnce(new Error('Could not find remote branch v9.9.9'));

      // Act / Assert
      await expect(
        registry.cloneAtTag(
          'https://github.com/org/repo.git',
          'v9.9.9',
          join(testCacheDir, 'fb3'),
          'git@github.com:org/repo.git'
        )
      ).rejects.toThrow(GitRefNotFoundError);

      // Only called once — no fallback attempt for ref errors
      expect(mockGit.clone).toHaveBeenCalledTimes(1);
    });

    it('succeeds immediately without fallback when primary URL works', async () => {
      // Arrange — primary URL succeeds
      mockGit.clone.mockResolvedValueOnce(undefined);

      // Act
      await registry.cloneAtTag(
        'https://github.com/org/repo.git',
        'v1.0.0',
        join(testCacheDir, 'fb4'),
        'git@github.com:org/repo.git'
      );

      // Assert — only one clone call
      expect(mockGit.clone).toHaveBeenCalledTimes(1);
    });

    it('throws GitCloneError when fallback fails with non-auth error', async () => {
      await expectFallbackFailure(
        'Authentication failed',
        'connection reset by peer',
        'Failed to clone git@github.com:org/repo.git at v1.0.0: connection reset by peer'
      );
    });

    it('reports timeout when the fallback clone stalls', async () => {
      mockGit.clone
        .mockRejectedValueOnce(new Error('Authentication failed'))
        .mockRejectedValueOnce(new Error('operation timed out'));

      await expect(
        registry.cloneAtTag(
          'https://github.com/org/repo.git',
          'v1.0.0',
          join(testCacheDir, 'fb-timeout'),
          'git@github.com:org/repo.git'
        )
      ).rejects.toMatchObject({
        name: 'GitCloneError',
        message: expect.stringContaining('timed out after'),
      });
      expect(mockGit.clone).toHaveBeenCalledTimes(2);
    });
  });

  // -------------------------------------------------------------------------
  // fallbackUrl — cloneSparse
  // -------------------------------------------------------------------------

  describe('cloneSparse() — fallbackUrl', () => {
    it('retries with fallback URL on auth error', async () => {
      // Arrange — primary URL fails with auth error, fallback succeeds
      mockGit.clone
        .mockRejectedValueOnce(new Error('Authentication failed'))
        .mockResolvedValueOnce(undefined);

      // Act
      await registry.cloneSparse(
        'https://github.com/org/repo.git',
        'main',
        join(testCacheDir, 'sparse-fb1'),
        'src/',
        'git@github.com:org/repo.git'
      );

      // Assert
      expect(mockGit.clone).toHaveBeenCalledTimes(2);
    });

    it.each(['cloneAtTag', 'cloneSparse'] as const)(
      'throws GitRefNotFoundError with its cause when the fallback has no such ref: %s',
      async (method) => {
        const primary = 'https://github.com/org/repo.git';
        const fallback = 'https://bot:dummy-secret@b.example/org/repo.git';
        const target = join(testCacheDir, method);
        const missing = Object.assign(
          new Error(`fatal: couldn't find remote ref v9 at ${fallback}`),
          { code: 'EGIT', task: { commands: [fallback] } }
        );
        mockGit.clone
          .mockRejectedValueOnce(new Error('Authentication failed'))
          .mockRejectedValueOnce(missing);

        const attempt =
          method === 'cloneAtTag'
            ? registry.cloneAtTag(primary, 'v9', target, fallback)
            : registry.cloneSparse(primary, 'v9', target, 'src', fallback);
        const error = (await attempt.catch((thrown: unknown) => thrown)) as GitRefNotFoundError;

        expect(error).toMatchObject({
          name: 'GitRefNotFoundError',
          code: 'PS2006',
          url: 'https://b.example/org/repo.git',
          cause: {
            message: "fatal: couldn't find remote ref v9 at https://b.example/org/repo.git",
            code: 'EGIT',
          },
        });
        expect(inspect(error, { depth: null })).not.toContain('dummy-secret');
      }
    );

    it('throws combined GitAuthError when both sparse URLs fail with auth', async () => {
      // Arrange
      mockGit.clone
        .mockRejectedValueOnce(new Error('Authentication failed'))
        .mockRejectedValueOnce(new Error('Permission denied (publickey)'));

      // Act / Assert
      await expect(
        registry.cloneSparse(
          'https://github.com/org/repo.git',
          'main',
          join(testCacheDir, 'sparse-fb2'),
          'src/',
          'git@github.com:org/repo.git'
        )
      ).rejects.toThrow(GitAuthError);
    });

    it('reports timeout when the sparse fallback clone stalls', async () => {
      mockGit.clone
        .mockRejectedValueOnce(new Error('Authentication failed'))
        .mockRejectedValueOnce(new Error('operation timed out'));

      await expect(
        registry.cloneSparse(
          'https://github.com/org/repo.git',
          'main',
          join(testCacheDir, 'sparse-fb-timeout'),
          'src/',
          'git@github.com:org/repo.git'
        )
      ).rejects.toMatchObject({
        name: 'GitCloneError',
        message: expect.stringContaining('timed out after'),
      });
      expect(mockGit.clone).toHaveBeenCalledTimes(2);
    });
  });

  // -------------------------------------------------------------------------
  // checkoutCommit
  // -------------------------------------------------------------------------

  describe('checkoutCommit()', () => {
    it('fetches specific commit with --depth=1 and checks it out', async () => {
      const targetDir = join(testCacheDir, 'checkout-1');
      await fs.mkdir(targetDir, { recursive: true });

      await registry.checkoutCommit(targetDir, 'abc123def456');

      expect(mockGit.fetch).toHaveBeenCalledWith(['origin', 'abc123def456', '--depth=1']);
      expect(mockGit.checkout).toHaveBeenCalledWith('abc123def456');
      expect(mockGit.raw).toHaveBeenCalledWith(['config', 'core.autocrlf', 'false']);
      expect(mockGit.raw).toHaveBeenCalledWith(['config', 'core.eol', 'lf']);
      expect(mockGit.reset).toHaveBeenCalledWith(['--hard', 'abc123def456']);
    });

    it('falls back to --unshallow when direct fetch fails', async () => {
      mockGit.fetch
        .mockRejectedValueOnce(new Error('commit not found in shallow clone'))
        .mockResolvedValueOnce(undefined);

      const targetDir = join(testCacheDir, 'checkout-2');
      await fs.mkdir(targetDir, { recursive: true });

      await registry.checkoutCommit(targetDir, 'deadbeef');

      // First fetch fails, second is unshallow
      expect(mockGit.fetch).toHaveBeenNthCalledWith(1, ['origin', 'deadbeef', '--depth=1']);
      expect(mockGit.fetch).toHaveBeenNthCalledWith(2, ['--unshallow']);
      expect(mockGit.checkout).toHaveBeenCalledWith('deadbeef');
    });

    it('falls back to full fetch when both direct and unshallow fail', async () => {
      mockGit.fetch
        .mockRejectedValueOnce(new Error('commit not found'))
        .mockRejectedValueOnce(new Error('unshallow not supported'))
        .mockResolvedValueOnce(undefined);

      const targetDir = join(testCacheDir, 'checkout-3');
      await fs.mkdir(targetDir, { recursive: true });

      await registry.checkoutCommit(targetDir, 'cafe99');

      expect(mockGit.fetch).toHaveBeenNthCalledWith(3, ['origin']);
      expect(mockGit.checkout).toHaveBeenCalledWith('cafe99');
    });

    it('reports checkout timeout before authentication', async () => {
      mockGit.fetch.mockRejectedValueOnce(
        Object.assign(new Error('Authentication failed while fetching remote'), {
          code: 'ETIMEDOUT',
        })
      );

      const timeoutRegistry = new GitRegistry({
        url: 'https://github.com/org/repo.git',
        cacheDir: testCacheDir,
        timeout: 25,
      });

      let error: unknown;
      try {
        await timeoutRegistry.checkoutCommit(join(testCacheDir, 'checkout-timeout'), 'deadbeef');
      } catch (caught) {
        error = caught;
      }
      expect(error).toBeInstanceOf(GitCloneError);
      expect(error).not.toBeInstanceOf(GitAuthError);
      expect((error as Error).message).toContain('timed out after 25ms');
      expect(mockGit.fetch).toHaveBeenCalledTimes(1);
    });

    it('reports timeout while applying repository config', async () => {
      mockGit.raw.mockRejectedValueOnce(new Error('operation timed out'));

      await expect(
        registry.checkoutCommit(join(testCacheDir, 'checkout-config-timeout'), 'deadbeef')
      ).rejects.toMatchObject({
        name: 'GitCloneError',
        message: expect.stringContaining('timed out after'),
      });
      expect(mockGit.fetch).not.toHaveBeenCalled();
    });

    it('reports timeout while unshallowing a commit', async () => {
      mockGit.fetch
        .mockRejectedValueOnce(new Error('commit not found'))
        .mockRejectedValueOnce(new Error('operation timed out'));

      await expect(
        registry.checkoutCommit(join(testCacheDir, 'checkout-unshallow-timeout'), 'deadbeef')
      ).rejects.toMatchObject({
        name: 'GitCloneError',
        message: expect.stringContaining('timed out after'),
      });
      expect(mockGit.fetch).toHaveBeenNthCalledWith(2, ['--unshallow']);
    });

    it('reports timeout while performing the full fetch fallback', async () => {
      mockGit.fetch
        .mockRejectedValueOnce(new Error('commit not found'))
        .mockRejectedValueOnce(new Error('unshallow not supported'))
        .mockRejectedValueOnce(new Error('operation timed out'));

      await expect(
        registry.checkoutCommit(join(testCacheDir, 'checkout-full-fetch-timeout'), 'deadbeef')
      ).rejects.toMatchObject({
        name: 'GitCloneError',
        message: expect.stringContaining('timed out after'),
      });
      expect(mockGit.fetch).toHaveBeenNthCalledWith(3, ['origin']);
    });

    it('reports timeout while checking out the pinned commit', async () => {
      mockGit.checkout.mockRejectedValueOnce(new Error('operation timed out'));

      await expect(
        registry.checkoutCommit(join(testCacheDir, 'checkout-checkout-timeout'), 'deadbeef')
      ).rejects.toMatchObject({
        name: 'GitCloneError',
        message: expect.stringContaining('timed out after'),
      });
      expect(mockGit.reset).not.toHaveBeenCalled();
    });

    it('rethrows non-timeout repository config failures', async () => {
      const failure = new Error('config failed');
      mockGit.raw.mockRejectedValueOnce(failure);

      await expect(
        registry.checkoutCommit(join(testCacheDir, 'checkout-config-failure'), 'deadbeef')
      ).rejects.toBe(failure);
      expect(mockGit.fetch).not.toHaveBeenCalled();
    });

    it('rethrows a non-timeout full-fetch failure', async () => {
      const failure = new Error('full fetch failed');
      mockGit.fetch
        .mockRejectedValueOnce(new Error('commit not found'))
        .mockRejectedValueOnce(new Error('unshallow not supported'))
        .mockRejectedValueOnce(failure);

      await expect(
        registry.checkoutCommit(join(testCacheDir, 'checkout-full-fetch-failure'), 'deadbeef')
      ).rejects.toBe(failure);
    });

    it('rethrows non-timeout checkout failures', async () => {
      const failure = new Error('checkout failed');
      mockGit.checkout.mockRejectedValueOnce(failure);

      await expect(
        registry.checkoutCommit(join(testCacheDir, 'checkout-failure'), 'deadbeef')
      ).rejects.toBe(failure);
    });
  });

  describe('removeRemote()', () => {
    it('removes the origin URL from retained repository metadata', async () => {
      const targetDir = join(testCacheDir, 'remove-remote');

      await registry.removeRemote(targetDir);

      expect(mockGit.raw).toHaveBeenCalledWith(['remote', 'remove', 'origin']);
    });

    it('reports timeout while removing the origin URL', async () => {
      mockGit.raw.mockRejectedValueOnce(new Error('operation timed out'));

      await expect(
        registry.removeRemote(join(testCacheDir, 'remove-remote-timeout'))
      ).rejects.toMatchObject({
        name: 'GitCloneError',
        message: expect.stringContaining('timed out after'),
      });
    });

    it('rethrows non-timeout origin removal failures', async () => {
      const failure = new Error('remote removal failed');
      mockGit.raw.mockRejectedValueOnce(failure);

      await expect(registry.removeRemote(join(testCacheDir, 'remove-remote-failure'))).rejects.toBe(
        failure
      );
    });
  });
});
