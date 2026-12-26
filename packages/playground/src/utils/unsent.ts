import { selectUnsentPaths, usePlaygroundStore } from '../store';

/** Ask before files leave the page whose text did not reach the disk of the server. */
export function mayReplaceFiles(): boolean {
  const state = usePlaygroundStore.getState();
  const paths = selectUnsentPaths(state);
  if (paths.length === 0) return true;
  return window.confirm(
    `Not saved on the disk of ${state.server ?? 'the server'}: ${paths.join(', ')}. ` +
      'Go on and lose this text if it cannot be saved?'
  );
}
