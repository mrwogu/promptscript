import { statSync } from 'node:fs';
import { win32 } from 'node:path';
import { ResolveError } from '@promptscript/core';
import { isFullyQualifiedWindowsPath } from './git-environment.js';

/** Extensions of the programs that Windows starts without a shell. */
const WINDOWS_PROGRAM_EXTENSIONS = ['.exe', '.com'];

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/**
 * The absolute path of a program on Windows, from the fully qualified entries of PATH only.
 * Windows looks in the child's working directory, the user's checkout, before PATH, so a
 * committed program would run if the command name were passed as is.
 *
 * @param name - Name of the program, with or without `.exe` or `.com`
 */
export function resolveWindowsProgram(
  name: string,
  pathValue: string | undefined,
  exists: (path: string) => boolean = isFile
): string | undefined {
  const names = WINDOWS_PROGRAM_EXTENSIONS.includes(win32.extname(name).toLowerCase())
    ? [name]
    : WINDOWS_PROGRAM_EXTENSIONS.map((extension) => `${name}${extension}`);
  for (const entry of (pathValue ?? '').split(';')) {
    const directory = entry.trim().replaceAll('"', '');
    if (!isFullyQualifiedWindowsPath(directory)) continue;
    const found = names.map((file) => win32.join(directory, file)).find(exists);
    if (found !== undefined) return found;
  }
  return undefined;
}

/** The absolute path of Git on Windows, see {@link resolveWindowsProgram}. */
export function resolveWindowsGit(
  pathValue: string | undefined,
  exists: (path: string) => boolean = isFile
): string | undefined {
  return resolveWindowsProgram('git', pathValue, exists);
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
