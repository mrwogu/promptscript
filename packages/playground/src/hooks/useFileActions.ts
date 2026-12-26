import { useCallback } from 'react';
import { usePlaygroundStore, type DeletedFile } from '../store';
import { FileChangeError, isClosed, type FileProvider } from '../providers/file-provider';
import { withDefaultExtension } from '../utils/file-language';
import { queued, readDisk } from '../utils/disk-sync';
import { reportFailure } from '../utils/save-error';

const ONLY_IN_BROWSER = 'The change is only in the browser.';

/** Whether the server has the file. A file which was never saved needs no delete. */
function isOnDisk(path: string): boolean {
  return Object.hasOwn(usePlaygroundStore.getState().saved ?? {}, path);
}

async function createOnServer(
  server: FileProvider,
  path: string,
  content: string,
  action: 'create' | 'restore'
): Promise<void> {
  const { setFileError, markSaved } = usePlaygroundStore.getState();
  setFileError(path, null);
  // The delete before this Undo has failed, so there is nothing to restore
  if (action === 'restore' && isOnDisk(path)) return;
  try {
    await server.createFile(path, content);
    markSaved(path, content);
  } catch (err) {
    reportFailure(path, action, err, ONLY_IN_BROWSER);
  }
}

/** Delete a file. One which is gone already is fine. */
async function removeFromDisk(server: FileProvider, path: string): Promise<void> {
  try {
    await server.deleteFile(path);
  } catch (err) {
    const isMissing = err instanceof FileChangeError && err.reason === 'missing';
    if (!isMissing) throw err;
    // The server also says "not found" when it may not remove the file
    if ((await readDisk(server, path)) !== null) {
      throw new FileChangeError(err.message, 'failed', 'the server could not remove the file');
    }
  }
  usePlaygroundStore.getState().markSaved(path, null);
}

/** Take a rename back. Returns false when one of the names is used by now. */
function undoRename(oldPath: string, newPath: string): boolean {
  const { files, renameFile } = usePlaygroundStore.getState();
  const has = (path: string): boolean => files.some((f) => f.path === path);
  if (has(oldPath) || !has(newPath)) return false;
  renameFile(newPath, oldPath);
  return true;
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
    if (isClosed(err)) return;
    const left = wasOnDisk ? 'On the disk it keeps its old name.' : ONLY_IN_BROWSER;
    const undone = undoRename(oldPath, newPath);
    reportFailure(oldPath, 'rename', err, undone ? 'The file keeps its old name.' : left);
    return;
  }
  markSaved(newPath, content);
  if (!wasOnDisk) return;

  try {
    await removeFromDisk(server, oldPath);
  } catch (err) {
    if (isClosed(err)) return;
    const { files, activeFile, addFile, setActiveFile } = usePlaygroundStore.getState();
    // The name can belong to a new file by now
    if (!files.some((f) => f.path === oldPath)) {
      addFile(oldPath, saved?.[oldPath] ?? content);
      setActiveFile(activeFile);
    }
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
  usePlaygroundStore.getState().setFileError(path, null);
  if (!isOnDisk(path)) return;
  try {
    await removeFromDisk(server, path);
  } catch (err) {
    if (isClosed(err)) return;
    usePlaygroundStore.getState().restoreFile(removed);
    reportFailure(path, 'delete', err, 'The file is still there.');
  }
}

type Action = 'create' | 'rename' | 'delete' | 'restore';

/** Before the files are here, the page still shows another project. */
function isNotLoaded(provider: FileProvider, path: string, action: Action): boolean {
  const { saved, setFileError } = usePlaygroundStore.getState();
  if (saved || provider.isClosed) return false;
  setFileError(path, `Could not ${action} ${path}. The project is not loaded.`);
  return true;
}

/** Say that a change stays in the browser when the connection was lost for good. */
function reportNoServer(path: string, action: Action): void {
  if (!usePlaygroundStore.getState().saved) return;
  const noServer = new FileChangeError('No server', 'unreachable', 'no answer');
  reportFailure(path, action, noServer, ONLY_IN_BROWSER);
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
      if (provider && isNotLoaded(provider, path, 'create')) return;
      usePlaygroundStore.getState().addFile(path, content);
      if (provider) {
        void queued(provider, [path], () => createOnServer(provider, path, content, 'create'));
      } else {
        reportNoServer(path, 'create');
      }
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
      if (provider && isNotLoaded(provider, oldPath, 'rename')) return null;

      rename(oldPath, newPath);
      if (provider) {
        void queued(provider, [oldPath, newPath], () =>
          renameOnServer(provider, oldPath, newPath, file.content)
        );
      } else {
        reportNoServer(oldPath, 'rename');
      }
      return newPath;
    },
    [provider]
  );

  const deleteFile = useCallback(
    (path: string): void => {
      if (provider && isNotLoaded(provider, path, 'delete')) return;
      // Undo is gone after a reload, so ask before a file leaves the disk
      if (provider && !window.confirm(`Delete ${path} from disk?`)) return;
      usePlaygroundStore.getState().removeFile(path);
      const { deleted } = usePlaygroundStore.getState();
      if (deleted?.file.path !== path) return;
      if (provider) {
        void queued(provider, [path], () => deleteOnServer(provider, deleted));
      } else if (isOnDisk(path)) {
        reportNoServer(path, 'delete');
      }
    },
    [provider]
  );

  const restoreFile = useCallback((): void => {
    const { deleted, restoreFile: restore } = usePlaygroundStore.getState();
    if (!deleted) return;
    const { path, content } = deleted.file;
    if (provider && isNotLoaded(provider, path, 'restore')) return;
    restore();
    if (provider) {
      void queued(provider, [path], () => createOnServer(provider, path, content, 'restore'));
    } else if (!isOnDisk(path)) {
      reportNoServer(path, 'restore');
    } else {
      // The disk never lost it
      usePlaygroundStore.getState().setFileError(path, null);
    }
  }, [provider]);

  return { createFile, renameFile, deleteFile, restoreFile };
}
