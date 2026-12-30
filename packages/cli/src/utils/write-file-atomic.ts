import {
  chmodSync,
  closeSync,
  fchmodSync,
  fsyncSync,
  linkSync,
  openSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { randomUUID } from 'node:crypto';

/** On Windows a rename fails while another process has one of the two files open. */
const RENAME_DELAYS_MS = [50, 100, 200, 300, 400];

function temporaryPathFor(filePath: string): string {
  return `${filePath}.${process.pid}-${randomUUID()}.tmp`;
}

function isInUse(error: unknown): boolean {
  if (process.platform !== 'win32') return false;
  return ['EPERM', 'EACCES', 'EBUSY'].includes((error as NodeJS.ErrnoException).code ?? '');
}

function sleepSync(milliseconds: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds);
}

/**
 * Rename a temporary file over its target, on Windows with a few more tries. The target can
 * change during a pause, so `mayReplace` is asked before each try.
 */
function renameChecked(
  temporaryPath: string,
  filePath: string,
  mayReplace: () => boolean
): boolean {
  for (let attempt = 0; ; attempt++) {
    if (!mayReplace()) return false;
    try {
      renameSync(temporaryPath, filePath);
      return true;
    } catch (error) {
      const pause = RENAME_DELAYS_MS[attempt];
      if (pause === undefined || !isInUse(error)) throw error;
      sleepSync(pause);
    }
  }
}

/**
 * Replace a file by writing a sibling temporary file with the given mode and
 * renaming it over the original. The original is never left half-written.
 * A string is written as UTF-8, bytes as they are.
 *
 * @param mayReplace - Asked right before the rename. With false the original stays. Only with
 *   this check a rename which Windows refuses is tried again, as the file can change meanwhile.
 * @returns Whether the file was written
 */
export function writeFileAtomic(
  filePath: string,
  content: string | Uint8Array,
  mode: number,
  mayReplace?: () => boolean
): boolean {
  const temporaryPath = temporaryPathFor(filePath);
  try {
    writeFileSync(temporaryPath, content, { encoding: 'utf-8', mode, flag: 'wx' });
    chmodSync(temporaryPath, mode);
    if (mayReplace === undefined) {
      renameSync(temporaryPath, filePath);
      return true;
    }
    const isReplaced = renameChecked(temporaryPath, filePath, mayReplace);
    if (!isReplaced) unlinkSync(temporaryPath);
    return isReplaced;
  } catch (error) {
    try {
      unlinkSync(temporaryPath);
    } catch {
      // The temporary file may not have been created.
    }
    throw error;
  }
}

/**
 * Create a file that must not exist yet: write and fsync a sibling temporary file
 * created with `wx`, then link it to the final name. `link` fails with EEXIST when
 * the name exists, even as a link, so nothing is ever replaced and no reader sees
 * a half-written file.
 */
export function createFileExclusive(filePath: string, content: string, mode: number): void {
  const temporaryPath = temporaryPathFor(filePath);
  const descriptor = openSync(temporaryPath, 'wx', mode);
  try {
    try {
      writeFileSync(descriptor, content, 'utf-8');
      fchmodSync(descriptor, mode);
      fsyncSync(descriptor);
    } finally {
      closeSync(descriptor);
    }
    linkSync(temporaryPath, filePath);
  } finally {
    try {
      unlinkSync(temporaryPath);
    } catch {
      // A leftover temporary file must not hide the result of the link.
    }
  }
}
