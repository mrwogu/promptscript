import { assertVersionPlace, splitImportVersion } from '@promptscript/core';
import type { ValidationRule } from '../types.js';
import { walkUses } from '../walker.js';

/** Relative path: ./path/to/file or ../path/to/file */
const RELATIVE_PATH = /^\.\.?\/[a-z0-9_./-]+$/i;

// What stands before the first "/", with the characters of the lexer
const HOST = /^[a-z][a-z0-9-]*(?:\.[a-z0-9-]+)*\.[a-z]{2,}$/i;
const ROOTS = [
  // @namespace
  /^@[a-z_][a-z0-9_-]*$/i,
  HOST,
  // git@host:owner
  /^git@[a-z0-9.-]+:[a-z0-9_.-]+$/i,
];

/** A segment of the path. It may start with "@", as a scope does. */
const SEGMENT = /^@?[a-z0-9_.-]+$/i;

/** A tag, a range or a branch name, which may hold "/" and "@". */
const VERSION = /^[a-z0-9^~./@-]+$/i;

function isName(segment: string): boolean {
  return SEGMENT.test(segment) && segment !== '.' && segment !== '..';
}

function isVersion(version: string): boolean {
  return VERSION.test(version) && version.split('/').every((part) => part !== '' && part !== '..');
}

/** "@ns/path" and a URL may end in one "/". A URL may also hold "." segments. */
function pathSegments(root: string, parts: string[]): string[] {
  if (root.startsWith('git@')) return parts;
  const named = parts.at(-1) === '' ? parts.slice(0, -1) : parts;
  return HOST.test(root) ? named.filter((segment) => segment !== '.') : named;
}

/** Whether the loader takes the place of the version, which it refuses behind "/". */
function hasVersionPlace(reference: string): boolean {
  try {
    assertVersionPlace(reference);
    return true;
  } catch {
    return false;
  }
}

/**
 * Check if a path reference is valid.
 *
 * @internal
 */
export function isValidPath(reference: string): boolean {
  if (RELATIVE_PATH.test(reference)) return true;

  const { path, version } = splitImportVersion(reference);
  if (version !== undefined && !isVersion(version)) return false;

  const [root = '', ...parts] = path.split('/');
  const segments = pathSegments(root, parts);
  return (
    hasVersionPlace(reference) &&
    ROOTS.some((pattern) => pattern.test(root)) &&
    segments.length > 0 &&
    segments.every(isName)
  );
}

/**
 * PS006: Valid path references
 */
export const validPath: ValidationRule = {
  id: 'PS006',
  name: 'valid-path',
  description: 'Path references must be valid',
  defaultSeverity: 'error',
  validate: (ctx) => {
    // Check inherit path
    if (ctx.ast.inherit) {
      const path = ctx.ast.inherit.path;
      if (!isValidPath(path.raw)) {
        ctx.report({
          message: `Invalid path reference: "${path.raw}"`,
          location: ctx.ast.inherit.loc ?? ctx.ast.loc,
          suggestion: 'Use @namespace/path, github.com/owner/repo/path, or ./relative/path',
        });
      }
    }

    // Check use declarations
    walkUses(ctx.ast, (use) => {
      if (!isValidPath(use.path.raw)) {
        ctx.report({
          message: `Invalid path reference: "${use.path.raw}"`,
          location: use.loc,
          suggestion: 'Use @namespace/path, github.com/owner/repo/path, or ./relative/path',
        });
      }
    });
  },
};
