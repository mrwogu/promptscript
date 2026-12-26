import { selectIsOnlyHere, usePlaygroundStore } from '../store';
import { canKeepUnsaved } from './unsaved-copy';

/** Ask before other files replace text which would be lost. */
export function mayReplaceFiles(): boolean {
  const state = usePlaygroundStore.getState();
  const isOnlyHere = state.files.some(({ path }) => selectIsOnlyHere(path)(state));
  // After Disconnect the browser keeps what did not reach the disk
  const isLost = isOnlyHere && (state.saved !== null || !canKeepUnsaved());
  return !isLost || window.confirm('Replace the files in the editor? Unsaved text will be lost.');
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
