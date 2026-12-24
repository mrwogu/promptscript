/**
 * Registry resolver utility for CLI commands.
 *
 * Handles resolving registry configuration to a local path that the compiler can use.
 * For git registries, this can require an existing cache or vendor checkout.
 */

import { homedir } from 'node:os';
import { existsSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import type { Lockfile, PromptScriptConfig } from '@promptscript/core';
import {
  createGitRegistry,
  GitCacheManager,
  loadVendorManifest,
  normalizeGitUrl,
  findLockedDependency,
  getCacheKey,
  isSemverRange,
  isRealPathInside,
  resolveVendoredRepository,
  verifyGitRepositoryCheckout,
  versionSatisfiesRange,
  redactUrl,
  redactRepoUrl,
} from '@promptscript/resolver';

/**
 * Result of resolving the registry path.
 */
export interface ResolvedRegistry {
  /** Path to the registry root (for use with compiler) */
  path: string;
  /** Whether the registry was fetched from a remote source */
  isRemote: boolean;
  /** Source type of the registry */
  source: 'local' | 'git' | 'http';
  /** Canonical lockfile repository key for remote Git registries */
  repositoryUrl?: string;
  /** Repository root before any configured registry subpath */
  repositoryPath?: string;
}

export interface ResolveRegistryOptions {
  vendorDir?: string;
  lockfile?: Lockfile;
  /** Allow lock generation to resolve a registry missing from an existing lockfile. */
  allowMissingLockEntry?: boolean;
  /** Refuse cache repair, network access, and all registry writes. */
  readOnly?: boolean;
}

async function resolveRegistrySubPath(
  repositoryPath: string,
  subPath: string | undefined
): Promise<string> {
  if (!subPath) {
    return repositoryPath;
  }
  const result = resolve(repositoryPath, subPath);
  const relation = relative(resolve(repositoryPath), result);
  if (relation === '..' || relation.startsWith(`..${sep}`) || isAbsolute(relation)) {
    throw new Error(`Registry path escapes its repository: ${subPath}`);
  }
  if (existsSync(result) && !(await isRealPathInside(result, repositoryPath))) {
    throw new Error(`Registry path escapes its repository: ${subPath}`);
  }
  return result;
}

/**
 * Resolve the registry configuration to a local path.
 *
 * For git registries, this ensures the repository is cloned to the cache
 * and returns the cache path. For local registries, returns the configured path.
 *
 * @param config - The PromptScript configuration
 * @returns Resolved registry information with local path
 */
export async function resolveRegistryPath(
  config: PromptScriptConfig,
  options: ResolveRegistryOptions = {}
): Promise<ResolvedRegistry> {
  // Priority 1: Git registry
  if (config.registry?.git) {
    const gitConfig = config.registry.git;
    const configuredRef = gitConfig.ref ?? 'main';
    const normalizedUrl = normalizeGitUrl(gitConfig.url);
    const lockedRepository = findLockedDependency(
      options.lockfile?.dependencies ?? {},
      gitConfig.url,
      // Lock generation resolves such a repository again, and reports it there
      { gitUrl: true, ...(options.allowMissingLockEntry ? { onConflict: () => undefined } : {}) }
    );
    if (
      lockedRepository &&
      lockedRepository[1].version !== configuredRef &&
      !(
        isSemverRange(configuredRef) &&
        versionSatisfiesRange(lockedRepository[1].version, configuredRef)
      )
    ) {
      throw new Error(
        `Locked registry version ${lockedRepository[1].version} does not match configured ref ${configuredRef}`
      );
    }
    const vendorManifest = options.vendorDir ? await loadVendorManifest(options.vendorDir) : null;
    if (options.vendorDir && existsSync(options.vendorDir) && !vendorManifest) {
      throw new Error(`Vendor manifest is missing: ${options.vendorDir}`);
    }
    if (options.lockfile && !lockedRepository && !options.allowMissingLockEntry) {
      throw new Error(
        `Git registry is not pinned by the lockfile: ${redactRepoUrl(gitConfig.url)}. ` +
          `Run 'prs lock' to pin it, then re-run this command.`
      );
    }
    if (options.vendorDir && vendorManifest) {
      if (!lockedRepository) {
        throw new Error(
          `Vendored registry is not pinned by the lockfile: ${redactRepoUrl(gitConfig.url)}. ` +
            `Run 'prs lock' to pin it, then re-run this command.`
        );
      }
      const [repoUrl, dependency] = lockedRepository;
      const repositoryPath = await resolveVendoredRepository(
        options.vendorDir,
        repoUrl,
        dependency.version,
        dependency.commit
      );
      if (!repositoryPath) {
        throw new Error(`Vendored registry is missing: ${redactRepoUrl(gitConfig.url)}`);
      }
      return {
        path: await resolveRegistrySubPath(repositoryPath, gitConfig.path),
        isRemote: false,
        source: 'git',
        repositoryUrl: repoUrl,
        repositoryPath,
      };
    }

    // First check if we already have a valid cache
    const cacheManager = new GitCacheManager({
      ttl: config.registry.cache?.ttl,
    });

    // A lockfile holds the name which was found. Without one, a version is looked up,
    // unless the cache already has a folder for it.
    const ref =
      lockedRepository?.[1].version ??
      (options.readOnly ? configuredRef : await refToFetch(gitConfig, configuredRef, cacheManager));

    const cachePath = cacheManager.getCachePath(normalizedUrl, ref);

    // Check if cache exists and is valid
    const isValid = await cacheManager.isValid(normalizedUrl, ref);

    if (isValid) {
      if (!lockedRepository) {
        return {
          path: await resolveRegistrySubPath(cachePath, gitConfig.path),
          isRemote: true,
          source: 'git',
          repositoryUrl: gitConfig.url,
          repositoryPath: cachePath,
        };
      }
      try {
        await verifyGitRepositoryCheckout(
          cachePath,
          '.git',
          lockedRepository[1].commit,
          new Set(['.prs-cache-meta.json']),
          { allowPartial: true }
        );
        return {
          path: await resolveRegistrySubPath(cachePath, gitConfig.path),
          isRemote: true,
          source: 'git',
          repositoryUrl: lockedRepository[0],
          repositoryPath: cachePath,
        };
      } catch {
        if (options.readOnly) {
          throw new Error(
            `Cached Git registry does not match locked commit ${lockedRepository[1].commit}: ${cachePath}. ` +
              'Diff mode is read-only and cannot repair registry caches. Run `prs vendor sync` or `prs compile` first.'
          );
        }
        await cacheManager.remove(normalizedUrl, ref);
      }
    }

    if (options.readOnly) {
      throw new Error(
        `Git registry is not available in the existing cache: ${redactRepoUrl(gitConfig.url)} (${ref}). ` +
          'Diff mode is read-only and cannot clone or update registries. Run `prs vendor sync` or `prs compile` first.'
      );
    }

    // Need to clone/update - use GitRegistry
    // Note: GitRegistry creates its own cache manager internally, so the cache
    // will be written by ensureCloned() when we call fetch().
    const registry = createGitRegistry({
      url: gitConfig.url,
      fallbackUrl: gitConfig.fallbackUrl,
      ref,
      path: gitConfig.path,
      auth: gitConfig.auth,
      timeout: gitConfig.timeout,
      cache: {
        enabled: config.registry.cache?.enabled ?? true,
        ttl: config.registry.cache?.ttl,
      },
    });

    // Trigger a fetch to ensure the repo is cloned
    // We fetch registry-manifest.yaml which should always exist in a valid registry.
    // This propagates clone errors (unlike exists() which swallows them).
    try {
      await registry.fetch('registry-manifest.yaml');
    } catch (error) {
      // If manifest doesn't exist, registry might still be valid (no manifest)
      // but if it's a clone error, we should propagate it
      const message = error instanceof Error ? error.message : String(error);
      if (!message.includes('not found') && !message.includes('FileNotFoundError')) {
        throw new Error(
          `Failed to clone registry from ${redactRepoUrl(gitConfig.url)}: ${redactUrl(message.replaceAll(gitConfig.url, () => redactRepoUrl(gitConfig.url)))}. ` +
            `Please check your network connection and registry configuration.`,
          { cause: error }
        );
      }
      // Manifest not found is OK - just means registry doesn't have one
    }
    if (lockedRepository) {
      await registry.checkoutCommit(cachePath, lockedRepository[1].commit);
      await cacheManager.touch(normalizedUrl, ref, lockedRepository[1].commit);
      await verifyGitRepositoryCheckout(
        cachePath,
        '.git',
        lockedRepository[1].commit,
        new Set(['.prs-cache-meta.json']),
        { allowPartial: true }
      );
    }

    // Return the cache path
    return {
      path: await resolveRegistrySubPath(cachePath, gitConfig.path),
      isRemote: true,
      source: 'git',
      repositoryUrl: lockedRepository?.[0] ?? gitConfig.url,
      repositoryPath: cachePath,
    };
  }

  // Priority 2: HTTP registry (not fully supported for compile yet)
  if (config.registry?.url) {
    // HTTP registries would need similar caching logic
    // For now, fall back to local path
    const localPath = config.registry?.path ?? './registry';
    return {
      path: localPath,
      isRemote: true,
      source: 'http',
    };
  }

  // Priority 3: Local filesystem registry
  const registryPath = config.registry?.path ?? './registry';

  return {
    path: registryPath,
    isRemote: false,
    source: 'local',
  };
}

/**
 * The ref to fetch without a lockfile: a version is looked up, unless the cache already has a
 * folder for it.
 */
async function refToFetch(
  git: NonNullable<NonNullable<PromptScriptConfig['registry']>['git']>,
  ref: string,
  cacheManager: GitCacheManager
): Promise<string> {
  if (!isSemverRange(ref) || (await cacheManager.isValid(normalizeGitUrl(git.url), ref))) {
    return ref;
  }
  return createGitRegistry({
    url: git.url,
    fallbackUrl: git.fallbackUrl,
    auth: git.auth,
    timeout: git.timeout,
  }).findVersion(ref);
}

/**
 * Get the git cache path for a URL and ref without cloning.
 * Useful for checking if a cache exists.
 */
export function getGitCachePath(url: string, ref: string = 'main'): string {
  const normalizedUrl = normalizeGitUrl(url);
  const cacheKey = getCacheKey(normalizedUrl, ref);
  const cacheDir = join(homedir(), '.promptscript', '.cache', 'git');
  return join(cacheDir, cacheKey);
}

/**
 * Check if the registry is configured and accessible.
 * Accepts any config object with an optional registry field.
 */
export function hasRegistryConfig(config: { registry?: PromptScriptConfig['registry'] }): boolean {
  return !!(config.registry?.git || config.registry?.url || config.registry?.path);
}
