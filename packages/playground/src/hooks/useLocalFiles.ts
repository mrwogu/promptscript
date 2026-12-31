import { useEffect, useRef, useCallback, useState } from 'react';
import type { KnownTarget } from '@promptscript/core';
import {
  DEFAULT_CONFIG,
  usePlaygroundStore,
  selectIsUnsaved,
  type FileState,
  type PlaygroundConfig,
} from '../store';
import { LocalFileProvider, type ProjectConfig } from '../providers/local-file-provider';
import { FileChangeError } from '../providers/file-provider';
import { ONLY_IN_BROWSER, reportFailure } from '../utils/save-error';
import { computerOf } from '../utils/server-address';
import {
  clearApprovedUnkept,
  editedAfterDisconnect,
  isApprovedUnkept,
  UNKEPT_QUESTION,
} from '../utils/after-disconnect';
import { keepUnsaved, setKeptOrigin } from '../utils/unsaved-copy';
import {
  askAbout,
  canAsk,
  checkSeen,
  dropKept,
  hasSeen,
  isChanged,
  isShown,
  leave,
  nameOnPage,
  queued,
  readDisk,
  refresh,
  release,
  resume,
  resync,
  setPlace,
  shareQueue,
  showFromDisk,
  track,
  UnseenVersion,
  type TrackedFile,
} from '../utils/disk-sync';
import type { FileEvent } from './types';

/**
 * Map project config targets to playground config.
 * Enables only the targets listed in promptscript.yaml, with their settings.
 */
export function applyProjectConfig(
  current: PlaygroundConfig,
  projectConfig: ProjectConfig
): PlaygroundConfig {
  const config = { ...current };

  if (projectConfig.targets && projectConfig.targets.length > 0) {
    // Start with all targets disabled
    const targets = { ...config.targets };
    for (const key of Object.keys(targets) as KnownTarget[]) {
      targets[key] = { ...targets[key], enabled: false };
    }

    // Enable targets from config
    for (const entry of projectConfig.targets) {
      if (typeof entry === 'string') {
        const name = entry as KnownTarget;
        if (targets[name]) {
          targets[name] = {
            ...targets[name],
            enabled: true,
            ...(name === 'factory' && { rulesMode: 'monolith' }),
          };
        }
      } else {
        for (const [name, settings] of Object.entries(entry)) {
          const key = name as KnownTarget;
          if (targets[key]) {
            targets[key] = {
              ...targets[key],
              enabled: true,
              ...(settings?.version && { version: settings.version }),
              ...(settings?.convention && {
                convention: settings.convention as 'markdown' | 'xml',
              }),
              ...(key === 'factory' && {
                rulesMode: settings?.rulesMode ?? 'monolith',
              }),
            };
          }
        }
      }
    }

    config.targets = targets;
  }

  if (projectConfig.formatting) {
    config.formatting = {
      ...config.formatting,
      ...(projectConfig.formatting.tabWidth != null && {
        tabWidth: projectConfig.formatting.tabWidth as 2 | 4,
      }),
      ...(projectConfig.formatting.proseWrap != null && {
        proseWrap: projectConfig.formatting.proseWrap as 'always' | 'never' | 'preserve',
      }),
      ...(projectConfig.formatting.printWidth != null && {
        printWidth: projectConfig.formatting.printWidth,
      }),
    };
  }

  return config;
}

/** Load every source file. One which cannot be read does not hide the others. */
async function loadProject(
  provider: LocalFileProvider,
  host: string,
  isCurrent: () => boolean,
  /** The files on the page are about to be replaced. */
  onShow: () => void,
  /** Called if the user declines to lose unkept text typed while loading. */
  onReject?: () => void
): Promise<void> {
  const { server, setFiles, setServer, setEnvVars, setSaved, setLoading } =
    usePlaygroundStore.getState();
  const show = (files: FileState[]): boolean => {
    const needsConfirm = editedAfterDisconnect() && !isApprovedUnkept();
    clearApprovedUnkept();
    if (needsConfirm && !window.confirm(UNKEPT_QUESTION)) {
      onReject?.();
      return false;
    }
    onShow();
    setFiles(files);
    setServer(host);
    // Variables of another project, maybe secrets, must not stay for this one
    if (server !== host) setEnvVars({});
    return true;
  };
  setLoading(true);
  try {
    const entries = await provider.listFiles();
    const paths = entries.map((e) => e.path).filter((path) => path.endsWith('.prs'));
    const reads = await Promise.allSettled(paths.map((path) => provider.readFile(path)));
    // Skip update if provider changed while requests were pending
    if (!isCurrent()) return;

    const files: FileState[] = [];
    reads.forEach((read, i) => {
      const path = paths[i]!;
      if (read.status === 'fulfilled') files.push({ path, content: read.value });
      else reportFailure(path, 'load', read.reason, 'It is not shown here.');
    });
    if (show(files)) {
      setSaved(Object.fromEntries(files.map((f) => [f.path, f.content])));
    }
  } catch (err) {
    console.error('Failed to load files from server:', err);
    // Without an answer the connection fails as a whole, and the work of the user stays
    const answered = !(err instanceof FileChangeError && err.reason === 'unreachable');
    if (!isCurrent()) return;
    // Whatever was on the screen is not the project
    if (answered && !show([])) return;
    reportFailure(
      'the project',
      'load',
      err,
      answered ? 'No file is shown.' : 'Nothing is loaded.'
    );
  } finally {
    if (isCurrent()) setLoading(false);
  }
}

