import { create } from 'zustand';
import {
  selectIsOnlyHere,
  usePlaygroundStore,
  type FileState,
  type PlaygroundState,
} from '../store';
import { computerOf } from './server-address';

/**
 * Text which was not on the disk when a connection ended. It has its own place in the
 * browser, so that no later edit of the playground replaces it.
 */
const KEY = 'prs-playground-unsaved';

export interface KeptText extends FileState {
  /** The folder of the project which the server named, when it did. */
  project?: string;
  /** The computer of the server. Only there the text is offered again. */
  server?: string;
}

interface KeptState {
  kept: KeptText[];
  /** The computer of the connection. */
  server?: string;
  /** The project of the connection. */
  project?: string;
  /** The browser did not store the last change of the list. */
  unstored: boolean;
}

const isSame = (a: KeptText, b: KeptText): boolean =>
  a.path === b.path && a.content === b.content && a.project === b.project && a.server === b.server;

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

/** A text of the page as it is kept, with the server and the project which it belongs to. */
function ofProject({ path, content }: FileState): KeptText {
  const { project, server } = useKeptStore.getState();
  return {
    path,
    content,
    ...(project !== undefined && { project }),
    ...(server !== undefined && { server }),
  };
}

/** What is kept from now on belongs to this server, and to the project when it is known. */
export function setKeptOrigin(host: string, project?: string): void {
  useKeptStore.setState({ server: computerOf(host), project });
}

/** Files of a link or an example, as they were put into the editor. */
const untouched = new WeakSet<FileState>();

/** They are not on the disk, but the user has not typed them. An edit replaces the file. */
export function skipUntouched(files: FileState[]): void {
  files.forEach((file) => untouched.add(file));
}

/** Copy every text which the user has edited and which only the page may have. */
export function keepUnsaved(): void {
  const state = usePlaygroundStore.getState();
  const edited = state.files.filter(
    (file) => !untouched.has(file) && selectIsOnlyHere(file.path)(state)
  );
  add(edited.map(ofProject));
}

/** Copy the text of one file. */
export function keepText(path: string): void {
  const file = usePlaygroundStore.getState().files.find((other) => other.path === path);
  if (file) add([ofProject(file)]);
}

/** Whether a text of the list is neither stored by the browser nor on the disk. */
export function hasUnstored(list: KeptState, state: PlaygroundState): boolean {
  const isOnDisk = ({ path, content, server, project }: KeptText): boolean =>
    server === list.server &&
    project === list.project &&
    state.saved?.[path] === content &&
    !selectIsOnlyHere(path)(state);
  return list.unstored && !list.kept.every(isOnDisk);
}

/** Keep the text which only the page may have. False when the browser cannot store it. */
export function canKeepUnsaved(): boolean {
  keepUnsaved();
  // Also text of files which are not on the page any more
  return !hasUnstored(useKeptStore.getState(), usePlaygroundStore.getState());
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
  if (selectIsOnlyHere(text.path)(state)) keepText(text.path);
  discardKept(text);
  if (!state.files.some((file) => file.path === text.path)) {
    state.addFile(text.path, text.content);
    return;
  }
  state.openFile(text.path);
  state.updateFile(text.path, text.content);
}
