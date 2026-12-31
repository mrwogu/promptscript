/**
 * Hook for managing URL state synchronization.
 */

import { useEffect, useState, useRef, useCallback } from 'react';
import { isKnownTarget } from '@promptscript/core';
import {
  DEFAULT_CONFIG,
  DEFAULT_FORMATTER,
  usePlaygroundStore,
  type PlaygroundState,
} from '../store';
import { EXAMPLES, applyExample, type Example } from '../components/ExampleGallery';
import {
  loadStateFromUrl,
  updateUrlState,
  clearUrlState,
  copyShareUrl,
  getExampleIdFromUrl,
  mergeConfigWithDefaults,
  generateShareUrl,
  getShareWarnings,
  getEncodedState,
  encodeState,
  decodeState,
  sanitizeState,
  type LoadedState,
} from '../utils/share';
import { loadDraft, saveDraft } from '../utils/draft';
import { isDisconnected, openForeignFiles } from '../utils/foreign-files';
import {
  filesKey,
  entryOf,
  keepWork,
  keptKey,
  projectKey,
  readCopy,
  seedOwn,
  setOrigin,
  stateKey,
  useKeptProjects,
  type Kept,
  type Origin,
} from '../utils/kept-project';
import { editedAfterDisconnect, markUnkept, UNKEPT_QUESTION } from '../utils/after-disconnect';

/** Files of a `prs serve` project stay on the disk, also after a disconnect. */
function isServed({ server, saved }: PlaygroundState): boolean {
  return server !== null || saved !== null;
}

function getServerParam(): string | null {
  const url = new URL(window.location.href);
  return url.searchParams.get('server');
}

/**
 * Hook which gives the Share button its action.
 */
export function useShare() {
  const files = usePlaygroundStore((s) => s.files);
  const activeFormatter = usePlaygroundStore((s) => s.activeFormatter);
  const config = usePlaygroundStore((s) => s.config);
  const setNotice = usePlaygroundStore((s) => s.setNotice);
  const entryFile = usePlaygroundStore((s) => s.entryFile);

  return useCallback(async () => {
    const entry = entryFile ?? undefined;
    const success = await copyShareUrl(files, activeFormatter, entry, config);
    if (success) {
      const url = generateShareUrl(files, activeFormatter, entry, config);
      const warnings = getShareWarnings(url, config);
      if (warnings.length > 0) setNotice(warnings.join(' '));
    }
    return success;
  }, [files, activeFormatter, entryFile, config, setNotice]);
}

/** Whose text these files are, when they replace what is in the editor. */
function originOf(files: LoadedState['files'], key: string): Origin {
  if (key === keptKey(readCopy('own'))) return null;
  const names = filesKey(files);
  return EXAMPLES.some((example) => filesKey(example.files) === names) ? 'example' : 'link';
}

/** The project which `applyExample` makes of an example. */
function exampleKey({ files, targets }: Example): string {
  const enabled = { ...DEFAULT_CONFIG.targets };
  for (const target of targets ?? []) enabled[target] = { ...enabled[target], enabled: true };
  return projectKey(files, null, { ...DEFAULT_CONFIG, targets: enabled });
}

/**
 * Put the files of a link or an example into the editor. False when the user keeps what
 * would be lost with it, and then nothing has changed.
 */
function replaceWith({ files, key }: Pick<Incoming, 'files' | 'key'>, put: () => void): boolean {
  const origin = originOf(files, key);
  if (!openForeignFiles(files, put, key)) return false;
  setOrigin(origin);
  return true;
}

const ENV_NOTE = 'Variables from Env are not kept. Add them again.';

/** Open a kept project. False when it cannot be read. */
function openKeptProject(kept: Kept): boolean {
  const state = decodeState(kept.state);
  if (!state || state.files.length === 0) return false;
  applyState(sanitizeState(state));
  setOrigin(kept.kind ?? null);
  if (kept.hadEnv) {
    usePlaygroundStore.getState().setNotice(ENV_NOTE);
  }
  return true;
}