/** Whether the user still has to choose what happens to the disk version. Says so then. */
function waitsForChoice(path: string | undefined): boolean {
  const { conflicts, setFileError } = usePlaygroundStore.getState();
  if (path === undefined || !Object.hasOwn(conflicts, path)) return false;
  const reason = 'Choose what to do with the disk version first.';
  setFileError(path, `${path} was not saved. ${reason}`);
  return true;
}

interface Place {
  name: string;
  /** The text which is there now, null when there is no file. */
  disk: string | null;
}

/** The name which the disk has for the file. Null when a rename waits, which looks itself. */
async function findPlace(
  provider: LocalFileProvider,
  file: TrackedFile,
  path: string,
  content: string
): Promise<Place | null> {
  const name = file.disk ?? file.undoneTo ?? path;
  const shown = nameOnPage(file) ?? name;
  const disk = await readDisk(provider, name);
  if (shown === name || disk === content || hasSeen(provider, file, name, disk)) {
    return { name, disk };
  }
  if (file.renames > 0) return null;
  // The rename had failed, and the old name has a text of somebody else by now
  release(file);
  if (disk !== null) showFromDisk(provider, file, name, disk);
  return { name: shown, disk: await readDisk(provider, shown) };
}

/** Write the text, unless the disk has a version which the user has not seen. */
async function writeTo(
  provider: LocalFileProvider,
  file: TrackedFile,
  { name, disk }: Place,
  content: string
): Promise<void> {
  checkSeen(provider, file, name, disk, content);
  try {
    // A create cannot replace a file which appeared since the read
    if (disk === null) await provider.createFile(name, content);
    else await provider.writeFile(name, content);
  } catch (err) {
    if (!isChanged(err)) throw err;
    throw new UnseenVersion(await readDisk(provider, name));
  }
  setPlace(provider, file, name, content);
}

/** Save a file when it is its turn. */
async function saveInTurn(
  provider: LocalFileProvider,
  file: TrackedFile,
  path: string,
  content: string,
  send: number
): Promise<void> {
  const shown = nameOnPage(file);
  // A delete took the file away while the save waited
  if (file.isDeleted || (shown === undefined && isShown(provider, file))) return;
  // A question about another server is not one about this save
  if (canAsk(provider, file) && waitsForChoice(shown)) return;
  let place: Place | null = null;
  try {
    place = await findPlace(provider, file, path, content);
    if (!place) return;
    await writeTo(provider, file, place, content);
    usePlaygroundStore.getState().markSent(file.id, send);
    dropKept(provider, [place.name, path, shown ?? path], content);
  } catch (err) {
    const name = place?.name ?? file.disk ?? file.undoneTo ?? path;
    if (err instanceof UnseenVersion && name === shown && canAsk(provider, file)) {
      askAbout(provider, file, name, err.disk, 'save');
    } else {
      reportFailure(name, 'save', err, ONLY_IN_BROWSER, provider);
    }
  }
}

function saveOnServer(provider: LocalFileProvider, path: string, content: string): Promise<void> {
  const file = track(provider, path);
  const send = usePlaygroundStore.getState().markUnsent(file.id);
  return queued(provider, file.names, () => saveInTurn(provider, file, path, content, send));
}

interface UseLocalFilesResult {
  saveFile: (path: string, content: string) => Promise<void>;
  provider: LocalFileProvider | null;
}

