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
 * Clone or update the cached registry. A clone error is passed on.
 *
 * @param commit - The locked commit to clone again; without it the cached copy is updated
 */
async function loadRegistry(
  registry: ReturnType<typeof createGitRegistry>,
  url: string,
  commit: string | undefined
): Promise<void> {
  try {
    if (commit) {
      await registry.cloneAtCommit(commit);
    } else {
      // Any file does: a valid registry has this one, and unlike exists(), fetch()
      // passes a clone error on.
      await registry.fetch('registry-manifest.yaml');
    }
  } catch (error) {
    // A registry without a manifest can still be valid
    const message = error instanceof Error ? error.message : String(error);
    if (!message.includes('not found') && !message.includes('FileNotFoundError')) {
      throw new Error(
        `Failed to clone registry from ${redactRepoUrl(url)}: ${redactUrl(message.replaceAll(url, () => redactRepoUrl(url)))}. ` +
          `Please check your network connection and registry configuration.`,
        { cause: error }
      );
    }
  }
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
    const ref = gitConfig.ref ?? 'main';
    const normalizedUrl = normalizeGitUrl(gitConfig.url);
    const lockedRepository = findLockedDependency(
      options.lockfile?.dependencies ?? {},
      gitConfig.url,
      // Lock generation resolves such a repository again, and reports it there
      { gitUrl: true, ...(options.allowMissingLockEntry ? { onConflict: () => undefined } : {}) }
    );
    if (
      lockedRepository &&
      lockedRepository[1].version !== ref &&
      !(isSemverRange(ref) && versionSatisfiesRange(lockedRepository[1].version, ref))
    ) {
      throw new Error(
        `Locked registry version ${lockedRepository[1].version} does not match configured ref ${ref}`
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

    const cachePath = cacheManager.getCachePath(normalizedUrl, ref);

    // A copy which does not match the lockfile, or none, is cloned at the locked commit
    let needsClone = (await cacheManager.get(normalizedUrl, ref)) === null;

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
        needsClone = true;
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

    await loadRegistry(
      registry,
      gitConfig.url,
      needsClone ? lockedRepository?.[1].commit : undefined
    );
    if (lockedRepository && !needsClone) {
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
