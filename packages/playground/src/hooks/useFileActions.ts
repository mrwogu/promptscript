import { useCallback } from 'react';
import { usePlaygroundStore, type DeletedFile } from '../store';
import type { FileProvider } from '../providers/file-provider';
import { withDefaultExtension } from '../utils/file-language';
import { reportFailure } from '../utils/save-error';

const ONLY_IN_BROWSER = 'The change is only in the browser.';

/** Whether the server has the file. A file which was never saved needs no delete. */
function isOnDisk(path: string): boolean {
  const { saved } = usePlaygroundStore.getState();
  return saved === null || Object.hasOwn(saved, path);
}

async function createOnServer(
  server: FileProvider,
  path: string,
  content: string,
  action: string
): Promise<void> {
  const { setFileError, markSaved } = usePlaygroundStore.getState();
  setFileError(path, null);
  try {
    await server.createFile(path, content);
    markSaved(path, content);
  } catch (err) {
    reportFailure(path, action, err, ONLY_IN_BROWSER);
  }
}

/** A rename is a create and a delete. No file may be lost when only one works. */
async function renameOnServer(
  server: FileProvider,
  oldPath: string,
  newPath: string,
  content: string
): Promise<void> {
  const { setFileError, markSaved, saved } = usePlaygroundStore.getState();
  const wasOnDisk = isOnDisk(oldPath);
  setFileError(oldPath, null);
  try {
    await server.createFile(newPath, content);
  } catch (err) {
    usePlaygroundStore.getState().renameFile(newPath, oldPath);
    reportFailure(oldPath, 'rename', err, 'The file keeps its old name.');
    return;
  }
  markSaved(newPath, content);
  if (!wasOnDisk) return;

  try {
    await server.deleteFile(oldPath);
    markSaved(oldPath, null);
  } catch (err) {
    const { activeFile, addFile, setActiveFile } = usePlaygroundStore.getState();
    addFile(oldPath, saved?.[oldPath] ?? content);
    setActiveFile(activeFile);
    reportFailure(
      oldPath,
      'remove',
      err,
      `It was copied to ${newPath}, so both files are on the disk now.`
    );
  }
}

async function deleteOnServer(server: FileProvider, removed: DeletedFile): Promise<void> {
  const { path } = removed.file;
  const { setFileError, markSaved } = usePlaygroundStore.getState();
  setFileError(path, null);
  try {
    await server.deleteFile(path);
    markSaved(path, null);
  } catch (err) {
    usePlaygroundStore.getState().restoreFile(removed);
    reportFailure(path, 'delete', err, 'The file is still there.');
  }
}

export interface FileActions {
  createFile: (path: string, content: string) => void;
  /** Returns the new path, or null when nothing was renamed. */
  renameFile: (oldPath: string, input: string) => string | null;
  deleteFile: (path: string) => void;
  restoreFile: () => void;
}

export function useFileActions(provider?: FileProvider | null): FileActions {
  const createFile = useCallback(
    (path: string, content: string): void => {
      usePlaygroundStore.getState().addFile(path, content);
      if (provider) void createOnServer(provider, path, content, 'create');
    },
    [provider]
  );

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
      if (provider) void renameOnServer(provider, oldPath, newPath, file.content);
      return newPath;
    },
    [provider]
  );

  const deleteFile = useCallback(
    (path: string): void => {
      // Undo is gone after a reload, so ask before a file leaves the disk
      if (provider && !window.confirm(`Delete ${path} from disk?`)) return;
      const onDisk = isOnDisk(path);
      usePlaygroundStore.getState().removeFile(path);
      const { deleted } = usePlaygroundStore.getState();
      if (provider && onDisk && deleted?.file.path === path) {
        void deleteOnServer(provider, deleted);
      }
    },
    [provider]
  );

  const restoreFile = useCallback((): void => {
    const { deleted, restoreFile: restore } = usePlaygroundStore.getState();
    if (!deleted) return;
    restore();
    if (provider) {
      void createOnServer(provider, deleted.file.path, deleted.file.content, 'restore');
    }
  }, [provider]);

  return { createFile, renameFile, deleteFile, restoreFile };
}
