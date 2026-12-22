import type { Lockfile, PromptScriptConfig } from '@promptscript/core';
import { hasLockfileCredentials, restoreLockfileCredentials } from '@promptscript/resolver';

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
 * stored a password in it, and take repository URLs from the config.
 */
export function openLockfile(lockfile: Lockfile, config?: PromptScriptConfig): Lockfile {
  if (hasLockfileCredentials(lockfile)) {
    console.warn(
      'Warning: promptscript.lock holds a user name, password or token in a repository URL. ' +
        '`prs lock` removes it (`prs vendor sync` does the same for the vendor manifest). ' +
        'Also change the secret, because it can be in your Git history.'
    );
  }
  return config ? restoreLockfileCredentials(lockfile, configuredUrls(config)) : lockfile;
}
