/**
 * Browser shim for Node.js path module.
 *
 * `path-browserify` asks `process.cwd()` to complete a relative path, and a browser has no
 * `process`. The virtual file system starts at `/`, so that is the working directory.
 */

import type { posix as nodePosix } from 'node:path';
import pathBrowserify from 'path-browserify';

export function resolve(...segments: string[]): string {
  return pathBrowserify.resolve('/', ...segments);
}

export function relative(from: string, to: string): string {
  return pathBrowserify.relative(resolve(from), resolve(to));
}

type PlatformPath = typeof nodePosix;

// One export each, so the emitted declarations name the type of each member
export const basename: PlatformPath['basename'] = pathBrowserify.basename;
export const delimiter: PlatformPath['delimiter'] = pathBrowserify.delimiter;
export const dirname: PlatformPath['dirname'] = pathBrowserify.dirname;
export const extname: PlatformPath['extname'] = pathBrowserify.extname;
export const format: PlatformPath['format'] = pathBrowserify.format;
export const isAbsolute: PlatformPath['isAbsolute'] = pathBrowserify.isAbsolute;
export const join: PlatformPath['join'] = pathBrowserify.join;
export const normalize: PlatformPath['normalize'] = pathBrowserify.normalize;
export const parse: PlatformPath['parse'] = pathBrowserify.parse;
export const sep: PlatformPath['sep'] = pathBrowserify.sep;

export const posix: PlatformPath = { ...pathBrowserify, resolve, relative };
Object.assign(posix, { posix });

export default posix;
