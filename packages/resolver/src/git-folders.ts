import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { GIT_CACHE_META_FILE } from './git-cache-manager.js';
import { REGISTRY_META_FILE } from './registry-cache.js';
import { VENDOR_GIT_DIR } from './vendor-manifest.js';

/** The folders of Git data: of a clone, and of a vendored copy. */
const GIT_FOLDERS: ReadonlySet<string> = new Set(['.git', VENDOR_GIT_DIR]);

/** Whether a folder name is one of Git data, also in the forms in which some systems open it. */
export function isGitFolder(name: string): boolean {
  const [folder = ''] = name.split(':', 1);
  let end = folder.length;
  while (end > 0 && ' .'.includes(folder.charAt(end - 1))) end--;
  const opened = folder.slice(0, end).toLowerCase();
  return GIT_FOLDERS.has(opened) || /^git~\d+$/.test(opened);
}

/** Whether a relative path goes through a folder of Git data, or names it. */
export function isInGitFolder(path: string): boolean {
  return path.split(/[\\/]/).some(isGitFolder);
}

/**
 * The paths of the files which a cache writes into the root of a checkout. A file with such a
 * name in another folder, or in a vendored copy, is one of the repository.
 */
export function cacheFilesIn(directory: string): string[] {
  if (!existsSync(resolve(directory, '.git'))) return [];
  return [REGISTRY_META_FILE, GIT_CACHE_META_FILE].map((name) => resolve(directory, name));
}
