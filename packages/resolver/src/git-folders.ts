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
