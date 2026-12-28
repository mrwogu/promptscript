import { usePlaygroundStore } from '../store';
import { FileChangeError, type ChangeFailure, type FileProvider } from '../providers/file-provider';
import { isShown } from './disk-sync';

const REASONS: Record<ChangeFailure, (detail: string) => string> = {
  unreachable: () => 'The server is not reachable.',
  'read-only': () => 'The server runs in read-only mode.',
  refused: (detail) => `The server refused the file: ${detail}.`,
  missing: () => 'The file is not on the disk.',
  changed: () => 'The file changed on the disk.',
  exists: () => 'A file of this name is on the disk already.',
  failed: (detail) => `The request failed: ${detail}.`,
};

export const ONLY_IN_BROWSER = 'The change is only in the browser.';

function reasonOf(error: unknown): string {
  return error instanceof FileChangeError
    ? REASONS[error.reason](error.detail)
    : 'The request failed.';
}

/** Show next to the editor why a file was not read or changed on the disk. */
export function reportFailure(
  path: string,
  action: string,
  error: unknown,
  consequence: string,
  provider?: FileProvider
): void {
  console.error(`Failed to sync ${action} to server:`, error);
  // The page can have a file with this name from another project by now
  const isGone = provider !== undefined && !isShown(provider);
  const name = isGone ? `${path} on ${provider.host}` : path;
  const left =
    isGone && consequence === ONLY_IN_BROWSER ? 'The change is not on its disk.' : consequence;
  usePlaygroundStore
    .getState()
    .setFileError(name, `Could not ${action} ${name}. ${reasonOf(error)} ${left}`);
}
