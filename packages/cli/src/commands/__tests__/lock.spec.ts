import { describe, it, expect, vi, beforeEach } from 'vitest';

const {
  mockSucceed,
  mockFail,
  mockWarn,
  mockSpinner,
  mockLoadConfig,
  mockFindConfigFile,
  mockExistsSync,
  mockWriteFile,
  mockReadFile,
  mockCollectRemoteImports,
  mockResolveVersion,
  mockGetCommitHash,
  mockCreateRegistryOptions,
  mockValidateRemoteAccess,
  mockWarnFallbackUsed,
  mockGenerateLockfileReferences,
  mockResolveRegistryPath,
} = vi.hoisted(() => {
  const mockStart = vi.fn().mockReturnThis();
  const mockSucceed = vi.fn().mockReturnThis();
  const mockFail = vi.fn().mockReturnThis();
  const mockWarn = vi.fn().mockReturnThis();
  const mockSpinner = {
    start: mockStart,
    succeed: mockSucceed,
    fail: mockFail,
    warn: mockWarn,
    text: '',
  };
  const mockLoadConfig = vi.fn();
  const mockFindConfigFile = vi.fn();
  const mockExistsSync = vi.fn().mockReturnValue(false);
  const mockWriteFile = vi.fn().mockResolvedValue(undefined);
  const mockReadFile = vi.fn();
  const mockCollectRemoteImports = vi.fn().mockResolvedValue([]);
  const mockResolveVersion = vi.fn();
  const mockGetCommitHash = vi.fn();
  const mockCreateRegistryOptions = vi.fn();
  const mockValidateRemoteAccess = vi.fn();
  const mockWarnFallbackUsed = vi.fn();
  const mockGenerateLockfileReferences = vi.fn().mockResolvedValue({});
  const mockResolveRegistryPath = vi.fn().mockResolvedValue({
    path: '/registry',
    isRemote: false,
    source: 'local',
  });
  return {
    mockSucceed,
    mockFail,
    mockWarn,
    mockSpinner,
    mockLoadConfig,
    mockFindConfigFile,
    mockExistsSync,
    mockWriteFile,
    mockReadFile,
    mockCollectRemoteImports,
    mockResolveVersion,
    mockGetCommitHash,
    mockCreateRegistryOptions,
    mockValidateRemoteAccess,
    mockWarnFallbackUsed,
    mockGenerateLockfileReferences,
    mockResolveRegistryPath,
  };
});

vi.mock('../../output/console.js', () => ({
  createSpinner: vi.fn(() => mockSpinner),
  ConsoleOutput: { success: vi.fn(), error: vi.fn(), muted: vi.fn(), newline: vi.fn() },
}));

vi.mock('../../config/loader.js', () => ({
  loadConfig: mockLoadConfig,
  loadEffectiveConfig: mockLoadConfig,
  findConfigFile: mockFindConfigFile,
}));

vi.mock('node:fs', () => ({ existsSync: mockExistsSync }));

vi.mock('node:fs/promises', () => ({
  writeFile: mockWriteFile,
  readFile: mockReadFile,
}));

vi.mock('../lock-scanner.js', () => ({
  collectRemoteImports: mockCollectRemoteImports,
}));

vi.mock('../lock-vendor.js', () => ({
  findStaleVendoredRepositories: async (): Promise<string[]> => [],
}));

vi.mock('../lock-references.js', () => ({
  generateLockfileReferences: mockGenerateLockfileReferences,
}));

vi.mock('../../utils/registry-resolver.js', () => ({
  resolveRegistryPath: mockResolveRegistryPath,
}));

vi.mock('@promptscript/resolver', async (importOriginal) => ({
  ...(await import('./lock-resolver-exports.js')).lockExports(await importOriginal()),
  createGitRegistry: vi.fn((options: unknown) => {
    mockCreateRegistryOptions(options);
    return { resolveVersion: mockResolveVersion, getCommitHash: mockGetCommitHash };
  }),
  normalizeGitUrl: vi.fn((url: string) =>
    url.endsWith('.git') || url.startsWith('file:') || url.startsWith('git@') ? url : `${url}.git`
  ),
  validateRemoteAccess: mockValidateRemoteAccess,
  warnFallbackUsed: mockWarnFallbackUsed,
  isSemverRange: vi.fn((range: string) => /^(?:v?\d|\^|~|[<>=]|[*xX])/.test(range)),
  versionSatisfiesRange: vi.fn(
    (version: string, range: string) => version.replace(/^v/, '') === range.replace(/^[v^~]/, '')
  ),
}));

vi.mock('yaml', () => ({
  parse: (s: string) => JSON.parse(s),
  stringify: (o: unknown) => JSON.stringify(o),
}));

import { lockCommand, resolveRemoteDependency } from '../lock.js';
import { ConsoleOutput } from '../../output/console.js';
import { ResolveError, type LockfileDependency } from '@promptscript/core';

