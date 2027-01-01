import { lstatSync } from 'node:fs';
import { FileChangeType } from 'vscode-languageserver';

/** A file which a project is made of. */
const PROJECT_FILE = /\.prs$|[\\/](?:promptscript\.(?:ya?ml|lock)|\.promptscriptrc\.ya?ml)$/;
/** A name with an extension. A folder can have a dot too, as in `v1.0`. */
const NAME_WITH_EXTENSION = /[^\\/]\.[a-z][a-z\d]*$/i;

function isFolder(path: string): boolean {
  try {
    return lstatSync(path).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Whether a change can matter for a project. The client names only the folder when one is renamed
 * or deleted, so each new or deleted name without an extension counts. One with an extension is
 * most often a file which no project uses, such as the output of a build.
 *
 * @param hasUsedFiles - Whether a project uses a file in a folder, which can be deleted already
 */
export function canMatter(
  path: string,
  type: FileChangeType,
  hasUsedFiles: (folder: string) => boolean
): boolean {
  if (/[\\/](?:node_modules|\.git)[\\/]/.test(path)) return false;
  if (PROJECT_FILE.test(path) || path.endsWith('.md')) return true;
  if (type === FileChangeType.Changed) return false;
  if (!NAME_WITH_EXTENSION.test(path)) return true;
  return type === FileChangeType.Created ? isFolder(path) : hasUsedFiles(path);
}
