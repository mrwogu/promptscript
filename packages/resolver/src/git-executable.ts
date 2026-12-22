import { statSync } from 'node:fs';
import { win32 } from 'node:path';
import { ResolveError } from '@promptscript/core';
import { isFullyQualifiedWindowsPath } from './git-environment.js';

/** Names of the Git binary that Windows runs for `git`. */
const WINDOWS_GIT_NAMES = ['git.exe', 'git.com'];

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/**
 * The absolute path of Git on Windows, from the fully qualified entries of PATH only. Windows
 * looks in the child's working directory, the user's checkout, before PATH, so a
 * committed `git.exe` would run if the command name were passed as is.
 */
export function resolveWindowsGit(
  pathValue: string | undefined,
  exists: (path: string) => boolean = isFile
): string | undefined {
  for (const entry of (pathValue ?? '').split(';')) {
    const directory = entry.trim().replaceAll('"', '');
    if (!isFullyQualifiedWindowsPath(directory)) continue;
    const found = WINDOWS_GIT_NAMES.map((name) => win32.join(directory, name)).find(exists);
    if (found !== undefined) return found;
  }
  return undefined;
}

let cached: { pathValue: string | undefined; command: string } | undefined;

/**
 * The command that runs Git: `git` from PATH, or on Windows its absolute path.
 *
 * @throws ResolveError on Windows when no absolute PATH entry holds Git
 */
export function getGitCommand(): string {
  if (process.platform !== 'win32') return 'git';
  const pathValue = process.env['PATH'];
  if (cached === undefined || cached.pathValue !== pathValue) {
    const command = resolveWindowsGit(pathValue);
    if (command === undefined) {
      throw new ResolveError(
        'git was not found in any absolute PATH entry. Install Git and run the command again.'
      );
    }
    cached = { pathValue, command };
  }
  return cached.command;
}
