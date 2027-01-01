/**
 * Coverage tests for Resolver.verifyReferenceHashes and path traversal
 * detection in resolveRegistryImport.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { promises as fs, existsSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { promisify } from 'node:util';
import { Resolver } from '../resolver.js';
import { RegistryCache } from '../registry-cache.js';
import type { Lockfile } from '@promptscript/core';
import { hashContent } from '../reference-hasher.js';
import {
  VENDOR_GIT_DIR,
  VENDOR_MANIFEST_FILE,
  getVendorRepositoryRelativePath,
  hashVendorRepository,
  type VendorManifest,
} from '../vendor-manifest.js';

const execFileAsync = promisify(execFile);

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

// ── Tests for verifyReferenceHashes ────────────────────────────────

describe('Resolver.verifyReferenceHashes', () => {
  let testCacheDir: string;
  let resolver: Resolver;

  beforeEach(async () => {
    vi.clearAllMocks();
    const testId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    testCacheDir = join(tmpdir(), `prs-hash-test-${testId}`);
    await fs.mkdir(testCacheDir, { recursive: true });

    resolver = new Resolver({
      registryPath: testCacheDir,
      localPath: testCacheDir,
      cacheDir: testCacheDir,
    });
  });

  afterEach(async () => {
    if (existsSync(testCacheDir)) {
      await fs.rm(testCacheDir, { recursive: true, force: true });
    }
  });

  it('checks the file in the cache folder of the locked commit', async () => {
    const stale = 'https://bot:PW1@host.example/org/repo';
    const current = 'https://bot:PW2@host.example/org/repo';
    const cache = new RegistryCache(testCacheDir);
    const commits: string[] = [];
    for (const [url, content] of [
      [stale, 'one'],
      [current, 'two'],
    ] as const) {
      const cachePath = cache.getCachePath(url, 'latest');
      await fs.mkdir(cachePath, { recursive: true });
      await fs.writeFile(join(cachePath, 'r.md'), content);
      await execFileAsync('git', ['init', cachePath]);
      await execFileAsync('git', ['-C', cachePath, 'config', 'core.autocrlf', 'false']);
      await execFileAsync('git', ['-C', cachePath, 'add', '.']);
      const author = ['-c', 'user.name=t', '-c', 'user.email=t@t.invalid'];
      await execFileAsync('git', ['-C', cachePath, ...author, 'commit', '-m', content]);
      const head = await execFileAsync('git', ['-C', cachePath, 'rev-parse', 'HEAD']);
      commits.push(head.stdout.trim());
    }
    const shared = new Resolver({
      registryPath: testCacheDir,
      localPath: testCacheDir,
      cacheDir: testCacheDir,
      registries: { '@x': stale, '@y': current },
    });
    const lockfile = (commit: string, content: string): Lockfile => ({
      version: 1,
      dependencies: { [stale]: { version: 'latest', commit, integrity: 'sha256-x' } },
      references: {
        [`${stale}\0r.md\0latest`]: {
          hash: hashContent(Buffer.from(content)),
          lockedAt: '2026-01-01T00:00:00Z',
        },
      },
    });

    expect(await shared.verifyReferenceHashes(lockfile(commits[1]!, 'two'))).toEqual([]);
    // A matching hash in another folder does not count
    expect(await shared.verifyReferenceHashes(lockfile(commits[1]!, 'one'))).toHaveLength(1);
  });

  it('returns empty array when lockfile has no references', async () => {
    const lockfile: Lockfile = { version: 1, dependencies: {}, references: {} };
    const errors = await resolver.verifyReferenceHashes(lockfile);
    expect(errors).toEqual([]);
  });

  it('returns empty array when lockfile references is undefined', async () => {
    const lockfile: Lockfile = { version: 1, dependencies: {} };
    const errors = await resolver.verifyReferenceHashes(lockfile);
    expect(errors).toEqual([]);
  });

  it('returns empty array for malformed reference keys (not 3 parts)', async () => {
    const lockfile: Lockfile = {
      version: 1,
      dependencies: {},
      references: {
        'only-two-parts\0something': {
          hash: 'abc',
          lockedAt: '2026-01-01T00:00:00Z',
        },
      },
    };
    const errors = await resolver.verifyReferenceHashes(lockfile);
    expect(errors).toEqual([]);
  });

  it('reports when a locked reference file is missing from cache', async () => {
    const lockfile: Lockfile = {
      version: 1,
      dependencies: {},
      references: {
        'https://github.com/org/repo.git\0@core/skills.prs\0v1.0.0': {
          hash: 'abc',
          lockedAt: '2026-01-01T00:00:00Z',
        },
      },
    };
    const errors = await resolver.verifyReferenceHashes(lockfile);
    expect(errors).toHaveLength(1);
    expect(errors[0]!.message).toContain('Reference file is missing');
  });

  it('reports error when hash does not match', async () => {
    const repoUrl = 'https://github.com/org/repo.git';
    const version = 'v1.0.0';
    const relativePath = '@core/skills.prs';

    const cache = new RegistryCache(testCacheDir);
    const cachePath = cache.getCachePath(repoUrl, version);
    await fs.mkdir(join(cachePath, '@core'), { recursive: true });
    const fileContent = 'content has changed';
    await fs.writeFile(join(cachePath, relativePath), fileContent);

    const lockfile: Lockfile = {
      version: 1,
      dependencies: {},
      references: {
        [`${repoUrl}\0${relativePath}\0${version}`]: {
          hash: 'different-hash-value',
          lockedAt: '2026-01-01T00:00:00Z',
        },
      },
    };

    const errors = await resolver.verifyReferenceHashes(lockfile);
    expect(errors).toHaveLength(1);
    expect(errors[0]!.message).toContain('hash mismatch');
    expect(errors[0]!.message).toContain(relativePath);
  });

  it('returns no errors when hash matches', async () => {
    const repoUrl = 'https://github.com/org/repo.git';
    const version = 'v1.0.0';
    const relativePath = '@core/skills.prs';

    const cache = new RegistryCache(testCacheDir);
    const cachePath = cache.getCachePath(repoUrl, version);
    await fs.mkdir(join(cachePath, '@core'), { recursive: true });
    const fileContent = 'matching content';
    await fs.writeFile(join(cachePath, relativePath), fileContent);

    const actualHash = hashContent(Buffer.from(fileContent, 'utf-8'));

    const lockfile: Lockfile = {
      version: 1,
      dependencies: {},
      references: {
        [`${repoUrl}\0${relativePath}\0${version}`]: {
          hash: actualHash,
          lockedAt: '2026-01-01T00:00:00Z',
        },
      },
    };

    const errors = await resolver.verifyReferenceHashes(lockfile);
    expect(errors).toEqual([]);
  });

  it('verifies references from a configured repository root', async () => {
    const repoUrl = 'https://github.com/org/default-registry.git';
    const repositoryPath = join(testCacheDir, 'default-registry');
    const relativePath = 'references/guide.md';
    const content = 'default registry guide';
    await fs.mkdir(join(repositoryPath, 'references'), { recursive: true });
    await fs.writeFile(join(repositoryPath, relativePath), content);
    const customResolver = new Resolver({
      registryPath: repositoryPath,
      localPath: testCacheDir,
      cacheDir: testCacheDir,
      referenceRoots: { [repoUrl]: [repositoryPath] },
    });
    const lockfile: Lockfile = {
      version: 1,
      dependencies: {},
      references: {
        [`${repoUrl}\0${relativePath}\0main`]: {
          hash: hashContent(Buffer.from(content)),
          lockedAt: '2026-01-01T00:00:00Z',
        },
      },
    };

    const errors = await customResolver.verifyReferenceHashes(lockfile);

    expect(errors).toEqual([]);
  });

  it.each([
    ['a..b', 'parent directory traversal'],
    ['/abs', 'absolute paths are not allowed'],
  ])('refuses the version %s also with a configured root', async (version, message) => {
    const repoUrl = 'https://github.com/org/default-registry.git';
    await fs.writeFile(join(testCacheDir, 'guide.md'), 'x');
    const customResolver = new Resolver({
      registryPath: testCacheDir,
      localPath: testCacheDir,
      cacheDir: testCacheDir,
      referenceRoots: { [repoUrl]: [testCacheDir] },
    });
    const hash = hashContent(Buffer.from('x'));

    const errors = await customResolver.verifyReferenceHashes({
      version: 1,
      dependencies: {},
      references: {
        [`${repoUrl}\0guide.md\0${version}`]: { hash, lockedAt: '2026-01-01T00:00:00Z' },
      },
    });

    expect(errors.map((error) => error.message)).toEqual([expect.stringContaining(message)]);
  });

  it('reports entries that cannot be verified', async () => {
    const lockfile: Lockfile = {
      version: 1,
      dependencies: {},
      references: {
        'https://github.com/org/repo.git\0@core/skills.prs\0../outside': {
          hash: 'abc',
          lockedAt: '2026-01-01T00:00:00Z',
        },
      },
    };
    const errors = await resolver.verifyReferenceHashes(lockfile);
    expect(errors).toHaveLength(1);
    expect(errors[0]!.message).toContain('Invalid version');
  });

  it('reports an invalid vendor manifest before checking references', async () => {
    const vendorDir = join(testCacheDir, 'invalid-vendor');
    await fs.mkdir(vendorDir, { recursive: true });
    await fs.writeFile(join(vendorDir, VENDOR_MANIFEST_FILE), '{');
    const vendorResolver = new Resolver({
      registryPath: testCacheDir,
      localPath: testCacheDir,
      cacheDir: testCacheDir,
      vendorDir,
    });
    const lockfile: Lockfile = {
      version: 1,
      dependencies: {},
      references: {
        'https://github.com/org/repo.git\0reference.md\0v1.0.0': {
          hash: 'sha256-test',
          lockedAt: '2026-01-01T00:00:00Z',
        },
      },
    };

    const errors = await vendorResolver.verifyReferenceHashes(lockfile);

    expect(errors).toHaveLength(1);
    expect(errors[0]!.message).toContain('Invalid vendor manifest');
  });

  it('reports a vendored reference without a dependency pin', async () => {
    const vendorDir = join(testCacheDir, 'unpinned-reference-vendor');
    await fs.mkdir(vendorDir, { recursive: true });
    await fs.writeFile(
      join(vendorDir, VENDOR_MANIFEST_FILE),
      JSON.stringify({ version: 1, dependencies: {} })
    );
    const repoUrl = 'https://github.com/org/repo.git';
    const vendorResolver = new Resolver({
      registryPath: testCacheDir,
      localPath: testCacheDir,
      cacheDir: testCacheDir,
      vendorDir,
    });
    const lockfile: Lockfile = {
      version: 1,
      dependencies: {},
      references: {
        [`${repoUrl}\0reference.md\0v1.0.0`]: {
          hash: 'sha256-test',
          lockedAt: '2026-01-01T00:00:00Z',
        },
      },
    };

    const errors = await vendorResolver.verifyReferenceHashes(lockfile);

    expect(errors).toHaveLength(1);
    expect(errors[0]!.message).toContain('Vendored reference repository is not pinned');
  });

  it('reports a vendor manifest removed while references are checked', async () => {
    const vendorDir = join(testCacheDir, 'removed-reference-vendor');
    await fs.mkdir(vendorDir, { recursive: true });
    const manifestPath = join(vendorDir, VENDOR_MANIFEST_FILE);
    const repoUrl = 'https://github.com/org/repo.git';
    const dependency = {
      version: 'v1.0.0',
      commit: 'a'.repeat(40),
      integrity: 'sha256-test',
    };
    await fs.writeFile(
      manifestPath,
      JSON.stringify({
        version: 1,
        dependencies: {
          [repoUrl]: {
            ...dependency,
            path: getVendorRepositoryRelativePath(repoUrl),
          },
        },
      })
    );
    const references: NonNullable<Lockfile['references']> = {};
    Object.defineProperty(references, `${repoUrl}\0reference.md\0v1.0.0`, {
      enumerable: true,
      get: () => {
        unlinkSync(manifestPath);
        return {
          hash: 'sha256-test',
          lockedAt: '2026-01-01T00:00:00Z',
        };
      },
    });
    const vendorResolver = new Resolver({
      registryPath: testCacheDir,
      localPath: testCacheDir,
      cacheDir: testCacheDir,
      vendorDir,
    });
    const lockfile: Lockfile = {
      version: 1,
      dependencies: { [repoUrl]: dependency },
      references,
    };

    const errors = await vendorResolver.verifyReferenceHashes(lockfile);

    expect(errors).toHaveLength(1);
    expect(errors[0]!.message).toContain('Vendored reference repository is missing');
  });

  it('reports a reference symlink that escapes its repository', async () => {
    const repoUrl = 'https://github.com/org/repo.git';
    const version = 'v1.0.0';
    const repositoryPath = join(testCacheDir, 'reference-root');
    const outsidePath = join(testCacheDir, 'outside.md');
    await fs.mkdir(repositoryPath, { recursive: true });
    await fs.writeFile(outsidePath, 'outside');
    await fs.symlink(outsidePath, join(repositoryPath, 'linked.md'));
    const customResolver = new Resolver({
      registryPath: repositoryPath,
      localPath: testCacheDir,
      cacheDir: testCacheDir,
      referenceRoots: { [repoUrl]: [repositoryPath] },
    });
    const lockfile: Lockfile = {
      version: 1,
      dependencies: {},
      references: {
        [`${repoUrl}\0linked.md\0${version}`]: {
          hash: hashContent(Buffer.from('outside')),
          lockedAt: '2026-01-01T00:00:00Z',
        },
      },
    };

    const errors = await customResolver.verifyReferenceHashes(lockfile);

    expect(errors).toHaveLength(1);
    expect(errors[0]!.message).toContain('Reference path escapes its repository');
  });

  it('stringifies non-Error failures while checking a reference hash', async () => {
    const repoUrl = 'https://github.com/org/repo.git';
    const version = 'v1.0.0';
    const relativePath = 'reference.md';
    const repositoryPath = join(testCacheDir, 'throwing-reference-root');
    await fs.mkdir(repositoryPath, { recursive: true });
    await fs.writeFile(join(repositoryPath, relativePath), 'content');
    const entry = {
      hash: '',
      lockedAt: '2026-01-01T00:00:00Z',
    };
    Object.defineProperty(entry, 'hash', {
      get: () => {
        throw 'hash getter failed';
      },
    });
    const customResolver = new Resolver({
      registryPath: repositoryPath,
      localPath: testCacheDir,
      cacheDir: testCacheDir,
      referenceRoots: { [repoUrl]: [repositoryPath] },
    });
    const lockfile: Lockfile = {
      version: 1,
      dependencies: {},
      references: {
        [`${repoUrl}\0${relativePath}\0${version}`]: entry,
      },
    };

    const errors = await customResolver.verifyReferenceHashes(lockfile);

    expect(errors).toHaveLength(1);
    expect(errors[0]!.message).toContain('hash getter failed');
  });

  it('verifies reference hashes from the vendored repository', async () => {
    const repoUrl = 'https://github.com/org/repo.git';
    const version = 'v1.0.0';
    const relativePath = '@core/skills.prs';
    const vendorDir = join(testCacheDir, 'vendor');
    const repositoryPath = join(vendorDir, getVendorRepositoryRelativePath(repoUrl));
    await fs.mkdir(join(repositoryPath, '@core'), { recursive: true });
    const content = 'vendored reference';
    await fs.writeFile(join(repositoryPath, relativePath), content);
    const commit = await initializeVendoredGitRepository(repositoryPath);
    const integrity = await hashVendorRepository(repositoryPath);
    const manifest: VendorManifest = {
      version: 1,
      dependencies: {
        [repoUrl]: {
          version,
          commit,
          integrity,
          path: getVendorRepositoryRelativePath(repoUrl),
        },
      },
    };
    await fs.writeFile(join(vendorDir, VENDOR_MANIFEST_FILE), JSON.stringify(manifest));
    const vendorResolver = new Resolver({
      registryPath: testCacheDir,
      localPath: testCacheDir,
      cacheDir: testCacheDir,
      vendorDir,
    });
    const lockfile: Lockfile = {
      version: 1,
      dependencies: {
        [repoUrl]: { version, commit, integrity: 'sha256-pending' },
      },
      references: {
        [`${repoUrl}\0${relativePath}\0${version}`]: {
          hash: hashContent(Buffer.from(content)),
          lockedAt: '2026-01-01T00:00:00Z',
        },
      },
    };

    const errors = await vendorResolver.verifyReferenceHashes(lockfile);

    expect(errors).toEqual([]);
  });

  it('reports a missing reference from a valid vendored repository', async () => {
    const repoUrl = 'https://github.com/org/repo.git';
    const version = 'v1.0.0';
    const relativePath = 'missing.md';
    const vendorDir = join(testCacheDir, 'missing-reference-vendor');
    const repositoryPath = join(vendorDir, getVendorRepositoryRelativePath(repoUrl));
    await fs.mkdir(repositoryPath, { recursive: true });
    await fs.writeFile(join(repositoryPath, 'base.prs'), '@meta { id: "base" }');
    const commit = await initializeVendoredGitRepository(repositoryPath);
    const integrity = await hashVendorRepository(repositoryPath);
    const manifest: VendorManifest = {
      version: 1,
      dependencies: {
        [repoUrl]: {
          version,
          commit,
          integrity,
          path: getVendorRepositoryRelativePath(repoUrl),
        },
      },
    };
    await fs.writeFile(join(vendorDir, VENDOR_MANIFEST_FILE), JSON.stringify(manifest));
    const vendorResolver = new Resolver({
      registryPath: testCacheDir,
      localPath: testCacheDir,
      cacheDir: testCacheDir,
      vendorDir,
    });
    const lockfile: Lockfile = {
      version: 1,
      dependencies: {
        [repoUrl]: { version, commit, integrity },
      },
      references: {
        [`${repoUrl}\0${relativePath}\0${version}`]: {
          hash: 'sha256-test',
          lockedAt: '2026-01-01T00:00:00Z',
        },
      },
    };

    const errors = await vendorResolver.verifyReferenceHashes(lockfile);

    expect(errors).toHaveLength(1);
    expect(errors[0]!.message).toContain('Vendored reference file is missing');
  });
});
