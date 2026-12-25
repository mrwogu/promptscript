import { writeFile, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { stringify as stringifyYaml } from 'yaml';
import { parseYaml } from '../utils/yaml.js';
import type { LockOptions } from '../types.js';
import { loadConfig, loadEffectiveConfig, findConfigFile } from '../config/loader.js';
import { createSpinner, ConsoleOutput } from '../output/console.js';
import type { Lockfile, LockfileDependency, PromptScriptConfig } from '@promptscript/core';
import { LOCKFILE_VERSION, isGitTimeoutError, isValidLockfile } from '@promptscript/core';
import { collectRemoteImports, type RemoteImport } from './lock-scanner.js';
import {
  chooseVersion,
  NoFittingVersionError,
  versionSignature,
  type VersionRequest,
} from './lock-versions.js';
import { findStaleVendoredRepositories } from './lock-vendor.js';
import { getEffectiveEntryPaths } from '../utils/build-profile.js';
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
  stripLockfileCredentials,
  lockRepositoryUrl,
  repositoryKey,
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

/** Walks of the imports until their versions stop changing */
const MAX_WALKS = 10;

interface RequestedDependency {
  requests: VersionRequest[];
  fallbackUrl?: string;
  auth?: GitAuthOptions;
  timeout?: number;
}

export interface RemoteDependencyOptions {
  /** Maximum wall-clock time for each Git operation in milliseconds */
  timeout?: number;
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
    const entryPaths = findEntryPaths(config, projectRoot);
    const registry = await resolveRegistryPath(config, {
      allowMissingLockEntry: true,
      ...(!options.update && Object.keys(existing.dependencies).length > 0
        ? { lockfile: existing }
        : {}),
    });
    const scannedByEntry = new Map<string, RemoteImport[]>();
    for (const entryPath of entryPaths) {
      scannedByEntry.set(
        entryPath,
        await collectRemoteImports(entryPath, {
          localPath,
          registryPath: resolve(registry.path),
          registries: config.registries,
          strict: true,
          includeLocations: true,
          // The imports of the default registry are read by the walk, at its pin
          ...(registry.repositoryUrl ? { skipFolder: resolve(registry.path) } : {}),
        })
      );
    }
    const scannedImports = [...scannedByEntry.values()].flat();

    if (aliasEntries.length === 0 && scannedImports.length === 0 && !defaultGitRegistry) {
      spinner.warn('No remote dependencies found');
      ConsoleOutput.muted('Add registries to promptscript.yaml or use @use github.com/... imports');
      return;
    }

    const requestedDependencies = new Map<string, RequestedDependency>();
    // URLs that differ only in credentials are one repository with one pin.
    const requestedUrls = new Map<string, string>();
    const requestKey = (url: string): string => {
      const clean = lockRepositoryUrl(url);
      const key = requestedUrls.get(clean) ?? url;
      requestedUrls.set(clean, key);
      return key;
    };

    if (defaultGitRegistry) {
      requestedDependencies.set(requestKey(defaultGitRegistry.url), {
        requests: [{ version: defaultGitRegistry.ref ?? 'main' }],
        ...(defaultGitRegistry.fallbackUrl ? { fallbackUrl: defaultGitRegistry.fallbackUrl } : {}),
        ...(defaultGitRegistry.auth ? { auth: defaultGitRegistry.auth } : {}),
        ...(defaultGitRegistry.timeout !== undefined
          ? { timeout: defaultGitRegistry.timeout }
          : {}),
      });
    }

    for (const [, entry] of aliasEntries) {
      const repoUrl = requestKey(typeof entry === 'string' ? entry : entry.url);
      const requested = requestedDependencies.get(repoUrl) ?? { requests: [] };
      requested.requests.push({ version: 'latest' });
      if (typeof entry !== 'string' && entry.fallbackUrl) {
        requested.fallbackUrl = entry.fallbackUrl;
      }
      if (typeof entry !== 'string' && entry.timeout !== undefined) {
        requested.timeout = entry.timeout;
      }
      requestedDependencies.set(repoUrl, requested);
    }

    for (const imp of scannedImports) {
      const repoUrl = requestKey(imp.repoUrl);
      const requested = requestedDependencies.get(repoUrl) ?? { requests: [] };
      requested.requests.push({
        version: imp.version || 'latest',
        ...(imp.sourceFile ? { at: relative(projectRoot, imp.sourceFile) } : {}),
      });
      requestedDependencies.set(repoUrl, requested);
    }

    const updatePackage = options.updatePackage;
    // A name which matches one spelling of a repository updates all of them
    const isUpdated = (repoUrl: string): boolean => {
      if (options.update !== true) return false;
      if (!updatePackage) return true;
      const name = repositoryKey(repoUrl);
      if (name === repositoryKey(updatePackage)) return true;
      const known = [
        repoUrl,
        ...requestedDependencies.keys(),
        ...Object.keys(existing.dependencies),
      ];
      return known.some((url) => repositoryKey(url) === name && url.includes(updatePackage));
    };

    // One answer of the remote for each set of versions, for all walks
    const resolvedPins = new Map<string, LockfileDependency>();
    const resolvePin = async (repoUrl: string, versions: string[]): Promise<LockfileDependency> => {
      const key = [repoUrl, ...versions].join('\0');
      const known = resolvedPins.get(key);
      if (known) return known;
      const requested = requestedDependencies.get(repoUrl);
      const previous = findLockedDependency(existing.dependencies, repoUrl, {
        onConflict: (message) => ConsoleOutput.warning(`${message} It is resolved again.`),
      })?.[1];
      const resolved = await resolveRemoteDependency(
        repoUrl,
        versions,
        previous,
        isUpdated(repoUrl),
        requested?.fallbackUrl,
        requested?.auth,
        { timeout: requested?.timeout }
      );
      if (previous?.skills?.length && previous.commit !== resolved.commit) {
        throw new Error(
          `${redactRepoUrl(repoUrl)} contains managed skills. Run "prs skills update" to refresh it atomically.`
        );
      }
      resolvedPins.set(key, resolved);
      return resolved;
    };

    // The scan reads local files only. The imports of registry files are found by the
    // walk which hashes the references. A version which changes the pin starts it again,
    // so that nothing in the lockfile comes from another commit.
    let fileRequests = new Map<string, VersionRequest[]>();
    let dependencies: Record<string, LockfileDependency> = {};
    let references: NonNullable<Lockfile['references']> = {};
    let overrides: string[] = [];
    let asked: string[] = [];
    const everAsked = new Map<string, Set<string>>();
    for (let walk = 1; ; walk++) {
      // The pins of the walk before, and what is wrong with the requests of its versions
      const provisional = dependencies;
      const conflicts = new Map<string, NoFittingVersionError>();
      dependencies = {};
      overrides = [];
      const signatures = new Map<string, string>();
      const requestsOf = (
        repoUrl: string,
        found: Map<string, VersionRequest[]>
      ): VersionRequest[] => spellingRequests(repoUrl, requestedDependencies, found);
      const pin = async (repoUrl: string, requests: VersionRequest[]): Promise<void> => {
        signatures.set(repoUrl, versionSignature(requests));
        let chosen;
        try {
          chosen = await chooseVersion(repoUrl, requests, (versions) =>
            resolvePin(repoUrl, versions)
          );
        } catch (error) {
          // A file of a version which is not selected in the end may have asked, so the walk
          // goes on and reads which files still ask. What the project writes fails at once.
          const onlyFiles = requests.every(
            ({ version, from }) => version === 'latest' || from !== undefined
          );
          if (!(error instanceof NoFittingVersionError)) throw error;
          const before =
            provisional[repoUrl] ?? (onlyFiles ? await resolvePin(repoUrl, ['latest']) : undefined);
          if (!before) throw error;
          conflicts.set(repoUrl, error);
          dependencies[repoUrl] = before;
          return;
        }
        dependencies[repoUrl] = chosen.pin;
        for (const { version, from } of chosen.overridden) {
          overrides.push(
            `${from} asks for ${version} of ${redactRepoUrl(repoUrl)}. ` +
              `The version of your project is used: ${chosen.pin.version}.`
          );
        }
      };
      const repositories = new Set([...requestedDependencies.keys(), ...fileRequests.keys()]);
      for (const repoUrl of repositories) {
        await pin(repoUrl, requestsOf(repoUrl, fileRequests));
      }
      preserveSkillEntries(existing, dependencies, requestKey);

      const found = new Map<string, VersionRequest[]>();
      const onImport = async (importUrl: string, version: string, from?: string): Promise<void> => {
        const repoUrl = requestKey(importUrl);
        // An entry of `prs skills add` which no file here imports keeps its pin.
        if (dependencies[repoUrl] && !signatures.has(repoUrl)) return;
        const request = { version: version || 'latest', ...(from ? { from } : {}) };
        found.set(repoUrl, [...(found.get(repoUrl) ?? []), request]);
        if (!signatures.has(repoUrl)) await pin(repoUrl, requestsOf(repoUrl, found));
      };

      let failure: unknown;
      try {
        references = {};
        for (const [entryPath, imports] of scannedByEntry) {
          Object.assign(
            references,
            await generateLockfileReferences(
              config,
              entryPath,
              localPath,
              {
                version: LOCKFILE_VERSION,
                dependencies,
                ...(existing.references ? { references: existing.references } : {}),
              },
              imports,
              onImport
            )
          );
        }
      } catch (error) {
        failure = error;
      }

      asked = [...signatures.keys()];
      for (const [repoUrl, requests] of found) {
        for (const { version, from } of requests) {
          if (version === 'latest' || !from) continue;
          const lines = everAsked.get(repoUrl) ?? new Set<string>();
          everAsked.set(repoUrl, lines.add(`${from} asks for ${version}`));
        }
      }
      // A walk which failed saw only a part of the imports
      const next = failure ? mergeRequests(fileRequests, found) : found;
      const settled = [...new Set([...signatures.keys(), ...next.keys()])].every(
        (repoUrl) => signatures.get(repoUrl) === versionSignature(requestsOf(repoUrl, next))
      );
      if (settled) {
        const [conflict] = conflicts.values();
        if (conflict) throw conflict;
        if (failure) {
          explainVersions(failure, dependencies, (repoUrl) => requestsOf(repoUrl, next));
          throw failure;
        }
        sharePins(dependencies, requestedDependencies, found);
        break;
      }
      if (walk === MAX_WALKS) {
        const unsettled = [...everAsked].map(
          ([repoUrl, lines]) => `${redactRepoUrl(repoUrl)}: ${[...lines].join(', ')}`
        );
        throw new Error(
          'The versions which the imports ask for do not settle, because the files of one ' +
            `version ask for another one. ${unsettled.join('; ')}. ` +
            'Write the version to use in an @use of your project.',
          { cause: failure ?? [...conflicts.values()][0] }
        );
      }
      fileRequests = next;
    }
    for (const message of overrides) ConsoleOutput.warning(message);

    if (updatePackage && ![...requestedDependencies.keys(), ...asked].some(isUpdated)) {
      throw new Error(`No dependency matched: ${updatePackage}`);
    }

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
    await writeFile(LOCKFILE_PATH, stringifyYaml(stored), 'utf-8');

    spinner.succeed(isUpdateCommand ? 'Lockfile updated' : 'Lockfile generated');
    ConsoleOutput.success(LOCKFILE_PATH);
    ConsoleOutput.newline();
    ConsoleOutput.muted(`${Object.keys(stored.dependencies).length} dependenc(y/ies) locked`);
    if (!isUpdateCommand) {
      ConsoleOutput.muted('Run "prs update" to re-resolve versions against the remote');
    }
    const stale = await findStaleVendoredRepositories(stored);
    if (stale.length > 0) {
      ConsoleOutput.warning(
        `The vendor directory does not match the lockfile for ${stale.join(', ')}. ` +
          'Run `prs vendor sync`, else `prs compile` fails.'
      );
    }
  } catch (error) {
    spinner.fail(isUpdateCommand ? 'Failed to update lockfile' : 'Failed to generate lockfile');
    // A Git error can name a URL with a token in its query
    printError(error, { cleanText: redactUrl });
    process.exitCode = 1;
  }
}

