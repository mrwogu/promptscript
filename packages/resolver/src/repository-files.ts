/** Which files of a registry checkout may be read. */
import { ResolveError } from '@promptscript/core';
import { readdir, readlink, realpath } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, sep } from 'node:path';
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
 * Whether a link without a target can lead out of the clone once the target appears.
 * Only a `..` at the start of its text is followed here: the folder of the link is a real
 * one, while a `..` after a name starts where a link of that name leads. The names after
 * the start can be links, which are checked as links of the clone.
 */
function canLeadOutside(folder: string, link: string, root: string): boolean {
  if (isAbsolute(link)) return true;
  const parts = link.split(/[\\/]/).filter((part) => part !== '' && part !== '.');
  let start = folder;
  let up = 0;
  for (; parts[up] === '..'; up++) {
    if (start === root) return true;
    start = dirname(start);
  }
  const rest = parts.slice(up);
  return rest.includes('..') || !isRepositoryTarget(join(start, ...rest), root);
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
        // Only the Git data of the clone: other folders with such a name are in the commit
        if (folder !== root || entry.name !== '.git') folders.push(path);
      } else if (entry.isSymbolicLink()) {
        const target = await realpath(path).catch(() => undefined);
        // The target can appear after this check, for example the clone of another registry
        const mayRead =
          target === undefined
            ? !canLeadOutside(folder, await readlink(path), root)
            : target === root || isRepositoryTarget(target, root);
        if (!mayRead) {
          throw new LinkRefusedError(relative(root, path), registry);
        }
      }
    }
  }
}
