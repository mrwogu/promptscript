import { lstatSync } from 'node:fs';

/**
 * Whether the executable bit of a file on disk differs from the one compile
 * wants. `compile` and `diff` share this rule. The other permission bits depend
 * on the umask of whoever wrote the file, so they are not compared. Windows has
 * no executable bit.
 *
 * @param wanted - Mode of the planned output, undefined when compile sets none
 * @param path - File on disk
 */
export function isExecutableBitDrift(wanted: number | undefined, path: string): boolean {
  if (wanted === undefined || process.platform === 'win32') return false;
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat?.isFile()) return false;
  return Boolean(stat.mode & 0o111) !== Boolean(wanted & 0o111);
}
