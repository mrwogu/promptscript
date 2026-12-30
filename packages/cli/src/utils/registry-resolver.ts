/**
 * Registry resolver utility for CLI commands.
 *
 * Handles resolving registry configuration to a local path that the compiler can use.
 * For git registries, this can require an existing cache or vendor checkout.
 */

import { homedir } from 'node:os';
import { existsSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import {
  FileNotFoundError,
  wrapResolveError,
  type Lockfile,
  type PromptScriptConfig,
} from '@promptscript/core';
import {
  CheckoutTakenOverError,
  assertLinksStayInRepository,
  createGitRegistry,
  folderIdentity,
  GitCacheManager,
  GitRefNotFoundError,
  loadVendorManifest,
  normalizeGitTimeout,
  normalizeGitUrl,
  readReplaceable,
  findLockedDependency,
  getCacheKey,
  isSemverRange,
  isRealPathInside,
  resolveVendoredRepository,
  verifyGitRepositoryCheckout,
  versionSatisfiesRange,
  waitForCheckout,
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

/** Run a clone or an update of the registry, and name the registry in its error. */
async function loadRegistry<T>(url: string, load: () => Promise<T>): Promise<T> {
  try {
    return await load();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const advice =
      error instanceof GitRefNotFoundError
        ? 'Please check registry.git.ref.'
        : 'Please check your network connection and registry configuration.';
    const shown = redactUrl(message.replaceAll(url, () => redactRepoUrl(url)));
    const reason = shown.endsWith('.') ? shown : `${shown}.`;
    // This error has its own advice, and the network is fine
    const text = error instanceof CheckoutTakenOverError ? reason : `${reason} ${advice}`;
    throw wrapResolveError(error, `Failed to clone registry from ${redactRepoUrl(url)}: ${text}`);
  }
}

/** Clone the registry, or update an expired copy. */
async function updateRegistry(registry: ReturnType<typeof createGitRegistry>): Promise<void> {
  try {
    // Any file does
    await registry.fetch('registry-manifest.yaml');
  } catch (error) {
    // A registry without a manifest is still valid
    if (!(error instanceof FileNotFoundError)) throw error;
  }
}

/** Compare the cached copy with the commit. It is a full checkout, so it must have all files. */
const verifyCommit = (cachePath: string, commit: string): Promise<void> =>
  verifyGitRepositoryCheckout(cachePath, '.git', commit, new Set(['.prs-cache-meta.json']));

async function isAtCommit(cachePath: string, commit: string): Promise<boolean> {
  try {
    await verifyCommit(cachePath, commit);
    return true;
  } catch {
    return false;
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

    const lockedCommit = lockedRepository?.[1].commit;
    // The folder which had the locked commit at the last look
    let verifiedFolder: string | undefined;

    const provideCopy = async (): Promise<string> => {
      let entry = await cacheManager.get(normalizedUrl, ref);
      if (!entry && options.readOnly) {
        // Another run can replace the copy, and there is no folder for a moment
        await waitForCheckout(cachePath, normalizeGitTimeout(gitConfig.timeout));
        entry = await cacheManager.get(normalizedUrl, ref);
      }
      verifiedFolder = undefined;
      if (entry && lockedCommit !== undefined) {
        let folder = await folderIdentity(cachePath);
        let isLocked = await isAtCommit(cachePath, lockedCommit);
        const isReplaced = folder === undefined || folder !== (await folderIdentity(cachePath));
        if (!isLocked && isReplaced && options.readOnly) {
          await waitForCheckout(cachePath, normalizeGitTimeout(gitConfig.timeout));
          folder = await folderIdentity(cachePath);
          isLocked = await isAtCommit(cachePath, lockedCommit);
        }
        // The files of a commit do not change, so the age of the copy does not matter
        if (isLocked) {
          verifiedFolder = folder;
          return cachePath;
        }
        if (options.readOnly) {
          throw new Error(
            `Cached Git registry does not match locked commit ${lockedCommit}: ${cachePath}. ` +
              'Diff mode is read-only and cannot repair registry caches. Run `prs vendor sync` or `prs compile` first.'
          );
        }
      } else if (entry && !entry.isStale) {
        return cachePath;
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
          enabled: config.registry?.cache?.enabled ?? true,
          ttl: config.registry?.cache?.ttl,
        },
      });
      await loadRegistry<unknown>(gitConfig.url, () =>
        lockedCommit === undefined ? updateRegistry(registry) : registry.cloneAtCommit(lockedCommit)
      );
      return cachePath;
    };

    return readReplaceable(
      provideCopy,
      async () => {
        // Also a copy which another run put there after the look
        const isVerified =
          verifiedFolder !== undefined && (await folderIdentity(cachePath)) === verifiedFolder;
        if (lockedCommit !== undefined && !isVerified) await verifyCommit(cachePath, lockedCommit);
        // The compiler reads the checkout as a plain folder, so its links are checked here
        await assertLinksStayInRepository(cachePath, gitConfig.url);
        // The path is checked when the repository is there
        return {
          path: await resolveRegistrySubPath(cachePath, gitConfig.path),
          isRemote: true,
          source: 'git',
          repositoryUrl: lockedRepository?.[0] ?? gitConfig.url,
          repositoryPath: cachePath,
        };
      },
      true
    );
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
  return loadRegistry(git.url, () =>
    createGitRegistry({
      url: git.url,
      fallbackUrl: git.fallbackUrl,
      auth: git.auth,
      timeout: git.timeout,
    }).findVersion(ref)
  );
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
