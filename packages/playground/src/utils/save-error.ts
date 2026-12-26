import { usePlaygroundStore } from '../store';
import { FileChangeError, isClosed, type ChangeFailure } from '../providers/file-provider';

const REASONS: Record<ChangeFailure, (detail: string) => string> = {
  unreachable: () => 'The server is not reachable.',
  'read-only': () => 'The server runs in read-only mode.',
  refused: (detail) => `The server refused the file: ${detail}.`,
  missing: () => 'The file is not on the disk.',
  failed: (detail) => `The request failed: ${detail}.`,
};

function reasonOf(error: unknown): string {
  return error instanceof FileChangeError
    ? REASONS[error.reason](error.detail)
    : 'The request failed.';
}

/** Show next to the editor why a change of a file did not reach the disk. */
export function reportFailure(
  path: string,
  action: string,
  error: unknown,
  consequence: string
): void {
  // The page has moved on, what an ended connection says does not concern it
  if (isClosed(error)) return;
  console.error(`Failed to sync ${action} to server:`, error);
  usePlaygroundStore
    .getState()
    .setFileError(path, `Could not ${action} ${path}. ${reasonOf(error)} ${consequence}`);
}
