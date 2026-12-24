/**
 * Which files of a registry checkout may be read. Every reader of a checkout
 * uses these rules, so they can not differ.
 */
import { ResolveError } from '@promptscript/core';
import { existsSync, lstatSync, realpathSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

/** A link which leads to a file that may not be read. */
export class LinkRefusedError extends ResolveError {
  constructor(path: string) {
    super(`Path traversal detected: ${path} links outside the repository.`);
  }
}

/** Folders which hold Git data: of a clone, and of a vendored copy. */
const GIT_FOLDERS: ReadonlySet<string> = new Set(['.git', '.promptscript-git']);

/** Whether a relative path goes through, or names, a folder or file of Git. */
export function hasGitSegment(path: string): boolean {
  return path.split(/[\\/]/).some((segment) => GIT_FOLDERS.has(segment.toLowerCase()));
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

/** The path with its links followed, or as given when there is nothing to follow. */
function realOf(path: string): string {
  try {
    return realpathSync(path);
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
 * The folder which a file of the registry may not leave, when the file is one and
 * has such a bound. A registry folder is bounded by itself, except a plain folder
 * inside the project: the project is the bound of its files.
 */
export function registryBoundOf(
  file: string,
  registry: string,
  projectRoot: string
): string | undefined {
  if (!isWithin(registry, file)) return undefined;
  const projectInRegistry = isWithin(registry, projectRoot);
  if (projectInRegistry && isWithin(projectRoot, file)) return undefined;
  const plain = !projectInRegistry && isWithin(projectRoot, registry);
  return plain && checkoutOf(registry, projectRoot) === undefined ? undefined : resolve(registry);
}

/**
 * Whether a path of a registry folder may be read. A path which does not exist
 * may, so the reader reports it as missing. A link without a target may not.
 * Links which leave a folder that is no Git checkout stay allowed.
 */
export function isRegistryRead(path: string, registry: string, projectRoot?: string): boolean {
  if (hasGitSegment(relative(registry, path))) return false;
  if (!lstatSync(path, { throwIfNoEntry: false }) && !existsSync(path)) return true;
  try {
    const target = realpathSync(path);
    const checkout = checkoutOf(registry, projectRoot);
    if (checkout === undefined) {
      return !hasGitSegment(relative(realpathSync(registry), target));
    }
    const root = realpathSync(checkout);
    return target === root || isRepositoryTarget(target, root);
  } catch {
    return false;
  }
}