function openEntry(state: LoadedState): void {
  const entry = entryOf(state);
  if (entry !== null) usePlaygroundStore.getState().setEntryFile(entry);
}

/** Put a decoded state into the editor. Returns a note about dropped settings. */
function applyState(state: LoadedState): string[] {
  const { setFiles, setActiveFormatter, setConfig } = usePlaygroundStore.getState();
  setFiles(state.files);
  openEntry(state);
  // A link leaves out the defaults, so nothing may stay from the project before it
  setActiveFormatter(state.formatter ?? DEFAULT_FORMATTER);
  setConfig(mergeConfigWithDefaults(state.config));
  return state.ignored.length > 0
    ? [
        `Some settings of the shared link are not supported and were ignored: ${state.ignored.join(', ')}.`,
      ]
    : [];
}

const IGNORED_NOTE = 'The link was not opened, because this page works with the files of a server.';

const RESTORED_NOTE = 'Restored your last work from this browser.';

interface LocalCopy {
  url: string;
  encoded: string;
  state: LoadedState;
  other: Origin;
}

/** The local copy, checked as a link: it may be older than this playground. */
function readDraft(): LocalCopy | null {
  const draft = loadDraft();
  const state = draft ? decodeState(draft.state) : null;
  return draft && state && state.files.length > 0
    ? {
        url: draft.url,
        encoded: draft.state,
        state: sanitizeState(state),
        other: draft.other ?? null,
      }
    : null;
}

/** What a link or an example of the address puts into the editor. */
interface Incoming {
  files: LoadedState['files'];
  /** See `projectKey` */
  key: string;
  /** Returns a note about what was left out */
  put: () => string[];
}

function incomingExample(): Incoming | null {
  const id = getExampleIdFromUrl();
  const example = EXAMPLES.find((candidate) => candidate.id === id);
  if (!example) return null;

  const put = (): string[] => {
    applyExample(example);
    const formatter = new URL(window.location.href).searchParams.get('f');
    if (formatter && isKnownTarget(formatter)) {
      usePlaygroundStore.getState().setActiveFormatter(formatter);
    }
    return [];
  };
  return { files: example.files, key: exampleKey(example), put };
}

function incomingLink(): Incoming | null {
  const state = loadStateFromUrl();
  return state && state.files.length > 0
    ? { files: state.files, key: stateKey(state), put: () => applyState(state) }
    : null;
}

/**
 * On a fresh page, show the local copy, or else the project of the user: the starter page
 * would take its place with the first typed line. True when the local copy is shown.
 * What the user should know about the project goes to `notes`.
 */
function showStored(copy: LocalCopy | null, notes: string[] = []): boolean {
  if (copy) {
    applyState(copy.state);
    setOrigin(copy.other);
    return true;
  }
  const own = readCopy('own');
  if (own && openKeptProject(own) && own.hadEnv) notes.push(ENV_NOTE);
  return false;
}

/** Whether the address names a link or an example which the copy does not match. */
function differsFromAddress({ encoded }: LocalCopy): boolean {
  const linked = getEncodedState(new URL(window.location.href));
  if (linked === null) return getExampleIdFromUrl() !== null;
  // Reading the address turns each "+" of the encoded state into a space
  return linked.replaceAll(' ', '+') !== encoded;
}

/** Join what the user should know about a load. */
function say(notes: string[]): void {
  usePlaygroundStore.getState().setNotice(notes.length > 0 ? notes.join(' ') : null);
}

/** Load a link or an example. False when the user says no to what it would cost. */
function loadIncoming(incoming: Incoming, notes: string[]): boolean {
  let left: string[] = [];
  if (!replaceWith(incoming, () => (left = incoming.put()))) return false;
  say([...notes, ...left]);
  return true;
}

