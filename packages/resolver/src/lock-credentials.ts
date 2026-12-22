/**
 * Repository URLs in the lockfile and the vendor manifest are stored without
 * credentials. The config stays the only place that holds them.
 *
 * @module lock-credentials
 */

import type { Lockfile, LockfileDependency } from '@promptscript/core';
import { redactRepoUrl } from './git-url-utils.js';

/** An SSH URL whose user is `git`, the one user name that is known to be no secret. */
const PLAIN_GIT_SSH = /^(?:ssh:\/\/git@|git@[^@/:]+:)[^@]*$/i;

/** The `user@host:path` form of SSH, with the host and the path. */
const SCP_WITH_USER = /^[^@/:\s]+@([^@/:\s]+):(?!\/\/)\/?([^@]*)$/;

/**
 * A repository URL as the lockfile stores it: without a user name, a password
 * or a token. Only the SSH user `git` stays.
 */
export function lockRepositoryUrl(url: string): string {
  if (PLAIN_GIT_SSH.test(url)) return url;
  const scp = SCP_WITH_USER.exec(url);
  return scp ? `ssh://${scp[1]}/${scp[2]}` : redactRepoUrl(url);
}

function renameRepositories(lockfile: Lockfile, rename: (url: string) => string): Lockfile {
  const dependencies = new Map<string, LockfileDependency>();
  for (const [key, dependency] of Object.entries(lockfile.dependencies)) {
    const name = rename(key);
    // Two keys can differ only in credentials: the first one stays.
    if (dependencies.has(name)) continue;
    dependencies.set(name, {
      ...dependency,
      ...(dependency.gitUrl ? { gitUrl: rename(dependency.gitUrl) } : {}),
      ...(dependency.skills ? { skills: dependency.skills.map(rename) } : {}),
    });
  }

  // A reference key is the repository URL, a path and a version.
  const references = Object.entries(lockfile.references ?? {}).map(([key, reference]) => {
    const [repository = '', ...rest] = key.split('\0');
    return [[rename(repository), ...rest].join('\0'), reference] as const;
  });

  return {
    ...lockfile,
    dependencies: Object.fromEntries(dependencies),
    ...(lockfile.references ? { references: Object.fromEntries(references) } : {}),
  };
}

/** The lockfile to write: no repository URL holds a password or a token. */
export function stripLockfileCredentials(lockfile: Lockfile): Lockfile {
  return renameRepositories(lockfile, lockRepositoryUrl);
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
