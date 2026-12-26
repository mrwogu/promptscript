import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

/** The ETag of a file, from the bytes which are on the disk. */
export function fileTag(bytes: Buffer | string): string {
  return `"${createHash('sha256').update(bytes).digest('hex')}"`;
}

/**
 * Whether an `If-Match` header allows a change of the file. Without the header
 * every change is allowed, as before. A file which is gone matches nothing.
 *
 * Synchronous, so that the caller can change the file before this server handles
 * anything else. Another program can still write between the two calls.
 */
export function matchesDisk(path: string, header: string | undefined): boolean {
  if (header === undefined) return true;
  let current: string;
  try {
    current = fileTag(readFileSync(path));
  } catch (err) {
    if (err instanceof Error && 'code' in err && err.code === 'ENOENT') return false;
    throw err;
  }
  return header.split(',').some((tag) => tag.trim() === current || tag.trim() === '*');
}
