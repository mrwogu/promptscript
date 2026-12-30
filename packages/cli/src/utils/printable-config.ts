import { redactUrl, redactRepoUrl, lockRepositoryUrl } from '@promptscript/resolver';

function hideSecret(key: string, value: unknown): unknown {
  return (key === 'token' || key === 'password') && typeof value === 'string' ? '***' : value;
}

/** Whether a string under this key is one URL: a URL field or a registry alias. */
function isUrlKey(key: string): boolean {
  return key === 'url' || key === 'fallbackUrl' || key.startsWith('@');
}

function hideCredentials(key: string, value: unknown): unknown {
  if (typeof value === 'string') {
    return isUrlKey(key) ? redactRepoUrl(value) : redactUrl(value);
  }
  if (key === 'auth' && typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([name, entry]) => [name, hideSecret(name, entry)])
    );
  }
  return value;
}

/** The config as JSON for a log: no URL credentials and no literal secrets. */
export function printableConfig(config: unknown): string {
  return JSON.stringify(config, hideCredentials, 2);
}

/** Keeps only the user name `git` of an SSH URL, as any other can be a token. */
function redactPart(part: string): string {
  const git = /^ssh:\/\/git@/i.exec(part)?.[0];
  // The preview shows no user that the written lockfile does not store.
  if (!git) return redactRepoUrl(lockRepositoryUrl(part));
  return git + redactRepoUrl(`ssh://${part.slice(git.length)}`).slice('ssh://'.length);
}

function redactEntry(value: string): string {
  // A reference key is the repository URL, a path and a version.
  return value.split('\0').map(redactPart).join('\0');
}

/**
 * The lockfile for the terminal: every key and string without URL credentials.
 * Keys that become equal are numbered, so no entry is lost.
 */
export function printableLockfile(value: unknown): unknown {
  if (typeof value === 'string') {
    return redactEntry(value);
  }
  if (Array.isArray(value)) {
    return value.map(printableLockfile);
  }
  if (typeof value !== 'object' || value === null) {
    return value;
  }
  const printable = new Map<string, unknown>();
  for (const [key, entry] of Object.entries(value)) {
    const name = redactEntry(key);
    let unique = name;
    let count = 1;
    while (printable.has(unique)) {
      count += 1;
      unique = `${name} (${count})`;
    }
    printable.set(unique, printableLockfile(entry));
  }
  return Object.fromEntries(printable);
}
