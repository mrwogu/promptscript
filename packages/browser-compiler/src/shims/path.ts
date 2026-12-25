/**
 * Browser shim for Node.js path module.
 *
 * `path-browserify` asks `process.cwd()` to complete a relative path, and a browser has no
 * `process`. The virtual file system starts at `/`, so that is the working directory.
 */

import pathBrowserify from 'path-browserify';

export function resolve(...segments: string[]): string {
  return pathBrowserify.resolve('/', ...segments);
}

export function relative(from: string, to: string): string {
  return pathBrowserify.relative(resolve(from), resolve(to));
}

export const { basename, delimiter, dirname, extname, format, isAbsolute, join, normalize } =
  pathBrowserify;
export const { parse, sep } = pathBrowserify;

export const posix = { ...pathBrowserify, resolve, relative };
posix.posix = posix;

export default posix;
