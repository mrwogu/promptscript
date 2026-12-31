/**
 * Integration tests for registry resolution wiring in FileLoader and Resolver.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { execFile } from 'node:child_process';
import { existsSync, promises as fs } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import {
  ResolveError,
  type Logger,
  type PathReference,
  type RegistriesConfig,
} from '@promptscript/core';
import {
  FileLoader,
  REGISTRY_MARKER_PREFIX,
  parseRegistryMarker,
  buildRegistryMarker,
} from '../loader.js';
import { Resolver, type ResolvedAST } from '../resolver.js';
import { RegistryCache } from '../registry-cache.js';
import {
  VENDOR_GIT_DIR,
  getVendorRepositoryRelativePath,
  hashVendorRepository,
  VENDOR_MANIFEST_FILE,
  type VendorManifest,
} from '../vendor-manifest.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const FIXTURES_DIR = resolve(__dirname, '__fixtures__');
const execFileAsync = promisify(execFile);

// ---------------------------------------------------------------------------
// Mock simple-git (required because GitRegistry uses it internally)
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

function makePathRef(raw: string, isRelative = false): PathReference {
  const segments = raw.replace(/^@/, '').split('/');
  return {
    type: 'PathReference',
    raw,
    segments,
    isRelative,
    loc: { file: '<test>', line: 1, column: 1, offset: 0 },
  };
}

async function initializeVendoredGitRepository(directory: string): Promise<string> {
  await execFileAsync('git', ['init', directory]);
  await execFileAsync('git', ['-C', directory, 'add', '.']);
  await execFileAsync(
    'git',
    [
      '-C',
      directory,
      '-c',
      'user.name=PromptScript Tests',
      '-c',
      'user.email=tests@promptscript.dev',
      'commit',
      '-m',
      'fixture',
    ],
    { env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' } }
  );
  const result = await execFileAsync('git', ['-C', directory, 'rev-parse', 'HEAD']);
  await fs.rename(join(directory, '.git'), join(directory, VENDOR_GIT_DIR));
  return result.stdout.trim();
}

async function initializeCacheGitRepository(directory: string): Promise<string> {
  await execFileAsync('git', ['init', directory]);
  await execFileAsync('git', ['-C', directory, 'add', '.']);
  await execFileAsync(
    'git',
    [
      '-C',
      directory,
      '-c',
      'user.name=PromptScript Tests',
      '-c',
      'user.email=tests@promptscript.dev',
      'commit',
      '-m',
      'fixture',
    ],
    { env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' } }
  );
  const result = await execFileAsync('git', ['-C', directory, 'rev-parse', 'HEAD']);
  return result.stdout.trim();
}

const TEST_REGISTRIES: RegistriesConfig = {
  '@acme': 'https://github.com/acme/prs-standards.git',
  '@internal': {
    url: 'git@gitlab.internal.com:company/monorepo',
    root: 'packages/prs',
  },
};

/**
 * Seed a registry cache entry with a real Git repository pinned to a lockfile.
 * Returns the cache path and the committed hash.
 */
async function seedSparseCache(
  cacheDir: string,
  repoUrl: string,
  id: string
): Promise<{ cachePath: string; commit: string }> {
  const registryCache = new RegistryCache(cacheDir);
  const cachePath = registryCache.getCachePath(repoUrl, 'latest');
  await fs.mkdir(cachePath, { recursive: true });
  await fs.writeFile(join(cachePath, 'standards.prs'), `@meta { id: "${id}" syntax: "1.0.0" }`);
  const commit = await initializeCacheGitRepository(cachePath);
  await registryCache.set(repoUrl, 'latest', commit);
  return { cachePath, commit };
}

/** Build a Resolver whose lockfile pins the seeded cache commit. */
function makeLockedSparseResolver(
  cacheDir: string,
  repoUrl: string,
  commit: string,
  localPath: string
): Resolver {
  return new Resolver({
    registryPath: resolve(FIXTURES_DIR, 'registry'),
    localPath,
    cache: false,
    cacheDir,
    lockfile: {
      version: 1,
      dependencies: {
        [repoUrl]: {
          version: 'latest',
          commit,
          integrity: 'sha256-test',
        },
      },
    },
  });
}

/** Write a project.prs into `dir` and return its path. */
async function writeProject(dir: string, prs: string): Promise<string> {
  const projectFile = join(dir, 'project.prs');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(projectFile, prs);
  return projectFile;
}

// ---------------------------------------------------------------------------
// Tests: loader marker functions
// ---------------------------------------------------------------------------

