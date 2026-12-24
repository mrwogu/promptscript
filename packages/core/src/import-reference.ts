import { ErrorCode, PSError } from './errors/base.js';

/**
 * An import reference without its version, and the version.
 *
 * @internal
 */
export interface VersionedImport {
  path: string;
  version?: string;
}

/** `git@host:` or `scheme://authority`: an `@` in it belongs to the address. */
const AUTHORITY = /^(?:git@[^/:]*:|[a-z][a-z0-9+.-]*:\/\/[^/]*)/i;

/** Segments which are a whole version, such as `@1.2`, `@v1.2.0-beta.1`, `@1.x` or `@^1`. */
const VERSION_SEGMENTS = [
  /^@v?\d+\.(?:\d+|x)(?:\.(?:\d+|x)(?:-[\w.-]+)?)?$/i,
  /^@[~^]v?\d[\w.-]*$/i,
];

/**
 * Split an import reference into its path and its version. The version starts at the first `@`
 * behind the address which does not start a path segment, and runs to the end. So it may hold
 * slashes and `@`, like a branch name. An `@` which starts a segment is a scope, as in
 * `@company/@org/base`.
 *
 * @internal Shared by the parser, the resolver and the CLI.
 */
export function splitImportVersion(reference: string): VersionedImport {
  const separator = /(?<![/:])@/g;
  separator.lastIndex = AUTHORITY.exec(reference)?.[0].length ?? 1;
  const found = separator.exec(reference);
  if (!found) return { path: reference };
  return {
    path: reference.slice(0, found.index),
    version: reference.slice(found.index + 1),
  };
}

/**
 * Refuse a reference such as `repo/@1.2.0`. It reads as the folder `@1.2.0`, and the author
 * most likely meant a version. A last segment such as `@2024`, `@v2` or `@v2-legacy` is a
 * folder.
 *
 * @throws {PSError} When the path ends in a segment which looks like a version
 * @internal Shared by the resolver and the CLI.
 */
export function assertVersionPlace(reference: string): void {
  const [, ...segments] = splitImportVersion(reference).path.split('/');
  const last = segments.at(-1) ?? '';
  if (!VERSION_SEGMENTS.some((pattern) => pattern.test(last))) return;
  throw new PSError(
    'A version cannot follow "/". Write it behind a name, such as "path/name@1.2.0" ' +
      'or "github.com/owner/repo@1.2.0".',
    ErrorCode.INVALID_PATH
  );
}