/** An address without anything to load: only a fresh page shows what the browser has. */
function loadNothing(first: boolean, copy: LocalCopy | null, notes: string[]): boolean {
  if (getEncodedState(new URL(window.location.href)) !== null) {
    notes.push('The shared link could not be read. It may be cut off.');
  }
  const restored = first && showStored(copy, notes);
  if (restored && notes.length === 0) notes.push(RESTORED_NOTE);
  say(notes);
  return first;
}

/**
 * Load the address, or the local copy when the address has nothing newer. False when the
 * editor keeps what it has, which after a new address is every failure and every "no".
 */
function loadFromUrl(first: boolean): boolean {
  const copy = readDraft();
  // Before anything can replace the local copy
  if (copy && !copy.other) seedOwn(copy.encoded);

  // A reload before the address caught up with the last edit
  if (first && copy?.url === window.location.href) {
    showStored(copy);
    // Say why the page does not show what the link or the example holds
    say(differsFromAddress(copy) ? [RESTORED_NOTE] : []);
    return true;
  }

  const notes: string[] = [];
  const exampleId = getExampleIdFromUrl();
  const example = incomingExample();
  if (exampleId !== null && !example) {
    notes.push(`There is no example "${exampleId}". Open Examples to choose one.`);
  }
  const incoming = example ?? incomingLink();
  if (!incoming) return loadNothing(first, copy, notes);
  if (loadIncoming(incoming, notes)) return true;
  if (first) showStored(copy);
  return false;
}

/** The editor as the local copy holds it. */
function encodeEditor(): string {
  const { files, activeFormatter, entryFile, config } = usePlaygroundStore.getState();
  return encodeState(files, activeFormatter, entryFile ?? undefined, config);
}

/** The files and config as loaded. They are replaced, not changed, by each edit. */
function snapshot(): Pick<PlaygroundState, 'files' | 'config' | 'entryFile'> {
  const { files, config, entryFile } = usePlaygroundStore.getState();
  return { files, config, entryFile };
}

function isEdited(now: ReturnType<typeof snapshot>, then: ReturnType<typeof snapshot>): boolean {
  return now.files !== then.files || now.config !== then.config || now.entryFile !== then.entryFile;
}

/**
 * Hook that loads state from URL on mount and syncs changes back.
 * Mount it once, `useShare` is for components which only share.
 */
