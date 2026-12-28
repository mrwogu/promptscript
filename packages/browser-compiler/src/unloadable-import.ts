import {
  splitImportVersion,
  wrapResolveError,
  type PathReference,
  type ResolveError,
  type SourceLocation,
} from '@promptscript/core';
import type { VirtualFileSystem } from './virtual-fs.js';

const NO_REMOTE =
  'The playground does not load files from Git or a registry. ' +
  'Add the file to the project, or use the CLI.';

/** The bundled files are in the file system too, when they are on. */
function hasNamespace(fs: VirtualFileSystem, target: string): boolean {
  const namespace = `${target.split('/')[0]}/`;
  return fs.list().some((file) => file.startsWith(namespace));
}

/** Why the browser has no file for this import. */
function describe(ref: PathReference, path: string, fs: VirtualFileSystem): string {
  const { path: target } = splitImportVersion(ref.raw);
  // A registry alias starts with "@", a Git import with a host name
  const isRemote =
    !ref.isRelative &&
    (target.startsWith('@') ? !hasNamespace(fs, target) : /^[^/]*[.:]/.test(target));
  if (isRemote) return `Cannot load "${ref.raw}". ${NO_REMOTE}`;
  if (target.endsWith('.md')) {
    return `Cannot load "${ref.raw}". The playground does not load Markdown files, use the CLI.`;
  }
  return `File not found: ${path}`;
}

/** Give the "File not found" of an imported file its reason and the line of the import. */
export function locateMissingImport(
  errors: ResolveError[],
  ref: PathReference,
  path: string,
  location: SourceLocation,
  fs: VirtualFileSystem
): ResolveError[] {
  return errors.map((error) =>
    !error.location && error.message === `File not found: ${path}`
      ? wrapResolveError(error, describe(ref, path, fs), location)
      : error
  );
}
