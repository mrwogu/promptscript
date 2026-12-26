import { create } from 'zustand';
import { selectIsUnsaved, usePlaygroundStore, type FileState } from '../store';

/**
 * Text which was not on the disk when a connection ended. It has its own place in the
 * browser, so that no later edit of the playground replaces it.
 */
const KEY = 'prs-playground-unsaved';

export interface KeptText extends FileState {
  /** The folder of the project which the server named, when it did. */
  project?: string;
}

interface KeptState {
  kept: KeptText[];
  /** The project of the connection. */
  project?: string;
  /** The browser did not store the last change of the list. */
  unstored: boolean;
}

const isSame = (a: KeptText, b: KeptText): boolean =>
  a.path === b.path && a.content === b.content && a.project === b.project;

/** The list as the browser has it now, `null` when it cannot be read. */
function load(): KeptText[] | null {
  let stored: string | null;
  try {
    stored = localStorage.getItem(KEY);
  } catch {
    return null;
  }
  try {
    const texts = JSON.parse(stored ?? '[]') as unknown;
    if (!Array.isArray(texts)) return [];
    return (texts as Partial<KeptText>[]).filter(
      (text): text is KeptText => typeof text?.path === 'string' && typeof text.content === 'string'
    );
  } catch {
    return [];
  }
}

export const useKeptStore = create<KeptState>(() => ({ kept: load() ?? [], unstored: false }));

/** Another tab writes the same key, so the list is read again before each change. */
function current(): KeptText[] {
  const stored = load();
  const { kept, unstored } = useKeptStore.getState();
  if (stored && !unstored) return stored;
  // What the browser refused is only in this page
  const others = (stored ?? []).filter((text) => !kept.some((own) => isSame(own, text)));
  return [...others, ...kept];
}

function store(kept: KeptText[]): void {
  let unstored = false;
  try {
    localStorage.setItem(KEY, JSON.stringify(kept));
  } catch (error) {
    // Storage is full or blocked, the page still has the text
    console.warn('Could not save the unsaved text:', error);
    unstored = true;
  }
  useKeptStore.setState({ kept, unstored });
}

function add(texts: KeptText[]): void {
  const kept = current();
  const fresh = texts.filter((text) => !kept.some((other) => isSame(other, text)));
  // What the browser refused before is tried again
  if (fresh.length > 0 || useKeptStore.getState().unstored) store([...kept, ...fresh]);
}

/** A text of the page as it is kept, with the project which it belongs to. */
function ofProject({ path, content }: FileState): KeptText {
  const { project } = useKeptStore.getState();
  return { path, content, ...(project !== undefined && { project }) };
}

export function setKeptProject(project: string | undefined): void {
  useKeptStore.setState({ project });
}

/** Copy every text which is not on the disk, or which a waiting save can still replace there. */
export function keepUnsaved(): void {
  const state = usePlaygroundStore.getState();
  const isSent = (path: string): boolean => Object.hasOwn(state.unsent, state.fileIds[path] ?? -1);
  add(
    state.files.filter(({ path }) => selectIsUnsaved(path)(state) || isSent(path)).map(ofProject)
  );
}

/** Copy the unsaved text of one file. */
export function keepText(path: string): void {
  const state = usePlaygroundStore.getState();
  const file = state.files.find((other) => other.path === path);
  if (file && selectIsUnsaved(path)(state)) add([ofProject(file)]);
}

/** Keep the text which is not on the disk. False when the browser cannot store it. */
export function canKeepUnsaved(): boolean {
  const state = usePlaygroundStore.getState();
  if (!state.files.some((file) => selectIsUnsaved(file.path)(state))) return true;
  keepUnsaved();
  return !useKeptStore.getState().unstored;
}

export function discardKept(text: KeptText): void {
  const kept = current();
  if (kept.some((other) => isSame(other, text))) {
    store(kept.filter((other) => !isSame(other, text)));
    return;
  }
  // Another tab has discarded it, so only this page still shows it
  const own = useKeptStore.getState().kept;
  if (own.some((other) => isSame(other, text))) {
    useKeptStore.setState({ kept: own.filter((other) => !isSame(other, text)) });
  }
}

/** Put a kept text into the editor. Unsaved text which it replaces is kept in its place. */
export function openKept(text: KeptText): void {
  const state = usePlaygroundStore.getState();
  keepText(text.path);
  discardKept(text);
  if (!state.files.some((file) => file.path === text.path)) {
    state.addFile(text.path, text.content);
    return;
  }
  state.openFile(text.path);
  state.updateFile(text.path, text.content);
}