export function useUrlState() {
  const files = usePlaygroundStore((s) => s.files);
  const activeFormatter = usePlaygroundStore((s) => s.activeFormatter);
  const config = usePlaygroundStore((s) => s.config);
  const entryFile = usePlaygroundStore((s) => s.entryFile);
  const served = usePlaygroundStore(isServed);

  const [serverParam, setServerParam] = useState(getServerParam);
  const initialLoadRef = useRef(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Only work of the user goes to the local copy, opening a link must not replace it
  const loadedRef = useRef(snapshot());
  // Address of the project in the editor, the location may name the next one already
  const addressRef = useRef('');
  // What the editor held when it was last stored or loaded, and what this tab has stored
  const writtenRef = useRef('');
  const handleShare = useShare();

  const keepCopy = useCallback(() => {
    const state = usePlaygroundStore.getState();
    if (isServed(state)) return;
    if (getServerParam()) {
      markUnkept(state);
      return;
    }
    const { origin } = useKeptProjects.getState();
    writtenRef.current = encodeEditor();
    saveDraft({
      url: window.location.href,
      ...(origin && { other: origin }),
      state: writtenRef.current,
    });
    keepWork();
  }, []);

  /** The address has caught up, so a reload of it has to find the copy of this tab. */
  const nameAddress = useCallback(() => {
    const draft = loadDraft();
    // Another tab may have written since, its work stays as it is
    if (draft && draft.state === writtenRef.current) {
      // The output tab is not an edit, but the copy which gets this address has to hold it
      writtenRef.current = encodeEditor();
      saveDraft({ ...draft, url: window.location.href, state: writtenRef.current });
    }
  }, []);

  /** A load is not an edit: nothing is written until the user changes it. */
  const settle = useCallback(() => {
    loadedRef.current = snapshot();
    writtenRef.current = '';
  }, []);

  const openExample = useCallback((example: Example) => {
    const incoming = { files: example.files, key: exampleKey(example) };
    if (!replaceWith(incoming, () => applyExample(example))) return false;
    // An example alone does not replace the local copy, like a link
    settle();
    return true;
  }, []);

  /** From an example or a link to the project of the user, or the other way. */
  const switchProject = useCallback(() => {
    const { origin } = useKeptProjects.getState();
    const { server, setNotice } = usePlaygroundStore.getState();
    const target = readCopy(origin === null && server === null ? 'other' : 'own');
    if (editedAfterDisconnect() && !window.confirm(UNKEPT_QUESTION)) return;
    if (!target || !openKeptProject(target)) {
      setNotice('The kept project could not be read.');
      return;
    }
    if (isDisconnected() && new URL(window.location.href).searchParams.has('server')) {
      const url = new URL(window.location.href);
      url.searchParams.delete('server');
      window.history.replaceState(null, '', url.toString());
      setServerParam(null);
      addressRef.current = window.location.href;
    }
    // Only an edit writes: this copy may be old by the time of one, in another tab
    settle();
  }, []);

  // Load state from URL on mount
  useEffect(() => {
    if (initialLoadRef.current) return;
    initialLoadRef.current = true;

    setOrigin(null);
    // What a link which is not opened gives place to again
    addressRef.current = window.location.href;
    if (serverParam) return;
    loadFromUrl(true);
    settle();
    addressRef.current = window.location.href;
  }, []);

  useEffect(() => {
    // A link pasted into the address bar changes only the fragment, without a reload
    const handleHashChange = () => {
      // With `?server` the link counts only when there is no connection any more
      if (serverParam && !isDisconnected()) {
        window.history.replaceState(null, '', addressRef.current);
        say([IGNORED_NOTE]);
        return;
      }
      if (!loadFromUrl(false)) {
        // The address has to name what stays on the screen
        window.history.replaceState(null, '', addressRef.current);
        return;
      }
      addressRef.current = window.location.href;
      settle();
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => {
      window.removeEventListener('hashchange', handleHashChange);
    };
  }, [serverParam]);

  // Sync state to URL (debounced)
  useEffect(() => {
    if (served) {
      // Neither the address nor the local copy may hold them, or Env values of theirs
      if (debounceRef.current) clearTimeout(debounceRef.current);
      clearUrlState();
      addressRef.current = window.location.href;
      return;
    }
    if (!initialLoadRef.current) return;
    if (serverParam) {
      // The server of the address is not connected, so only the page has what is typed
      const typed = snapshot();
      if (isEdited(typed, loadedRef.current)) markUnkept(typed);
      return;
    }

    const current = snapshot();
    const last = loadedRef.current;
    // At once, so that nothing which replaces the files can come first. Only what has
    // changed is written, an unchanged text here may be older than the one of another tab
    if (isEdited(current, last)) {
      loadedRef.current = current;
      keepCopy();
    }

    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
    }

    debounceRef.current = setTimeout(() => {
      updateUrlState(files, activeFormatter, entryFile ?? undefined, config);
      addressRef.current = window.location.href;
      nameAddress();
    }, 1000);

    return () => {
      if (debounceRef.current) {
        clearTimeout(debounceRef.current);
      }
    };
  }, [files, activeFormatter, entryFile, config, keepCopy, nameAddress, served, serverParam]);

  const clearServerParam = useCallback(() => {
    setServerParam(null);
  }, []);

  /** Open the page as if the link had no server. */
  const openWithoutServer = useCallback(() => {
    const url = new URL(window.location.href);
    url.searchParams.delete('server');
    window.history.replaceState(null, '', url.toString());
    setServerParam(null);
    loadFromUrl(true);
    settle();
    addressRef.current = window.location.href;
  }, []);

  return {
    handleShare,
    serverParam,
    clearServerParam,
    openWithoutServer,
    openExample,
    switchProject,
  };
}
