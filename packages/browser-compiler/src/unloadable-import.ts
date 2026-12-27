import {
  ResolveError,
  splitImportVersion,
  type PathReference,
  type SourceLocation,
} from '@promptscript/core';

const NO_REMOTE =
  'The playground does not load files from Git or a registry. ' +
  'Add the file to the project, or use the CLI.';

/** Why the browser has no file for this import. */
function describe(ref: PathReference, path: string): string {
  const { path: target } = splitImportVersion(ref.raw);
  // A registry alias starts with "@", a Git import with a host name
  const isRemote = !ref.isRelative && (target.startsWith('@') || /^[^/]*[.:]/.test(target));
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
  location: SourceLocation
): ResolveError[] {
  return errors.map((error) =>
    !error.location && error.message === `File not found: ${path}`
      ? new ResolveError(describe(ref, path), location)
      : error
  );
}
