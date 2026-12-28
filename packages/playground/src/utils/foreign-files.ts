import { selectIsOnlyHere, usePlaygroundStore } from '../store';
import { computerOf } from './server-address';
import { canKeepUnsaved } from './unsaved-copy';

const askToReplace = (): boolean =>
  window.confirm('Replace the files in the editor? Unsaved text will be lost.');

const hasOnlyHere = (): boolean => {
  const state = usePlaygroundStore.getState();
  return state.files.some(({ path }) => selectIsOnlyHere(path)(state));
};

/** Ask before the files of a server replace text which would be lost. */
export function mayConnect(host: string): boolean {
  const { saved, server } = usePlaygroundStore.getState();
  // After a lost connection the text here is compared with the disk, not replaced
  if (saved && server && computerOf(server) === computerOf(host)) return true;
  return !hasOnlyHere() || canKeepUnsaved() || askToReplace();
}

/** Ask before other files replace text which would be lost. */
export function mayReplaceFiles(): boolean {
  const { saved } = usePlaygroundStore.getState();
  // After Disconnect the browser keeps what did not reach the disk
  const isLost = hasOnlyHere() && (saved !== null || !canKeepUnsaved());
  return !isLost || askToReplace();
}

/**
 * Put files which are not the project of the server into the editor, for example of a
 * shared link or an example. Asks first when unsaved text would be lost.
 */
export function openForeignFiles(open: () => void): boolean {
  if (!mayReplaceFiles()) return false;
  const { saved, files, setSaved } = usePlaygroundStore.getState();
  open();
  if (saved === null || usePlaygroundStore.getState().files === files) return true;
  // None of the new files is based on the disk, so a save has to ask
  setSaved(null);
  setSaved({});
  return true;
}
