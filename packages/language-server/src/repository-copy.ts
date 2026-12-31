import { portableRealpathSync } from '@promptscript/core';
import { isAbsolute, relative, sep } from 'node:path';

/** The folder where `prs vendor` puts its copies. Some disks do not tell `A` from `a`. */
const VENDOR_FOLDER = /[\\/]\.promptscript[\\/]vendor(?:[\\/]|$)/i;

/** The real path, or the path itself when it does not exist. */
export function realOf(path: string): string {
  try {
    return portableRealpathSync(path);
  } catch {
    // It does not exist
    return path;
  }
}

/** Whether a file or folder is this folder or below it. Both paths have to be absolute. */
export function isInside(folder: string, path: string): boolean {
  const rest = relative(folder, path);
  return rest !== '..' && !rest.startsWith(`..${sep}`) && !isAbsolute(rest);
}

/** Whether a path is in a vendor folder, by its text. */
export function isVendored(path: string): boolean {
  return VENDOR_FOLDER.test(path);
}

/**
 * Whether a file is in a copy of a repository which `prs` made. Nobody compares such a file with
 * its commit here, whatever file or project leads to it.
 *
 * @param cacheDir - The cache folder of `prs`
 */
export function isInCopy(path: string, cacheDir: string): boolean {
  const real = realOf(path);
  return isVendored(path) || isVendored(real) || isInside(realOf(cacheDir), real);
}
