/** Reads of files which have to be regular ones: no folder, no device, and not without a limit. */
import { constants } from 'node:fs';
import { type FileHandle, lstat, open } from 'node:fs/promises';

/** Enough for each small file which PromptScript reads whole, such as a list of rules. */
export const MAX_SMALL_FILE_BYTES = 1024 * 1024;

/** A file which exists, but is not one to read. */
export class NotReadableFileError extends Error {}

/** Read the start of an open file. */
export async function readUpTo(handle: FileHandle, maxBytes: number): Promise<Buffer> {
  const content = Buffer.alloc(maxBytes);
  let offset = 0;
  while (offset < content.length) {
    const { bytesRead } = await handle.read(content, offset, content.length - offset, null);
    if (bytesRead === 0) {
      break;
    }
    offset += bytesRead;
  }
  return content.subarray(0, offset);
}

/**
 * Read a regular file up to a size. A link is not followed.
 *
 * @param filePath - The file
 * @param maxBytes - The most bytes which the file may have
 * @param description - Names the file in an error
 * @param count - Gets the size before the read
 */
export async function readBoundedRegularFile(
  filePath: string,
  maxBytes: number,
  description: string,
  count?: (size: number) => void
): Promise<Buffer> {
  const notRegular = (): Error =>
    new NotReadableFileError(`${description} is not a regular file: ${filePath}`);
  // Windows has no O_NOFOLLOW, and elsewhere the error of the system does not name the reason
  if (!(await lstat(filePath)).isFile()) throw notRegular();
  const flags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
  const handle = await open(filePath, flags);
  try {
    const stat = await handle.stat();
    if (!stat.isFile()) throw notRegular();
    count?.(stat.size);
    const content = await readUpTo(handle, maxBytes + 1);
    if (content.length > maxBytes) {
      throw new NotReadableFileError(`${description} exceeds ${maxBytes} bytes: ${filePath}`);
    }
    return content;
  } finally {
    await handle.close();
  }
}

/**
 * Read the text of a regular file, also through a link. For a file whose text is only looked
 * at, before the check of where it leads.
 */
export async function readRegularText(filePath: string): Promise<string> {
  const handle = await open(filePath, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
  try {
    if (!(await handle.stat()).isFile()) {
      throw new NotReadableFileError(`Not a regular file: ${filePath}`);
    }
    return await handle.readFile('utf-8');
  } finally {
    await handle.close();
  }
}
