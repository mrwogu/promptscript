/** Which files of a registry checkout may be read. */
import { ResolveError } from '@promptscript/core';
import { isAbsolute, relative, sep } from 'node:path';

/** A link which leads to a file that may not be read. */
export class LinkRefusedError extends ResolveError {
  constructor(path: string) {
    super(`Path traversal detected: ${path} links outside the repository.`);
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
