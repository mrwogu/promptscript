import { useCallback } from 'react';
import { usePlaygroundStore } from '../store';
import type { FileProvider } from '../providers/file-provider';
import { withDefaultExtension } from '../utils/file-language';

/** Run a file change on the server too, when the playground is connected to one. */
function syncToServer(
  provider: FileProvider | null | undefined,
  action: string,
  change: (provider: FileProvider) => Promise<void>
): void {
  if (!provider) return;
  void change(provider).catch((err) => {
    console.error(`Failed to sync ${action} to server:`, err);
  });
}

export interface FileActions {
  /** Returns the new path, or null when nothing was renamed. */
  renameFile: (oldPath: string, input: string) => string | null;
  deleteFile: (path: string) => void;
  restoreFile: () => void;
}

export function useFileActions(provider?: FileProvider | null): FileActions {
  const renameFile = useCallback(
    (oldPath: string, input: string): string | null => {
      const { files, renameFile: rename } = usePlaygroundStore.getState();
      const file = files.find((f) => f.path === oldPath);
      const name = input.trim();
      // The input can submit twice (Enter, then blur), the old path is gone then
      if (!file || !name || name === oldPath) return null;
      const newPath = withDefaultExtension(name);
      if (files.some((f) => f.path === newPath)) return null;

      rename(oldPath, newPath);
      syncToServer(provider, 'rename', async (server) => {
        await server.createFile(newPath, file.content);
        await server.deleteFile(oldPath);
      });
      return newPath;
    },
    [provider]
  );

  const deleteFile = useCallback(
    (path: string): void => {
      // Undo is gone after a reload, so ask before a file leaves the disk
      if (provider && !window.confirm(`Delete ${path} from disk?`)) return;
      usePlaygroundStore.getState().removeFile(path);
      syncToServer(provider, 'delete', (server) => server.deleteFile(path));
    },
    [provider]
  );

  const restoreFile = useCallback((): void => {
    const { deleted, restoreFile: restore } = usePlaygroundStore.getState();
    if (!deleted) return;
    restore();
    syncToServer(provider, 'undo of delete', (server) =>
      server.createFile(deleted.file.path, deleted.file.content)
    );
  }, [provider]);

  return { renameFile, deleteFile, restoreFile };
}