/**
 * The files which a build starts from. A build entry which is not there fails its build
 * with or without a lockfile, so it is left out.
 */
function findEntryPaths(config: PromptScriptConfig, projectRoot: string): string[] {
  const configured = getEffectiveEntryPaths(config).map((path) => resolve(projectRoot, path));
  const main = resolve(projectRoot, config.input?.entry ?? '.promptscript/project.prs');
  const present = [...new Set([...configured, main])].filter((path) => existsSync(path));
  if (present.length === 0) return [configured[0]!];
  for (const path of configured.filter((path) => !present.includes(path))) {
    ConsoleOutput.warning(`Build entry not found, its imports are not locked: ${path}`);
  }
  return present;
}

/** Keep the entries which `prs skills add` wrote for Markdown sources. */
function preserveSkillEntries(
  existing: Lockfile,
  dependencies: Record<string, LockfileDependency>,
  requestKey: (url: string) => string
): void {
  for (const [key, dep] of Object.entries(existing.dependencies)) {
    if (dep.source === 'md') {
      const name = requestKey(key);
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
  refreshManagedSkillOwnerIntegrity(dependencies);
}

/**
 * The requests for one URL. A repository has one version however it is written, so the
 * requests of registry files count for every spelling. A spelling for which the project
 * writes no version takes the one which the project writes for another spelling.
 */
function spellingRequests(
  repoUrl: string,
  project: ReadonlyMap<string, RequestedDependency>,
  found: ReadonlyMap<string, VersionRequest[]>
): VersionRequest[] {
  const spellings = [...new Set([...project.keys(), ...found.keys(), repoUrl])].filter(
    (url) => repositoryKey(url) === repositoryKey(repoUrl)
  );
  const named = (url: string): VersionRequest[] =>
    (project.get(url)?.requests ?? []).filter(({ version }) => version !== 'latest');
  const own = project.get(repoUrl)?.requests ?? [];
  // A spelling which nothing imports, such as an unused alias, decides nothing
  if (!found.has(repoUrl) && !own.some(({ at }) => at !== undefined)) return own;
  return [
    ...own,
    ...(named(repoUrl).length > 0 ? [] : spellings.flatMap(named)),
    ...(found.get(repoUrl) ?? []).filter(({ from }) => from === undefined),
    ...spellings.flatMap((url) => (found.get(url) ?? []).filter(({ from }) => from !== undefined)),
  ];
}

/**
 * Give a spelling which nothing imports, such as an unused alias, the pin of the imported
 * ones when they have one commit, so that all of them share a vendor folder.
 */
function sharePins(
  dependencies: Record<string, LockfileDependency>,
  project: ReadonlyMap<string, RequestedDependency>,
  found: ReadonlyMap<string, VersionRequest[]>
): void {
  const isImported = (url: string): boolean =>
    found.has(url) || (project.get(url)?.requests ?? []).some(({ at }) => at !== undefined);
  const writesVersion = (url: string): boolean =>
    (project.get(url)?.requests ?? []).some(({ version }) => version !== 'latest');
  const imported = Object.entries(dependencies).filter(([url]) => isImported(url));
  for (const [repoUrl, dependency] of Object.entries(dependencies)) {
    if (isImported(repoUrl) || writesVersion(repoUrl) || dependency.source === 'md') continue;
    const others = imported.filter(([url]) => repositoryKey(url) === repositoryKey(repoUrl));
    if (new Set(others.map(([, other]) => other.commit)).size !== 1) continue;
    const { version, commit, integrity } = others[0]![1];
    dependencies[repoUrl] = { ...dependency, version, commit, integrity };
  }
}

function mergeRequests(
  first: Map<string, VersionRequest[]>,
  second: Map<string, VersionRequest[]>
): Map<string, VersionRequest[]> {
  const merged = new Map(first);
  for (const [repoUrl, requests] of second) {
    merged.set(repoUrl, [...(merged.get(repoUrl) ?? []), ...requests]);
  }
  return merged;
}

/** Say which version a failed walk read and who asked for it. */
function explainVersions(
  failure: unknown,
  dependencies: Record<string, LockfileDependency>,
  requestsOf: (repoUrl: string) => VersionRequest[]
): void {
  const message = failure instanceof Error ? failure.message : String(failure);
  const pinned = Object.entries(dependencies).filter(([, { version }]) => version !== 'latest');
  const named = pinned.filter(([repoUrl]) => message.includes(redactRepoUrl(repoUrl)));
  for (const [repoUrl, { version }] of named.length > 0 ? named : pinned) {
    const asking = new Set(
      requestsOf(repoUrl)
        .filter((request) => request.version !== 'latest')
        .map((request) => request.from ?? 'your project')
    );
    if (asking.size === 0) continue;
    ConsoleOutput.warning(
      `${redactRepoUrl(repoUrl)} is read at ${version}, asked for by ${[...asking].join(', ')}.`
    );
  }
}

function hasResolvedPin(dependency: LockfileDependency | undefined): boolean {
  return (
    dependency !== undefined &&
    dependency.commit !== UNRESOLVED_COMMIT &&
    /^[0-9a-f]{40}$/i.test(dependency.commit)
  );
}

function toRemoteUrl(repoUrl: string): string {
  // Normalizing gives an https URL, so an http registry is asked as written, as
  // a clone does. GitRegistry then sends it no token.
  if (repoUrl.startsWith('git@') || /^(?:ssh|file|http):\/\//i.test(repoUrl)) {
    return repoUrl;
  }
  const withProtocol = /^[a-z][a-z\d+.-]*:\/\//i.test(repoUrl) ? repoUrl : `https://${repoUrl}`;
  return normalizeGitUrl(withProtocol);
}

/** A token clone and a fetch of a commit say in an error that the ref is not there. */
function asMissingRef(thrown: unknown, repoUrl: string): Error {
  const error = thrown instanceof Error ? thrown : new Error(String(thrown));
  const said = /(?:couldn't find remote ref|not our ref)(?: ([0-9a-f]{40}))?/i.exec(error.message);
  if (said?.[1]) {
    return new NoFittingVersionError(`Commit ${said[1]} is not in ${redactRepoUrl(repoUrl)}`);
  }
  const missing = said !== null || error instanceof GitRefNotFoundError;
  // The askers are written behind the message, with a full stop before them
  return missing ? new NoFittingVersionError(error.message.replace(/\.$/, '')) : error;
}

/**
 * A repository which answers but has no such tag or branch is a version which nothing
 * matches, so the walk can leave it open like one of a range.
 */
function unresolvedError(
  repoUrl: string,
  ref: string | undefined,
  { accessible, error }: { accessible: boolean; error?: string }
): Error {
  const message = error ?? `Could not resolve a commit for ${redactRepoUrl(repoUrl)}`;
  return accessible && ref ? new NoFittingVersionError(message) : new Error(message);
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
        throw unresolvedError(repoUrl, resolvedRef, validation);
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
      lastError = asMissingRef(error, repoUrl);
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
    if (!matchedVersion) {
      throw new NoFittingVersionError(
        `No remote version of ${redactRepoUrl(repoUrl)} matches ${explicitVersions.join(', ')}`
      );
    }
    return matchedVersion;
  } else if (explicitVersions.length === 1) {
    return explicitVersions[0]!;
  }

  throw new NoFittingVersionError(
    `Conflicting versions requested for ${redactRepoUrl(repoUrl)}: ${explicitVersions.join(', ')}`
  );
}
