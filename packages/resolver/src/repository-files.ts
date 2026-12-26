/** Which files of a registry checkout may be read. */
import { ResolveError } from '@promptscript/core';
import { readdir, realpath } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';
import { redactRepoUrl } from './git-url-utils.js';

/** A link which leads to a file that may not be read. */
export class LinkRefusedError extends ResolveError {
  constructor(path: string, registry?: string) {
    const of = registry === undefined ? '' : ` Registry: ${redactRepoUrl(registry)}`;
    super(`Path traversal detected: ${path} links outside the repository.${of}`);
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

/**
 * Refuse a checkout which holds a link to a file that may not be read. For readers
 * which take the whole checkout as a plain folder, so no read of theirs is checked.
 */
export async function assertLinksStayInRepository(
  repository: string,
  registry?: string
): Promise<void> {
  const root = await realpath(repository);
  const folders = [root];
  for (let folder = folders.pop(); folder !== undefined; folder = folders.pop()) {
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      const path = join(folder, entry.name);
      if (entry.isDirectory()) {
        if (!hasGitSegment(entry.name)) folders.push(path);
      } else if (entry.isSymbolicLink()) {
        // A link without a target gives nothing to read
        const target = await realpath(path).catch(() => undefined);
        if (target !== undefined && target !== root && !isRepositoryTarget(target, root)) {
          throw new LinkRefusedError(relative(root, path), registry);
        }
      }
    }
  }
}
