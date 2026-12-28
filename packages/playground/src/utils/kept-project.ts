/**
 * Two places in the browser which no example or shared link writes over by itself:
 * the project of the user, and one example or link in which the user has typed.
 */
import LZString from 'lz-string';
import { create } from 'zustand';
import {
  DEFAULT_CONFIG,
  usePlaygroundStore,
  type FileState,
  type PlaygroundConfig,
} from '../store';
import { editedAfterDisconnect, UNKEPT_SENTENCE } from './after-disconnect';
import { clearDraft, loadDraft } from './draft';
import {
  decodeState,
  encodeState,
  getConfigDiff,
  mergeConfigWithDefaults,
  sanitizeState,
  type ShareableState,
} from './share';

/** Where the text of the editor comes from. Null is the project of the user. */
export type Origin = 'example' | 'link' | null;

export interface Kept {
  /** State as `encodeState` returns it, without variables: they may be secrets */
  state: string;
  hadEnv?: boolean;
  kind?: Origin;
}

const OWN = 'prs-playground-own';
const OTHER = 'prs-playground-other';

/** What the browser refused to store is only in this page. */
const unstored = new Map<string, string>();
/** What this page found at its start or has stored last. Anything else is from another tab. */
const written = new Map([OWN, OTHER].map((key) => [key, inBrowser(key)]));

/** What the browser itself has, `null` also when it cannot be read. */
function inBrowser(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function read(key: string): string | null {
  return unstored.get(key) ?? inBrowser(key);
}

function readKept(key: string): Kept | null {
  try {
    const kept = JSON.parse(read(key) ?? 'null') as Partial<Kept> | null;
    return typeof kept?.state === 'string' ? (kept as Kept) : null;
  } catch {
    return null;
  }
}

/** Another tab writes the same keys, so nothing is written from memory. */
function load(): { own: Kept | null; other: Kept | null } {
  return { own: readKept(OWN), other: readKept(OTHER) };
}

export const useKeptProjects = create(() => ({ origin: null as Origin, ...load() }));

/**
 * Delete from the browser. When the page holds a copy which the browser refused, the question
 * was about that one, so what another tab has stored stays.
 */
function remove(key: string): void {
  if (unstored.has(key) && inBrowser(key) !== written.get(key)) return;
  localStorage.removeItem(key);
}

function write(key: string, value: string | null): void {
  try {
    if (value === null) remove(key);
    else {
      localStorage.setItem(key, value);
      written.set(key, value);
    }
    unstored.delete(key);
  } catch (error) {
    // Storage is full or blocked, the page still has it until it closes
    console.warn('Could not keep the project:', error);
    if (value === null) unstored.delete(key);
    else unstored.set(key, value);
  }
  useKeptProjects.setState(load());
}

export function hasUnstored(): boolean {
  return unstored.size > 0;
}

export function filesKey(files: FileState[]): string {
  return JSON.stringify(files.map((f) => [f.path, f.content]));
}

/** The entry which a state names by choice. Every link names its first file by default. */
export function entryOf({ files, entry, chosen }: ShareableState): string | null {
  const isChoice = chosen === true || entry !== files[0]?.path;
  return isChoice && files.some((f) => f.path === entry) ? entry! : null;
}

/**
 * What makes two projects the same: the files, the chosen entry and the settings without Env
 * values. The output tab is only the view of a project.
 */
export function projectKey(
  files: FileState[],
  entry: string | null,
  config: PlaygroundConfig
): string {
  const settings = getConfigDiff({ ...config, envVars: {} });
  return JSON.stringify([filesKey(files), entry, settings ?? null]);
}

export function stateKey(state: ShareableState): string {
  const { config } = sanitizeState(state);
  return projectKey(state.files, entryOf(state), mergeConfigWithDefaults(config));
}

export function keptKey(kept: Pick<Kept, 'state'> | null): string | null {
  const state = kept ? decodeState(kept.state) : null;
  return state ? stateKey(state) : null;
}

function currentKept(kind: Origin): string {
  const { files, activeFormatter, entryFile, config } = usePlaygroundStore.getState();
  const state = encodeState(files, activeFormatter, entryFile ?? undefined, {
    ...config,
    envVars: {},
  });
  const hadEnv = Object.keys(config.envVars).length > 0;
  return JSON.stringify({ state, hadEnv, ...(kind && { kind }) });
}

/** A kept copy as the browser has it now: another tab may have written or deleted it. */
export function readCopy(side: 'own' | 'other'): Kept | null {
  return readKept(side === 'own' ? OWN : OTHER);
}

// So that the bar offers what another tab has kept or deleted
window.addEventListener('storage', () => useKeptProjects.setState(load()));

export function setOrigin(origin: Origin): void {
  useKeptProjects.setState({ origin });
}

/** Keep the text which the user has typed. */
export function keepWork(): void {
  const { origin } = useKeptProjects.getState();
  write(origin === null ? OWN : OTHER, currentKept(origin));
}

/** For work which was stored before the project of the user had its own place. */
export function seedOwn(encoded: string): void {
  const state = decodeState(encoded);
  if (!state || readKept(OWN)) return;
  const hadEnv = Object.keys(state.config?.envVars ?? {}).length > 0;
  const config = state.config && { ...state.config, envVars: undefined };
  const json = JSON.stringify({ ...state, config });
  write(OWN, JSON.stringify({ state: LZString.compressToEncodedURIComponent(json), hadEnv }));
}

/**
 * Delete a kept copy, and the local copy when it holds the same work, so that nothing
 * brings it back. Does nothing when another tab has written since `asked` was read.
 */
export function deleteKept(side: 'own' | 'other', asked = readCopy(side)): void {
  const key = side === 'own' ? OWN : OTHER;
  const current = readKept(key);
  if (current?.state !== asked?.state) return;
  const kept = keptKey(current);
  const draft = loadDraft();
  if (draft && !!draft.other === (side === 'other') && keptKey(draft) === kept) clearDraft();
  write(key, null);
}

/**
 * Ask before typed text which would be lost is replaced with these files. Returns what to
 * do after the replacement, or null when the user keeps the text.
 */
export function askToDrop(
  files: FileState[],
  next = projectKey(files, null, DEFAULT_CONFIG)
): (() => void) | null {
  // As the question means it: what another tab types meanwhile stays
  const asked = readKept(OTHER);
  const other = keptKey(asked);
  const drops = other !== null && other !== next && keptKey(readKept(OWN)) !== next;
  // One question for one action, also when two texts would be lost with it
  const lost = [
    ...(drops ? ['What you typed in an earlier example or shared link will be lost.'] : []),
    ...(editedAfterDisconnect() ? [UNKEPT_SENTENCE] : []),
  ];
  if (lost.length > 0 && !window.confirm(`${lost.join(' ')} Go on?`)) return null;
  return () => {
    // Also the local copy of it, or the bare address brings it back
    if (drops) deleteKept('other', asked);
  };
}