export function useLocalFiles(
  serverHost: string | null,
  onFileEvent: (handler: (event: FileEvent) => void) => void,
  onReject?: () => void
): UseLocalFilesResult {
  const setConfig = usePlaygroundStore((s) => s.setConfig);
  const setActiveFormatter = usePlaygroundStore((s) => s.setActiveFormatter);

  const setSaved = usePlaygroundStore((s) => s.setSaved);

  const providerRef = useRef<LocalFileProvider | null>(null);
  // Ended connections, whose files may still be on the page and whose changes may still run
  const leftRef = useRef(new Map<string, LocalFileProvider>());
  // For the components, which have to render again with the new connection
  const [current, setCurrent] = useState<LocalFileProvider | null>(null);
  const hostRef = useRef<string | null>(null);
  // Changes which the server reports wait until the files are here
  const loadedRef = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    if (!serverHost) {
      providerRef.current = null;
      setCurrent(null);
      usePlaygroundStore.getState().setLoading(false);
      return;
    }

    const provider = new LocalFileProvider(serverHost);
    const left = leftRef.current;
    const closeOthers = (): void => {
      for (const old of left.values()) old.close();
      left.clear();
    };
    providerRef.current = provider;
    // Settings of another project, maybe with secrets, must not stay for this one
    const other = usePlaygroundStore.getState().server !== serverHost;
    setCurrent(provider);
    // Disk versions are still known after a lost connection. Unsaved text is compared
    // with the disk then, also when the server has a new port
    const state = usePlaygroundStore.getState();
    const unsaved = state.files.some((f) => selectIsUnsaved(f.path)(state));
    const isSameComputer =
      hostRef.current !== null && computerOf(hostRef.current) === computerOf(serverHost);
    const isReturn =
      !!state.saved && (hostRef.current === serverHost || (unsaved && isSameComputer));
    const before = left.get(serverHost);
    if (before && isReturn && hostRef.current === serverHost) resume(provider, before);
    else if (before) shareQueue(provider, before);
    hostRef.current = serverHost;
    if (!isReturn) setSaved(null);
    else if (state.server !== serverHost) {
      // The files of the page belong to the new address from now on
      closeOthers();
      setKeptOrigin(serverHost);
      state.setEnvVars({});
    }
    // Until the files of the server are here, the page has the ones of another project
    let isShowing = isReturn;
    const onShow = (): void => {
      closeOthers();
      isShowing = true;
      setKeptOrigin(serverHost, provider.workspace);
    };

    const loadConfig = async (): Promise<void> => {
      try {
        const projectConfig = await provider.fetchConfig();
        // After the files, so the settings of the server do not count as an edit of your project
        await loadedRef.current;
        // Skip update if provider changed while requests were pending
        if (providerRef.current !== provider) return;
        // Without the files of the server the page still has your project and its settings
        if (!isShowing) return;
        setKeptOrigin(serverHost, provider.workspace);
        // Another project gets the defaults also when the server names no config
        if (projectConfig || other) {
          const currentConfig = usePlaygroundStore.getState().config;
          const base = other
            ? { ...DEFAULT_CONFIG, envVars: currentConfig.envVars }
            : currentConfig;
          const newConfig = applyProjectConfig(base, projectConfig ?? {});
          setConfig(newConfig);

          // Set active formatter to first enabled target
          const firstEnabled = (
            Object.entries(newConfig.targets) as [KnownTarget, { enabled: boolean }][]
          ).find(([, s]) => s.enabled);
          if (firstEnabled) {
            setActiveFormatter(firstEnabled[0]);
          }
        }
      } catch (err) {
        console.error('Failed to load config from server:', err);
      }
    };

    loadedRef.current = isReturn
      ? resync(provider).catch((err) => {
          if (providerRef.current !== provider) return;
          reportFailure('the project', 'load', err, 'The page may not show what is on the disk.');
        })
      : loadProject(provider, serverHost, () => providerRef.current === provider, onShow, onReject);
    loadConfig();

    // Every way out of a connection ends here
    return () => {
      clearApprovedUnkept();
      keepUnsaved();
      leave(provider);
      left.set(serverHost, provider);
      // What was edited with the server stays out of the local copy
      const { saved, setServer } = usePlaygroundStore.getState();
      if (saved) setServer(serverHost);
    };
  }, [serverHost, setConfig, setActiveFormatter, setSaved]);

  // A closed or reloaded page is a way out too, also after a lost connection
  useEffect(() => {
    window.addEventListener('pagehide', keepUnsaved);
    return () => window.removeEventListener('pagehide', keepUnsaved);
  }, []);

  useEffect(() => {
    onFileEvent(async (event: FileEvent) => {
      const provider = providerRef.current;
      if (!provider) return;

      await loadedRef.current;
      if (!usePlaygroundStore.getState().saved) return;
      try {
        if (event.type === 'resync') await resync(provider);
        // Only `.prs` files are sources, as on load. The server reports the config too.
        else if (event.path.endsWith('.prs')) await refresh(provider, event.path);
      } catch (err) {
        console.error('Failed to load files from server:', err);
      }
    });
  }, [onFileEvent]);

  const saveFile = useCallback(async (path: string, content: string): Promise<void> => {
    const provider = providerRef.current;
    const { files, saved, setFileError } = usePlaygroundStore.getState();

    if (!provider) {
      // The connection was lost for good, the files still come from that server
      if (saved) {
        const noServer = new FileChangeError('No server', 'unreachable', 'no answer');
        reportFailure(path, 'save', noServer, ONLY_IN_BROWSER);
      }
      return;
    }

    if (!saved) {
      setFileError(path, `${path} was not saved. The project is not loaded.`);
      return;
    }
    if (!files.some((f) => f.path === path)) return;

    setFileError(path, null);
    await saveOnServer(provider, path, content);
  }, []);

  return { saveFile, provider: current };
}
