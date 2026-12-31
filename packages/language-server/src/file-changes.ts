import { FileChangeType } from 'vscode-languageserver';

/** A file which a project is made of. */
const PROJECT_FILE = /\.prs$|[\\/](?:promptscript\.(?:ya?ml|lock)|\.promptscriptrc\.ya?ml)$/;
/** A name with an extension. A folder can have a dot too, as in `v1.0`. */
const NAME_WITH_EXTENSION = /[^\\/]\.[a-z][a-z\d]*$/i;

/** Whether a file belongs to a project by its name alone. */
export function isProjectFile(path: string): boolean {
  return PROJECT_FILE.test(path);
}

/**
 * Whether a change can matter for a project. The client names only the folder when one is renamed
 * or deleted, so each new or deleted name without an extension counts.
 */
export function canMatter(path: string, type: FileChangeType): boolean {
  if (/[\\/](?:node_modules|\.git)[\\/]/.test(path)) return false;
  if (isProjectFile(path) || path.endsWith('.md')) return true;
  return type !== FileChangeType.Changed && !NAME_WITH_EXTENSION.test(path);
}
