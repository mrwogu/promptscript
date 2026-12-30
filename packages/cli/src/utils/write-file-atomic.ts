import {
  chmodSync,
  closeSync,
  fchmodSync,
  fsyncSync,
  linkSync,
  lstatSync,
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

/** What is at a path now, a link as itself. Undefined when that cannot be read. */
function entryState(path: string): string | undefined {
  try {
    const entry = lstatSync(path, { bigint: true, throwIfNoEntry: false });
    if (entry === undefined) return 'missing';
    return [entry.dev, entry.ino, entry.mode, entry.size, entry.mtimeNs].join(':');
  } catch {
    return undefined;
  }
}

/** A check that the entry at a path is still the one which is there now. */
function sameEntryCheck(path: string): () => boolean {
  const before = entryState(path);
  return () => before !== undefined && entryState(path) === before;
}

/**
 * Rename a temporary file over its target, on Windows with a few more tries. The checks of
 * the caller can be out of date after a pause, so `mayReplace` is asked before each try.
 * Without it the target must stay the same during the pauses.
 */
function replaceFile(
  temporaryPath: string,
  filePath: string,
  mayReplace: (() => boolean) | undefined
): boolean {
  let isSame: (() => boolean) | undefined;
  for (let attempt = 0; ; attempt++) {
    if (mayReplace?.() === false) return false;
    try {
      renameSync(temporaryPath, filePath);
      return true;
    } catch (error) {
      const pause = RENAME_DELAYS_MS[attempt];
      if (pause === undefined || !isInUse(error)) throw error;
      isSame ??= mayReplace === undefined ? sameEntryCheck(filePath) : () => true;
      sleepSync(pause);
      if (!isSame()) throw error;
    }
  }
}

/**
 * Replace a file by writing a sibling temporary file with the given mode and
 * renaming it over the original. The original is never left half-written.
 * A string is written as UTF-8, bytes as they are.
 *
 * @param mayReplace - Asked right before each try of the rename. With false the original stays.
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
    const isReplaced = replaceFile(temporaryPath, filePath, mayReplace);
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
