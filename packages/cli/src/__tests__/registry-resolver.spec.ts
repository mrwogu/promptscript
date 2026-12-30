import { describe, it, expect, vi, beforeEach, afterAll, afterEach } from 'vitest';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { mkdtemp, mkdir, rename, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

// Only a folder which exists counts as a cached copy
const CHECKOUT = mkdtempSync(join(tmpdir(), 'prs-registry-checkout-'));

// Define mocks that will be hoisted
const mockCacheManager = {
  getCachePath: vi.fn().mockReturnValue(CHECKOUT),
  get: vi.fn().mockResolvedValue(null),
  remove: vi.fn().mockResolvedValue(undefined),
  touch: vi.fn().mockResolvedValue(undefined),
};

const mockGitRegistry = {
  exists: vi.fn().mockResolvedValue(true),
  fetch: vi.fn().mockResolvedValue('version: "1"'),
  checkoutCommit: vi.fn().mockResolvedValue(undefined),
  cloneAtCommit: vi.fn().mockResolvedValue(CHECKOUT),
};
const {
  mockAssertLinks,
  mockIsRealPathInside,
  mockLoadVendorManifest,
  mockResolveVendoredRepository,
  mockVerifyGitRepository,
  mockVersionSatisfiesRange,
  mockWaitForCheckout,
} = vi.hoisted(() => ({
  mockAssertLinks: vi.fn().mockResolvedValue(undefined),
  mockIsRealPathInside: vi.fn().mockResolvedValue(true),
  mockLoadVendorManifest: vi.fn().mockResolvedValue(null),
  mockResolveVendoredRepository: vi.fn().mockResolvedValue('/project/.promptscript/vendor/repo'),
  mockVerifyGitRepository: vi.fn().mockResolvedValue(undefined),
  mockVersionSatisfiesRange: vi.fn().mockReturnValue(true),
  mockWaitForCheckout: vi.fn().mockResolvedValue(undefined),
}));

// Mock the resolver module - this gets hoisted
vi.mock('@promptscript/resolver', async (importOriginal) => ({
  assertLinksStayInRepository: mockAssertLinks,
  normalizeGitUrl: (url: string) => url.replace(/\.git$/, ''),
  CheckoutTakenOverError: (await importOriginal<typeof import('@promptscript/resolver')>())
    .CheckoutTakenOverError,
  GitRefNotFoundError: (await importOriginal<typeof import('@promptscript/resolver')>())
    .GitRefNotFoundError,
  redactUrl: (await importOriginal<typeof import('@promptscript/resolver')>()).redactUrl,
  redactRepoUrl: (await importOriginal<typeof import('@promptscript/resolver')>()).redactRepoUrl,
  repositoryKey: (await importOriginal<typeof import('@promptscript/resolver')>()).repositoryKey,
  findLockedDependency: (await importOriginal<typeof import('@promptscript/resolver')>())
    .findLockedDependency,
  getCacheKey: (url: string, ref: string) => `${url.replace(/[^a-z0-9]/gi, '-')}-${ref}`,
  isSemverRange: (value: string) => value.startsWith('^'),
  isRealPathInside: mockIsRealPathInside,
  readReplaceable: (await importOriginal<typeof import('@promptscript/resolver')>())
    .readReplaceable,
  folderIdentity: (await importOriginal<typeof import('@promptscript/resolver')>()).folderIdentity,
  normalizeGitTimeout: (await importOriginal<typeof import('@promptscript/resolver')>())
    .normalizeGitTimeout,
  waitForCheckout: mockWaitForCheckout,
  versionSatisfiesRange: mockVersionSatisfiesRange,
  GitCacheManager: class {
    getCachePath = mockCacheManager.getCachePath;
    get = mockCacheManager.get;
    remove = mockCacheManager.remove;
    touch = mockCacheManager.touch;
  },
  createGitRegistry: () => mockGitRegistry,
  loadVendorManifest: mockLoadVendorManifest,
  resolveVendoredRepository: mockResolveVendoredRepository,
  verifyGitRepositoryCheckout: mockVerifyGitRepository,
}));

// Import after mocking
import {
  getGitCachePath,
  hasRegistryConfig,
  resolveRegistryPath,
} from '../utils/registry-resolver.js';
import { FileNotFoundError, type PromptScriptConfig } from '@promptscript/core';
import { CheckoutTakenOverError } from '@promptscript/resolver';

// Minimal config for testing - only the fields we care about
type TestConfig = {
  id?: string;
  syntax?: string;
  targets?: string[];
  registry?: {
    git?: {
      url: string;
      ref?: string;
      path?: string;
      auth?: { type: 'token'; tokenEnvVar: string };
    };
    url?: string;
    path?: string;
    cache?: { enabled?: boolean; ttl?: number };
  };
};

/**
 * Tests for registry-resolver utility.
 */
describe('utils/registry-resolver', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCacheManager.getCachePath.mockReturnValue(CHECKOUT);
    mockCacheManager.get.mockResolvedValue(null);
    mockGitRegistry.cloneAtCommit.mockResolvedValue(CHECKOUT);
    mockGitRegistry.exists.mockResolvedValue(true);
    mockGitRegistry.fetch.mockResolvedValue('version: "1"');
    mockGitRegistry.checkoutCommit.mockResolvedValue(undefined);
    mockIsRealPathInside.mockResolvedValue(true);
    mockVerifyGitRepository.mockResolvedValue(undefined);
    mockVersionSatisfiesRange.mockReturnValue(true);
    mockLoadVendorManifest.mockResolvedValue(null);
    mockResolveVendoredRepository.mockResolvedValue('/project/.promptscript/vendor/repo');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(() => {
    rmSync(CHECKOUT, { recursive: true, force: true });
  });

  describe('getGitCachePath', () => {
    it('should return cache path for URL and ref', () => {
      const path = getGitCachePath('https://github.com/org/registry.git', 'main');

      expect(path).toContain('.promptscript');
      expect(path).toContain('.cache');
      expect(path).toContain('git');
    });

    it('should return different paths for different refs', () => {
      const pathMain = getGitCachePath('https://github.com/org/registry.git', 'main');
      const pathV1 = getGitCachePath('https://github.com/org/registry.git', 'v1.0.0');

      expect(pathMain).not.toBe(pathV1);
    });

    it('should return different paths for different URLs', () => {
      const path1 = getGitCachePath('https://github.com/org1/registry.git', 'main');
      const path2 = getGitCachePath('https://github.com/org2/registry.git', 'main');

      expect(path1).not.toBe(path2);
    });

    it('should default to main branch', () => {
      const path = getGitCachePath('https://github.com/org/registry.git');
      const pathMain = getGitCachePath('https://github.com/org/registry.git', 'main');

      expect(path).toBe(pathMain);
    });
  });

  describe('hasRegistryConfig', () => {
    it('should return true for git registry', () => {
      const config: TestConfig = {
        id: 'test',
        syntax: '1.0.0',
        registry: {
          git: {
            url: 'https://github.com/org/registry.git',
          },
        },
      };

      expect(hasRegistryConfig(config)).toBe(true);
    });

    it('should return true for HTTP registry', () => {
      const config: TestConfig = {
        id: 'test',
        syntax: '1.0.0',
        registry: {
          url: 'https://registry.example.com',
        },
      };

      expect(hasRegistryConfig(config)).toBe(true);
    });

    it('should return true for local path registry', () => {
      const config: TestConfig = {
        id: 'test',
        syntax: '1.0.0',
        registry: {
          path: './registry',
        },
      };

      expect(hasRegistryConfig(config)).toBe(true);
    });

    it('should return false when no registry configured', () => {
      const config: TestConfig = {
        id: 'test',
        syntax: '1.0.0',
      };

      expect(hasRegistryConfig(config)).toBe(false);
    });

    it('should return false for empty registry object', () => {
      const config: TestConfig = {
        id: 'test',
        syntax: '1.0.0',
        registry: {},
      };

      expect(hasRegistryConfig(config)).toBe(false);
    });

    it('should return true for git registry with all options', () => {
      const config: TestConfig = {
        id: 'test',
        syntax: '1.0.0',
        registry: {
          git: {
            url: 'https://github.com/org/registry.git',
            ref: 'v1.0.0',
            path: 'configs/',
            auth: {
              type: 'token',
              tokenEnvVar: 'GITHUB_TOKEN',
            },
          },
          cache: {
            enabled: true,
            ttl: 3600000,
          },
        },
      };

      expect(hasRegistryConfig(config)).toBe(true);
    });
  });

  describe('resolveRegistryPath', () => {
    // The subpath check only runs for a directory that exists on disk, so the
    // vendored repository has to be real rather than borrowed from the cwd.
    let vendorRepo: string;

    beforeEach(async () => {
      vendorRepo = await mkdtemp(join(tmpdir(), 'prs-registry-resolver-'));
      await mkdir(join(vendorRepo, 'src'));
    });

    afterEach(async () => {
      await rm(vendorRepo, { recursive: true, force: true });
    });

    it('uses a pinned vendored git registry without cache or network access', async () => {
      mockLoadVendorManifest.mockResolvedValue({ version: 1, dependencies: {} });
      const config: PromptScriptConfig = {
        id: 'test',
        syntax: '1.0.0',
        targets: ['github'],
        registry: {
          git: {
            url: 'https://github.com/org/registry.git',
            ref: 'v1.0.0',
            path: 'configs',
          },
        },
      };

      const result = await resolveRegistryPath(config, {
        vendorDir: '/project/.promptscript/vendor',
        lockfile: {
          version: 1,
          dependencies: {
            'https://github.com/org/registry.git': {
              version: 'v1.0.0',
              commit: 'a'.repeat(40),
              integrity: 'sha256-test',
            },
          },
        },
      });

      expect(result).toEqual({
        path: resolve('/project/.promptscript/vendor/repo', 'configs'),
        isRemote: false,
        source: 'git',
        repositoryUrl: 'https://github.com/org/registry.git',
        repositoryPath: '/project/.promptscript/vendor/repo',
      });
      expect(mockResolveVendoredRepository).toHaveBeenCalledWith(
        '/project/.promptscript/vendor',
        'https://github.com/org/registry.git',
        'v1.0.0',
        'a'.repeat(40)
      );
      expect(mockGitRegistry.fetch).not.toHaveBeenCalled();
    });

    it('rejects a vendored registry whose lock version does not match the configured ref', async () => {
      mockLoadVendorManifest.mockResolvedValue({ version: 1, dependencies: {} });
      const config: PromptScriptConfig = {
        id: 'test',
        syntax: '1.0.0',
        targets: ['github'],
        registry: {
          git: {
            url: 'https://github.com/org/registry.git',
            ref: 'v2.0.0',
          },
        },
      };

      await expect(
        resolveRegistryPath(config, {
          vendorDir: '/project/.promptscript/vendor',
          lockfile: {
            version: 1,
            dependencies: {
              'https://github.com/org/registry.git': {
                version: 'v1.0.0',
                commit: 'a'.repeat(40),
                integrity: 'sha256-test',
              },
            },
          },
        })
      ).rejects.toThrow('does not match configured ref');
    });

    it('rejects a configured registry path outside the vendored repository', async () => {
      mockLoadVendorManifest.mockResolvedValue({ version: 1, dependencies: {} });
      const config: PromptScriptConfig = {
        id: 'test',
        syntax: '1.0.0',
        targets: ['github'],
        registry: {
          git: {
            url: 'https://github.com/org/registry.git',
            ref: 'v1.0.0',
            path: '../outside',
          },
        },
      };

      await expect(
        resolveRegistryPath(config, {
          vendorDir: '/project/.promptscript/vendor',
          lockfile: {
            version: 1,
            dependencies: {
              'https://github.com/org/registry.git': {
                version: 'v1.0.0',
                commit: 'a'.repeat(40),
                integrity: 'sha256-test',
              },
            },
          },
        })
      ).rejects.toThrow('Registry path escapes its repository');
    });

    it('rejects a vendored registry subpath whose real path escapes the repository', async () => {
      mockLoadVendorManifest.mockResolvedValue({ version: 1, dependencies: {} });
      mockResolveVendoredRepository.mockResolvedValue(vendorRepo);
      mockIsRealPathInside.mockResolvedValue(false);
      const config: PromptScriptConfig = {
        id: 'test',
        syntax: '1.0.0',
        targets: ['github'],
        registry: {
          git: {
            url: 'https://github.com/org/registry.git',
            ref: 'v1.0.0',
            path: 'src',
          },
        },
      };

      await expect(
        resolveRegistryPath(config, {
          vendorDir: vendorRepo,
          lockfile: {
            version: 1,
            dependencies: {
              'https://github.com/org/registry.git': {
                version: 'v1.0.0',
                commit: 'a'.repeat(40),
                integrity: 'sha256-test',
              },
            },
          },
        })
      ).rejects.toThrow('Registry path escapes its repository');
      expect(mockIsRealPathInside).toHaveBeenCalledWith(join(vendorRepo, 'src'), vendorRepo);
    });

    it('accepts a vendored registry subpath contained by its real path', async () => {
      mockLoadVendorManifest.mockResolvedValue({ version: 1, dependencies: {} });
      mockResolveVendoredRepository.mockResolvedValue(vendorRepo);
      const config: PromptScriptConfig = {
        id: 'test',
        syntax: '1.0.0',
        targets: ['github'],
        registry: {
          git: {
            url: 'https://github.com/org/registry.git',
            ref: 'v1.0.0',
            path: 'src',
          },
        },
      };

      const result = await resolveRegistryPath(config, {
        vendorDir: vendorRepo,
        lockfile: {
          version: 1,
          dependencies: {
            'https://github.com/org/registry.git': {
              version: 'v1.0.0',
              commit: 'a'.repeat(40),
              integrity: 'sha256-test',
            },
          },
        },
      });

      expect(result.path).toBe(join(vendorRepo, 'src'));
      expect(mockIsRealPathInside).toHaveBeenCalledWith(join(vendorRepo, 'src'), vendorRepo);
    });

    it('does not fall back to network when an existing vendor directory lacks a manifest', async () => {
      mockLoadVendorManifest.mockResolvedValue(null);
      const config: PromptScriptConfig = {
        id: 'test',
        syntax: '1.0.0',
        targets: ['github'],
        registry: {
          git: { url: 'https://github.com/org/registry.git' },
        },
      };

      await expect(
        resolveRegistryPath(config, {
          vendorDir: vendorRepo,
          lockfile: { version: 1, dependencies: {} },
        })
      ).rejects.toThrow('Vendor manifest is missing');
      expect(mockGitRegistry.fetch).not.toHaveBeenCalled();
    });

    it('checks the links of a cloned git registry before it is read', async () => {
      mockAssertLinks.mockRejectedValueOnce(new Error('x.prs links outside the repository'));
      const url = 'https://github.com/org/registry.git';

      await expect(
        resolveRegistryPath({
          id: 'test',
          syntax: '1.0.0',
          targets: ['github'],
          registry: { git: { url } },
        })
      ).rejects.toThrow('links outside the repository');
      expect(mockAssertLinks).toHaveBeenLastCalledWith(CHECKOUT, url);
    });

    it('rejects a git registry missing from a supplied lockfile', async () => {
      const config: PromptScriptConfig = {
        id: 'test',
        syntax: '1.0.0',
        targets: ['github'],
        registry: {
          git: { url: 'https://github.com/org/registry.git' },
        },
      };

      await expect(
        resolveRegistryPath(config, {
          lockfile: {
            version: 1,
            dependencies: {
              'https://github.com/other/registry.git': {
                version: 'main',
                commit: 'a'.repeat(40),
                integrity: 'sha256-test',
              },
            },
          },
        })
      ).rejects.toThrow('Git registry is not pinned by the lockfile');
    });

    it('allows lock generation to resolve a registry missing from the lockfile', async () => {
      const config: PromptScriptConfig = {
        id: 'test',
        syntax: '1.0.0',
        targets: ['github'],
        registry: {
          git: { url: 'https://github.com/org/registry.git' },
        },
      };

      await expect(
        resolveRegistryPath(config, {
          lockfile: {
            version: 1,
            dependencies: {
              'https://github.com/other/registry.git': {
                version: 'main',
                commit: 'a'.repeat(40),
                integrity: 'sha256-test',
              },
            },
          },
          allowMissingLockEntry: true,
        })
      ).resolves.toMatchObject({
        repositoryUrl: 'https://github.com/org/registry.git',
        source: 'git',
      });
      expect(mockGitRegistry.fetch).toHaveBeenCalledWith('registry-manifest.yaml');
    });

    it('rejects a vendor manifest without a lockfile pin', async () => {
      mockLoadVendorManifest.mockResolvedValue({ version: 1, dependencies: {} });
      const config: PromptScriptConfig = {
        id: 'test',
        syntax: '1.0.0',
        targets: ['github'],
        registry: {
          git: { url: 'https://github.com/org/registry.git' },
        },
      };

      await expect(
        resolveRegistryPath(config, {
          vendorDir: vendorRepo,
        })
      ).rejects.toThrow('Vendored registry is not pinned by the lockfile');
    });

    it('rejects a lockfile pin whose vendored repository is missing', async () => {
      mockLoadVendorManifest.mockResolvedValue({ version: 1, dependencies: {} });
      mockResolveVendoredRepository.mockResolvedValue(null);
      const config: PromptScriptConfig = {
        id: 'test',
        syntax: '1.0.0',
        targets: ['github'],
        registry: {
          git: { url: 'https://github.com/org/registry.git' },
        },
      };

      await expect(
        resolveRegistryPath(config, {
          vendorDir: vendorRepo,
          lockfile: {
            version: 1,
            dependencies: {
              'https://github.com/org/registry.git': {
                version: 'main',
                commit: 'a'.repeat(40),
                integrity: 'sha256-test',
              },
            },
          },
        })
      ).rejects.toThrow('Vendored registry is missing');
    });

    it('matches a lockfile repository through dependency gitUrl', async () => {
      mockCacheManager.get.mockResolvedValue({ isStale: false });
      const commit = 'a'.repeat(40);
      const config: PromptScriptConfig = {
        id: 'test',
        syntax: '1.0.0',
        targets: ['github'],
        registry: {
          git: { url: 'https://github.com/org/registry.git' },
        },
      };

      const result = await resolveRegistryPath(config, {
        lockfile: {
          version: 1,
          dependencies: {
            'registry-alias': {
              version: 'main',
              commit,
              integrity: 'sha256-test',
              gitUrl: 'https://github.com/org/registry.git',
            },
          },
        },
      });

      expect(result.repositoryUrl).toBe('registry-alias');
      expect(mockVerifyGitRepository).toHaveBeenCalledWith(
        CHECKOUT,
        '.git',
        commit,
        new Set(['.prs-cache-meta.json'])
      );
    });

    it('accepts a locked version satisfying a configured semver range', async () => {
      mockCacheManager.get.mockResolvedValue({ isStale: false });
      const config: PromptScriptConfig = {
        id: 'test',
        syntax: '1.0.0',
        targets: ['github'],
        registry: {
          git: {
            url: 'https://github.com/org/registry.git',
            ref: '^1.0.0',
          },
        },
      };

      await resolveRegistryPath(config, {
        lockfile: {
          version: 1,
          dependencies: {
            'https://github.com/org/registry.git': {
              version: '1.2.0',
              commit: 'a'.repeat(40),
              integrity: 'sha256-test',
            },
          },
        },
      });

      expect(mockVersionSatisfiesRange).toHaveBeenCalledWith('1.2.0', '^1.0.0');
    });

    it('finds the pin when only the config URL has credentials', async () => {
      const config: PromptScriptConfig = {
        id: 'test',
        syntax: '1.0.0',
        targets: ['github'],
        registry: {
          git: { url: 'https://bot:pwsecret@github.com/org/registry', ref: '2.0.0' },
        },
      };

      await expect(
        resolveRegistryPath(config, {
          lockfile: {
            version: 1,
            dependencies: {
              'https://github.com/org/registry.git': {
                version: '1.2.0',
                commit: 'a'.repeat(40),
                integrity: 'sha256-test',
              },
            },
          },
        })
      ).rejects.toThrow('does not match configured ref');
    });

    it('rejects a locked version outside a configured semver range', async () => {
      mockVersionSatisfiesRange.mockReturnValue(false);
      const config: PromptScriptConfig = {
        id: 'test',
        syntax: '1.0.0',
        targets: ['github'],
        registry: {
          git: {
            url: 'https://github.com/org/registry.git',
            ref: '^2.0.0',
          },
        },
      };

      await expect(
        resolveRegistryPath(config, {
          lockfile: {
            version: 1,
            dependencies: {
              'https://github.com/org/registry.git': {
                version: '1.2.0',
                commit: 'a'.repeat(40),
                integrity: 'sha256-test',
              },
            },
          },
        })
      ).rejects.toThrow('does not match configured ref');
      expect(mockVersionSatisfiesRange).toHaveBeenCalledWith('1.2.0', '^2.0.0');
    });

    it('should resolve git registry with valid cache', async () => {
      mockCacheManager.get.mockResolvedValue({ isStale: false });

      const config: PromptScriptConfig = {
        id: 'test',
        syntax: '1.0.0',
        targets: ['github'],
        registry: {
          git: { url: 'https://github.com/org/registry.git' },
        },
      };

      const result = await resolveRegistryPath(config);

      expect(result.source).toBe('git');
      expect(result.isRemote).toBe(true);
      expect(result.path).toBe(CHECKOUT);
    });

    it('verifies a cached Git registry against its locked commit', async () => {
      mockCacheManager.get.mockResolvedValue({ isStale: false });
      const commit = 'a'.repeat(40);
      const config: PromptScriptConfig = {
        id: 'test',
        syntax: '1.0.0',
        targets: ['github'],
        registry: {
          git: { url: 'https://github.com/org/registry.git' },
        },
      };

      await resolveRegistryPath(config, {
        lockfile: {
          version: 1,
          dependencies: {
            'https://github.com/org/registry.git': {
              version: 'main',
              commit,
              integrity: 'sha256-test',
            },
          },
        },
      });

      expect(mockVerifyGitRepository).toHaveBeenCalledWith(
        CHECKOUT,
        '.git',
        commit,
        new Set(['.prs-cache-meta.json'])
      );
      expect(mockGitRegistry.fetch).not.toHaveBeenCalled();
    });

    it.each(['mismatched', 'missing'])('clones a %s cache at the locked commit', async (cache) => {
      if (cache === 'mismatched') {
        mockCacheManager.get.mockResolvedValue({ isStale: false });
        mockVerifyGitRepository.mockRejectedValueOnce(new Error('Invalid cached checkout'));
      }
      const commit = 'a'.repeat(40);
      const config: PromptScriptConfig = {
        id: 'test',
        syntax: '1.0.0',
        targets: ['github'],
        registry: {
          git: { url: 'https://github.com/org/registry.git' },
        },
      };

      await resolveRegistryPath(config, {
        lockfile: {
          version: 1,
          dependencies: {
            'https://github.com/org/registry.git': {
              version: 'main',
              commit,
              integrity: 'sha256-test',
            },
          },
        },
      });

      expect(mockGitRegistry.cloneAtCommit).toHaveBeenCalledWith(commit);
      expect(mockCacheManager.remove).not.toHaveBeenCalled();
      expect(mockGitRegistry.fetch).not.toHaveBeenCalled();
      expect(mockGitRegistry.checkoutCommit).not.toHaveBeenCalled();
    });

    it('uses an old cached Git registry which matches the locked commit', async () => {
      mockCacheManager.get.mockResolvedValue({ isStale: true });
      const commit = 'a'.repeat(40);
      const config: PromptScriptConfig = {
        id: 'test',
        syntax: '1.0.0',
        targets: ['github'],
        registry: { git: { url: 'https://github.com/org/registry.git' } },
      };

      await resolveRegistryPath(config, {
        lockfile: {
          version: 1,
          dependencies: {
            'https://github.com/org/registry.git': {
              version: 'main',
              commit,
              integrity: 'sha256-test',
            },
          },
        },
      });

      expect(mockGitRegistry.cloneAtCommit).not.toHaveBeenCalled();
      expect(mockGitRegistry.fetch).not.toHaveBeenCalled();
      expect(mockVerifyGitRepository).toHaveBeenCalledWith(
        CHECKOUT,
        '.git',
        commit,
        new Set(['.prs-cache-meta.json'])
      );
    });

    it('should clone git registry when cache is invalid', async () => {
      mockCacheManager.get.mockResolvedValue(null);

      const config: PromptScriptConfig = {
        id: 'test',
        syntax: '1.0.0',
        targets: ['github'],
        registry: {
          git: { url: 'https://github.com/org/registry.git' },
        },
      };

      const result = await resolveRegistryPath(config);

      expect(result.source).toBe('git');
      expect(result.isRemote).toBe(true);
      expect(mockGitRegistry.fetch).toHaveBeenCalledWith('registry-manifest.yaml');
    });

    it('fails read-only resolution without touching cache or network', async () => {
      mockCacheManager.get.mockResolvedValue(null);
      const config: PromptScriptConfig = {
        id: 'test',
        syntax: '1.0.0',
        targets: ['github'],
        registry: {
          git: { url: 'https://github.com/org/registry.git' },
        },
      };

      await expect(resolveRegistryPath(config, { readOnly: true })).rejects.toThrow(
        'Diff mode is read-only'
      );
      expect(mockGitRegistry.fetch).not.toHaveBeenCalled();
      expect(mockCacheManager.remove).not.toHaveBeenCalled();
      expect(mockCacheManager.touch).not.toHaveBeenCalled();
    });

    it('fails read-only resolution instead of repairing a mismatched cache', async () => {
      mockCacheManager.get.mockResolvedValue({ isStale: false });
      mockVerifyGitRepository.mockRejectedValue(new Error('Invalid cached checkout'));
      const config: PromptScriptConfig = {
        id: 'test',
        syntax: '1.0.0',
        targets: ['github'],
        registry: {
          git: { url: 'https://github.com/org/registry.git' },
        },
      };
      const lockfile = {
        version: 1 as const,
        dependencies: {
          'https://github.com/org/registry.git': {
            version: 'main',
            commit: 'a'.repeat(40),
            integrity: 'sha256-test',
          },
        },
      };

      await expect(resolveRegistryPath(config, { lockfile, readOnly: true })).rejects.toThrow(
        'cannot repair registry caches'
      );
      expect(mockGitRegistry.fetch).not.toHaveBeenCalled();
      expect(mockCacheManager.remove).not.toHaveBeenCalled();
      expect(mockCacheManager.touch).not.toHaveBeenCalled();
    });

    describe('when another run moves the checkout away', () => {
      const SUBPATH_CONFIG: PromptScriptConfig = {
        id: 'test',
        syntax: '1.0.0',
        targets: ['github'],
        registry: { git: { url: 'https://github.com/org/registry.git', path: 'configs' } },
      };
      const LOCKFILE = {
        version: 1 as const,
        dependencies: {
          'https://github.com/org/registry.git': {
            version: 'main',
            commit: 'a'.repeat(40),
            integrity: 'sha256-test',
          },
        },
      };
      let root: string;
      let checkout: string;

      beforeEach(async () => {
        root = await mkdtemp(join(tmpdir(), 'prs-registry-swap-'));
        checkout = join(root, 'checkout');
        await mkdir(join(checkout, 'configs'), { recursive: true });
        mockCacheManager.getCachePath.mockReturnValue(checkout);
      });

      afterEach(async () => {
        await rm(root, { recursive: true });
      });

      const moveAway = (): Promise<void> => rename(checkout, `${checkout}-old`);
      const putBack = (): Promise<void> => rename(`${checkout}-old`, checkout);

      it.each([
        ['a new clone', mockGitRegistry.fetch, null, undefined],
        ['a copy which is not expired', mockCacheManager.get, { isStale: false }, undefined],
        [
          'a copy at the locked commit',
          mockVerifyGitRepository,
          { isStale: true },
          { lockfile: LOCKFILE },
        ],
      ])('reads the copy again for %s', async (_name, step, entry, options) => {
        mockCacheManager.get.mockResolvedValue(entry);
        step
          .mockImplementationOnce(async () => {
            await moveAway();
            return entry;
          })
          .mockImplementationOnce(async () => {
            await putBack();
            return entry;
          });

        const isThere: boolean[] = [];
        mockIsRealPathInside.mockImplementation(async () => {
          isThere.push(existsSync(checkout));
          return true;
        });

        const result = await resolveRegistryPath(SUBPATH_CONFIG, options);

        expect(result.path).toBe(join(checkout, 'configs'));
        expect(isThere.at(-1)).toBe(true);
      });

      it('waits for the other run when it may only read', async () => {
        mockCacheManager.get.mockResolvedValueOnce(null).mockResolvedValue({ isStale: false });

        const result = await resolveRegistryPath(SUBPATH_CONFIG, { readOnly: true });

        expect(mockWaitForCheckout).toHaveBeenCalledWith(checkout, 60_000);
        expect(result.path).toBe(join(checkout, 'configs'));
      });

      it('looks at the locked commit again when it may only read', async () => {
        mockCacheManager.get.mockResolvedValue({ isStale: false });
        mockVerifyGitRepository.mockImplementationOnce(async () => {
          await moveAway();
          throw new Error('no Git data');
        });
        mockWaitForCheckout.mockImplementationOnce(putBack);

        const result = await resolveRegistryPath(SUBPATH_CONFIG, {
          lockfile: LOCKFILE,
          readOnly: true,
        });

        expect(result.path).toBe(join(checkout, 'configs'));
      });

      it('compares a copy which came after the look with the locked commit', async () => {
        mockCacheManager.get.mockResolvedValue({ isStale: true });
        mockVerifyGitRepository
          .mockImplementationOnce(async () => {
            await moveAway();
            await mkdir(join(checkout, 'configs'), { recursive: true });
          })
          .mockRejectedValueOnce(new Error('another commit'));

        await expect(resolveRegistryPath(SUBPATH_CONFIG, { lockfile: LOCKFILE })).rejects.toThrow(
          'another commit'
        );
      });

      it('compares the same copy with the locked commit once', async () => {
        mockCacheManager.get.mockResolvedValue({ isStale: true });
        mockVerifyGitRepository.mockClear();

        await resolveRegistryPath(SUBPATH_CONFIG, { lockfile: LOCKFILE });

        expect(mockVerifyGitRepository).toHaveBeenCalledTimes(1);
      });

      it('fails when the checkout does not come back', async () => {
        mockCacheManager.get.mockResolvedValue({ isStale: false });
        await moveAway();

        await expect(resolveRegistryPath(SUBPATH_CONFIG)).rejects.toThrow(
          `The cached repository is missing, or other commands replace it: ${checkout}`
        );
      });
    });

    it('should append subpath for git registry', async () => {
      mockCacheManager.get.mockResolvedValue({ isStale: false });
      mockCacheManager.getCachePath.mockReturnValue(CHECKOUT);

      const config: PromptScriptConfig = {
        id: 'test',
        syntax: '1.0.0',
        targets: ['github'],
        registry: {
          git: {
            url: 'https://github.com/org/registry.git',
            path: 'configs',
          },
        },
      };

      const result = await resolveRegistryPath(config);

      expect(result.path).toBe(join(CHECKOUT, 'configs'));
    });

    it('should resolve HTTP registry with fallback path', async () => {
      const config: PromptScriptConfig = {
        id: 'test',
        syntax: '1.0.0',
        targets: ['github'],
        registry: {
          url: 'https://registry.example.com',
          path: './local-cache',
        },
      };

      const result = await resolveRegistryPath(config);

      expect(result.source).toBe('http');
      expect(result.isRemote).toBe(true);
      expect(result.path).toBe('./local-cache');
    });

    it('should use default path for HTTP registry without path', async () => {
      const config: PromptScriptConfig = {
        id: 'test',
        syntax: '1.0.0',
        targets: ['github'],
        registry: {
          url: 'https://registry.example.com',
        },
      };

      const result = await resolveRegistryPath(config);

      expect(result.source).toBe('http');
      expect(result.path).toBe('./registry');
    });

    it('should resolve local path registry', async () => {
      const config: PromptScriptConfig = {
        id: 'test',
        syntax: '1.0.0',
        targets: ['github'],
        registry: {
          path: '../my-registry',
        },
      };

      const result = await resolveRegistryPath(config);

      expect(result.source).toBe('local');
      expect(result.isRemote).toBe(false);
      expect(result.path).toBe('../my-registry');
    });

    it('should use default path when no registry configured', async () => {
      const config: PromptScriptConfig = {
        id: 'test',
        syntax: '1.0.0',
        targets: ['github'],
      };

      const result = await resolveRegistryPath(config);

      expect(result.source).toBe('local');
      expect(result.isRemote).toBe(false);
      expect(result.path).toBe('./registry');
    });

    it('should prioritize git over HTTP over local', async () => {
      mockCacheManager.get.mockResolvedValue({ isStale: false });

      const config: PromptScriptConfig = {
        id: 'test',
        syntax: '1.0.0',
        targets: ['github'],
        registry: {
          git: { url: 'https://github.com/org/registry.git' },
          url: 'https://registry.example.com',
          path: './local',
        },
      };

      const result = await resolveRegistryPath(config);

      expect(result.source).toBe('git');
    });

    it('should propagate clone errors that are not FileNotFoundError', async () => {
      mockCacheManager.get.mockResolvedValue(null);
      mockGitRegistry.fetch.mockRejectedValue(new Error('Network timeout'));

      const config: PromptScriptConfig = {
        id: 'test',
        syntax: '1.0.0',
        targets: ['github'],
        registry: {
          git: { url: 'https://github.com/org/registry.git' },
        },
      };

      await expect(resolveRegistryPath(config)).rejects.toThrow(
        'Failed to clone registry from https://github.com/org/registry.git: Network timeout'
      );
    });

    it.each([
      ['a missing repository', "repository 'https://github.com/org/registry.git/' not found"],
      ['a deleted tag', 'Git ref not found: v1.0.0'],
    ])('should pass on the error of %s', async (_name, message) => {
      mockCacheManager.get.mockResolvedValue({ isStale: true });
      mockVerifyGitRepository.mockRejectedValue(new Error('Invalid cached checkout'));
      mockGitRegistry.fetch.mockRejectedValue(new Error(message));
      mockGitRegistry.cloneAtCommit.mockRejectedValue(new Error(message));
      const config: PromptScriptConfig = {
        id: 'test',
        syntax: '1.0.0',
        targets: ['github'],
        registry: { git: { url: 'https://github.com/org/registry.git' } },
      };
      const entry = { version: 'main', commit: 'a'.repeat(40), integrity: 'sha256-test' };

      for (const lockfile of [
        undefined,
        { version: 1 as const, dependencies: { 'https://github.com/org/registry.git': entry } },
      ]) {
        await expect(resolveRegistryPath(config, { lockfile })).rejects.toThrow(message);
      }
    });

    it.each(['Use a branch, a tag or a commit hash.', 'Network timeout'])(
      'should end the reason "%s" with one full stop',
      async (reason) => {
        mockCacheManager.get.mockResolvedValue(null);
        mockGitRegistry.fetch.mockRejectedValue(new Error(reason));

        const result = resolveRegistryPath({
          id: 'test',
          syntax: '1.0.0',
          targets: ['github'],
          registry: { git: { url: 'https://github.com/org/registry.git' } },
        });

        await expect(result).rejects.toThrow(/[^.]\. Please check your network connection/);
      }
    );

    it('should not blame the network when another command has taken over the cache', async () => {
      mockCacheManager.get.mockResolvedValue(null);
      mockGitRegistry.fetch.mockRejectedValue(new CheckoutTakenOverError(CHECKOUT));

      const error: unknown = await resolveRegistryPath({
        id: 'test',
        syntax: '1.0.0',
        targets: ['github'],
        registry: { git: { url: 'https://github.com/org/registry.git' } },
      }).catch((e: unknown) => e);

      expect(String(error)).toContain('Another command has taken over the cached repository');
      expect(String(error)).toMatch(/Try again\.$/);
    });

    it('should not print the password of the registry URL', async () => {
      mockCacheManager.get.mockResolvedValue(null);
      const url = 'https://bot:dummy-secret@git.example/org/registry.git';
      mockGitRegistry.fetch.mockRejectedValue(new Error(`Cannot reach ${url}`));

      const result = resolveRegistryPath({
        id: 'test',
        syntax: '1.0.0',
        targets: ['github'],
        registry: { git: { url } },
      });

      await expect(result).rejects.toThrow(
        'Failed to clone registry from https://git.example/org/registry.git: ' +
          'Cannot reach https://git.example/org/registry.git.'
      );
    });

    it('should not throw when manifest is not found (FileNotFoundError)', async () => {
      mockCacheManager.get.mockResolvedValue(null);
      mockCacheManager.getCachePath.mockReturnValue(CHECKOUT);
      mockGitRegistry.fetch.mockRejectedValue(new FileNotFoundError('registry-manifest.yaml'));

      const config: PromptScriptConfig = {
        id: 'test',
        syntax: '1.0.0',
        targets: ['github'],
        registry: {
          git: { url: 'https://github.com/org/registry.git' },
        },
      };

      const result = await resolveRegistryPath(config);

      expect(result.source).toBe('git');
      expect(result.path).toBe(CHECKOUT);
    });
  });
});
