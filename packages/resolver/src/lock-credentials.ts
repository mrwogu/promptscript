/**
 * Repository URLs in the lockfile and the vendor manifest are stored without
 * credentials. The config stays the only place that holds them.
 *
 * @module lock-credentials
 */

import {
  ErrorCode,
  ResolveError,
  type Lockfile,
  type LockfileDependency,
  type RegistriesConfig,
} from '@promptscript/core';
import { redactRepoUrl, stripUrlCredentials, redactUrl } from './git-url-utils.js';

/** An SSH URL whose user is `git`, the one user name that is known to be no secret. */
const PLAIN_GIT_SSH = /^(?:ssh:\/\/git@|git@[^@/:]+:)[^@]*$/i;

/** The `user@host:path` form of SSH, with the host and the path. The user can hold an `@`. */
const SCP_WITH_USER = /^[^/:\s]+@([^@/:\s]+):(?!\/\/|\d+\/)\/?([^@]*)$/;

/**
 * A repository URL as the lockfile stores it: without a user name, a password
 * or a token. Only the SSH user `git` stays.
 */
export function lockRepositoryUrl(url: string): string {
  if (PLAIN_GIT_SSH.test(url)) {
    // The `git@` user stays, a token in the query does not
    const query = url.indexOf('?');
    return query < 0 ? url : url.slice(0, query) + redactUrl(url.slice(query));
  }
  const scp = SCP_WITH_USER.exec(url);
  return scp ? `ssh://${scp[1]}/${scp[2]}` : stripUrlCredentials(url);
}

/**
 * The name of a repository in comparisons and lookups, the same for all the
 * ways to write its URL: with or without credentials, a scheme, the SSH form or
 * a `.git` suffix. Not for storing, which is what {@link lockRepositoryUrl} does.
 */