describe('lockCommand', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockResolveVersion.mockImplementation(async (_repoUrl: string, version: string | string[]) =>
      Array.isArray(version) ? version[0] : version
    );
    mockValidateRemoteAccess.mockResolvedValue({
      accessible: true,
      headCommit: '1234567890abcdef1234567890abcdef12345678',
    });
    mockGetCommitHash.mockResolvedValue('1234567890abcdef1234567890abcdef12345678');
    mockGenerateLockfileReferences.mockResolvedValue({});
    process.exitCode = undefined;
  });

  it('should fail when no project config found', async () => {
    mockFindConfigFile.mockReturnValue(null);

    await lockCommand({});

    expect(mockFail).toHaveBeenCalledWith('No project config found');
    expect(process.exitCode).toBe(1);
  });

  it.each(['lock', 'update'] as const)(
    'should print a resolution error with its place: %s',
    async (command) => {
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      mockFindConfigFile.mockReturnValue('promptscript.yaml');
      mockLoadConfig.mockResolvedValue({
        targets: [],
        registries: { '@company': 'github.com/company/base' },
      });
      mockExistsSync.mockReturnValue(false);
      mockGenerateLockfileReferences.mockRejectedValue(
        new ResolveError('Bad import of https://host/x.git?token=abc', {
          file: '/project/a.prs',
          line: 3,
          column: 1,
        })
      );

      await lockCommand({ command });

      expect(ConsoleOutput.error).toHaveBeenCalledWith(
        expect.stringMatching(/^PS2000: Bad import of (?!.*abc)/)
      );
      expect(consoleError.mock.calls).toEqual([['    at /project/a.prs:3:1']]);
      expect(mockWriteFile).not.toHaveBeenCalled();
      expect(process.exitCode).toBe(1);
      consoleError.mockRestore();
    }
  );

  it('should warn when no registries configured and no scanned imports', async () => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({ targets: [] });
    mockCollectRemoteImports.mockResolvedValue([]);

    await lockCommand({});

    expect(mockWarn).toHaveBeenCalledWith('No remote dependencies found');
  });

  it('should write lockfile when registries are configured', async () => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({
      targets: [],
      registries: { '@company': 'https://github.com/company/base' },
    });
    mockExistsSync.mockReturnValue(false);

    await lockCommand({});

    expect(mockWriteFile).toHaveBeenCalledWith('promptscript.lock', expect.any(String), 'utf-8');
    expect(mockCollectRemoteImports).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ strict: true })
    );
    expect(mockGenerateLockfileReferences).toHaveBeenCalledWith(
      expect.any(Object),
      expect.any(String),
      expect.any(String),
      expect.objectContaining({
        dependencies: expect.objectContaining({
          'https://github.com/company/base': expect.any(Object),
        }),
      }),
      [],
      expect.any(Function),
      []
    );
    expect(mockSucceed).toHaveBeenCalledWith('Lockfile generated');
    const written = (mockWriteFile.mock.calls[0] as unknown[])[1] as string;
    const parsed = JSON.parse(written) as {
      dependencies: Record<string, { commit: string }>;
    };
    expect(parsed.dependencies['https://github.com/company/base']?.commit).toBe(
      '1234567890abcdef1234567890abcdef12345678'
    );
  });

  it('should pin user aliases only through the imports that use them', async () => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    // loadEffectiveConfig runs first, then loadConfig for the project aliases
    mockLoadConfig
      .mockResolvedValueOnce({
        targets: [],
        registries: {
          '@company': 'https://github.com/company/base',
          '@personal': 'https://github.com/me/private',
        },
      })
      .mockResolvedValueOnce({
        targets: [],
        registries: { '@company': 'https://github.com/company/base' },
      });
    mockCollectRemoteImports.mockResolvedValueOnce([
      { repoUrl: 'https://github.com/me/used', path: '@org/base.prs', version: '' },
    ]);
    mockExistsSync.mockReturnValue(false);

    await lockCommand({});

    const written = (mockWriteFile.mock.calls[0] as unknown[])[1] as string;
    const parsed = JSON.parse(written) as { dependencies: Record<string, unknown> };
    expect(Object.keys(parsed.dependencies).sort()).toEqual([
      'https://github.com/company/base',
      'https://github.com/me/used',
    ]);
  });

  it('should include generated reference hashes', async () => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({
      targets: [],
      registries: { '@company': 'github.com/company/base' },
    });
    mockGenerateLockfileReferences.mockResolvedValue({
      'github.com/company/base\0references/guide.md\0latest': {
        hash: `sha256-${'a'.repeat(64)}`,
        lockedAt: '2026-01-01T00:00:00.000Z',
      },
    });

    await lockCommand({});

    const written = (mockWriteFile.mock.calls[0] as unknown[])[1] as string;
    const parsed = JSON.parse(written) as {
      references: Record<string, { hash: string }>;
    };
    expect(parsed.references['github.com/company/base\0references/guide.md\0latest']?.hash).toBe(
      `sha256-${'a'.repeat(64)}`
    );
  });

  it('should lock the default Git registry for vendor workflows', async () => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({
      targets: [],
      registry: {
        git: {
          url: 'https://github.com/company/registry.git',
          ref: 'v2.0.0',
        },
      },
    });
    mockExistsSync.mockReturnValue(false);

    await lockCommand({});

    const written = (mockWriteFile.mock.calls[0] as unknown[])[1] as string;
    const parsed = JSON.parse(written) as {
      dependencies: Record<string, { version: string; commit: string }>;
    };
    expect(parsed.dependencies['https://github.com/company/registry.git']).toEqual(
      expect.objectContaining({
        version: 'v2.0.0',
        commit: '1234567890abcdef1234567890abcdef12345678',
      })
    );
  });

  it('uses the default registry ref and authentication when resolving its lock', async () => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({
      targets: [],
      registry: {
        git: {
          url: 'https://github.com/company/registry.git',
          auth: { type: 'token', tokenEnvVar: 'REGISTRY_TOKEN' },
        },
      },
    });
    mockExistsSync.mockReturnValue(false);

    await lockCommand({});

    const written = (mockWriteFile.mock.calls[0] as unknown[])[1] as string;
    const parsed = JSON.parse(written) as {
      dependencies: Record<string, { version: string; commit: string }>;
    };
    expect(parsed.dependencies['https://github.com/company/registry.git']).toEqual(
      expect.objectContaining({
        version: 'main',
        commit: '1234567890abcdef1234567890abcdef12345678',
      })
    );
    expect(mockCreateRegistryOptions).toHaveBeenCalledWith({
      url: 'https://github.com/company/registry.git',
      auth: { type: 'token', tokenEnvVar: 'REGISTRY_TOKEN' },
    });
  });

  it('allows adding a default registry to an existing lockfile', async () => {
    const config = {
      targets: [],
      registry: {
        git: {
          url: 'https://github.com/company/registry.git',
        },
      },
    };
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue(config);
    mockExistsSync.mockReturnValue(true);
    mockReadFile.mockResolvedValue(
      JSON.stringify({
        version: 1,
        dependencies: {
          'github.com/company/other': {
            version: 'main',
            commit: 'a'.repeat(40),
            integrity: 'sha256-existing',
          },
        },
      })
    );

    await lockCommand({});

    expect(mockResolveRegistryPath).toHaveBeenCalledWith(config, {
      allowMissingLockEntry: true,
      lockfile: expect.objectContaining({
        dependencies: expect.objectContaining({
          'github.com/company/other': expect.any(Object),
        }),
      }),
    });
    expect(mockWriteFile).toHaveBeenCalled();
  });

  it('should pass a per-entry timeout to dependency resolution', async () => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({
      targets: [],
      registries: {
        '@company': { url: 'github.com/company/base', timeout: 600000 },
      },
    });
    mockExistsSync.mockReturnValue(false);
    mockCollectRemoteImports.mockResolvedValueOnce([
      { repoUrl: 'github.com/company/base', path: 'skills/foo', version: '^1.2.0' },
    ]);
    mockResolveVersion.mockResolvedValueOnce('v1.2.3');

    await lockCommand({});

    expect(mockCreateRegistryOptions).toHaveBeenCalledWith(
      expect.objectContaining({ timeout: 600000 })
    );
    expect(mockValidateRemoteAccess).toHaveBeenCalledWith(
      'https://github.com/company/base.git',
      'v1.2.3',
      { timeout: 600000 }
    );
  });

  it('should preserve a malformed existing lockfile', async () => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({
      targets: [],
      registries: { '@company': 'github.com/company/base' },
    });
    mockExistsSync.mockReturnValue(true);
    mockReadFile.mockResolvedValue('{ malformed');

    await lockCommand({});

    expect(mockWriteFile).not.toHaveBeenCalled();
    expect(mockFail).toHaveBeenCalledWith('Failed to generate lockfile');
    expect(process.exitCode).toBe(1);
  });

  it('should reject an existing lockfile with an invalid structure', async () => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({
      targets: [],
      registries: { '@company': 'github.com/company/base' },
    });
    mockExistsSync.mockReturnValue(true);
    mockReadFile.mockResolvedValue('{}');

    await lockCommand({});

    expect(mockWriteFile).not.toHaveBeenCalled();
    expect(mockFail).toHaveBeenCalledWith('Failed to generate lockfile');
    expect(process.exitCode).toBe(1);
  });

  it('should preserve existing pins', async () => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({
      targets: [],
      registries: { '@company': 'https://github.com/company/base' },
    });
    mockExistsSync.mockReturnValue(true);
    mockReadFile.mockResolvedValue(
      JSON.stringify({
        version: 1,
        dependencies: {
          'https://github.com/company/base': {
            version: 'v1.2.0',
            commit: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
            integrity: 'sha256-xyz',
          },
        },
      })
    );

    await lockCommand({});

    const written = (mockWriteFile.mock.calls[0] as unknown[])[1] as string;
    const parsed = JSON.parse(written) as { dependencies: Record<string, { version: string }> };
    expect(parsed.dependencies['https://github.com/company/base']!.version).toBe('v1.2.0');
    expect(mockValidateRemoteAccess).not.toHaveBeenCalled();
  });

  it('should retain fallback URL when reusing an existing pin', async () => {
    const existing = {
      version: 'v1.2.0',
      commit: 'a'.repeat(40),
      integrity: 'sha256-existing',
    };

    const result = await resolveRemoteDependency(
      'github.com/company/base',
      ['v1.2.0'],
      existing,
      false,
      'git@github.com:company/base.git'
    );

    expect(result).toEqual({ ...existing, gitUrl: 'git@github.com:company/base.git' });
    expect(mockValidateRemoteAccess).not.toHaveBeenCalled();
  });

  it('should preserve timeout errors instead of treating them as authentication failures', async () => {
    mockValidateRemoteAccess.mockResolvedValueOnce({
      accessible: false,
      error: 'Timed out after 25ms while contacting https://github.com/company/base.git',
    });

    await expect(
      resolveRemoteDependency(
        'github.com/company/base',
        ['latest'],
        undefined,
        false,
        'git@github.com:company/base.git',
        undefined,
        { timeout: 25 }
      )
    ).rejects.toThrow('Timed out after 25ms');

    expect(mockValidateRemoteAccess).toHaveBeenCalledTimes(1);
  });

  it('should apply the configured timeout to version lookup and validation', async () => {
    const timeout = 25;

    const result = await resolveRemoteDependency(
      'github.com/company/base',
      ['v1.2.0'],
      undefined,
      false,
      undefined,
      undefined,
      { timeout }
    );

    expect(result.version).toBe('v1.2.0');
    expect(mockCreateRegistryOptions).toHaveBeenCalledWith({
      url: 'https://github.com/company/base.git',
      auth: undefined,
      timeout,
    });
    expect(mockValidateRemoteAccess).toHaveBeenCalledWith(
      'https://github.com/company/base.git',
      'v1.2.0',
      { timeout }
    );
  });

  it('should apply the configured timeout to authenticated resolution', async () => {
    const timeout = 25;
    const auth = { type: 'token' as const, token: 'secret' };

    const result = await resolveRemoteDependency(
      'github.com/company/base',
      ['v1.2.0'],
      undefined,
      false,
      undefined,
      auth,
      { timeout }
    );

    expect(result.commit).toBe('1234567890abcdef1234567890abcdef12345678');
    expect(mockCreateRegistryOptions).toHaveBeenNthCalledWith(1, {
      url: 'https://github.com/company/base.git',
      auth,
      timeout,
    });
    expect(mockCreateRegistryOptions).toHaveBeenNthCalledWith(2, {
      url: 'https://github.com/company/base.git',
      auth,
      timeout,
    });
    expect(mockGetCommitHash).toHaveBeenCalledWith('v1.2.0');
    expect(mockValidateRemoteAccess).not.toHaveBeenCalled();
  });

  it('should stop fallback resolution for timeout errors wrapped in a cause', async () => {
    const cause = Object.assign(new Error('remote authentication failed'), {
      code: 'ETIMEDOUT',
    });
    mockValidateRemoteAccess.mockRejectedValueOnce(new Error('remote probe failed', { cause }));

    await expect(
      resolveRemoteDependency(
        'github.com/company/base',
        ['latest'],
        undefined,
        false,
        'git@github.com:company/base.git',
        undefined,
        { timeout: 25 }
      )
    ).rejects.toThrow('remote probe failed');

    expect(mockValidateRemoteAccess).toHaveBeenCalledTimes(1);
  });

  it('should continue fallback when a repository URL contains timeout', async () => {
    mockValidateRemoteAccess
      .mockResolvedValueOnce({
        accessible: false,
        error: 'Authentication failed for https://example.com/timeout-repo',
      })
      .mockResolvedValueOnce({
        accessible: true,
        headCommit: '1234567890abcdef1234567890abcdef12345678',
      });

    const result = await resolveRemoteDependency(
      'https://example.com/timeout-repo',
      ['latest'],
      undefined,
      false,
      'https://github.com/company/base',
      undefined,
      { timeout: 25 }
    );

    expect(result.commit).toBe('1234567890abcdef1234567890abcdef12345678');
    expect(mockValidateRemoteAccess).toHaveBeenCalledTimes(2);
  });

  it('should not classify a missing remote ref named timeout as a timeout', async () => {
    mockValidateRemoteAccess.mockResolvedValueOnce({
      accessible: false,
      error: "Could not find remote ref 'timeout'",
    });

    await expect(
      resolveRemoteDependency(
        'github.com/company/timeout-repo',
        ['latest'],
        undefined,
        false,
        undefined,
        undefined,
        { timeout: 25 }
      )
    ).rejects.toThrow("Could not find remote ref 'timeout'");

    expect(mockValidateRemoteAccess).toHaveBeenCalledTimes(1);
  });

  it('should ignore non-timeout Git error codes during fallback handling', async () => {
    const failure = Object.assign(new Error('remote probe failed'), { code: 'EOTHER' });
    mockValidateRemoteAccess.mockRejectedValueOnce(failure);

    await expect(
      resolveRemoteDependency('github.com/company/base', ['latest'], undefined, false)
    ).rejects.toBe(failure);
  });

  it('should surface timeout failures from lock command', async () => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({
      targets: [],
      registries: { '@company': 'github.com/company/base' },
    });
    mockExistsSync.mockReturnValue(false);
    mockValidateRemoteAccess.mockResolvedValueOnce({
      accessible: false,
      error: 'Timed out after 25ms while contacting https://github.com/company/base.git',
    });

    await lockCommand({});

    expect(mockFail).toHaveBeenCalledWith('Failed to generate lockfile');
    expect(mockWriteFile).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it('should refresh existing pins with --update', async () => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({
      targets: [],
      registries: { '@company': 'https://github.com/company/base' },
    });
    mockExistsSync.mockReturnValue(true);
    mockReadFile.mockResolvedValue(
      JSON.stringify({
        version: 1,
        dependencies: {
          'https://github.com/company/base': {
            version: 'latest',
            commit: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
            integrity: 'sha256-old',
          },
        },
      })
    );

    await lockCommand({ command: 'update', update: true });

    const written = (mockWriteFile.mock.calls[0] as unknown[])[1] as string;
    const parsed = JSON.parse(written) as {
      dependencies: Record<string, { commit: string }>;
    };
    expect(parsed.dependencies['https://github.com/company/base']?.commit).toBe(
      '1234567890abcdef1234567890abcdef12345678'
    );
    expect(mockValidateRemoteAccess).toHaveBeenCalled();
    expect(mockSucceed).toHaveBeenCalledWith('Lockfile updated');
  });

  it('should reject owner-only refreshes for managed skills', async () => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({
      targets: [],
      registries: { '@company': 'github.com/company/base' },
    });
    mockExistsSync.mockReturnValue(true);
    mockReadFile.mockResolvedValue(
      JSON.stringify({
        version: 1,
        dependencies: {
          'github.com/company/base': {
            version: 'latest',
            commit: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
            integrity: 'sha256-old',
            source: 'md',
            skills: ['github.com/company/base/skills/foo'],
          },
          'github.com/company/base/skills/foo': {
            version: 'latest',
            commit: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
            integrity: 'sha256-skill',
            source: 'md',
          },
        },
      })
    );

    await lockCommand({ command: 'update', update: true });

    expect(mockWriteFile).not.toHaveBeenCalled();
    expect(mockFail).toHaveBeenCalledWith('Failed to update lockfile');
    expect(process.exitCode).toBe(1);
  });

  it('should refresh only the dependency matching updatePackage', async () => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({
      targets: [],
      registries: {
        '@alpha': 'https://github.com/alpha/base',
        '@beta': 'https://github.com/beta/base',
      },
    });
    mockExistsSync.mockReturnValue(true);
    mockReadFile.mockResolvedValue(
      JSON.stringify({
        version: 1,
        dependencies: {
          'https://github.com/alpha/base': {
            version: 'latest',
            commit: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
            integrity: 'sha256-alpha',
          },
          'https://github.com/beta/base': {
            version: 'latest',
            commit: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
            integrity: 'sha256-beta',
          },
        },
      })
    );

    await lockCommand({ update: true, updatePackage: 'alpha' });

    const written = (mockWriteFile.mock.calls[0] as unknown[])[1] as string;
    const parsed = JSON.parse(written) as {
      dependencies: Record<string, { commit: string }>;
    };
    expect(parsed.dependencies['https://github.com/alpha/base']?.commit).toBe(
      '1234567890abcdef1234567890abcdef12345678'
    );
    expect(parsed.dependencies['https://github.com/beta/base']?.commit).toBe(
      'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'
    );
    expect(mockValidateRemoteAccess).toHaveBeenCalledTimes(1);
  });

  describe('imports of registry files', () => {
    type PinImport = (repoUrl: string, version: string) => Promise<void>;

    /** The references step reports these imports, as the resolver does for registry files. */
    function reportImports(...imports: [string, string][]): void {
      mockGenerateLockfileReferences.mockImplementationOnce(
        async (...args: unknown[]): Promise<Record<string, never>> => {
          const pinImport = args[5] as PinImport;
          for (const [repoUrl, version] of imports) {
            await pinImport(repoUrl, version);
          }
          return {};
        }
      );
    }

    const written = (): Record<string, { version: string; commit: string }> =>
      (
        JSON.parse((mockWriteFile.mock.calls[0] as unknown[])[1] as string) as {
          dependencies: Record<string, { version: string; commit: string }>;
        }
      ).dependencies;

    beforeEach(() => {
      mockFindConfigFile.mockReturnValue('promptscript.yaml');
      mockLoadConfig.mockResolvedValue({
        targets: [],
        registries: { '@company': 'github.com/company/base' },
      });
      mockExistsSync.mockReturnValue(false);
    });

    it('should pin each of them once', async () => {
      reportImports(
        ['https://github.com/other/rules', ''],
        ['https://github.com/other/rules', ''],
        ['https://github.com/company/base', '']
      );

      await lockCommand({});

      expect(Object.keys(written())).toEqual([
        'https://github.com/company/base',
        'https://github.com/other/rules',
      ]);
      expect(mockValidateRemoteAccess).toHaveBeenCalledTimes(2);
    });

    it('should fail when two files ask for different versions', async () => {
      // The files report their imports on each walk
      for (let walk = 1; walk <= 2; walk++) {
        reportImports(['github.com/other/rules', 'main'], ['github.com/other/rules', 'next']);
      }

      await lockCommand({});

      expect(mockWriteFile).not.toHaveBeenCalled();
      expect(process.exitCode).toBe(1);
    });

    it('should update the pin of the named one only', async () => {
      const old = { version: 'latest', commit: 'a'.repeat(40), integrity: 'sha256-a' };
      mockExistsSync.mockReturnValue(true);
      mockReadFile.mockResolvedValue(
        JSON.stringify({
          version: 1,
          dependencies: {
            'https://github.com/company/base': old,
            'https://github.com/other/rules': old,
          },
        })
      );
      reportImports(['https://github.com/other/rules', '']);

      await lockCommand({ update: true, updatePackage: 'other' });

      expect(process.exitCode).toBeUndefined();
      expect(written()['https://github.com/company/base']!.commit).toBe(old.commit);
      expect(written()['https://github.com/other/rules']!.commit).toBe(
        '1234567890abcdef1234567890abcdef12345678'
      );
    });

    it('should keep the entry of a skill which no file imports here', async () => {
      const skill = {
        version: 'latest',
        commit: 'b'.repeat(40),
        integrity: 'sha256-b',
        source: 'md',
      };
      mockExistsSync.mockReturnValue(true);
      mockReadFile.mockResolvedValue(
        JSON.stringify({ version: 1, dependencies: { 'github.com/org/skills': skill } })
      );
      reportImports(['github.com/org/skills', '']);

      await lockCommand({});

      expect(process.exitCode).toBeUndefined();
      expect(written()['github.com/org/skills']).toEqual(skill);
    });
  });

  it('should fail when updatePackage matches no dependency', async () => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({
      targets: [],
      registries: { '@company': 'github.com/company/base' },
    });
    mockExistsSync.mockReturnValue(false);

    await lockCommand({ update: true, updatePackage: 'missing' });

    expect(mockWriteFile).not.toHaveBeenCalled();
    expect(mockFail).toHaveBeenCalledWith('Failed to generate lockfile');
    expect(process.exitCode).toBe(1);
  });

  it('should fail when a remote dependency cannot be resolved', async () => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({
      targets: [],
      registries: { '@company': 'github.com/company/base' },
    });
    mockExistsSync.mockReturnValue(false);
    mockValidateRemoteAccess.mockResolvedValue({
      accessible: false,
      error: 'remote unavailable',
    });

    await lockCommand({});

    expect(mockWriteFile).not.toHaveBeenCalled();
    expect(mockFail).toHaveBeenCalledWith('Failed to generate lockfile');
    expect(process.exitCode).toBe(1);
  });

  it('should not write file in dry-run mode', async () => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({
      targets: [],
      registries: { '@company': 'github.com/company/base' },
    });
    mockExistsSync.mockReturnValue(false);

    await lockCommand({ dryRun: true });

    expect(mockWriteFile).not.toHaveBeenCalled();
    expect(mockSucceed).toHaveBeenCalledWith('Dry run — lockfile not written');
  });

  it('should handle exception during lock generation', async () => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockRejectedValue(new Error('config load failure'));

    await lockCommand({});

    expect(mockFail).toHaveBeenCalledWith('Failed to generate lockfile');
    expect(process.exitCode).toBe(1);
  });

  it('should preserve an unreadable existing lockfile', async () => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({
      targets: [],
      registries: { '@company': 'github.com/company/base' },
    });
    mockExistsSync.mockReturnValue(true);
    mockReadFile.mockRejectedValue(new Error('read failure'));

    await lockCommand({});

    expect(mockWriteFile).not.toHaveBeenCalled();
    expect(mockFail).toHaveBeenCalledWith('Failed to generate lockfile');
    expect(process.exitCode).toBe(1);
  });

  it('should handle object-form registry entry', async () => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({
      targets: [],
      registries: { '@company': { url: 'https://github.com/company/base', root: 'packages/prs' } },
    });
    mockExistsSync.mockReturnValue(false);

    await lockCommand({});

    const written = (mockWriteFile.mock.calls[0] as unknown[])[1] as string;
    const parsed = JSON.parse(written) as {
      dependencies: Record<string, { version: string }>;
    };
    expect(parsed.dependencies['https://github.com/company/base']).toBeDefined();
  });

  it('should use a configured fallback URL when the primary remote fails', async () => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({
      targets: [],
      registries: {
        '@company': {
          url: 'https://github.com/company/base.git',
          fallbackUrl: 'git@github.com:company/base.git',
        },
        '@mirror': 'https://github.com/company/base.git',
      },
    });
    mockExistsSync.mockReturnValue(false);
    mockValidateRemoteAccess
      .mockResolvedValueOnce({ accessible: false, error: 'authentication failed' })
      .mockResolvedValueOnce({
        accessible: true,
        headCommit: '1234567890abcdef1234567890abcdef12345678',
      });

    await lockCommand({});

    expect(mockWarnFallbackUsed).toHaveBeenCalledWith(
      'https://github.com/company/base.git',
      'git@github.com:company/base.git'
    );
    expect(mockWriteFile).toHaveBeenCalled();
    expect(mockValidateRemoteAccess).toHaveBeenLastCalledWith(
      'git@github.com:company/base.git',
      undefined
    );
    const written = (mockWriteFile.mock.calls[0] as unknown[])[1] as string;
    const parsed = JSON.parse(written) as {
      dependencies: Record<string, { gitUrl?: string }>;
    };
    expect(parsed.dependencies['https://github.com/company/base.git']?.gitUrl).toBe(
      'git@github.com:company/base.git'
    );
  });

  it('should use a default registry fallback URL when its primary remote fails', async () => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({
      targets: [],
      registry: {
        git: {
          url: 'https://github.com/company/registry.git',
          fallbackUrl: 'git@github.com:company/registry.git',
        },
      },
    });
    mockExistsSync.mockReturnValue(false);
    mockValidateRemoteAccess
      .mockResolvedValueOnce({ accessible: false, error: 'primary unavailable' })
      .mockResolvedValueOnce({
        accessible: true,
        headCommit: '1234567890abcdef1234567890abcdef12345678',
      });

    await lockCommand({});

    const written = (mockWriteFile.mock.calls[0] as unknown[])[1] as string;
    const parsed = JSON.parse(written) as {
      dependencies: Record<string, { gitUrl?: string }>;
    };
    expect(parsed.dependencies['https://github.com/company/registry.git']?.gitUrl).toBe(
      'git@github.com:company/registry.git'
    );
  });

  it('should preserve SSH transport when resolving a dependency', async () => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({
      targets: [],
      registries: { '@company': 'git@github.com:company/base.git' },
    });
    mockExistsSync.mockReturnValue(false);

    await lockCommand({});

    expect(mockValidateRemoteAccess).toHaveBeenCalledWith(
      'git@github.com:company/base.git',
      undefined
    );
  });

  it('should preserve md-sourced entries from previous lockfile', async () => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({
      targets: [],
      registries: { '@company': 'https://github.com/company/base' },
    });
    mockExistsSync.mockReturnValue(true);
    mockReadFile.mockResolvedValue(
      JSON.stringify({
        version: 1,
        dependencies: {
          'https://github.com/company/base': {
            version: 'v1.0.0',
            commit: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
            integrity: 'sha256-xyz',
          },
          'github.com/org/skills/SKILL.md': {
            version: 'latest',
            commit: '0000000000000000000000000000000000000000',
            integrity: 'sha256-pending',
            source: 'md',
          },
          'https://github.com/org/skills': {
            version: 'latest',
            commit: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
            integrity: 'sha256-pending',
            source: 'md',
            skills: ['github.com/org/skills/SKILL.md'],
          },
        },
      })
    );

    await lockCommand({});

    expect(mockSucceed).toHaveBeenCalledWith('Lockfile generated');

    const written = (mockWriteFile.mock.calls[0] as unknown[])[1] as string;
    const parsed = JSON.parse(written) as {
      dependencies: Record<string, { version: string; source?: string }>;
    };
    // Registry entry should be preserved
    expect(parsed.dependencies['https://github.com/company/base']!.version).toBe('v1.0.0');
    // md-sourced entry should also be preserved
    expect(parsed.dependencies['github.com/org/skills/SKILL.md']).toBeDefined();
    expect(parsed.dependencies['github.com/org/skills/SKILL.md']!.source).toBe('md');
    expect(parsed.dependencies['https://github.com/org/skills']!.source).toBe('md');
  });

  it('should keep the source and the address of a skill which the project imports too', async () => {
    const name = 'https://github.com/company/base';
    const gitUrl = 'https://mirror.example.invalid/company/base.git';
    const pin = { version: 'v1.0.0', commit: 'a'.repeat(40), integrity: 'sha256-xyz' };
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({ targets: [], registries: { '@company': name } });
    mockExistsSync.mockReturnValue(true);
    mockReadFile.mockResolvedValue(
      JSON.stringify({ version: 1, dependencies: { [name]: { ...pin, source: 'md', gitUrl } } })
    );

    await lockCommand({});

    const written = (mockWriteFile.mock.calls[0] as unknown[])[1] as string;
    const { dependencies } = JSON.parse(written) as {
      dependencies: Record<string, LockfileDependency>;
    };
    expect(Object.keys(dependencies)).toEqual([name]);
    expect(dependencies[name]).toMatchObject({ version: 'v1.0.0', source: 'md', gitUrl });
    expect(dependencies[name]).not.toHaveProperty('skills');
  });

  it('should aggregate managed child integrity during dry-run', async () => {
    const child = 'github.com/org/skills/SKILL.md';
    const owner = 'https://github.com/org/skills';
    const childIntegrity = `sha256-${'a'.repeat(64)}`;
    const existingDependencies = {
      [child]: {
        version: 'latest',
        commit: 'b'.repeat(40),
        integrity: childIntegrity,
        source: 'md' as const,
      },
      [owner]: {
        version: 'latest',
        commit: 'b'.repeat(40),
        integrity: 'sha256-pending',
        source: 'md' as const,
        skills: [child],
      },
    };
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({
      targets: [],
      registries: { '@company': 'github.com/company/base' },
    });
    mockExistsSync.mockReturnValue(true);
    mockReadFile.mockResolvedValue(
      JSON.stringify({ version: 1, dependencies: existingDependencies })
    );
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);

    await lockCommand({ dryRun: true });
    const printed = logSpy.mock.calls[0]?.[0];
    logSpy.mockRestore();
    expect(mockWriteFile).not.toHaveBeenCalled();
    const lock = JSON.parse(String(printed)) as {
      dependencies: Record<string, LockfileDependency>;
    };
    expect(lock.dependencies[child]!.integrity).toBe(childIntegrity);
    expect(lock.dependencies[owner]!.integrity).toBe(
      'sha256-73564491308abbaf4a48db5bfb81ae091f18531a137c04e47610e9efc91c1303'
    );
  });

  it('keeps URL passwords out of the lockfile that --dry-run prints', async () => {
    const child = 'github.com/org/skills/SKILL.md';
    const owner = 'http://bot:pwsecret@127.0.0.1:7603/org/skills';
    const pin = {
      version: 'latest',
      commit: 'b'.repeat(40),
      integrity: `sha256-${'a'.repeat(64)}`,
      source: 'md' as const,
    };
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({
      targets: [],
      registries: { '@company': 'github.com/company/base' },
    });
    mockExistsSync.mockReturnValue(true);
    mockReadFile.mockResolvedValue(
      JSON.stringify({
        version: 1,
        dependencies: { [child]: pin, [owner]: { ...pin, skills: [child] } },
      })
    );
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);

    await lockCommand({ dryRun: true });

    const printed = String(logSpy.mock.calls[0]?.[0]);
    logSpy.mockRestore();
    expect(printed).toContain('http://127.0.0.1:7603/org/skills');
    expect(printed).not.toContain('pwsecret');
  });

  it('resolves two SSH users of one repository together', async () => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({
      targets: [],
      registries: {
        '@a': 'ssh://alice@host.example/org/skills',
        '@b': 'ssh://bob@host.example/org/skills',
      },
    });
    mockExistsSync.mockReturnValue(false);
    mockCollectRemoteImports.mockResolvedValueOnce([
      { repoUrl: 'ssh://alice@host.example/org/skills', path: 'x', version: 'main' },
      { repoUrl: 'ssh://bob@host.example/org/skills', path: 'x', version: 'dev' },
    ]);

    await lockCommand({});

    expect(process.exitCode).toBe(1);
    expect(mockWriteFile).not.toHaveBeenCalled();
  });

  it('keeps the SSH user in the lockfile that --dry-run prints', async () => {
    const repository = 'ssh://git@host.example:2222/org/skills';
    const pin = {
      version: 'latest',
      commit: 'b'.repeat(40),
      integrity: `sha256-${'a'.repeat(64)}`,
    };
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({
      targets: [],
      registries: { '@company': 'github.com/company/base' },
    });
    mockExistsSync.mockReturnValue(true);
    mockReadFile.mockResolvedValue(
      JSON.stringify({ version: 1, dependencies: { [repository]: { ...pin, source: 'md' } } })
    );
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);

    await lockCommand({ dryRun: true });

    const printed = String(logSpy.mock.calls[0]?.[0]);
    logSpy.mockRestore();
    expect(printed).toContain(repository);
  });

  it('redacts the structure of the lockfile that --dry-run prints', async () => {
    const child = 'github.com/org/skills/SKILL.md';
    const owner = 'bot:pwsecret@gitlab/org/skills';
    const twin = 'bot:pwother@gitlab/org/skills';
    const pin = {
      version: 'latest',
      commit: 'b'.repeat(40),
      integrity: `sha256-${'a'.repeat(64)}`,
      source: 'md' as const,
    };
    const owned = { ...pin, skills: [child], gitUrl: 'https://bot:pw secret@host.example/r' };
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({
      targets: [],
      registries: { '@company': 'github.com/company/base' },
    });
    mockExistsSync.mockReturnValue(true);
    mockReadFile.mockResolvedValue(
      JSON.stringify({
        version: 1,
        dependencies: { [child]: pin, [owner]: owned, [twin]: owned },
      })
    );
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);

    await lockCommand({ dryRun: true });

    const printed = String(logSpy.mock.calls[0]?.[0]);
    logSpy.mockRestore();
    expect(printed).not.toMatch(/pwsecret|pwother|pw secret/);
    const lock = JSON.parse(printed) as { dependencies: Record<string, unknown> };
    // As written: two keys with one pin become one entry.
    expect(Object.keys(lock.dependencies)).toContain('gitlab/org/skills');
    expect(printed).not.toContain('gitlab/org/skills (2)');
  });

  it('should merge metadata for an md-sourced dependency that is still requested', async () => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({
      targets: [],
      registries: { '@company': 'github.com/company/base' },
    });
    mockExistsSync.mockReturnValue(true);
    mockReadFile.mockResolvedValue(
      JSON.stringify({
        version: 1,
        dependencies: {
          'github.com/company/base': {
            version: 'latest',
            commit: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
            integrity: 'sha256-existing',
            source: 'md',
            gitUrl: 'git@github.com:company/base.git',
          },
        },
      })
    );

    await lockCommand({});

    const written = (mockWriteFile.mock.calls[0] as unknown[])[1] as string;
    const parsed = JSON.parse(written) as {
      dependencies: Record<string, { source?: string; gitUrl?: string }>;
    };
    expect(parsed.dependencies['github.com/company/base']).toEqual(
      expect.objectContaining({
        source: 'md',
        gitUrl: 'git@github.com:company/base.git',
      })
    );
  });

  it('should pass existing reference locks into reference generation', async () => {
    const referenceKey = 'github.com/company/base\0references/guide.md\0latest';
    const references = {
      [referenceKey]: {
        hash: `sha256-${'a'.repeat(64)}`,
        lockedAt: '2026-01-01T00:00:00.000Z',
      },
    };
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({
      targets: [],
      registries: { '@company': 'github.com/company/base' },
    });
    mockExistsSync.mockReturnValue(true);
    mockReadFile.mockResolvedValue(
      JSON.stringify({
        version: 1,
        dependencies: {
          'github.com/company/base': {
            version: 'latest',
            commit: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
            integrity: 'sha256-existing',
          },
        },
        references,
      })
    );

    await lockCommand({});

    expect(mockGenerateLockfileReferences).toHaveBeenCalledWith(
      expect.any(Object),
      expect.any(String),
      expect.any(String),
      expect.objectContaining({ references }),
      [],
      expect.any(Function),
      ['github.com/company/base']
    );
  });

  it('should discover and lock @use github.com imports from .prs files', async () => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({
      targets: [],
      registries: { '@company': 'https://github.com/company/base' },
    });
    mockExistsSync.mockReturnValue(false);
    mockCollectRemoteImports.mockResolvedValue([
      {
        repoUrl: 'https://github.com/org/repo',
        path: 'guards/safety.prs',
        version: 'v2.0.0',
      },
    ]);

    await lockCommand({});

    expect(mockWriteFile).toHaveBeenCalled();
    const written = (mockWriteFile.mock.calls[0] as unknown[])[1] as string;
    const parsed = JSON.parse(written) as {
      dependencies: Record<string, { version: string }>;
    };
    // Registry alias dependency
    expect(parsed.dependencies['https://github.com/company/base']).toBeDefined();
    // Scanned @use import dependency
    expect(parsed.dependencies['https://github.com/org/repo']).toBeDefined();
    expect(parsed.dependencies['https://github.com/org/repo']!.version).toBe('v2.0.0');
    expect(mockResolveVersion).toHaveBeenCalledWith('https://github.com/org/repo.git', ['v2.0.0']);
    expect(mockValidateRemoteAccess).toHaveBeenCalledWith(
      'https://github.com/org/repo.git',
      'v2.0.0'
    );
  });

  it('should generate lockfile even without registries when @use imports exist', async () => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({ targets: [] });
    mockExistsSync.mockReturnValue(false);
    mockCollectRemoteImports.mockResolvedValue([
      {
        repoUrl: 'https://github.com/org/repo',
        path: 'guards/safety.prs',
        version: 'v1.0.0',
      },
    ]);

    await lockCommand({});

    expect(mockWarn).not.toHaveBeenCalled();
    expect(mockWriteFile).toHaveBeenCalled();
    expect(mockSucceed).toHaveBeenCalledWith('Lockfile generated');
    const written = (mockWriteFile.mock.calls[0] as unknown[])[1] as string;
    const parsed = JSON.parse(written) as {
      dependencies: Record<string, { version: string }>;
    };
    expect(parsed.dependencies['https://github.com/org/repo']).toBeDefined();
  });

  it('should treat an unversioned remote import as latest', async () => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({ targets: [] });
    mockExistsSync.mockReturnValue(false);
    mockCollectRemoteImports.mockResolvedValue([
      {
        repoUrl: 'https://github.com/org/repo',
        path: 'guards/safety.prs',
        version: '',
      },
    ]);

    await lockCommand({});

    const written = (mockWriteFile.mock.calls[0] as unknown[])[1] as string;
    const parsed = JSON.parse(written) as {
      dependencies: Record<string, { version: string }>;
    };
    expect(parsed.dependencies['https://github.com/org/repo']?.version).toBe('latest');
    expect(mockValidateRemoteAccess).toHaveBeenCalledWith(
      'https://github.com/org/repo.git',
      undefined
    );
  });

  it('should deduplicate repos from @use imports with same repoUrl', async () => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({ targets: [] });
    mockExistsSync.mockReturnValue(false);
    mockCollectRemoteImports.mockResolvedValue([
      {
        repoUrl: 'https://github.com/org/repo',
        path: 'guards/safety.prs',
        version: 'v1.0.0',
      },
      {
        repoUrl: 'https://github.com/org/repo',
        path: 'prompts/base.prs',
        version: 'v1.0.0',
      },
    ]);

    await lockCommand({});

    expect(mockWriteFile).toHaveBeenCalled();
    const written = (mockWriteFile.mock.calls[0] as unknown[])[1] as string;
    const parsed = JSON.parse(written) as {
      dependencies: Record<string, { version: string }>;
    };
    // Should have only one entry for the repo, not two
    const repoKeys = Object.keys(parsed.dependencies).filter(
      (k) => k === 'https://github.com/org/repo'
    );
    expect(repoKeys).toHaveLength(1);
  });

  it('should reject conflicting versions for one repository', async () => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({ targets: [] });
    mockExistsSync.mockReturnValue(false);
    mockResolveVersion.mockResolvedValue(null);
    mockCollectRemoteImports.mockResolvedValue([
      {
        repoUrl: 'https://github.com/org/repo',
        path: 'guards/safety.prs',
        version: 'v1.0.0',
      },
      {
        repoUrl: 'https://github.com/org/repo',
        path: 'prompts/base.prs',
        version: 'v2.0.0',
      },
    ]);

    await lockCommand({});

    expect(mockWriteFile).not.toHaveBeenCalled();
    expect(mockFail).toHaveBeenCalledWith('Failed to generate lockfile');
    expect(process.exitCode).toBe(1);
  });

  it('should reject conflicting non-semver refs for one repository', async () => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({ targets: [] });
    mockExistsSync.mockReturnValue(false);
    mockCollectRemoteImports.mockResolvedValue([
      {
        repoUrl: 'https://github.com/org/repo',
        path: 'guards/safety.prs',
        version: 'main',
      },
      {
        repoUrl: 'https://github.com/org/repo',
        path: 'prompts/base.prs',
        version: 'develop',
      },
    ]);

    await lockCommand({});

    expect(mockWriteFile).not.toHaveBeenCalled();
    expect(mockFail).toHaveBeenCalledWith('Failed to generate lockfile');
    expect(process.exitCode).toBe(1);
  });

  it('should accept selectors that resolve to the same version', async () => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({ targets: [] });
    mockExistsSync.mockReturnValue(false);
    mockResolveVersion.mockResolvedValue('v1.2.0');
    mockCollectRemoteImports.mockResolvedValue([
      {
        repoUrl: 'https://github.com/org/repo',
        path: 'guards/safety.prs',
        version: '1.2.0',
      },
      {
        repoUrl: 'https://github.com/org/repo',
        path: 'prompts/base.prs',
        version: 'v1.2.0',
      },
    ]);

    await lockCommand({});

    expect(mockWriteFile).toHaveBeenCalled();
    expect(process.exitCode).toBeUndefined();
  });

  it('should reuse an existing pin that satisfies a requested range', async () => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({ targets: [] });
    mockExistsSync.mockReturnValue(true);
    mockReadFile.mockResolvedValue(
      JSON.stringify({
        version: 1,
        dependencies: {
          'https://github.com/org/repo': {
            version: 'v1.2.0',
            commit: 'abcdefabcdefabcdefabcdefabcdefabcdefabcd',
            integrity: 'sha256-existing',
          },
        },
      })
    );
    mockCollectRemoteImports.mockResolvedValue([
      {
        repoUrl: 'https://github.com/org/repo',
        path: 'guards/safety.prs',
        version: '1.2.0',
      },
    ]);

    await lockCommand({});

    expect(mockValidateRemoteAccess).not.toHaveBeenCalled();
    expect(mockWriteFile).toHaveBeenCalled();
  });

  it('should reuse existing lockfile entry for scanned imports', async () => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({ targets: [] });
    mockExistsSync.mockReturnValue(true);
    mockReadFile.mockResolvedValue(
      JSON.stringify({
        version: 1,
        dependencies: {
          'https://github.com/org/repo': {
            version: 'v2.0.0',
            commit: 'abcdefabcdefabcdefabcdefabcdefabcdefabcd',
            integrity: 'sha256-existing',
          },
        },
      })
    );
    mockCollectRemoteImports.mockResolvedValue([
      {
        repoUrl: 'https://github.com/org/repo',
        path: 'guards/safety.prs',
        version: 'v2.0.0',
      },
    ]);

    await lockCommand({});

    const written = (mockWriteFile.mock.calls[0] as unknown[])[1] as string;
    const parsed = JSON.parse(written) as {
      dependencies: Record<string, { version: string; commit: string; integrity: string }>;
    };
    // Should preserve the existing pinned entry, not create a fresh one
    expect(parsed.dependencies['https://github.com/org/repo']!.commit).toBe(
      'abcdefabcdefabcdefabcdefabcdefabcdefabcd'
    );
    expect(parsed.dependencies['https://github.com/org/repo']!.integrity).toBe('sha256-existing');
  });

  it('should fail gracefully when scanner throws', async () => {
    mockFindConfigFile.mockReturnValue('promptscript.yaml');
    mockLoadConfig.mockResolvedValue({ targets: [], registries: { '@co': 'github.com/co/base' } });
    mockCollectRemoteImports.mockRejectedValue(new Error('scanner failure'));

    await lockCommand({});

    expect(mockFail).toHaveBeenCalledWith('Failed to generate lockfile');
    expect(process.exitCode).toBe(1);
  });

  it('should preserve integrity when a forced refresh resolves the same commit', async () => {
    const existing = {
      version: 'latest',
      commit: '1234567890abcdef1234567890abcdef12345678',
      integrity: 'sha256-existing',
    };

    const result = await resolveRemoteDependency(
      'github.com/company/base',
      ['latest'],
      existing,
      true
    );

    expect(result.integrity).toBe('sha256-existing');
  });

  it('should provide a default error when remote validation gives no reason', async () => {
    mockValidateRemoteAccess.mockResolvedValue({ accessible: false });

    await expect(
      resolveRemoteDependency('github.com/company/base', ['latest'], undefined, false)
    ).rejects.toThrow('Could not resolve a commit for github.com/company/base');
  });

  it('should normalize non-Error remote failures', async () => {
    mockValidateRemoteAccess.mockRejectedValue('network unavailable');

    await expect(
      resolveRemoteDependency('github.com/company/base', ['latest'], undefined, false)
    ).rejects.toThrow('network unavailable');
  });

  it('should reject a missing repository URL before remote validation', async () => {
    await expect(
      resolveRemoteDependency(undefined as unknown as string, ['latest'], undefined, false)
    ).rejects.toThrow('Could not resolve undefined');

    expect(mockValidateRemoteAccess).not.toHaveBeenCalled();
  });
});
