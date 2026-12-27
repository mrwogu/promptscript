/**
 * Which files of a registry checkout may be read. Every reader of a checkout
 * uses these rules, so they can not differ.
 */
import { portableRealpathSync, ResolveError } from '@promptscript/core';
import { existsSync, lstatSync, readdirSync, realpathSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { isGitCacheFile } from './git-cache-manager.js';
import { CACHE_METADATA_FILE } from './registry-cache.js';

/** A link which leads to a file that may not be read. */
export class LinkRefusedError extends ResolveError {
  constructor(
    path: string,
    message = `Path traversal detected: ${path} links outside the repository.`
  ) {
    super(message);
  }
}

/** Folders which hold Git data: of a clone, and of a vendored copy. */
const GIT_FOLDERS: ReadonlySet<string> = new Set(['.git', '.promptscript-git']);

/** Whether a folder name is one of Git data, also in the forms in which some systems open it. */
function isGitFolder(name: string): boolean {
  const [folder = ''] = name.split(':', 1);
  let end = folder.length;
  while (end > 0 && ' .'.includes(folder.charAt(end - 1))) end--;
  const opened = folder.slice(0, end).toLowerCase();
  return GIT_FOLDERS.has(opened) || /^git~\d+$/.test(opened);
}

/** Whether a relative path goes through, or names, a folder or file of Git. */
export function hasGitSegment(path: string): boolean {
  return path.split(/[\\/]/).some(isGitFolder);
}

/**
 * The paths of the files which a cache writes into the root of a checkout. A file with such a
 * name in another folder, or in a vendored copy, is one of the repository.
 */
export function cacheFilesIn(directory: string): string[] {
  if (!existsSync(resolve(directory, '.git'))) return [];
  return readdirSync(directory)
    .filter((name) => name === CACHE_METADATA_FILE || isGitCacheFile(name))
    .map((name) => resolve(directory, name));
}

/** Whether a real path is a file or folder of the repository at a real root. */
export function isRepositoryTarget(target: string, root: string): boolean {
  const relation = relative(root, target);
  return (
    relation !== '' &&
    relation !== '..' &&
    !relation.startsWith(`..${sep}`) &&
    !isAbsolute(relation) &&
    !hasGitSegment(relation)
  );
}

export function isWithin(folder: string, path: string): boolean {
  const relation = relative(resolve(folder), resolve(path));
  return relation !== '..' && !relation.startsWith(`..${sep}`) && !isAbsolute(relation);
}

/**
 * Whether a path may be read. Paths of the registry folder follow
 * `isRegistryRead`, also when they are in the project too. Only a project
 * which lies inside the registry folder keeps its own files out of these rules.
 */
export function mayReadPath(path: string, registry: string, projectRoot?: string): boolean {
  if (!isWithin(registry, path)) return true;
  if (projectRoot && isWithin(registry, projectRoot) && isWithin(projectRoot, path)) return true;
  return isRegistryRead(path, registry, projectRoot);
}

/**
 * The path with its links followed and in the letters of the disk, or as given when there is
 * nothing to follow.
 */
function realOf(path: string): string {
  try {
    return portableRealpathSync(path);
  } catch {
    return resolve(path);
  }
}

/**
 * The Git checkout which holds a folder, if there is one. The search starts where
 * the folder really is. For a folder inside the project, the repository of the
 * project itself does not count.
 */
function checkoutOf(folder: string, projectRoot: string | undefined): string | undefined {
  const start = realOf(folder);
  const project = projectRoot === undefined ? undefined : realOf(projectRoot);
  const stop = project !== undefined && isWithin(project, start) ? project : undefined;
  for (let current = start; current !== stop; current = dirname(current)) {
    if ([...GIT_FOLDERS].some((name) => existsSync(join(current, name)))) return current;
    if (current === dirname(current)) break;
  }
  return undefined;
}

/**
 * Whether a registry folder lies inside the project and is no Git checkout. Its files
 * follow the rules of project files: their relative imports may reach the whole project.
 */
function isPlainProjectFolder(registry: string, projectRoot: string): boolean {
  return (
    !isWithin(registry, projectRoot) &&
    isWithin(projectRoot, registry) &&
    checkoutOf(registry, projectRoot) === undefined
  );
}

/**
 * The folder which an import of a registry file may not leave, when the file is one and
 * has such a bound. A registry folder is bounded by itself. A plain folder inside the
 * project has no bound here, since the loader keeps every relative import in the project.
 */
export function registryBoundOf(
  file: string,
  registry: string,
  projectRoot: string
): string | undefined {
  if (!isWithin(registry, file)) return undefined;
  if (isWithin(registry, projectRoot) && isWithin(projectRoot, file)) return undefined;
  return isPlainProjectFolder(registry, projectRoot) ? undefined : resolve(registry);
}

/**
 * Whether a target is a file of the project which a registry folder of the checkout may not
 * read. A checkout inside the project has no such files.
 */
function isProjectFile(
  target: string,
  registry: string,
  checkout: string,
  projectRoot: string
): boolean {
  const project = realOf(projectRoot);
  const folder = realOf(registry);
  const file = realOf(target);
  return (
    !isWithin(folder, project) &&
    !isWithin(project, checkout) &&
    isWithin(project, file) &&
    !isWithin(folder, file)
  );
}

/**
 * Whether a path of a registry folder may be read. A path which does not exist
 * may, so the reader reports it as missing. A link without a target may not.
 * A link may lead to a file of the checkout, but not to one of a project beside the folder.
 * In a folder that is no checkout it may lead
 * to a file of the folder, and to one of the project when the folder lies inside it.
 */
export function isRegistryRead(path: string, registry: string, projectRoot?: string): boolean {
  if (hasGitSegment(relative(registry, path))) return false;
  if (!lstatSync(path, { throwIfNoEntry: false }) && !existsSync(path)) return true;
  try {
    const target = realpathSync(path);
    const checkout = checkoutOf(registry, projectRoot);
    if (checkout === undefined) {
      const roots = [realpathSync(registry)];
      if (projectRoot !== undefined && isPlainProjectFolder(registry, projectRoot)) {
        roots.push(realpathSync(projectRoot));
      }
      const root = roots.find((candidate) => isWithin(candidate, target));
      return root !== undefined && !hasGitSegment(relative(root, target));
    }
    if (projectRoot !== undefined && isProjectFile(path, registry, checkout, projectRoot)) {
      return false;
    }
    const root = realpathSync(checkout);
    return target === root || isRepositoryTarget(target, root);
  } catch {
    return false;
  }
}