export function repositoryKey(url: string): string {
  const path = lockRepositoryUrl(url)
    .replace(/^git@([^:/]+):/, '$1/')
    .replace(/^(?:https?|git|ssh):\/\//i, '')
    .replace(/^git@/, '')
    .replace(/\.git(?=\/|$)/, '');
  // A host name is the same in any case
  const name = path.replace(/^[^/:]+/, (host) => host.toLowerCase());
  return name.endsWith('/') ? name.slice(0, -1) : name;
}

/** What {@link findLockedDependency} accepts besides the repository itself. */
export interface LockLookupOptions {
  /** Path of an import, which an `md` entry of its own can pin */
  path?: string;
  /** Also match the clone URL that an entry stores */
  gitUrl?: boolean;
  /**
   * For a command that resolves the repository again: called instead of the
   * throw, and the lookup finds nothing
   */
  onConflict?: LockConflictHandler;
}

/**
 * The lockfile entry of a repository. An entry that stores this URL wins over
 * one that writes the same repository another way, so each way keeps its pin.
 *
 * @param dependencies - Dependencies of the lockfile
 * @param repoUrl - Repository URL, with or without credentials
 * @returns The key and the entry, or undefined
 * @throws ResolveError without `onConflict`, when only other ways to write the
 * URL are locked, with different pins
 */
export function findLockedDependency(
  dependencies: Lockfile['dependencies'],
  repoUrl: string,
  options: LockLookupOptions = {}
): [string, LockfileDependency] | undefined {
  const entries = Object.entries(dependencies);
  const find = (
    nameOf: (url: string) => string
  ): Array<[string, LockfileDependency]> | undefined => {
    const name = nameOf(repoUrl);
    const groups = [
      entries.filter(([key]) => nameOf(key) === name),
      entries.filter(
        ([, { gitUrl }]) => options.gitUrl && gitUrl !== undefined && nameOf(gitUrl) === name
      ),
      entries.filter(
        ([key, { source }]) =>
          options.path !== undefined && source === 'md' && nameOf(key) === `${name}/${options.path}`
      ),
    ];
    return groups.find((group) => group.length > 0);
  };

  const exact = find(lockRepositoryUrl);
  if (exact) return exact[0];
  const [first, ...others] = find(repositoryKey) ?? [];
  if (
    first &&
    others.some(
      ([, { version, commit }]) => version !== first[1].version || commit !== first[1].commit
    )
  ) {
    const conflict = conflictOf(
      repoUrl,
      [first, ...others].map(([, dependency]) => dependency)
    );
    if (options.onConflict) {
      options.onConflict(conflict);
      return undefined;
    }
    // Only `prs lock` writes an entry for every URL that is asked
    refuse(`${conflict} Run \`prs lock\` to pin it again.`);
  }
  return first;
}

/**
 * Called when two lockfile entries of one repository, which differ only in the
 * credentials of their URL, pin different versions or commits.
 */
export type LockConflictHandler = (message: string) => void;

function refuse(message: string): never {
  throw new ResolveError(message, undefined, ErrorCode.LOCKFILE_INTEGRITY);
}

/** What repairs a repository with two pins: `prs lock` cannot, when skills are on it. */
function repairOf(entries: LockfileDependency[]): string {
  return entries.some((entry) => entry.skills !== undefined)
    ? 'Run `prs skills update` to pin it again.'
    : 'Run `prs lock` to pin it again.';
}

function describePin(dependency: LockfileDependency): string {
  return `${dependency.version} at ${dependency.commit.slice(0, 7)}`;
}

function conflictOf(repoUrl: string, entries: LockfileDependency[]): string {
  return (
    `promptscript.lock has two entries for ${redactRepoUrl(repoUrl)} with different pins ` +
    `(${[...new Set(entries.map(describePin))].join(', ')}).`
  );
}

/** One entry of two that pin the same commit. */
function mergeSamePin(first: LockfileDependency, second: LockfileDependency): LockfileDependency {
  const skills = [...new Set([...(first.skills ?? []), ...(second.skills ?? [])])];
  return { ...second, ...first, ...(skills.length > 0 ? { skills } : {}) };
}

/**
 * The one entry that stands for all that got one name. With different pins, only
 * the ones `prs skills` manages can, when they agree.
 */
function mergeEntries(
  name: string,
  entries: LockfileDependency[],
  onConflict: LockConflictHandler | undefined
): LockfileDependency | undefined {
  const managed = entries.filter((entry) => entry.skills !== undefined);
  const candidates = managed.length > 0 ? managed : entries;
  const [first] = candidates as [LockfileDependency, ...LockfileDependency[]];
  const agrees = (entry: LockfileDependency): boolean =>
    entry.version === first.version && entry.commit === first.commit;
  if (!entries.every(agrees)) {
    const conflict = conflictOf(name, entries);
    if (!onConflict) refuse(`${conflict} ${repairOf(entries)}`);
    onConflict(conflict);
    if (managed.length === 0 || !managed.every(agrees)) return undefined;
  }
  return candidates.reduce((merged, entry) => mergeSamePin(merged, entry), first);
}

/**
 * The entries under their new names. Entries that get one name and have one pin
 * are merged. With different pins neither can be trusted, except that the one
 * `prs skills` manages stays when the other one has no skills.
 */
function renameDependencies(
  dependencies: Lockfile['dependencies'],
  rename: (url: string) => string,
  onConflict: LockConflictHandler | undefined
): Lockfile['dependencies'] {
  const groups = new Map<string, LockfileDependency[]>();
  for (const [key, dependency] of Object.entries(dependencies)) {
    const name = rename(key);
    groups.set(name, [
      ...(groups.get(name) ?? []),
      {
        ...dependency,
        ...(dependency.gitUrl ? { gitUrl: rename(dependency.gitUrl) } : {}),
        ...(dependency.skills ? { skills: dependency.skills.map(rename) } : {}),
      },
    ]);
  }

  const renamed: Array<[string, LockfileDependency]> = [];
  for (const [name, entries] of groups) {
    const merged = mergeEntries(name, entries, onConflict);
    if (merged) renamed.push([name, merged]);
  }
  return Object.fromEntries(renamed);
}

function renameRepositories(
  lockfile: Lockfile,
  rename: (url: string) => string,
  onConflict?: LockConflictHandler
): Lockfile {
  // A reference key is the repository URL, a path and a version.
  const references = Object.entries(lockfile.references ?? {}).map(([key, reference]) => {
    const [repository = '', ...rest] = key.split('\0');
    return [[rename(repository), ...rest].join('\0'), reference] as const;
  });

  return {
    ...lockfile,
    dependencies: renameDependencies(lockfile.dependencies, rename, onConflict),
    ...(lockfile.references ? { references: Object.fromEntries(references) } : {}),
  };
}

/**
 * The lockfile to write: no repository URL holds a password or a token.
 *
 * @param lockfile - Lockfile with any URLs
 * @param onConflict - Takes a pin conflict, which throws without it
 */
export function stripLockfileCredentials(
  lockfile: Lockfile,
  onConflict?: LockConflictHandler
): Lockfile {
  return renameRepositories(lockfile, lockRepositoryUrl, onConflict);
}

/**
 * The lockfile key of the hash of a reference file. `prs lock` can record it under another
 * spelling of the repository than a reader asks for, so the repository is compared by
 * {@link repositoryKey}. Path, version and pinned commit have to be the same.
 *
 * @returns The key, or nothing when the lockfile has no hash of this file
 * @throws {ResolveError} When the spellings record different hashes
 */
export function findLockedReference(
  lockfile: Lockfile,
  repoUrl: string,
  relativePath: string,
  version: string
): string | undefined {
  const name = repositoryKey(repoUrl);
  const commit = lockfile.dependencies[repoUrl]?.commit;
  const matches = Object.entries(lockfile.references ?? {}).filter(([key]) => {
    const [url = '', path, pinned] = key.split('\0');
    return (
      path === relativePath &&
      pinned === version &&
      repositoryKey(url) === name &&
      lockfile.dependencies[url]?.commit === commit
    );
  });
  if (new Set(matches.map(([, entry]) => entry.hash)).size > 1) {
    throw new ResolveError(
      `The lockfile has different hashes of reference file "${relativePath}" for ` +
        `spellings of ${redactRepoUrl(repoUrl)}. Run \`prs lock --update\`.`,
      undefined,
      ErrorCode.LOCKFILE_INTEGRITY
    );
  }
  const exact = `${repoUrl}\0${relativePath}\0${version}`;
  return (matches.find(([key]) => key === exact) ?? matches[0])?.[0];
}

/** Whether a lockfile, as read from disk, holds a user name or a secret in a URL. */
export function hasLockfileCredentials(lockfile: Lockfile): boolean {
  return [
    ...Object.entries(lockfile.dependencies).flatMap(([key, dependency]) => [
      key,
      dependency.gitUrl ?? '',
      ...(dependency.skills ?? []),
    ]),
    ...Object.keys(lockfile.references ?? {}).map((key) => key.split('\0', 1).join('')),
  ].some((url) => lockRepositoryUrl(url) !== url);
}

/**
 * The lockfile to work with: a repository that the config names gets the URL
 * from the config, so clones and cache folders use its credentials.
 *
 * @param lockfile - Lockfile as read from disk, old or new
 * @param configuredUrls - Repository URLs of the config
 */
export function restoreLockfileCredentials(
  lockfile: Lockfile,
  configuredUrls: readonly string[]
): Lockfile {
  const configured = new Map<string, string>();
  for (const url of configuredUrls) {
    const clean = lockRepositoryUrl(url);
    if (!configured.has(clean)) configured.set(clean, url);
  }
  return renameRepositories(lockfile, (url) =>
    configuredUrls.includes(url) ? url : (configured.get(lockRepositoryUrl(url)) ?? url)
  );
}

/**
 * A lockfile repository and every registry URL of the config that differs from
 * it only in credentials. Each of them has its own cache folder.
 *
 * @param repoUrl - Repository URL of a lockfile key
 * @param registries - Registry aliases of the config
 */
export function sameRepositoryUrls(repoUrl: string, registries?: RegistriesConfig): string[] {
  const name = repositoryKey(repoUrl);
  const urls = Object.values(registries ?? {})
    .map((entry) => (typeof entry === 'string' ? entry : entry.url))
    .filter((url) => repositoryKey(url) === name);
  return [...new Set([repoUrl, ...urls])];
}