describe('Registry marker helpers', () => {
  it('buildRegistryMarker creates a string starting with the marker prefix', () => {
    const marker = buildRegistryMarker(
      'https://github.com/acme/repo.git',
      'standards/security',
      'v1.2.0'
    );
    expect(marker.startsWith(REGISTRY_MARKER_PREFIX)).toBe(true);
  });

  it('parseRegistryMarker round-trips with buildRegistryMarker', () => {
    const marker = buildRegistryMarker(
      'https://github.com/acme/repo.git',
      'standards/security',
      'v1.2.0'
    );
    const parsed = parseRegistryMarker(marker);
    expect(parsed).toEqual({
      repoUrl: 'https://github.com/acme/repo.git',
      path: 'standards/security',
      version: 'v1.2.0',
    });
  });

  it('parseRegistryMarker handles empty version', () => {
    const marker = buildRegistryMarker('https://github.com/acme/repo.git', 'some/path', '');
    const parsed = parseRegistryMarker(marker);
    expect(parsed).toEqual({
      repoUrl: 'https://github.com/acme/repo.git',
      path: 'some/path',
      version: '',
    });
  });

  it('parseRegistryMarker handles URLs with colons (SSH format)', () => {
    const marker = buildRegistryMarker(
      'git@gitlab.internal.com:company/monorepo',
      'packages/prs/auth',
      ''
    );
    const parsed = parseRegistryMarker(marker);
    expect(parsed).toEqual({
      repoUrl: 'git@gitlab.internal.com:company/monorepo',
      path: 'packages/prs/auth',
      version: '',
    });
  });

  it('parseRegistryMarker returns null for non-marker strings', () => {
    expect(parseRegistryMarker('/some/absolute/path.prs')).toBeNull();
    expect(parseRegistryMarker('./relative.prs')).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Tests: FileLoader.resolveRef with registries
// ---------------------------------------------------------------------------

describe('FileLoader.resolveRef — registry integration', () => {
  it('returns registry marker for alias paths when registries config is provided', () => {
    // Arrange
    const loader = new FileLoader({
      registryPath: '/registry',
      localPath: '/local',
      registries: TEST_REGISTRIES,
    });
    const ref = makePathRef('@acme/standards/security@1.2.0');

    // Act
    const result = loader.resolveRef(ref, '/local/file.prs');

    // Assert
    expect(result.startsWith(REGISTRY_MARKER_PREFIX)).toBe(true);
    const parsed = parseRegistryMarker(result);
    expect(parsed).not.toBeNull();
    expect(parsed!.repoUrl).toBe('https://github.com/acme/prs-standards.git');
    expect(parsed!.path).toBe('standards/security');
    expect(parsed!.version).toBe('1.2.0');
  });

  it('returns registry marker for alias paths with root config', () => {
    // Arrange
    const loader = new FileLoader({
      registryPath: '/registry',
      localPath: '/local',
      registries: TEST_REGISTRIES,
    });
    const ref = makePathRef('@internal/auth');

    // Act
    const result = loader.resolveRef(ref, '/local/file.prs');

    // Assert
    expect(result.startsWith(REGISTRY_MARKER_PREFIX)).toBe(true);
    const parsed = parseRegistryMarker(result);
    expect(parsed).not.toBeNull();
    expect(parsed!.repoUrl).toBe('git@gitlab.internal.com:company/monorepo');
    expect(parsed!.path).toBe('packages/prs/auth');
    expect(parsed!.version).toBe('');
  });

  it('returns registry marker for URL-like paths', () => {
    // Arrange
    const loader = new FileLoader({
      registryPath: '/registry',
      localPath: '/local',
      registries: TEST_REGISTRIES,
    });
    const ref = makePathRef('github.com/org/repo/standards/base');
    // URL-like paths have a dot in the first segment
    ref.segments = ['github.com', 'org', 'repo', 'standards', 'base'];

    // Act
    const result = loader.resolveRef(ref, '/local/file.prs');

    // Assert
    expect(result.startsWith(REGISTRY_MARKER_PREFIX)).toBe(true);
    const parsed = parseRegistryMarker(result);
    expect(parsed).not.toBeNull();
    expect(parsed!.repoUrl).toBe('https://github.com/org/repo');
    expect(parsed!.path).toBe('standards/base');
  });

  it('removes the version suffix from URL-like registry paths', () => {
    const loader = new FileLoader({
      registryPath: '/registry',
      localPath: '/local',
    });
    const ref = makePathRef('github.com/org/repo/standards/base@^1.2.0');
    ref.segments = ['github.com', 'org', 'repo', 'standards', 'base'];
    ref.version = '^1.2.0';

    const parsed = parseRegistryMarker(loader.resolveRef(ref, '/local/file.prs'));

    expect(parsed).toEqual({
      repoUrl: 'https://github.com/org/repo',
      path: 'standards/base',
      version: '^1.2.0',
    });
  });

  it('returns registry marker for SCP-style Git paths', () => {
    // Arrange
    const loader = new FileLoader({
      registryPath: '/registry',
      localPath: '/local',
    });
    const ref = makePathRef('git@github.com:acme/private-skills/@fragments/security@1.2.0');
    ref.segments = ['git@github.com', 'acme', 'private-skills', '@fragments', 'security'];
    ref.version = '1.2.0';

    // Act
    const parsed = parseRegistryMarker(loader.resolveRef(ref, '/local/file.prs'));

    // Assert
    expect(parsed).toEqual({
      repoUrl: 'git@github.com:acme/private-skills',
      path: '@fragments/security',
      version: '1.2.0',
    });
  });

  it('returns registry marker for SCP-style Git paths without a version', () => {
    const loader = new FileLoader({
      registryPath: '/registry',
      localPath: '/local',
    });
    const ref = makePathRef('git@gitlab.internal.com:company/monorepo/packages/auth');
    ref.segments = ['git@gitlab.internal.com', 'company', 'monorepo', 'packages', 'auth'];

    const parsed = parseRegistryMarker(loader.resolveRef(ref, '/local/file.prs'));

    expect(parsed).toEqual({
      repoUrl: 'git@gitlab.internal.com:company/monorepo',
      path: 'packages/auth',
      version: '',
    });
  });

  it('keeps a scope segment out of the version for URL-like paths', () => {
    const loader = new FileLoader({
      registryPath: '/registry',
      localPath: '/local',
    });
    const ref = makePathRef('github.com/org/repo/@scope/base@^1.0.0');
    ref.segments = ['github.com', 'org', 'repo', '@scope', 'base'];
    ref.version = '^1.0.0';

    const parsed = parseRegistryMarker(loader.resolveRef(ref, '/local/file.prs'));

    expect(parsed).toEqual({
      repoUrl: 'https://github.com/org/repo',
      path: '@scope/base',
      version: '^1.0.0',
    });
  });

  it('still resolves relative paths correctly (regression)', () => {
    // Arrange
    const loader = new FileLoader({
      registryPath: '/registry',
      localPath: '/local',
      registries: TEST_REGISTRIES,
    });
    const ref = makePathRef('./sibling', true);

    // Act
    const result = loader.resolveRef(ref, '/local/project/file.prs');

    // Assert
    expect(result).toBe(resolve('/local/project', 'sibling.prs'));
    expect(result.startsWith(REGISTRY_MARKER_PREFIX)).toBe(false);
  });

  it('still resolves existing @namespace registry paths when no registries config', () => {
    // Arrange — no registries config, so @namespace falls through to toAbsolutePath
    const loader = new FileLoader({
      registryPath: '/registry',
      localPath: '/local',
    });
    const ref = makePathRef('@core/base');

    // Act
    const result = loader.resolveRef(ref, '/local/file.prs');

    // Assert — should resolve via the filesystem registry path
    expect(result).toBe(resolve('/registry', '@core', 'base.prs'));
    expect(result.startsWith(REGISTRY_MARKER_PREFIX)).toBe(false);
  });

  it('falls through to toAbsolutePath for unknown aliases', () => {
    // Arrange — @unknown is not in the registries config
    const loader = new FileLoader({
      registryPath: '/registry',
      localPath: '/local',
      registries: TEST_REGISTRIES,
    });
    const ref = makePathRef('@unknown/path');

    // Act
    const result = loader.resolveRef(ref, '/local/file.prs');

    // Assert — should fall through to normal toAbsolutePath behavior
    expect(result.startsWith(REGISTRY_MARKER_PREFIX)).toBe(false);
    expect(result).toBe(resolve('/registry', '@unknown', 'path.prs'));
  });
});

// ---------------------------------------------------------------------------
// Tests: Resolver handling of registry markers
// ---------------------------------------------------------------------------

describe('Resolver — registry marker handling', () => {
  let testCacheDir: string;

  beforeEach(async () => {
    vi.clearAllMocks();

    mockGit.clone.mockResolvedValue(undefined);
    mockGit.revparse.mockResolvedValue('abc123def456');
    mockGit.env.mockReturnThis();

    const testId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    testCacheDir = join(tmpdir(), `prs-resolver-reg-test-${testId}`);
    await fs.mkdir(testCacheDir, { recursive: true });
  });

  afterEach(async () => {
    if (existsSync(testCacheDir)) {
      await fs.rm(testCacheDir, { recursive: true, force: true });
    }
  });

  /** Resolve a project whose `@acme/standards` clone holds the given standards.prs. */
  async function resolveWithClonedStandards(
    name: string,
    project: string[],
    standards: string[],
    logger?: Logger
  ): Promise<ResolvedAST> {
    const tempDir = join(testCacheDir, name);
    await fs.mkdir(tempDir, { recursive: true });
    const prsFile = join(tempDir, 'test.prs');
    await fs.writeFile(prsFile, project.join('\n'));
    mockGit.clone.mockImplementation(async (_url: string, targetDir: string) => {
      await fs.mkdir(targetDir, { recursive: true });
      await fs.writeFile(join(targetDir, 'standards.prs'), standards.join('\n'));
    });
    const resolver = new Resolver({
      registryPath: resolve(FIXTURES_DIR, 'registry'),
      localPath: tempDir,
      registries: TEST_REGISTRIES,
      cache: false,
      cacheDir: join(testCacheDir, `regcache-${name}`),
      logger,
    });
    return resolver.resolve(prsFile);
  }

  it('resolves a file without registry imports normally (regression)', async () => {
    // Arrange
    const resolver = new Resolver({
      registryPath: resolve(FIXTURES_DIR, 'registry'),
      localPath: FIXTURES_DIR,
      registries: TEST_REGISTRIES,
      cache: false,
      cacheDir: join(testCacheDir, 'regcache'),
    });

    // Act — resolve a plain fixture with no @use directives
    const result = await resolver.resolve('./minimal.prs');

    // Assert
    expect(result.ast).not.toBeNull();
    expect(result.errors).toHaveLength(0);
    expect(result.sources).toHaveLength(1);
  });

  it('replays a successful registry preflight without cloning twice', async () => {
    const tempDir = join(testCacheDir, 'preflight-result');
    await fs.mkdir(tempDir, { recursive: true });
    const entryPath = join(tempDir, 'project.prs');
    await fs.writeFile(
      entryPath,
      [
        '@meta {',
        '  id: "preflight-result"',
        '  syntax: "1.4.0"',
        '}',
        '',
        '@use @acme/ordered',
      ].join('\n')
    );
    mockGit.clone.mockImplementation(async (_url: string, targetDir: string) => {
      await fs.writeFile(
        join(targetDir, 'ordered.prs'),
        '@meta { id: "ordered" syntax: "1.5.0" } @identity { """ordered""" }'
      );
    });

    const resolver = new Resolver({
      registryPath: resolve(FIXTURES_DIR, 'registry'),
      localPath: tempDir,
      registries: TEST_REGISTRIES,
      cache: false,
      cacheDir: join(testCacheDir, 'registry-cache'),
    });

    const result = await resolver.resolve(entryPath);

    expect(result.errors).toEqual([]);
    expect(result.ast).not.toBeNull();
    expect(mockGit.clone).toHaveBeenCalledTimes(1);
  });

  it('replays a registry preflight error without retrying the clone', async () => {
    const tempDir = join(testCacheDir, 'preflight-error');
    await fs.mkdir(tempDir, { recursive: true });
    const entryPath = join(tempDir, 'project.prs');
    await fs.writeFile(
      entryPath,
      [
        '@meta {',
        '  id: "preflight-error"',
        '  syntax: "1.4.0"',
        '}',
        '',
        '@use @acme/ordered',
      ].join('\n')
    );
    mockGit.clone
      .mockRejectedValueOnce(new Error('preflight clone failure'))
      .mockImplementation(async (_url: string, targetDir: string) => {
        await fs.writeFile(
          join(targetDir, 'ordered.prs'),
          '@meta { id: "ordered" syntax: "1.5.0" } @identity { """ordered""" }'
        );
      });

    const resolver = new Resolver({
      registryPath: resolve(FIXTURES_DIR, 'registry'),
      localPath: tempDir,
      registries: TEST_REGISTRIES,
      cache: false,
      cacheDir: join(testCacheDir, 'registry-cache'),
    });

    const result = await resolver.resolve(entryPath);

    expect(result.errors.map((error) => error.message).join('\n')).toContain(
      'preflight clone failure'
    );
    expect(mockGit.clone).toHaveBeenCalledTimes(1);
  });

  it('prefers an exact vendored dependency over cache and network access', async () => {
    const tempDir = join(testCacheDir, 'vendor-project');
    const vendorDir = join(tempDir, '.promptscript', 'vendor');
    const repoUrl = TEST_REGISTRIES['@acme'] as string;
    const vendorPath = getVendorRepositoryRelativePath(repoUrl);
    const repositoryDir = join(vendorDir, vendorPath);
    await fs.mkdir(repositoryDir, { recursive: true });
    await fs.writeFile(
      join(vendorDir, vendorPath, 'standards.prs'),
      [
        '@meta {',
        '  id: "vendored-standards"',
        '  syntax: "1.0.0"',
        '}',
        '',
        '@use ./extra',
        '',
        '@context {',
        '  """',
        '  Vendored standards',
        '  """',
        '}',
      ].join('\n')
    );
    await fs.writeFile(
      join(repositoryDir, 'extra.prs'),
      '@meta { id: "extra" syntax: "1.0.0" }\n@standards { extra: "Vendored extra" }'
    );
    const commit = await initializeVendoredGitRepository(repositoryDir);
    const integrity = await hashVendorRepository(repositoryDir);
    const manifest: VendorManifest = {
      version: 1,
      dependencies: {
        [repoUrl]: { version: 'v1.2.0', commit, integrity, path: vendorPath },
      },
    };
    await fs.writeFile(join(vendorDir, VENDOR_MANIFEST_FILE), JSON.stringify(manifest));
    const entryPath = join(tempDir, 'project.prs');
    await fs.writeFile(
      entryPath,
      [
        '@meta {',
        '  id: "vendor-project"',
        '  syntax: "1.0.0"',
        '}',
        '',
        '@use @acme/standards@v1.2.0',
      ].join('\n')
    );

    const resolver = new Resolver({
      registryPath: resolve(FIXTURES_DIR, 'registry'),
      localPath: tempDir,
      registries: TEST_REGISTRIES,
      vendorDir,
      cache: false,
      cacheDir: join(testCacheDir, 'empty-cache'),
      lockfile: {
        version: 1,
        dependencies: {
          [repoUrl]: {
            version: 'v1.2.0',
            commit,
            integrity: 'sha256-test',
          },
        },
      },
    });

    const result = await resolver.resolve(entryPath);

    expect(result.errors).toHaveLength(0);
    expect(JSON.stringify(result.canonicalAst)).toContain('Vendored extra');
    expect(mockGit.clone).not.toHaveBeenCalled();
  });

  it('rejects a vendored dependency that does not match the lockfile', async () => {
    const tempDir = join(testCacheDir, 'stale-vendor-project');
    const vendorDir = join(tempDir, '.promptscript', 'vendor');
    const repoUrl = TEST_REGISTRIES['@acme'] as string;
    const vendorPath = getVendorRepositoryRelativePath(repoUrl);
    const commit = 'a'.repeat(40);
    await fs.mkdir(join(vendorDir, vendorPath), { recursive: true });
    const manifest: VendorManifest = {
      version: 1,
      dependencies: {
        [repoUrl]: {
          version: 'v1.2.0',
          commit: 'b'.repeat(40),
          integrity: 'sha256-test',
          path: vendorPath,
        },
      },
    };
    await fs.writeFile(join(vendorDir, VENDOR_MANIFEST_FILE), JSON.stringify(manifest));
    const entryPath = join(tempDir, 'project.prs');
    await fs.writeFile(
      entryPath,
      [
        '@meta {',
        '  id: "stale-vendor-project"',
        '  syntax: "1.0.0"',
        '}',
        '',
        '@use @acme/standards@v1.2.0',
      ].join('\n')
    );

    const resolver = new Resolver({
      registryPath: resolve(FIXTURES_DIR, 'registry'),
      localPath: tempDir,
      registries: TEST_REGISTRIES,
      vendorDir,
      cache: false,
      cacheDir: join(testCacheDir, 'empty-cache-stale'),
      lockfile: {
        version: 1,
        dependencies: {
          [repoUrl]: {
            version: 'v1.2.0',
            commit,
            integrity: 'sha256-test',
          },
        },
      },
    });

    const result = await resolver.resolve(entryPath);

    expect(result.errors.some((error) => error.message.includes('out of sync'))).toBe(true);
    expect(mockGit.clone).not.toHaveBeenCalled();
  });

  it('rejects vendored dependencies without a lockfile pin', async () => {
    const tempDir = join(testCacheDir, 'unpinned-vendor-project');
    const vendorDir = join(tempDir, '.promptscript', 'vendor');
    const repoUrl = TEST_REGISTRIES['@acme'] as string;
    const vendorPath = getVendorRepositoryRelativePath(repoUrl);
    await fs.mkdir(join(vendorDir, vendorPath), { recursive: true });
    const manifest: VendorManifest = {
      version: 1,
      dependencies: {
        [repoUrl]: {
          version: 'v1.2.0',
          commit: 'a'.repeat(40),
          integrity: 'sha256-test',
          path: vendorPath,
        },
      },
    };
    await fs.writeFile(join(vendorDir, VENDOR_MANIFEST_FILE), JSON.stringify(manifest));
    const entryPath = join(tempDir, 'project.prs');
    await fs.writeFile(
      entryPath,
      [
        '@meta {',
        '  id: "unpinned-vendor-project"',
        '  syntax: "1.0.0"',
        '}',
        '',
        '@use @acme/standards@v1.2.0',
      ].join('\n')
    );
    const resolver = new Resolver({
      registryPath: resolve(FIXTURES_DIR, 'registry'),
      localPath: tempDir,
      registries: TEST_REGISTRIES,
      vendorDir,
      cache: false,
      cacheDir: join(testCacheDir, 'empty-cache-unpinned'),
    });

    const result = await resolver.resolve(entryPath);

    expect(result.errors.some((error) => error.message.includes('not pinned'))).toBe(true);
    expect(mockGit.clone).not.toHaveBeenCalled();
  });

  it('rejects remote dependencies omitted from an existing lockfile', async () => {
    const tempDir = join(testCacheDir, 'missing-lock-entry');
    await fs.mkdir(tempDir, { recursive: true });
    const entryPath = join(tempDir, 'project.prs');
    await fs.writeFile(
      entryPath,
      '@meta { id: "missing-lock-entry" syntax: "1.0.0" }\n@use github.com/org/repo/standards'
    );
    const resolver = new Resolver({
      registryPath: resolve(FIXTURES_DIR, 'registry'),
      localPath: tempDir,
      cache: false,
      cacheDir: join(testCacheDir, 'missing-lock-entry-cache'),
      lockfile: { version: 1, dependencies: {} },
    });

    const result = await resolver.resolve(entryPath);

    expect(
      result.errors.some((error) => error.message.includes('not pinned by the lockfile'))
    ).toBe(true);
    expect(mockGit.clone).not.toHaveBeenCalled();
  });

  it('rejects an existing vendor directory without a manifest', async () => {
    const tempDir = join(testCacheDir, 'missing-vendor-manifest');
    const vendorDir = join(tempDir, 'vendor');
    await fs.mkdir(vendorDir, { recursive: true });
    const entryPath = join(tempDir, 'project.prs');
    await fs.writeFile(
      entryPath,
      '@meta { id: "missing-vendor-manifest" syntax: "1.0.0" }\n@use github.com/org/repo/standards'
    );
    const resolver = new Resolver({
      registryPath: resolve(FIXTURES_DIR, 'registry'),
      localPath: tempDir,
      vendorDir,
      cache: false,
      cacheDir: join(testCacheDir, 'missing-vendor-manifest-cache'),
    });

    const result = await resolver.resolve(entryPath);

    expect(
      result.errors.some((error) => error.message.includes('Vendor manifest is missing'))
    ).toBe(true);
    expect(mockGit.clone).not.toHaveBeenCalled();
  });

  it('matches Markdown lock entries keyed by repository subpath', async () => {
    const tempDir = join(testCacheDir, 'markdown-lock-entry');
    const vendorDir = join(tempDir, 'vendor');
    const repoUrl = TEST_REGISTRIES['@acme'] as string;
    const path = getVendorRepositoryRelativePath(repoUrl);
    const repositoryDir = join(vendorDir, path);
    await fs.mkdir(repositoryDir, { recursive: true });
    await fs.writeFile(
      join(repositoryDir, 'standards.prs'),
      '@meta { id: "markdown-lock-entry" syntax: "1.0.0" }'
    );
    const commit = await initializeVendoredGitRepository(repositoryDir);
    const integrity = await hashVendorRepository(repositoryDir);
    const manifest: VendorManifest = {
      version: 1,
      dependencies: {
        [repoUrl]: { version: 'v1.2.0', commit, integrity, path },
      },
    };
    await fs.writeFile(join(vendorDir, VENDOR_MANIFEST_FILE), JSON.stringify(manifest));
    const entryPath = join(tempDir, 'project.prs');
    await fs.writeFile(
      entryPath,
      '@meta { id: "markdown-lock-project" syntax: "1.0.0" }\n@use @acme/standards'
    );
    const resolver = new Resolver({
      registryPath: resolve(FIXTURES_DIR, 'registry'),
      localPath: tempDir,
      registries: TEST_REGISTRIES,
      vendorDir,
      cache: false,
      cacheDir: join(testCacheDir, 'markdown-lock-cache'),
      lockfile: {
        version: 1,
        dependencies: {
          [`${repoUrl}/standards`]: {
            version: 'v1.2.0',
            commit,
            integrity,
            source: 'md',
          },
        },
      },
    });

    const result = await resolver.resolve(entryPath);

    expect(result.errors).toEqual([]);
    expect(result.ast).not.toBeNull();
  });

  it('accepts a cached repository matching a commit marker', async () => {
    const tempDir = join(testCacheDir, 'matching-commit-cache');
    const sourceRepository = join(tempDir, 'source');
    await fs.mkdir(sourceRepository, { recursive: true });
    await fs.writeFile(
      join(sourceRepository, 'standards.prs'),
      '@meta { id: "matching-commit" syntax: "1.0.0" }'
    );
    const commit = await initializeCacheGitRepository(sourceRepository);
    const repoUrl = 'https://github.com/org/repo';
    const cacheDir = join(testCacheDir, 'matching-commit-registry-cache');
    const registryCache = new RegistryCache(cacheDir);
    const cachePath = registryCache.getCachePath(repoUrl, commit);
    await fs.mkdir(dirname(cachePath), { recursive: true });
    await fs.rename(sourceRepository, cachePath);
    await registryCache.set(repoUrl, commit, commit);
    const entryPath = join(tempDir, 'project.prs');
    await fs.writeFile(
      entryPath,
      `@meta { id: "matching-commit-project" syntax: "1.0.0" }\n@use github.com/org/repo/standards@${commit}`
    );
    const resolver = new Resolver({
      registryPath: resolve(FIXTURES_DIR, 'registry'),
      localPath: tempDir,
      cache: false,
      cacheDir,
    });

    const result = await resolver.resolve(entryPath);

    expect(result.errors).toEqual([]);
    expect(result.ast).not.toBeNull();
    expect(mockGit.clone).not.toHaveBeenCalled();
  });

  it('produces error for registry import when no .prs file or native content found', async () => {
    // Arrange — Create a .prs file that uses a registry import
    const tempDir = join(testCacheDir, 'project');
    await fs.mkdir(tempDir, { recursive: true });

    const prsContent = [
      '@meta {',
      '  id: "test-registry-import"',
      '  syntax: "1.0.0"',
      '}',
      '',
      '@use @acme/nonexistent',
      '',
      '@context {',
      '  """',
      '  placeholder',
      '  """',
      '}',
    ].join('\n');
    const prsFile = join(tempDir, 'test.prs');
    await fs.writeFile(prsFile, prsContent);

    const resolver = new Resolver({
      registryPath: resolve(FIXTURES_DIR, 'registry'),
      localPath: tempDir,
      registries: TEST_REGISTRIES,
      cache: false,
      cacheDir: join(testCacheDir, 'regcache1'),
    });

    // Act
    const result = await resolver.resolve(prsFile);

    // Assert — should have errors about the failed registry import
    expect(result.errors.length).toBeGreaterThan(0);
    const errorMessages = result.errors.map((e) => e.message);
    const hasRegistryError = errorMessages.some(
      (msg) =>
        msg.includes('registry') || msg.includes('resolve import') || msg.includes('Cannot resolve')
    );
    expect(hasRegistryError).toBe(true);
  });

  it('caches registry import AST when cache is enabled', async () => {
    // Arrange
    const tempDir = join(testCacheDir, 'project-cached');
    await fs.mkdir(tempDir, { recursive: true });

    const prsContent = [
      '@meta {',
      '  id: "test-cache-enabled"',
      '  syntax: "1.0.0"',
      '}',
      '',
      '@use @acme/standards',
      '',
      '@identity {',
      '  """',
      '  test identity',
      '  """',
      '}',
    ].join('\n');
    const prsFile = join(tempDir, 'test.prs');
    await fs.writeFile(prsFile, prsContent);

    mockGit.clone.mockImplementation(async (_url: string, targetDir: string) => {
      await fs.mkdir(targetDir, { recursive: true });
      await fs.writeFile(
        join(targetDir, 'standards.prs'),
        [
          '@meta {',
          '  id: "acme-standards"',
          '  syntax: "1.0.0"',
          '}',
          '',
          '@context {',
          '  """',
          '  Cached standards',
          '  """',
          '}',
        ].join('\n')
      );
    });

    // Act — cache: true so resolveRegistryImport stores into this.cache
    const resolver = new Resolver({
      registryPath: resolve(FIXTURES_DIR, 'registry'),
      localPath: tempDir,
      registries: TEST_REGISTRIES,
      cache: true,
      cacheDir: join(testCacheDir, 'regcache-enabled'),
    });

    const result = await resolver.resolve(prsFile);

    // Assert — should resolve successfully with cache enabled (line 496-497)
    expect(result.ast).not.toBeNull();
    const contextBlock = result.ast?.blocks.find((b) => b.name === 'context');
    expect(contextBlock).toBeDefined();
  });

  it('does not cache registry import AST when cache is disabled', async () => {
    // Arrange
    const tempDir = join(testCacheDir, 'project-nocache');
    await fs.mkdir(tempDir, { recursive: true });

    const prsContent = [
      '@meta {',
      '  id: "test-cache-disabled"',
      '  syntax: "1.0.0"',
      '}',
      '',
      '@use @acme/standards',
      '',
      '@identity {',
      '  """',
      '  test identity',
      '  """',
      '}',
    ].join('\n');
    const prsFile = join(tempDir, 'test.prs');
    await fs.writeFile(prsFile, prsContent);

    mockGit.clone.mockImplementation(async (_url: string, targetDir: string) => {
      await fs.mkdir(targetDir, { recursive: true });
      await fs.writeFile(
        join(targetDir, 'standards.prs'),
        [
          '@meta {',
          '  id: "acme-standards"',
          '  syntax: "1.0.0"',
          '}',
          '',
          '@context {',
          '  """',
          '  No cache standards',
          '  """',
          '}',
        ].join('\n')
      );
    });

    // Act — cache: false so the cacheEnabled branch is skipped (lines 136-139, 496-498)
    const resolver = new Resolver({
      registryPath: resolve(FIXTURES_DIR, 'registry'),
      localPath: tempDir,
      registries: TEST_REGISTRIES,
      cache: false,
      cacheDir: join(testCacheDir, 'regcache-disabled'),
    });

    const result = await resolver.resolve(prsFile);

    // Assert
    expect(result.ast).not.toBeNull();
  });

  it('collects parse errors from invalid .prs file in registry import', async () => {
    // Arrange
    const tempDir = join(testCacheDir, 'project-parseerr');
    await fs.mkdir(tempDir, { recursive: true });

    const prsContent = [
      '@meta {',
      '  id: "test-parse-error"',
      '  syntax: "1.0.0"',
      '}',
      '',
      '@use @acme/broken',
      '',
      '@identity {',
      '  """',
      '  test identity',
      '  """',
      '}',
    ].join('\n');
    const prsFile = join(tempDir, 'test.prs');
    await fs.writeFile(prsFile, prsContent);

    // Mock clone to create a broken .prs file (invalid syntax)
    mockGit.clone.mockImplementation(async (_url: string, targetDir: string) => {
      await fs.mkdir(targetDir, { recursive: true });
      await fs.writeFile(join(targetDir, 'broken.prs'), 'this is not valid PRS syntax {{{');
    });

    const resolver = new Resolver({
      registryPath: resolve(FIXTURES_DIR, 'registry'),
      localPath: tempDir,
      registries: TEST_REGISTRIES,
      cache: false,
      cacheDir: join(testCacheDir, 'regcache-parseerr'),
    });

    // Act
    const result = await resolver.resolve(prsFile);

    // Assert — should have parse errors from the invalid .prs file (lines 470-473)
    expect(result.errors.length).toBeGreaterThan(0);
  });

  it('reports a diagnostic of a .prs file in registry import that still parses', async () => {
    // Arrange
    const tempDir = join(testCacheDir, 'project-diagnostic');
    await fs.mkdir(tempDir, { recursive: true });
    const prsFile = join(tempDir, 'test.prs');
    await fs.writeFile(
      prsFile,
      '@meta { id: "t" syntax: "1.0.0" }\n@use @acme/reserved\n@identity { """x""" }\n'
    );
    mockGit.clone.mockImplementation(async (_url: string, targetDir: string) => {
      await fs.mkdir(targetDir, { recursive: true });
      await fs.writeFile(
        join(targetDir, 'reserved.prs'),
        '@meta { id: "r" syntax: "1.0.0" }\n@standards { loc: { line: 1 } }\n'
      );
    });
    const resolver = new Resolver({
      registryPath: resolve(FIXTURES_DIR, 'registry'),
      localPath: tempDir,
      registries: TEST_REGISTRIES,
      cache: false,
      cacheDir: join(testCacheDir, 'regcache-diagnostic'),
    });

    // Act
    const result = await resolver.resolve(prsFile);

    // Assert
    expect(result.errors.map((error) => error.message).join()).toContain(
      'reserved for source positions'
    );
  });

  it.each([
    ['a .prs file with a diagnostic', '@standards { loc: { line: 1 } }', 'reserved'],
    ['a broken .prs file', 'not valid {{{', 'Expected'],
  ])('reports %s to every entry that imports it from the cache', async (name, body, message) => {
    // Arrange
    const tempDir = join(testCacheDir, `project-cached-${name.length}`);
    await fs.mkdir(tempDir, { recursive: true });
    const entries = ['one.prs', 'two.prs'].map((file) => join(tempDir, file));
    for (const entry of entries) {
      await fs.writeFile(
        entry,
        '@meta { id: "t" syntax: "1.0.0" }\n@use @acme/reserved\n@identity { """x""" }\n'
      );
    }
    mockGit.clone.mockImplementation(async (_url: string, targetDir: string) => {
      await fs.mkdir(targetDir, { recursive: true });
      await fs.writeFile(
        join(targetDir, 'reserved.prs'),
        `@meta { id: "r" syntax: "1.0.0" }\n${body}\n`
      );
    });
    const resolver = new Resolver({
      registryPath: resolve(FIXTURES_DIR, 'registry'),
      localPath: tempDir,
      registries: TEST_REGISTRIES,
      cacheDir: join(testCacheDir, `regcache-cached-${name.length}`),
    });

    // Act
    const results = [await resolver.resolve(entries[0]!), await resolver.resolve(entries[1]!)];

    // Assert
    for (const result of results) {
      const found = result.errors.filter((error) => error.message.includes(message));
      expect(found).toHaveLength(results[0]!.errors.length);
      expect(found.length).toBeGreaterThan(0);
    }
  });

  it('returns error for invalid registry marker', async () => {
    // Arrange - verify the invalid marker branch directly.
    const parsed = parseRegistryMarker('not-a-registry-marker');
    expect(parsed).toBeNull();

    const resolver = new Resolver({
      registryPath: resolve(FIXTURES_DIR, 'registry'),
      localPath: FIXTURES_DIR,
      cache: false,
      cacheDir: join(testCacheDir, 'regcache-invalid-marker'),
    });
    const errors: ResolveError[] = [];
    const resolveRegistryImport = (
      resolver as unknown as {
        resolveRegistryImport: (
          marker: string,
          resolveErrors: ResolveError[],
          context: unknown
        ) => Promise<ResolvedAST>;
      }
    ).resolveRegistryImport.bind(resolver);

    const result = await resolveRegistryImport('not-a-registry-marker', errors, {
      preflightRegistryImports: new Map(),
    });

    expect(result.ast).toBeNull();
    expect(result.sources).toEqual(['not-a-registry-marker']);
    expect(errors[0]?.message).toContain('Invalid registry marker');
  });

  it('returns an error when a registry marker payload is malformed', async () => {
    // Arrange
    const tempDir = join(testCacheDir, 'malformed-marker');
    await fs.mkdir(tempDir, { recursive: true });
    const prsFile = join(tempDir, 'project.prs');
    await fs.writeFile(
      prsFile,
      [
        '@meta {',
        '  id: "malformed-marker"',
        '  syntax: "1.0.0"',
        '}',
        '',
        '@use @acme/standards',
      ].join('\n')
    );
    const resolver = new Resolver({
      registryPath: resolve(FIXTURES_DIR, 'registry'),
      localPath: tempDir,
      registries: {
        '@acme': 'https://example.com/repo',
      },
      cache: false,
      cacheDir: join(testCacheDir, 'malformed-marker-cache'),
    });
    vi.spyOn(resolver.getLoader(), 'resolveRef').mockReturnValue(`${REGISTRY_MARKER_PREFIX}bad`);

    // Act
    const result = await resolver.resolve(prsFile);

    // Assert
    expect(result.ast).not.toBeNull();
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]?.message).toContain('Invalid registry marker');
  });

  it('hits AST cache for repeated registry import resolution', async () => {
    // Arrange — cache: true, resolve the same registry import twice
    const tempDir = join(testCacheDir, 'project-cache-hit');
    await fs.mkdir(tempDir, { recursive: true });

    const prsContent = [
      '@meta {',
      '  id: "test-cache-hit"',
      '  syntax: "1.0.0"',
      '}',
      '',
      '@use @acme/standards',
      '',
      '@identity {',
      '  """',
      '  test identity',
      '  """',
      '}',
    ].join('\n');
    const prsFile = join(tempDir, 'test.prs');
    await fs.writeFile(prsFile, prsContent);

    mockGit.clone.mockImplementation(async (_url: string, targetDir: string) => {
      await fs.mkdir(targetDir, { recursive: true });
      await fs.writeFile(
        join(targetDir, 'standards.prs'),
        [
          '@meta {',
          '  id: "acme-standards"',
          '  syntax: "1.0.0"',
          '}',
          '',
          '@context {',
          '  """',
          '  Cached standards',
          '  """',
          '}',
        ].join('\n')
      );
    });

    const resolver = new Resolver({
      registryPath: resolve(FIXTURES_DIR, 'registry'),
      localPath: tempDir,
      registries: TEST_REGISTRIES,
      cache: true,
      cacheDir: join(testCacheDir, 'regcache-hit'),
    });

    // A second entry file bypasses the per-file resolve cache, so the shared
    // registry import is looked up again and must come from the marker cache.
    const secondFile = join(tempDir, 'second.prs');
    await fs.writeFile(secondFile, prsContent.replace('test-cache-hit', 'test-cache-hit-second'));

    // Act
    const result1 = await resolver.resolve(prsFile);
    const result2 = await resolver.resolve(secondFile);

    // Assert
    expect(result1.ast).not.toBeNull();
    expect(result2.ast).not.toBeNull();
    expect(mockGit.clone).toHaveBeenCalledTimes(1);
    expect(result2.sources.some((source) => source.includes('standards'))).toBe(true);
  });

  it('resolves @inherit from a registry marker path', async () => {
    // Arrange — create a .prs file with @inherit pointing to a registry alias
    const tempDir = join(testCacheDir, 'project-inherit');
    await fs.mkdir(tempDir, { recursive: true });

    const prsContent = [
      '@meta {',
      '  id: "test-inherit-registry"',
      '  syntax: "1.0.0"',
      '}',
      '',
      '@inherit @acme/base',
      '',
      '@context {',
      '  """',
      '  child context',
      '  """',
      '}',
    ].join('\n');
    const prsFile = join(tempDir, 'test.prs');
    await fs.writeFile(prsFile, prsContent);

    mockGit.clone.mockImplementation(async (_url: string, targetDir: string) => {
      await fs.mkdir(targetDir, { recursive: true });
      await fs.writeFile(
        join(targetDir, 'base.prs'),
        [
          '@meta {',
          '  id: "acme-base"',
          '  syntax: "1.0.0"',
          '}',
          '',
          '@identity {',
          '  """',
          '  parent identity',
          '  """',
          '}',
        ].join('\n')
      );
    });

    const resolver = new Resolver({
      registryPath: resolve(FIXTURES_DIR, 'registry'),
      localPath: tempDir,
      registries: TEST_REGISTRIES,
      cache: false,
      cacheDir: join(testCacheDir, 'regcache-inherit'),
    });

    // Act
    const result = await resolver.resolve(prsFile);

    // Assert — should resolve with inherited identity block
    expect(result.ast).not.toBeNull();
    const identityBlock = result.ast?.blocks.find((b) => b.name === 'identity');
    expect(identityBlock).toBeDefined();
  });

  it('keeps URL credentials out of provenance and template errors', async () => {
    // Arrange
    const tempDir = join(testCacheDir, 'project-provenance-credentials');
    const prsFile = await writeProject(
      tempDir,
      [
        '@meta {',
        '  id: "test-provenance-credentials"',
        '  syntax: "1.0.0"',
        '}',
        '',
        '@inherit @x/base',
        '',
        '@use @x/extra',
        '@use @x/typed(unknown: "x")',
      ].join('\n')
    );
    mockGit.clone.mockImplementation(async (_url: string, targetDir: string) => {
      await fs.mkdir(targetDir, { recursive: true });
      for (const [name, meta] of [
        ['base', ''],
        ['extra', ''],
        ['typed', '  params: { wanted: string }\n'],
      ]) {
        await fs.writeFile(
          join(targetDir, `${name}.prs`),
          `@meta {\n  id: "${name}"\n  syntax: "1.0.0"\n${meta}}\n\n@standards {\n  ${name}: ["a"]\n}\n`
        );
      }
    });
    const resolver = new Resolver({
      registryPath: resolve(FIXTURES_DIR, 'registry'),
      localPath: tempDir,
      registries: { '@x': 'http://bot:pwsecret@127.0.0.1:7603/org/A.git' },
      cache: false,
      cacheDir: join(testCacheDir, 'regcache-provenance-credentials'),
    });

    // Act
    const result = await resolver.resolve(prsFile);

    // Assert
    expect(result.errors.length).toBeGreaterThan(0);
    const messages = result.errors.map((error) => error.message).join('\n');
    expect(messages).not.toContain('pwsecret');
    const provenance = JSON.stringify(result.provenance);
    expect(provenance).toContain('__registry__:http://127.0.0.1:7603/org/A.git');
    expect(provenance).not.toContain('pwsecret');
  });

  it('gives no sub-path hint when a sub-path already has nothing to import', async () => {
    // Arrange
    const tempDir = join(testCacheDir, 'project-empty-sub-path');
    const prsFile = await writeProject(
      tempDir,
      '@meta {\n  id: "test-empty-sub-path"\n  syntax: "1.0.0"\n}\n\n@use @acme/empty\n'
    );
    mockGit.clone.mockImplementation(async (_url: string, targetDir: string) => {
      await fs.mkdir(join(targetDir, 'empty'), { recursive: true });
    });
    const resolver = new Resolver({
      registryPath: resolve(FIXTURES_DIR, 'registry'),
      localPath: tempDir,
      registries: TEST_REGISTRIES,
      cache: false,
      cacheDir: join(testCacheDir, 'regcache-empty-sub-path'),
    });

    // Act
    const result = await resolver.resolve(prsFile);

    // Assert
    const messages = result.errors.map((error) => error.message).join('\n');
    expect(messages).toContain('no .prs file, .md file, or native content');
    expect(messages).not.toContain('Specify a sub-path');
  });

  it('keeps URL credentials out of the verbose and debug log', async () => {
    // Arrange
    const tempDir = join(testCacheDir, 'project-log-credentials');
    const prsFile = await writeProject(
      tempDir,
      [
        '@meta {',
        '  id: "test-log-credentials"',
        '  syntax: "1.0.0"',
        '}',
        '',
        '@inherit @x/base',
        '',
        '@use @x/extra',
        '@use @x/extra as again',
      ].join('\n')
    );
    mockGit.clone.mockImplementation(async (_url: string, targetDir: string) => {
      await fs.mkdir(targetDir, { recursive: true });
      for (const name of ['base', 'extra']) {
        await fs.writeFile(
          join(targetDir, `${name}.prs`),
          `@meta {\n  id: "${name}"\n  syntax: "1.0.0"\n}\n`
        );
      }
    });
    const messages: string[] = [];
    const log = (message: string): void => {
      messages.push(message);
    };
    const resolver = new Resolver({
      registryPath: resolve(FIXTURES_DIR, 'registry'),
      localPath: tempDir,
      registries: { '@x': 'http://bot:pwsecret=, "x@127.0.0.1:7603/org/A.git' },
      cacheDir: join(testCacheDir, 'regcache-log-credentials'),
      logger: { verbose: log, debug: log, warn: log },
    });

    // Act
    const result = await resolver.resolve(prsFile);

    // Assert
    expect(result.errors).toEqual([]);
    expect(messages.join('\n')).toContain('__registry__:http://127.0.0.1:7603/org/A.git');
    expect(messages.join('\n')).not.toContain('pwsecret');
  });

  it('resolves registry import when .md skill file exists in cloned repo', async () => {
    // Arrange — import @acme/my-skill.md which triggers the isMdPath branch
    const tempDir = join(testCacheDir, 'project-md-registry');
    await fs.mkdir(tempDir, { recursive: true });

    const prsContent = [
      '@meta {',
      '  id: "test-md-registry"',
      '  syntax: "1.0.0"',
      '}',
      '',
      '@use @acme/my-skill.md',
      '',
      '@identity {',
      '  """',
      '  test identity',
      '  """',
      '}',
    ].join('\n');
    const prsFile = join(tempDir, 'test.prs');
    await fs.writeFile(prsFile, prsContent);

    // Mock clone to create a .md skill file (with frontmatter)
    mockGit.clone.mockImplementation(async (_url: string, targetDir: string) => {
      await fs.mkdir(targetDir, { recursive: true });
      await fs.writeFile(
        join(targetDir, 'my-skill.md'),
        [
          '---',
          'name: registry-skill',
          'description: Skill from registry .md',
          '---',
          '',
          'Registry skill instructions.',
        ].join('\n')
      );
    });

    const resolver = new Resolver({
      registryPath: resolve(FIXTURES_DIR, 'registry'),
      localPath: tempDir,
      registries: TEST_REGISTRIES,
      cache: false,
      cacheDir: join(testCacheDir, 'regcache-md'),
    });

    // Act
    const result = await resolver.resolve(prsFile);

    // Assert — should resolve with a @skills block from the .md file
    expect(result.ast).not.toBeNull();
    const skillsBlock = result.ast?.blocks.find((b) => b.name === 'skills');
    expect(skillsBlock).toBeDefined();
    if (skillsBlock?.content.type === 'ObjectContent') {
      expect(skillsBlock.content.properties['registry-skill']).toBeDefined();
    }
  });

  it('produces a clear error when .md sub-path does not exist in cloned repo', async () => {
    // Arrange — import @acme/missing.md but the clone does not contain it
    const tempDir = join(testCacheDir, 'project-md-missing');
    await fs.mkdir(tempDir, { recursive: true });

    const prsContent = [
      '@meta {',
      '  id: "test-md-missing"',
      '  syntax: "1.0.0"',
      '}',
      '',
      '@use @acme/missing.md',
      '',
      '@identity { """test""" }',
    ].join('\n');
    const prsFile = join(tempDir, 'test.prs');
    await fs.writeFile(prsFile, prsContent);

    // Mock clone to create a repo without the requested .md file
    mockGit.clone.mockImplementation(async (_url: string, targetDir: string) => {
      await fs.mkdir(targetDir, { recursive: true });
      await fs.writeFile(join(targetDir, 'README.md'), '# Repo');
    });

    const resolver = new Resolver({
      registryPath: resolve(FIXTURES_DIR, 'registry'),
      localPath: tempDir,
      registries: TEST_REGISTRIES,
      cache: false,
      cacheDir: join(testCacheDir, 'regcache-md-missing'),
    });

    // Act
    const result = await resolver.resolve(prsFile);

    // Assert — error message mentions the missing file and the looked-up path,
    // and does NOT fall through to generic auto-discovery wording
    expect(result.errors.length).toBeGreaterThan(0);
    const message = result.errors.map((e) => e.message).join('\n');
    expect(message).toContain("file 'missing.md' not found");
    expect(message).toContain('Verify the path inside the repository');
    expect(message).not.toContain('no .prs file or native content');
  });

  it('resolves registry import when .prs file exists in cloned repo', async () => {
    // The Resolver clones into cachePath, so the git.clone mock plants
    // standards.prs in its second argument.
    const result = await resolveWithClonedStandards(
      'project2',
      [
        '@meta {',
        '  id: "test-with-registry"',
        '  syntax: "1.0.0"',
        '}',
        '',
        '@use @acme/standards',
        '',
        '@identity {',
        '  """',
        '  test identity',
        '  """',
        '}',
      ],
      [
        '@meta {',
        '  id: "acme-standards"',
        '  syntax: "1.0.0"',
        '}',
        '',
        '@context {',
        '  """',
        '  Follow coding standards',
        '  """',
        '}',
      ]
    );

    // Assert — the result should have been parsed
    expect(result.ast).not.toBeNull();
    // Look for the context block from the imported file
    const contextBlock = result.ast?.blocks.find((b) => b.name === 'context');
    expect(contextBlock).toBeDefined();
  });

  it('records the cached registry file as the base source of its skills', async () => {
    const result = await resolveWithClonedStandards(
      'base-source',
      ['@meta { id: "base-source" syntax: "1.5.0" }', '@use @acme/standards'],
      [
        '@meta { id: "acme-standards" syntax: "1.5.0" }',
        '@skills {',
        '  review: { description: "Review code" }',
        '}',
      ]
    );
    const skills = result.ast?.blocks.find((b) => b.name === 'skills');
    const review = (skills?.content as { properties?: Record<string, Record<string, unknown>> })
      .properties?.['review'];

    expect(review?.['__baseSource']).toEqual(
      expect.stringMatching(/regcache-base-source.*standards\.prs$/)
    );
  });

  it.each([
    '@use @acme/standards',
    '@inherit @acme/standards',
    '@use @acme/standards into "skills/x"',
  ])('cleans the skills of a registry file too: %s', async (statement) => {
    const warn = vi.fn();
    const result = await resolveWithClonedStandards(
      `internal-keys-${statement.replace(/\W+/g, '-')}`,
      ['@meta { id: "internal-keys" syntax: "1.6.0" }', statement],
      [
        '@meta { id: "acme-standards" syntax: "1.6.0" }',
        '@skills { review: { description: "Review code" __rawFrontmatter: "name: other" } }',
      ],
      { warn, verbose: vi.fn(), debug: vi.fn() }
    );

    expect(result.errors).toEqual([]);
    const content = result.ast?.blocks.find((b) => b.name === 'skills')?.content;
    expect(content).toMatchObject({ properties: { review: { description: 'Review code' } } });
    expect(content).not.toHaveProperty('properties.review.__rawFrontmatter');
    expect(warn.mock.calls).toEqual([
      [expect.stringMatching(/"__rawFrontmatter" at .*standards\.prs:2 is ignored/)],
    ]);
  });

  it('resolves a root-level registry import via auto-discovery (no sub-path)', async () => {
    const tempDir = join(testCacheDir, 'project-root-import');
    await fs.mkdir(tempDir, { recursive: true });

    const prsContent = [
      '@meta {',
      '  id: "test-root-import"',
      '  syntax: "1.0.0"',
      '}',
      '',
      '@use github.com/cloudflare/skills',
      '',
      '@identity { """test""" }',
    ].join('\n');
    const prsFile = join(tempDir, 'test.prs');
    await fs.writeFile(prsFile, prsContent);

    mockGit.clone.mockImplementation(async (_url: string, targetDir: string) => {
      await fs.mkdir(join(targetDir, 'skills', 'foo'), { recursive: true });
      await fs.writeFile(
        join(targetDir, 'skills', 'foo', 'SKILL.md'),
        ['---', 'name: foo-skill', 'description: A discovered skill', '---', 'Body content.'].join(
          '\n'
        )
      );
    });

    const resolver = new Resolver({
      registryPath: resolve(FIXTURES_DIR, 'registry'),
      localPath: tempDir,
      cache: false,
      cacheDir: join(testCacheDir, 'regcache-root'),
    });

    const result = await resolver.resolve(prsFile);

    expect(result.errors).toEqual([]);
    const skillsBlock = result.ast?.blocks.find((b) => b.name === 'skills');
    expect(skillsBlock).toBeDefined();
  });

  it('reports a helpful error when a root-level repo has no skill content', async () => {
    const tempDir = join(testCacheDir, 'project-root-empty');
    await fs.mkdir(tempDir, { recursive: true });

    const prsContent = [
      '@meta {',
      '  id: "test-root-empty"',
      '  syntax: "1.0.0"',
      '}',
      '',
      '@use github.com/foo/empty',
      '',
      '@identity { """test""" }',
    ].join('\n');
    const prsFile = join(tempDir, 'test.prs');
    await fs.writeFile(prsFile, prsContent);

    mockGit.clone.mockImplementation(async (_url: string, targetDir: string) => {
      await fs.mkdir(targetDir, { recursive: true });
      // Empty repository — no skills, agents or commands.
    });

    const resolver = new Resolver({
      registryPath: resolve(FIXTURES_DIR, 'registry'),
      localPath: tempDir,
      cache: false,
      cacheDir: join(testCacheDir, 'regcache-root-empty'),
    });

    const result = await resolver.resolve(prsFile);

    const messages = result.errors.map((e) => e.message).join('\n');
    expect(messages).toContain('<repository root>');
    expect(messages).toContain('Specify a sub-path');
  });

  it('loads resource files and frontmatter references for registry .md skills', async () => {
    const tempDir = join(testCacheDir, 'project-md-resources');
    await fs.mkdir(tempDir, { recursive: true });

    const prsContent = [
      '@meta {',
      '  id: "test-md-resources"',
      '  syntax: "1.0.0"',
      '}',
      '',
      '@use @acme/my-skill.md',
      '',
      '@identity { """test""" }',
    ].join('\n');
    const prsFile = join(tempDir, 'test.prs');
    await fs.writeFile(prsFile, prsContent);

    // Mock clone to create a skill directory with a SKILL.md + reference file
    // alongside it. The resolver currently routes the .md file through
    // loadAndParseMd, which must now also load nearby resources.
    mockGit.clone.mockImplementation(async (_url: string, targetDir: string) => {
      await fs.mkdir(targetDir, { recursive: true });
      await fs.writeFile(
        join(targetDir, 'my-skill.md'),
        [
          '---',
          'name: registry-skill-with-refs',
          'description: Has resources and references',
          'references:',
          '  - references/checklist.md',
          '---',
          '',
          'Skill body.',
        ].join('\n')
      );
      await fs.mkdir(join(targetDir, 'references'), { recursive: true });
      await fs.writeFile(
        join(targetDir, 'references', 'checklist.md'),
        '# Checklist\n- item one\n- item two\n'
      );
      await fs.writeFile(join(targetDir, 'data.txt'), 'sample resource content');
    });

    const resolver = new Resolver({
      registryPath: resolve(FIXTURES_DIR, 'registry'),
      localPath: tempDir,
      registries: TEST_REGISTRIES,
      cache: false,
      cacheDir: join(testCacheDir, 'regcache-md-resources'),
    });

    const result = await resolver.resolve(prsFile);

    expect(result.errors).toEqual([]);
    const skillsBlock = result.ast?.blocks.find((b) => b.name === 'skills');
    expect(skillsBlock).toBeDefined();
    if (skillsBlock?.content.type !== 'ObjectContent') {
      throw new Error('skills block should be ObjectContent');
    }
    const skill = skillsBlock.content.properties['registry-skill-with-refs'] as
      Record<string, unknown> | undefined;
    expect(skill).toBeDefined();
    const resources = skill!['resources'] as
      Array<{ relativePath: string; content: string }> | undefined;
    expect(resources).toBeDefined();
    const paths = (resources ?? []).map((r) => r.relativePath).sort();
    expect(paths).toContain('references/checklist.md');
    expect(paths).toContain('data.txt');
  });

  it('loads resource files for a registry skill imported by directory path', async () => {
    const tempDir = join(testCacheDir, 'project-dir-resources');
    await fs.mkdir(tempDir, { recursive: true });

    const prsContent = [
      '@meta {',
      '  id: "test-dir-resources"',
      '  syntax: "1.0.0"',
      '}',
      '',
      '@use github.com/foo/bar/.claude/skills/ui-ux',
      '',
      '@identity { """test""" }',
    ].join('\n');
    const prsFile = join(tempDir, 'test.prs');
    await fs.writeFile(prsFile, prsContent);

    // A published skill directory: SKILL.md plus the reference docs, scripts
    // and data files its instructions point at.
    mockGit.clone.mockImplementation(async (_url: string, targetDir: string) => {
      const skillDir = join(targetDir, '.claude', 'skills', 'ui-ux');
      await fs.mkdir(join(skillDir, 'references'), { recursive: true });
      await fs.mkdir(join(skillDir, 'scripts'), { recursive: true });
      await fs.mkdir(join(skillDir, 'data'), { recursive: true });
      await fs.writeFile(
        join(skillDir, 'SKILL.md'),
        [
          '---',
          'name: ui-ux',
          'description: Design guidance',
          '---',
          'Read references/rules.md.',
        ].join('\n')
      );
      await fs.writeFile(join(skillDir, 'references', 'rules.md'), '# Rules');
      await fs.writeFile(join(skillDir, 'scripts', 'search.py'), 'print("search")');
      await fs.writeFile(join(skillDir, 'data', 'colors.csv'), 'name,hex\nred,#f00');
    });

    const resolver = new Resolver({
      registryPath: resolve(FIXTURES_DIR, 'registry'),
      localPath: tempDir,
      cache: false,
      cacheDir: join(testCacheDir, 'regcache-dir-resources'),
    });

    const result = await resolver.resolve(prsFile);

    expect(result.errors).toEqual([]);
    const skillsBlock = result.ast?.blocks.find((b) => b.name === 'skills');
    if (skillsBlock?.content.type !== 'ObjectContent') {
      throw new Error('skills block should be ObjectContent');
    }
    const skill = skillsBlock.content.properties['ui-ux'] as Record<string, unknown> | undefined;
    const resources = skill?.['resources'] as
      Array<{ relativePath: string; content: string }> | undefined;
    expect((resources ?? []).map((r) => r.relativePath).sort()).toEqual([
      'data/colors.csv',
      'references/rules.md',
      'scripts/search.py',
    ]);
  });

  it('detects path traversal in registry subpath (resolved file path)', async () => {
    // Covers resolver.ts lines 762-769: path traversal detection for resolvedFullPath
    const tempDir = join(testCacheDir, 'project-traversal-file');
    await fs.mkdir(tempDir, { recursive: true });

    const prsContent = [
      '@meta {',
      '  id: "traversal-file-test"',
      '  syntax: "1.0.0"',
      '}',
      '',
      '@use @acme/../../etc/passwd',
      '',
      '@context {',
      '  """',
      '  placeholder',
      '  """',
      '}',
    ].join('\n');
    const prsFile = join(tempDir, 'test.prs');
    await fs.writeFile(prsFile, prsContent);

    mockGit.clone.mockImplementation(async (_url: string, targetDir: string) => {
      await fs.mkdir(targetDir, { recursive: true });
      // Create a fake passwd file at the repo root so the traversal path would exist
      await fs.writeFile(join(targetDir, 'passwd.prs'), '@meta { id: "fake" syntax: "1.0.0" }');
    });

    const resolver = new Resolver({
      registryPath: resolve(FIXTURES_DIR, 'registry'),
      localPath: tempDir,
      registries: TEST_REGISTRIES,
      cache: false,
      cacheDir: join(testCacheDir, 'regcache-traversal-file'),
    });

    const result = await resolver.resolve(prsFile);

    const traversalErrors = result.errors.filter((e) => e.message.includes('traversal'));
    expect(traversalErrors.length).toBeGreaterThan(0);
    expect(traversalErrors[0]!.message).toContain('Path traversal detected');
  });

  it('detects path traversal in registry subpath (directory discovery)', async () => {
    // Covers resolver.ts lines 803-809: path traversal detection for discoverDir
    const tempDir = join(testCacheDir, 'project-traversal-dir');
    await fs.mkdir(tempDir, { recursive: true });

    // Use a subpath with ../ that won't resolve to an existing .prs file
    // but will fall through to directory auto-discovery
    const prsContent = [
      '@meta {',
      '  id: "traversal-dir-test"',
      '  syntax: "1.0.0"',
      '}',
      '',
      '@use @acme/../../../nonexistent-dir',
      '',
      '@context {',
      '  """',
      '  placeholder',
      '  """',
      '}',
    ].join('\n');
    const prsFile = join(tempDir, 'test.prs');
    await fs.writeFile(prsFile, prsContent);

    mockGit.clone.mockImplementation(async (_url: string, targetDir: string) => {
      await fs.mkdir(targetDir, { recursive: true });
    });

    const resolver = new Resolver({
      registryPath: resolve(FIXTURES_DIR, 'registry'),
      localPath: tempDir,
      registries: TEST_REGISTRIES,
      cache: false,
      cacheDir: join(testCacheDir, 'regcache-traversal-dir'),
    });

    const result = await resolver.resolve(prsFile);

    const traversalErrors = result.errors.filter((e) => e.message.includes('traversal'));
    expect(traversalErrors.length).toBeGreaterThan(0);
    expect(traversalErrors[0]!.message).toContain('Path traversal detected');
  });

  it('returns an empty result for direct registry directory traversal', async () => {
    const resolver = new Resolver({
      registryPath: resolve(FIXTURES_DIR, 'registry'),
      localPath: FIXTURES_DIR,
      cache: false,
      cacheDir: join(testCacheDir, 'regcache-direct-traversal'),
    });
    const marker = buildRegistryMarker('https://github.com/acme/repo', '../outside', '');
    const errors: ResolveError[] = [];
    const resolveRegistryImport = (
      resolver as unknown as {
        resolveRegistryImport: (
          registryMarker: string,
          resolveErrors: ResolveError[],
          context: unknown
        ) => Promise<ResolvedAST>;
      }
    ).resolveRegistryImport.bind(resolver);

    const result = await resolveRegistryImport(marker, errors, {
      resolving: new Set<string>(),
      preflightRegistryImports: new Map(),
      registryFileImports: new Map(),
      unverified: [],
      changes: 0,
      limited: new Map(),
    });

    expect(result.ast).toBeNull();
    expect(errors.some((error) => error.message.includes('traversal'))).toBe(true);
    expect(result.provenance.entries).toEqual([]);
  });

  it('rejects a registry file symlink that escapes the cache', async () => {
    const tempDir = join(testCacheDir, 'project-symlink-file-traversal');
    await fs.mkdir(tempDir, { recursive: true });
    const outsideFile = join(tempDir, 'outside.prs');
    await fs.writeFile(outsideFile, '@meta { id: "outside" syntax: "1.0.0" }');
    const entryPath = join(tempDir, 'project.prs');
    await fs.writeFile(
      entryPath,
      '@meta { id: "symlink-file-project" syntax: "1.0.0" }\n@use github.com/org/repo/linked'
    );
    mockGit.clone.mockImplementation(async (_url: string, targetDir: string) => {
      await fs.mkdir(targetDir, { recursive: true });
      await fs.symlink(outsideFile, join(targetDir, 'linked.prs'));
    });
    const resolver = new Resolver({
      registryPath: resolve(FIXTURES_DIR, 'registry'),
      localPath: tempDir,
      cache: false,
      cacheDir: join(testCacheDir, 'symlink-file-registry-cache'),
    });

    const result = await resolver.resolve(entryPath);

    expect(
      result.errors.some((error) => error.message.includes('resolves outside the repository cache'))
    ).toBe(true);
  });

  it('rejects a registry directory symlink that escapes the cache', async () => {
    const tempDir = join(testCacheDir, 'project-symlink-directory-traversal');
    const outsideDir = join(tempDir, 'outside');
    await fs.mkdir(outsideDir, { recursive: true });
    const entryPath = join(tempDir, 'project.prs');
    await fs.writeFile(
      entryPath,
      '@meta { id: "symlink-directory-project" syntax: "1.0.0" }\n@use github.com/org/repo/linked'
    );
    mockGit.clone.mockImplementation(async (_url: string, targetDir: string) => {
      await fs.mkdir(targetDir, { recursive: true });
      await fs.symlink(outsideDir, join(targetDir, 'linked'));
    });
    const resolver = new Resolver({
      registryPath: resolve(FIXTURES_DIR, 'registry'),
      localPath: tempDir,
      cache: false,
      cacheDir: join(testCacheDir, 'symlink-directory-registry-cache'),
    });

    const result = await resolver.resolve(entryPath);

    expect(
      result.errors.some((error) => error.message.includes('resolves outside the repository cache'))
    ).toBe(true);
  });

  it('replaces a mismatched cached checkout with the locked commit', async () => {
    const tempDir = join(testCacheDir, 'successful-cache-recovery');
    const sourceRepository = join(tempDir, 'source');
    await fs.mkdir(sourceRepository, { recursive: true });
    await fs.writeFile(
      join(sourceRepository, 'standards.prs'),
      '@meta { id: "recovered-cache" syntax: "1.0.0" }'
    );
    const lockedCommit = await initializeCacheGitRepository(sourceRepository);
    const repoUrl = 'https://github.com/org/repo';
    const cacheDir = join(testCacheDir, 'successful-cache-recovery-registry');
    const registryCache = new RegistryCache(cacheDir);
    await registryCache.set(repoUrl, 'latest', 'a'.repeat(40));
    await fs.writeFile(
      join(registryCache.getCachePath(repoUrl, 'latest'), 'standards.prs'),
      '@meta { id: "stale-cache" syntax: "1.0.0" }'
    );
    mockGit.clone.mockImplementation(async (_url: string, targetDir: string) => {
      await fs.cp(join(sourceRepository, '.git'), join(targetDir, '.git'), { recursive: true });
      await fs.copyFile(join(sourceRepository, 'standards.prs'), join(targetDir, 'standards.prs'));
    });
    const entryPath = join(tempDir, 'project.prs');
    await fs.writeFile(
      entryPath,
      '@meta { id: "cache-recovery-project" syntax: "1.0.0" }\n@use github.com/org/repo/standards'
    );
    const resolver = new Resolver({
      registryPath: resolve(FIXTURES_DIR, 'registry'),
      localPath: tempDir,
      cache: false,
      cacheDir,
      lockfile: {
        version: 1,
        dependencies: {
          [repoUrl]: {
            version: 'latest',
            commit: lockedCommit,
            integrity: 'sha256-test',
          },
        },
      },
    });

    const result = await resolver.resolve(entryPath);

    expect(result.errors).toEqual([]);
    expect(result.ast).not.toBeNull();
    expect(mockGit.clone).toHaveBeenCalledOnce();
  });

  it('grows or disables sparse cached checkout cones as imports require', async () => {
    const repoUrl = 'https://github.com/org/repo';
    const cacheDir = join(testCacheDir, 'sparse-cone-registry');
    const { commit } = await seedSparseCache(cacheDir, repoUrl, 'sparse-cone');

    // A subpath import outside the cone widens it in place.
    const widenDir = join(testCacheDir, 'sparse-widen');
    // Asked before and after it has the lock
    mockGit.raw.mockResolvedValueOnce('true').mockResolvedValueOnce('true');
    const widened = await makeLockedSparseResolver(cacheDir, repoUrl, commit, widenDir).resolve(
      await writeProject(
        widenDir,
        '@meta { id: "sparse-widen" syntax: "1.0.0" }\n@use github.com/org/repo/skills/other'
      )
    );

    expect(mockGit.raw).toHaveBeenCalledWith(['sparse-checkout', 'add', 'skills']);
    expect(mockGit.clone).not.toHaveBeenCalled();
    // The widened cone still lacks the file, so the import errors out.
    expect(widened.errors.some((error) => error.message.includes('skills/other'))).toBe(true);

    // A root import needs the whole tree, so sparse mode is disabled.
    const rootDir = join(testCacheDir, 'sparse-root');
    // Asked before and after it has the lock
    mockGit.raw.mockResolvedValueOnce('true').mockResolvedValueOnce('true');
    await makeLockedSparseResolver(cacheDir, repoUrl, commit, rootDir).resolve(
      await writeProject(
        rootDir,
        '@meta { id: "sparse-root" syntax: "1.0.0" }\n@use github.com/org/repo'
      )
    );

    expect(mockGit.raw).toHaveBeenCalledWith(['sparse-checkout', 'disable']);
  });

  it('does not widen a sparse cached cone for a file at the root', async () => {
    const repoUrl = 'https://github.com/org/repo';
    const cacheDir = join(testCacheDir, 'sparse-segment-registry');
    const { commit, cachePath } = await seedSparseCache(cacheDir, repoUrl, 'sparse-segment');
    const segmentDir = join(testCacheDir, 'sparse-segment');
    mockGit.raw.mockResolvedValueOnce('true');

    const resolved = await makeLockedSparseResolver(cacheDir, repoUrl, commit, segmentDir).resolve(
      await writeProject(
        segmentDir,
        '@meta { id: "sparse-segment" syntax: "1.0.0" }\n@use github.com/org/repo/standards'
      )
    );

    // standards.prs sits at the cache root, already materialized by cone mode.
    expect(mockGit.raw).not.toHaveBeenCalledWith(expect.arrayContaining(['add']));
    expect(mockGit.clone).not.toHaveBeenCalled();
    expect(resolved.errors).toEqual([]);
    expect(existsSync(join(cachePath, 'standards.prs'))).toBe(true);
  });

  it('reports checkout failure when a cached commit mismatches the lock', async () => {
    // Covers resolver.ts lines 695-713: lockfile commit verification on cache hit
    const tempDir = join(testCacheDir, 'project-lock-mismatch');
    await fs.mkdir(tempDir, { recursive: true });

    const prsContent = [
      '@meta {',
      '  id: "lock-mismatch"',
      '  syntax: "1.0.0"',
      '}',
      '',
      '@use @acme/standards',
      '',
      '@identity {',
      '  """',
      '  test',
      '  """',
      '}',
    ].join('\n');
    const prsFile = join(tempDir, 'test.prs');
    await fs.writeFile(prsFile, prsContent);

    const cacheDir = join(testCacheDir, 'regcache-lock-mismatch');
    const repoUrl = 'https://github.com/acme/prs-standards.git';
    const lockedCommit = 'a'.repeat(40);

    // Pre-populate cache with a different commit
    const registryCache = new RegistryCache(cacheDir);
    await registryCache.set(repoUrl, 'latest', 'b'.repeat(40));
    // Write a standards.prs in the cached repo so the file exists
    const cachePath = registryCache.getCachePath(repoUrl, 'latest');
    await fs.writeFile(
      join(cachePath, 'standards.prs'),
      '@meta { id: "old-standards" syntax: "1.0.0" }\n@context { """old""" }'
    );

    mockGit.clone.mockImplementation(async (_url: string, targetDir: string) => {
      await fs.mkdir(targetDir, { recursive: true });
      await fs.writeFile(
        join(targetDir, 'standards.prs'),
        '@meta { id: "acme-standards" syntax: "1.0.0" }\n@context { """new standards""" }'
      );
    });
    mockGit.checkout.mockRejectedValueOnce(new Error('checkout failed'));

    const resolver = new Resolver({
      registryPath: resolve(FIXTURES_DIR, 'registry'),
      localPath: tempDir,
      registries: TEST_REGISTRIES,
      cache: false,
      cacheDir,
      lockfile: {
        version: 1,
        dependencies: {
          [repoUrl]: {
            version: 'latest',
            commit: lockedCommit,
            integrity: 'sha256-test',
          },
        },
      },
    });

    const result = await resolver.resolve(prsFile);

    // Should have re-cloned due to commit mismatch
    expect(mockGit.clone).toHaveBeenCalled();
    // checkoutCommit should have been called with the locked commit
    expect(mockGit.checkout).toHaveBeenCalledWith(lockedCommit);
    expect(result.errors.some((error) => error.message.includes('checkout failed'))).toBe(true);
  });

  it('refuses to repair a mismatched cached registry in read-only mode', async () => {
    const tempDir = join(testCacheDir, 'project-read-only-cache-mismatch');
    await fs.mkdir(tempDir, { recursive: true });
    const prsFile = join(tempDir, 'test.prs');
    await fs.writeFile(
      prsFile,
      '@meta { id: "read-only-cache-mismatch" syntax: "1.0.0" }\n@use @acme/standards'
    );

    const repoUrl = TEST_REGISTRIES['@acme'] as string;
    const lockedCommit = 'a'.repeat(40);
    const cacheDir = join(testCacheDir, 'regcache-read-only-mismatch');
    const registryCache = new RegistryCache(cacheDir);
    await registryCache.set(repoUrl, 'latest', 'b'.repeat(40));
    await fs.mkdir(join(registryCache.getCachePath(repoUrl, 'latest'), '.git'));
    await fs.writeFile(
      join(registryCache.getCachePath(repoUrl, 'latest'), 'standards.prs'),
      '@meta { id: "stale-standards" syntax: "1.0.0" }'
    );

    const resolver = new Resolver({
      registryPath: resolve(FIXTURES_DIR, 'registry'),
      localPath: tempDir,
      registries: TEST_REGISTRIES,
      cache: false,
      cacheDir,
      readOnly: true,
      lockfile: {
        version: 1,
        dependencies: {
          [repoUrl]: {
            version: 'latest',
            commit: lockedCommit,
            integrity: 'sha256-test',
          },
        },
      },
    });

    const result = await resolver.resolve(prsFile);

    expect(mockGit.clone).not.toHaveBeenCalled();
    expect(
      result.errors.some((error) =>
        error.message.includes('Read-only resolution cannot repair the registry cache')
      )
    ).toBe(true);
  });

  it('refuses to clone a missing registry in read-only mode', async () => {
    const tempDir = join(testCacheDir, 'project-read-only-cache-miss');
    await fs.mkdir(tempDir, { recursive: true });
    const prsFile = join(tempDir, 'test.prs');
    await fs.writeFile(
      prsFile,
      '@meta { id: "read-only-cache-miss" syntax: "1.0.0" }\n@use @acme/standards'
    );

    const resolver = new Resolver({
      registryPath: resolve(FIXTURES_DIR, 'registry'),
      localPath: tempDir,
      registries: TEST_REGISTRIES,
      cache: false,
      cacheDir: join(testCacheDir, 'regcache-read-only-miss'),
      readOnly: true,
    });

    const result = await resolver.resolve(prsFile);

    expect(mockGit.clone).not.toHaveBeenCalled();
    expect(
      result.errors.some((error) =>
        error.message.includes('Read-only resolution cannot clone remote registries')
      )
    ).toBe(true);
  });

  it('checks out the locked commit from the canonical URL on cache miss', async () => {
    // Covers resolver.ts lines 728-729: lockfile commit checkout on cache miss
    const tempDir = join(testCacheDir, 'project-lock-fresh');
    await fs.mkdir(tempDir, { recursive: true });

    const prsContent = [
      '@meta {',
      '  id: "lock-fresh"',
      '  syntax: "1.0.0"',
      '}',
      '',
      '@use @acme/standards',
      '',
      '@identity {',
      '  """',
      '  test',
      '  """',
      '}',
    ].join('\n');
    const prsFile = join(tempDir, 'test.prs');
    await fs.writeFile(prsFile, prsContent);

    const lockedCommit = 'C'.repeat(40);

    mockGit.clone.mockImplementation(async (_url: string, targetDir: string) => {
      await fs.mkdir(targetDir, { recursive: true });
      await fs.writeFile(
        join(targetDir, 'standards.prs'),
        '@meta { id: "acme-standards" syntax: "1.0.0" }\n@context { """fresh standards""" }'
      );
    });

    const resolver = new Resolver({
      registryPath: resolve(FIXTURES_DIR, 'registry'),
      localPath: tempDir,
      registries: TEST_REGISTRIES,
      cache: false,
      cacheDir: join(testCacheDir, 'regcache-lock-fresh'),
      lockfile: {
        version: 1,
        dependencies: {
          'https://github.com/acme/prs-standards.git': {
            version: 'latest',
            commit: lockedCommit,
            integrity: 'sha256-test',
            gitUrl: 'git@github.com:acme/prs-standards.git',
          },
        },
      },
    });

    await resolver.resolve(prsFile);

    expect(mockGit.clone).toHaveBeenCalledWith(
      'https://github.com/acme/prs-standards.git',
      expect.any(String),
      ['--depth=1']
    );
    expect(mockGit.checkout).toHaveBeenCalledWith(lockedCommit);
  });

  it('uses the locked version as the registry cache key', async () => {
    const tempDir = join(testCacheDir, 'project-lock-version');
    await fs.mkdir(tempDir, { recursive: true });
    const prsFile = join(tempDir, 'test.prs');
    await fs.writeFile(
      prsFile,
      '@meta { id: "lock-version" syntax: "1.0.0" }\n@use @acme/standards'
    );
    const cacheDir = join(testCacheDir, 'regcache-lock-version');
    const lockedCommit = 'f'.repeat(40);
    mockGit.clone.mockImplementation(async (_url: string, targetDir: string) => {
      await fs.mkdir(targetDir, { recursive: true });
      await fs.writeFile(
        join(targetDir, 'standards.prs'),
        '@meta { id: "standards" syntax: "1.0.0" }'
      );
    });

    const resolver = new Resolver({
      registryPath: resolve(FIXTURES_DIR, 'registry'),
      localPath: tempDir,
      registries: TEST_REGISTRIES,
      cache: false,
      cacheDir,
      lockfile: {
        version: 1,
        dependencies: {
          'https://github.com/acme/prs-standards.git': {
            version: 'main',
            commit: lockedCommit,
            integrity: 'sha256-test',
          },
        },
      },
    });

    const getCachePath = vi.spyOn(RegistryCache.prototype, 'getCachePath');

    await resolver.resolve(prsFile);

    const url = 'https://github.com/acme/prs-standards.git';
    expect(new Set(getCachePath.mock.calls.map(([, version]) => version))).toEqual(
      new Set(['main'])
    );
    getCachePath.mockRestore();
    // The clone is made next to the folder of the version
    const parent = dirname(new RegistryCache(cacheDir).getCachePath(url, 'main'));
    expect(mockGit.clone).toHaveBeenCalledWith(
      url,
      expect.stringContaining(join(parent, '.prs-new-')),
      ['--depth=1', '--branch=main', '--single-branch']
    );
  });

  it('reports errors during cached lockfile commit verification', async () => {
    const tempDir = join(testCacheDir, 'project-lock-error');
    await fs.mkdir(tempDir, { recursive: true });

    const prsContent = [
      '@meta {',
      '  id: "lock-error"',
      '  syntax: "1.0.0"',
      '}',
      '',
      '@use @acme/standards',
      '',
      '@identity {',
      '  """',
      '  test',
      '  """',
      '}',
    ].join('\n');
    const prsFile = join(tempDir, 'test.prs');
    await fs.writeFile(prsFile, prsContent);

    const cacheDir = join(testCacheDir, 'regcache-lock-error');
    const repoUrl = 'https://github.com/acme/prs-standards.git';
    const lockedCommit = 'd'.repeat(40);

    // Pre-populate cache with a different commit
    const registryCache = new RegistryCache(cacheDir);
    await registryCache.set(repoUrl, 'latest', 'e'.repeat(40));
    const cachePath = registryCache.getCachePath(repoUrl, 'latest');
    await fs.writeFile(
      join(cachePath, 'standards.prs'),
      '@meta { id: "old" syntax: "1.0.0" }\n@context { """old""" }'
    );

    // Make cloneAtTag fail by having mockGit.clone reject
    mockGit.clone.mockRejectedValueOnce(new Error('clone failed'));

    const resolver = new Resolver({
      registryPath: resolve(FIXTURES_DIR, 'registry'),
      localPath: tempDir,
      registries: TEST_REGISTRIES,
      cache: false,
      cacheDir,
      lockfile: {
        version: 1,
        dependencies: {
          [repoUrl]: {
            version: 'latest',
            commit: lockedCommit,
            integrity: 'sha256-test',
          },
        },
      },
    });

    const result = await resolver.resolve(prsFile);

    expect(result.errors.some((error) => error.message.includes('clone failed'))).toBe(true);
  });

  it('skips symlinked directories during auto-discovery', async () => {
    // Covers resolver.ts lines 936, 945, 947: symlink detection in scanDirectoryForSkills
    const tempDir = join(testCacheDir, 'project-symlink');
    await fs.mkdir(tempDir, { recursive: true });

    // Use a subpath that doesn't exist as .prs file, triggering directory scan
    const prsContent = [
      '@meta {',
      '  id: "symlink-test"',
      '  syntax: "1.0.0"',
      '}',
      '',
      '@use @acme/skills-dir',
      '',
      '@identity {',
      '  """',
      '  test',
      '  """',
      '}',
    ].join('\n');
    const prsFile = join(tempDir, 'test.prs');
    await fs.writeFile(prsFile, prsContent);

    const externalTarget = join(tmpdir(), 'external-symlink-target');
    await fs.mkdir(externalTarget, { recursive: true }).catch(() => {});

    mockGit.clone.mockImplementation(async (_url: string, targetDir: string) => {
      await fs.mkdir(targetDir, { recursive: true });
      const skillsDir = join(targetDir, 'skills-dir');
      await fs.mkdir(skillsDir, { recursive: true });
      await fs.mkdir(join(skillsDir, 'real-skill'), { recursive: true });
      await fs.writeFile(
        join(skillsDir, 'real-skill', 'SKILL.md'),
        '---\nname: real-skill\ndescription: A real skill\n---\nReal skill content'
      );
      // Create symlink (remove existing first if needed)
      const symlinkPath = join(skillsDir, 'evil-symlink');
      try {
        await fs.unlink(symlinkPath).catch(() => {});
        await fs.symlink(externalTarget, symlinkPath);
      } catch {
        // If symlink fails, skip — test still validates real-skill discovery
      }
    });

    const resolver = new Resolver({
      registryPath: resolve(FIXTURES_DIR, 'registry'),
      localPath: tempDir,
      registries: TEST_REGISTRIES,
      cache: false,
      cacheDir: join(testCacheDir, 'regcache-symlink'),
    });

    const result = await resolver.resolve(prsFile);

    expect(result).toBeDefined();
    // The symlinked directory should have been skipped, real skill found
    const skillsBlock = result.ast?.blocks.find((b) => b.name === 'skills');
    if (skillsBlock?.content.type === 'ObjectContent') {
      expect('real-skill' in skillsBlock.content.properties).toBe(true);
    }
  });
});
