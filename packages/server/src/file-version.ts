import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';

/** The ETag of a file, from the bytes which are on the disk. */
export function fileTag(bytes: Buffer | string): string {
  return `"${createHash('sha256').update(bytes).digest('hex')}"`;
}

/**
 * The tags in a list such as `"a", W/"b", "c,d"`, with their quotes. A weak tag (`W/`) is left
 * out, because it does not promise the same bytes.
 */
function strongTags(header: string): string[] {
  // A tag cannot hold a quote, so every second part is inside of quotes
  const parts = header.split('"');
  const tags: string[] = [];
  for (let index = 1; index < parts.length - 1; index += 2) {
    const before = (parts[index - 1] ?? '').trim();
    if (before === '' || before.endsWith(',')) tags.push(`"${parts[index]}"`);
  }
  return tags;
}

/**
 * Whether an `If-Match` header allows a change of the file. Without the header
 * every change is allowed, as before. `*` allows it for every file which is there. A file
 * which is gone matches nothing.
 *
 * Synchronous, so that the caller can change the file before this server handles
 * anything else. Another program can still write between the two calls.
 */
export function matchesDisk(path: string, header: string | undefined): boolean {
  if (header === undefined) return true;
  // Without a read, which the file may not allow
  if (header.trim() === '*') return existsSync(path);
  let current: string;
  try {
    current = fileTag(readFileSync(path));
  } catch (err) {
    if (err instanceof Error && 'code' in err && err.code === 'ENOENT') return false;
    throw err;
  }
  return strongTags(header).includes(current);
}
