/**
 * Which files of a registry checkout may be read. Every reader of a checkout
 * uses these rules, so they can not differ.
 */
import { existsSync, lstatSync, realpathSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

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

function isWithin(folder: string, path: string): boolean {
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
 * The Git checkout which holds a folder, if there is one. For a folder inside
 * the project, the repository of the project itself does not count.
 */
function checkoutOf(folder: string, projectRoot: string | undefined): string | undefined {
  const inProject = projectRoot !== undefined && isWithin(projectRoot, folder);
  for (let current = resolve(folder); ; current = dirname(current)) {
    if (inProject && current === resolve(projectRoot)) return undefined;
    if ([...GIT_FOLDERS].some((name) => existsSync(join(current, name)))) return current;
    if (current === dirname(current)) return undefined;
  }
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
