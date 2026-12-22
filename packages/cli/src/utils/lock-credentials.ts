import type { Lockfile, PromptScriptConfig } from '@promptscript/core';
import {
  hasLockfileCredentials,
  lockRepositoryUrl,
  restoreLockfileCredentials,
  stripLockfileCredentials,
  type LockConflictHandler,
} from '@promptscript/resolver';

function configuredUrls(config: PromptScriptConfig): string[] {
  const entries = [
    config.registry?.git,
    ...Object.values(config.registries ?? {}).map((entry) =>
      typeof entry === 'string' ? { url: entry, fallbackUrl: undefined } : entry
    ),
  ];
  return entries
    .flatMap((entry) => [entry?.url, entry?.fallbackUrl])
    .filter((url): url is string => url !== undefined);
}

/**
 * Prepare a lockfile that was read from disk: warn when an earlier version
 * stored credentials in it, make it what a current version would have written,
 * and take repository URLs from the config.
 *
 * @param lockfile - Lockfile as read from disk
 * @param config - Config with the full URLs
 * @param onConflict - Takes a pin conflict, which throws without it
 */
export function openLockfile(
  lockfile: Lockfile,
  config?: PromptScriptConfig,
  onConflict?: LockConflictHandler
): Lockfile {
  if (hasLockfileCredentials(lockfile)) {
    console.warn(
      'Warning: promptscript.lock holds a user name, password or token in a repository URL. ' +
        '`prs lock` removes it (`prs vendor sync` does the same for the vendor manifest). ' +
        'If it is a password or token, change it, because it can be in your Git history.'
    );
  }
  const stored = stripLockfileCredentials(lockfile, onConflict);
  return config ? restoreLockfileCredentials(stored, configuredUrls(config)) : stored;
}

/** Give the `gitUrl` of each entry the credentials that the config has for it. */
export function restoreGitUrls(lockfile: Lockfile, config: PromptScriptConfig): void {
  const urls = configuredUrls(config);
  for (const dependency of Object.values(lockfile.dependencies)) {
    const clean = dependency.gitUrl;
    if (!clean) continue;
    dependency.gitUrl = urls.find((url) => lockRepositoryUrl(url) === clean) ?? clean;
  }
}
