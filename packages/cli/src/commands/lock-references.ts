import { homedir } from 'node:os';
import { resolve, join } from 'node:path';
import { ResolveError, type Lockfile, type PromptScriptConfig } from '@promptscript/core';
import {
  RegistryCache,
  Resolver,
  redactRepoUrl,
  findLockedDependency,
} from '@promptscript/resolver';
import { resolveRegistryPath } from '../utils/registry-resolver.js';
import { defaultRegistryUrls } from '../utils/project-config.js';
import type { RemoteImport } from './lock-scanner.js';
import { collectRegistryReferences, type RegistryReferenceRoot } from './lock-reference-scanner.js';

/** The map key of the cache folder of an import, one folder for each URL. */
function importRootKey(
  lockKey: string,
  version: string,
  importUrl: string,
  cachePath: string
): string {
  return [lockKey, version, ...(importUrl === lockKey ? [] : [cachePath])].join('\0');
}

export async function generateLockfileReferences(
  config: PromptScriptConfig,
  entryPath: string,
  localPath: string,
  lockfile: Lockfile,
  imports: RemoteImport[],
  onRegistryImport?: (repoUrl: string, version: string, from?: string) => Promise<void>,
  lockedRepositories: readonly string[] = []
): Promise<NonNullable<Lockfile['references']>> {
  const registry = await resolveRegistryPath(config, { lockfile });
  const cacheDir = join(homedir(), '.promptscript', 'cache');
  // The repositories which registry files import are roots too
  const walked: RemoteImport[] = [];
  const resolver = new Resolver({
    registryPath: resolve(registry.path),
    localPath,
    lockfile,
    registries: config.registries,
    // `lockfile` holds the pins of this run only
    knownRepositories: [...defaultRegistryUrls(config), ...lockedRepositories],
    cacheDir,
    onRegistryImport: async (repoUrl, version, from) => {
      await onRegistryImport?.(repoUrl, version, from);
      walked.push({ repoUrl, version, path: '' });
    },
    referenceRoots:
      registry.repositoryUrl && registry.repositoryPath
        ? { [registry.repositoryUrl]: [registry.repositoryPath] }
        : undefined,
  });
  const resolved = await resolver.resolve(entryPath);
  if (!resolved.ast || resolved.errors.length > 0) {
    const summary = 'Cannot resolve project references';
    if (resolved.errors.length === 0) throw new Error(summary);
    throw new AggregateError(
      resolved.errors.map(
        ({ message, location }) => new ResolveError(`${summary}: ${message}`, location)
      ),
      `${summary}: ${resolved.errors.map(({ message }) => message).join('; ')}`
    );
  }

  const registryCache = new RegistryCache(cacheDir);
  const rootsByKey = new Map<string, RegistryReferenceRoot>();
  for (const [repoUrl, dependency] of Object.entries(lockfile.dependencies)) {
    if (dependency.source === 'md') {
      continue;
    }
    rootsByKey.set(`${repoUrl}\0${dependency.version}`, {
      repoUrl,
      version: dependency.version,
      cachePath: registryCache.getCachePath(repoUrl, dependency.version),
    });
  }
  if (registry.repositoryUrl && registry.repositoryPath) {
    const repositoryUrl = registry.repositoryUrl;
    const dependency = findLockedDependency(lockfile.dependencies, repositoryUrl);
    if (!dependency) {
      throw new Error(
        `Cannot lock references for unpinned repository: ${redactRepoUrl(repositoryUrl)}`
      );
    }
    rootsByKey.set(`${dependency[0]}\0${dependency[1].version}`, {
      repoUrl: dependency[0],
      version: dependency[1].version,
      cachePath: registry.repositoryPath,
    });
  }
  for (const remoteImport of [...imports, ...walked]) {
    const dependency = findLockedDependency(lockfile.dependencies, remoteImport.repoUrl, {
      path: remoteImport.path,
    });
    if (!dependency) {
      throw new Error(
        `Cannot lock references for unpinned repository: ${redactRepoUrl(remoteImport.repoUrl)}`
      );
    }
    const version = dependency[1].version;
    // Each URL has its own cache folder, also when two differ only in credentials.
    const cachePath = registryCache.getCachePath(remoteImport.repoUrl, version);
    rootsByKey.set(importRootKey(dependency[0], version, remoteImport.repoUrl, cachePath), {
      repoUrl: dependency[0],
      version,
      cachePath,
    });
  }

  return collectRegistryReferences(resolved.ast, [...rootsByKey.values()], lockfile.references);
}
