import { writeFile, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { stringify as stringifyYaml } from 'yaml';
import { parseYaml } from '../utils/yaml.js';
import type { LockOptions } from '../types.js';
import { loadConfig, loadEffectiveConfig, findConfigFile } from '../config/loader.js';
import { createSpinner, ConsoleOutput } from '../output/console.js';
import type { Lockfile, LockfileDependency } from '@promptscript/core';
import { LOCKFILE_VERSION, isGitTimeoutError, isValidLockfile } from '@promptscript/core';
import { collectRemoteImports } from './lock-scanner.js';
import {
  createGitRegistry,
  GitRefNotFoundError,
  isSemverRange,
  normalizeGitUrl,
  redactUrl,
  findLockedDependency,
  validateRemoteAccess,
  warnFallbackUsed,
  versionSatisfiesRange,
  type GitAuthOptions,
  redactRepoUrl,
  assertRepositoryAddress,
  isHiddenUrl,
  stripLockfileCredentials,
  lockRepositoryUrl,
  repositoryAddress,
} from '@promptscript/resolver';
import { printableLockfile } from '../utils/printable-config.js';
import { printError } from '../utils/located-errors.js';
import { openLockfile } from '../utils/lock-credentials.js';
import { generateLockfileReferences } from './lock-references.js';
import { resolveRegistryPath } from '../utils/registry-resolver.js';
import {
  PENDING_INTEGRITY,
  refreshManagedSkillOwnerIntegrity,
} from '../utils/skill-lock-integrity.js';

/** Path to the lockfile relative to cwd. */
export const LOCKFILE_PATH = 'promptscript.lock';
const UNRESOLVED_COMMIT = '0000000000000000000000000000000000000000';

interface RequestedDependency {
  versions: Set<string>;
  fallbackUrl?: string;
  auth?: GitAuthOptions;
  timeout?: number;
}

export interface RemoteDependencyOptions {
  /** Maximum wall-clock time for each Git operation in milliseconds */
  timeout?: number;
}

/** A repository entry gets the name of its pin. A single skill keeps its own name. */
function preservedName(
  key: string,
  dep: LockfileDependency,
  repositoryName: (url: string) => string
): string {
  return dep.skills ? repositoryName(key) : key;
}

/** A key which may hold a part of a password is written as it is, so say how to avoid that. */
function warnSplitUserPart(dependencies: Lockfile['dependencies']): void {
  for (const key of Object.keys(dependencies).filter((name) => isHiddenUrl(name))) {
    ConsoleOutput.warning(
      `${redactRepoUrl(key)} is written to promptscript.lock as it is. If it holds a password ` +
        'or a token, write "@" as %40 in a path and "/" as %2F in a user part.'
    );
  }
}

/** Say which repository was pinned both with and without `https://`: one of the pins goes. */
function warnDroppedPins(
  before: Lockfile['dependencies'] | undefined,
  after: Lockfile['dependencies']
): void {
  for (const key of Object.keys(before ?? {})) {
    const address = repositoryAddress(key);
    if (address !== key && before?.[address] && !after[key]) {
      ConsoleOutput.warning(
        `${redactRepoUrl(address)} was pinned twice, with and without "https://". One pin is kept.`
      );
    }
  }
}

/**
 * Generate or update promptscript.lock by resolving all remote imports.
 *
 * This command collects the registry aliases configured in the project and
 * every remote import (user aliases included), then writes a lockfile that
 * pins each dependency to a resolved version and commit hash for reproducible
 * builds.
 *
 * Existing pins are preserved unless --update is used.
 */
export async function lockCommand(options: LockOptions): Promise<void> {
  const isUpdateCommand = options.command === 'update';
  const spinner = createSpinner(
    isUpdateCommand ? 'Updating lockfile...' : 'Generating lockfile...'
  ).start();

  try {
    const configFile = findConfigFile();
    if (!configFile) {
      spinner.fail('No project config found');
      ConsoleOutput.muted('Run: prs init');
      process.exitCode = 1;
      return;
    }

    const config = await loadEffectiveConfig();

    // Pin only project aliases. A user alias gets pinned through the imports
    // that use it, so personal aliases never land in the shared lockfile.
    const aliasEntries = Object.entries((await loadConfig()).registries ?? {});
    const defaultGitRegistry = config.registry?.git;

    // Load existing lockfile to preserve already-resolved entries
    let existing: Lockfile = { version: LOCKFILE_VERSION, dependencies: {} };
    if (existsSync(LOCKFILE_PATH)) {
      try {
        const raw = await readFile(LOCKFILE_PATH, 'utf-8');
        const parsed: unknown = parseYaml(raw, { maxAliasCount: 100 });
        if (!isValidLockfile(parsed)) {
          throw new Error('Invalid lockfile structure');
        }
        // Entries with conflicting pins are dropped here and resolved again.
        existing = openLockfile(parsed, config, (message) =>
          ConsoleOutput.warning(`${message} It is resolved again.`)
        );
      } catch (error) {
        throw new Error(`Cannot read ${LOCKFILE_PATH}. Fix or remove the malformed lockfile.`, {
          cause: error,
        });
      }
    }

    // Scan .prs files for remote @use imports
    const projectRoot = process.cwd();
    const localPath = resolve(projectRoot, '.promptscript');
    const entryPath = config.input?.entry
      ? resolve(projectRoot, config.input.entry)
      : resolve(localPath, 'project.prs');
    const registry = await resolveRegistryPath(config, {
      allowMissingLockEntry: true,
      ...(!options.update && Object.keys(existing.dependencies).length > 0
        ? { lockfile: existing }
        : {}),
    });
    const scannedImports = await collectRemoteImports(entryPath, {
      localPath,
      registryPath: resolve(registry.path),
      registries: config.registries,
      strict: true,
    });

    if (aliasEntries.length === 0 && scannedImports.length === 0 && !defaultGitRegistry) {
      spinner.warn('No remote dependencies found');
      ConsoleOutput.muted('Add registries to promptscript.yaml or use @use github.com/... imports');
      return;
    }

    const requestedDependencies = new Map<string, RequestedDependency>();
    // URLs that differ only in credentials are one repository with one pin.
    const requestedUrls = new Map<string, string>();
    const requestKey = (url: string): string => {
      const address = repositoryAddress(url);
      const clean = lockRepositoryUrl(address);
      const key = requestedUrls.get(clean) ?? address;
      requestedUrls.set(clean, key);
      return key;
    };

    if (defaultGitRegistry) {
      requestedDependencies.set(requestKey(defaultGitRegistry.url), {
        versions: new Set([defaultGitRegistry.ref ?? 'main']),
        ...(defaultGitRegistry.fallbackUrl ? { fallbackUrl: defaultGitRegistry.fallbackUrl } : {}),
        ...(defaultGitRegistry.auth ? { auth: defaultGitRegistry.auth } : {}),
        ...(defaultGitRegistry.timeout !== undefined
          ? { timeout: defaultGitRegistry.timeout }
          : {}),
      });
    }

    for (const [, entry] of aliasEntries) {
      const repoUrl = requestKey(typeof entry === 'string' ? entry : entry.url);
      const requested = requestedDependencies.get(repoUrl) ?? {
        versions: new Set<string>(),
      };
      requested.versions.add('latest');
      if (typeof entry !== 'string' && entry.fallbackUrl) {
        requested.fallbackUrl = entry.fallbackUrl;
      }
      if (typeof entry !== 'string' && entry.timeout !== undefined) {
        requested.timeout = entry.timeout;
      }
      requestedDependencies.set(repoUrl, requested);
    }

    for (const imp of scannedImports) {
      const requestedVersion = imp.version || 'latest';
      const repoUrl = requestKey(imp.repoUrl);
      const requested = requestedDependencies.get(repoUrl) ?? {
        versions: new Set<string>(),
      };
      requested.versions.add(requestedVersion);
      requestedDependencies.set(repoUrl, requested);
    }

    const updatePackage = options.updatePackage;
    const isUpdated = (repoUrl: string): boolean =>
      options.update === true && (!updatePackage || repoUrl.includes(updatePackage));
    const assertUpdateMatches = (): void => {
      if (updatePackage && ![...requestedDependencies.keys()].some(isUpdated)) {
        throw new Error(`No dependency matched: ${updatePackage}`);
      }
    };

    const dependencies: Record<string, LockfileDependency> = {};
    const pin = async (repoUrl: string, requested: RequestedDependency): Promise<void> => {
      const previous = findLockedDependency(existing.dependencies, repoUrl, {
        onConflict: (message) => ConsoleOutput.warning(`${message} It is resolved again.`),
      })?.[1];
      const resolved = await resolveRemoteDependency(
        repoUrl,
        [...requested.versions],
        previous,
        isUpdated(repoUrl),
        requested.fallbackUrl,
        requested.auth,
        { timeout: requested.timeout }
      );
      if (previous?.skills?.length && previous.commit !== resolved.commit) {
        throw new Error(
          `${redactRepoUrl(repoUrl)} contains managed skills. Run "prs skills update" to refresh it atomically.`
        );
      }
      dependencies[repoUrl] = resolved;
    };
    for (const [repoUrl, requested] of requestedDependencies) {
      await pin(repoUrl, requested);
    }

    // The scan reads local files only. The imports of registry files get their pins
    // while the references are resolved.
    const pinImport = async (importUrl: string, version: string): Promise<void> => {
      const repoUrl = requestKey(importUrl);
      // An entry of `prs skills add` which no file here imports keeps its pin.
      if (dependencies[repoUrl] && !requestedDependencies.has(repoUrl)) return;
      const requested = requestedDependencies.get(repoUrl) ?? { versions: new Set<string>() };
      const requestedVersion = version || 'latest';
      if (requested.versions.has(requestedVersion)) return;
      requested.versions.add(requestedVersion);
      requestedDependencies.set(repoUrl, requested);
      await pin(repoUrl, requested);
    };

    // Preserve .md-sourced entries from previous lock (managed by `prs skills add`)
    if (existing.dependencies) {
      for (const [key, dep] of Object.entries(existing.dependencies)) {
        if (dep.source === 'md') {
          const name = preservedName(key, dep, requestKey);
          const resolved = dependencies[name];
          dependencies[name] = resolved
            ? {
                ...resolved,
                source: 'md',
                ...(dep.skills ? { skills: dep.skills } : {}),
                ...(dep.gitUrl ? { gitUrl: dep.gitUrl } : {}),
              }
            : dep;
        }
      }
    }
    refreshManagedSkillOwnerIntegrity(dependencies);

    const references = await generateLockfileReferences(
      config,
      entryPath,
      localPath,
      {
        version: LOCKFILE_VERSION,
        dependencies,
        ...(existing.references ? { references: existing.references } : {}),
      },
      scannedImports,
      pinImport
    );
    assertUpdateMatches();
    warnDroppedPins(existing.dependencies, dependencies);

    const lockfile: Lockfile = {
      version: LOCKFILE_VERSION,
      dependencies,
      ...(Object.keys(references).length > 0 ? { references } : {}),
    };

    if (options.dryRun) {
      spinner.succeed('Dry run — lockfile not written');
      ConsoleOutput.newline();
      console.log(stringifyYaml(printableLockfile(stripLockfileCredentials(lockfile))));
      return;
    }

    const stored = stripLockfileCredentials(lockfile);
    warnSplitUserPart(dependencies);
    await writeFile(LOCKFILE_PATH, stringifyYaml(stored), 'utf-8');

    spinner.succeed(isUpdateCommand ? 'Lockfile updated' : 'Lockfile generated');
    ConsoleOutput.success(LOCKFILE_PATH);
    ConsoleOutput.newline();
    ConsoleOutput.muted(`${Object.keys(stored.dependencies).length} dependenc(y/ies) locked`);
    if (!isUpdateCommand) {
      ConsoleOutput.muted('Run "prs update" to re-resolve versions against the remote');
    }
  } catch (error) {
    spinner.fail(isUpdateCommand ? 'Failed to update lockfile' : 'Failed to generate lockfile');
    // A Git error can name a URL with a token in its query
    printError(error, { cleanText: redactUrl });
    process.exitCode = 1;
  }
}

function hasResolvedPin(dependency: LockfileDependency | undefined): boolean {
  return (
    dependency !== undefined &&
    dependency.commit !== UNRESOLVED_COMMIT &&
    /^[0-9a-f]{40}$/i.test(dependency.commit)
  );
}

/** A drive letter or the `host:path` form of SSH, which Git reads on its own. */
const READ_BY_GIT = /^(?:[a-z]:[/\\]|[a-z\d][\w.-]*:(?!:|\d*\/))/i;

function toRemoteUrl(repoUrl: string): string {
  const asWritten = repositoryAddress(repoUrl) === repoUrl && !repoUrl.includes('://');
  if (asWritten && READ_BY_GIT.test(repoUrl)) return repoUrl;
  // Normalizing gives an https URL, so an http registry is asked as written, as
  // a clone does. GitRegistry then sends it no token.
  if (repoUrl.startsWith('git@') || /^(?:ssh|file|http):\/\//i.test(repoUrl)) {
    return repoUrl;
  }
  const withProtocol = /^[a-z][a-z\d+.-]*:\/\//i.test(repoUrl) ? repoUrl : `https://${repoUrl}`;
  return normalizeGitUrl(withProtocol);
}

export async function resolveRemoteDependency(
  repoUrl: string,
  requestedVersions: string[],
  existing: LockfileDependency | undefined,
  forceUpdate: boolean,
  fallbackUrl?: string,
  auth?: GitAuthOptions,
  options: RemoteDependencyOptions = {}
): Promise<LockfileDependency> {
  const canReuse =
    !forceUpdate &&
    hasResolvedPin(existing) &&
    requestedVersions.every(
      (version) =>
        version === 'latest' ||
        existing?.version === version ||
        (existing !== undefined &&
          isSemverRange(version) &&
          versionSatisfiesRange(existing.version, version))
    );
  if (canReuse && existing) {
    return fallbackUrl ? { ...existing, gitUrl: fallbackUrl } : existing;
  }

  const remoteUrls = [repoUrl, fallbackUrl].filter(
    (candidate): candidate is string => candidate !== undefined
  );
  // Checked as written: a scheme added to the value would hide what it starts with
  remoteUrls.forEach((candidate) => assertRepositoryAddress(candidate));
  let lastError: Error | undefined;

  for (const candidate of remoteUrls) {
    try {
      const remoteUrl = toRemoteUrl(candidate);
      const candidateAuth = candidate === repoUrl ? auth : undefined;
      const resolvedVersion = await resolveRequestedVersion(
        repoUrl,
        remoteUrl,
        requestedVersions,
        candidateAuth,
        options
      );
      const resolvedRef = resolvedVersion === 'latest' ? undefined : resolvedVersion;
      const validation = candidateAuth
        ? {
            accessible: true,
            headCommit: await createGitRegistry({
              url: remoteUrl,
              auth: candidateAuth,
              ...(options.timeout !== undefined ? { timeout: options.timeout } : {}),
            }).getCommitHash(resolvedRef),
          }
        : options.timeout !== undefined
          ? await validateRemoteAccess(remoteUrl, resolvedRef, { timeout: options.timeout })
          : await validateRemoteAccess(remoteUrl, resolvedRef);
      if (!validation.accessible || !validation.headCommit) {
        throw new Error(
          validation.error ?? `Could not resolve a commit for ${redactRepoUrl(repoUrl)}`
        );
      }

      if (candidate !== repoUrl) warnFallbackUsed(repoUrl, candidate);
      return {
        version: resolvedVersion,
        commit: validation.headCommit,
        integrity:
          existing?.commit === validation.headCommit ? existing.integrity : PENDING_INTEGRITY,
        ...(existing?.source ? { source: existing.source } : {}),
        ...(existing?.skills ? { skills: existing.skills } : {}),
        ...(fallbackUrl ? { gitUrl: fallbackUrl } : {}),
      };
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
      if (isGitTimeoutError(lastError)) {
        break;
      }
    }
  }

  throw lastError ?? new Error(`Could not resolve ${redactRepoUrl(String(repoUrl))}`);
}

async function resolveRequestedVersion(
  repoUrl: string,
  remoteUrl: string,
  requestedVersions: string[],
  auth?: GitAuthOptions,
  options: RemoteDependencyOptions = {}
): Promise<string> {
  const explicitVersions = [
    ...new Set(requestedVersions.filter((version) => version !== 'latest')),
  ];
  if (explicitVersions.length === 0) {
    return 'latest';
  }

  if (explicitVersions.every(isSemverRange)) {
    const registry = createGitRegistry({
      url: remoteUrl,
      auth,
      ...(options.timeout !== undefined ? { timeout: options.timeout } : {}),
    });
    const matchedVersion = await registry.resolveVersion(remoteUrl, explicitVersions);
    if (!matchedVersion && explicitVersions.length === 1) {
      throw new GitRefNotFoundError(explicitVersions[0]!, remoteUrl);
    }
    if (!matchedVersion) {
      throw new Error(
        `No remote version of ${redactRepoUrl(repoUrl)} matches ${explicitVersions.join(', ')}`
      );
    }
    return matchedVersion;
  } else if (explicitVersions.length === 1) {
    return explicitVersions[0]!;
  }

  throw new Error(
    `Conflicting versions requested for ${redactRepoUrl(repoUrl)}: ${explicitVersions.join(', ')}`
  );
}
