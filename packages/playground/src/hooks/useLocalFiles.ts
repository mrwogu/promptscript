import { useEffect, useRef, useState, useCallback } from 'react';
import type { KnownTarget } from '@promptscript/core';
import { DEFAULT_CONFIG, usePlaygroundStore, type PlaygroundConfig } from '../store';
import { LocalFileProvider, type ProjectConfig } from '../providers/local-file-provider';
import { FileChangeError } from '../providers/file-provider';
import {
  isOnDisk,
  isShown,
  leave,
  markDisk,
  queued,
  readDisk,
  setPlace,
  shareQueue,
  track,
} from '../utils/disk-sync';
import { ONLY_IN_BROWSER, reportFailure } from '../utils/save-error';
import type { FileWatchEvent } from './types';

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

/** Take over what the disk holds for a file which the server reported. */
async function refresh(provider: LocalFileProvider, host: string, path: string): Promise<void> {
  if (!isShown(provider)) return;
  const disk = await readDisk(provider, path);
  const { files, saved, addFile, setServer, deleteFile } = usePlaygroundStore.getState();
  if (!saved || !isShown(provider)) return;
  const isOnPage = files.some((f) => f.path === path);
  // A change of this page comes back as an event. Text which was typed since then stays,
  // and so does a file which the page could not write.
  if (isOnPage && (disk === saved[path] || !Object.hasOwn(saved, path))) return;
  if (disk === null) {
    deleteFile(path);
  } else {
    addFile(path, disk);
    setServer(host);
  }
  markDisk(provider, path, disk);
}

/** Write the text of a file to the name which the disk has for it. */
async function saveOnServer(
  provider: LocalFileProvider,
  path: string,
  content: string
): Promise<void> {
  const file = track(provider, path);
  const { markUnsent, markSent } = usePlaygroundStore.getState();
  const send = markUnsent(file.id);
  let name = path;
  try {
    await queued(provider, file.names, async () => {
      // A delete took the file away while the save waited
      if (file.isDeleted) return;
      // So did a rename which was refused
      name = file.disk ?? file.undoneTo ?? path;
      if (file.disk === null && isOnDisk(provider, name)) {
        // The page could not create it, because this name belongs to another file
        throw new FileChangeError('File already exists', 'failed', 'File already exists');
      }
      await provider.writeFile(name, content);
      setPlace(provider, file, name);
      markDisk(provider, name, content);
      markSent(file.id, send);
    });
  } catch (err) {
    reportFailure(name, 'save', err, ONLY_IN_BROWSER, provider);
  }
}

interface UseLocalFilesResult {
  saveFile: (path: string, content: string) => Promise<void>;
  provider: LocalFileProvider | null;
}

export function useLocalFiles(
  serverHost: string | null,
  onFileEvent: (handler: (event: FileWatchEvent) => void) => void
): UseLocalFilesResult {
  const setFiles = usePlaygroundStore((s) => s.setFiles);
  const setServer = usePlaygroundStore((s) => s.setServer);
  const setEnvVars = usePlaygroundStore((s) => s.setEnvVars);
  const setConfig = usePlaygroundStore((s) => s.setConfig);
  const setActiveFormatter = usePlaygroundStore((s) => s.setActiveFormatter);
  const setSaved = usePlaygroundStore((s) => s.setSaved);

  const providerRef = useRef<LocalFileProvider | null>(null);
  // Ended connections, whose files may still be on the page and whose changes may still run
  const leftRef = useRef(new Map<string, LocalFileProvider>());
  // For the components, which have to render again with the new connection
  const [current, setCurrent] = useState<LocalFileProvider | null>(null);
  // Changes which the server reports wait until the files are here
  const loadedRef = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    if (!serverHost) {
      providerRef.current = null;
      setCurrent(null);
      return;
    }

    const provider = new LocalFileProvider(serverHost);
    const left = leftRef.current;
    const before = left.get(serverHost);
    if (before) shareQueue(provider, before);
    providerRef.current = provider;
    setCurrent(provider);
    // Settings of another project, maybe with secrets, must not stay for this one
    const other = usePlaygroundStore.getState().server !== serverHost;
    setSaved(null);

    const loadFiles = async (): Promise<void> => {
      try {
        const entries = await provider.listFiles();
        const prsEntries = entries.filter((e) => e.path.endsWith('.prs'));
        const files = await Promise.all(
          prsEntries.map(async (entry) => ({
            path: entry.path,
            content: await provider.readFile(entry.path),
          }))
        );
        // Skip update if provider changed while requests were pending
        if (providerRef.current !== provider) return;
        for (const old of left.values()) old.close();
        if (files.length > 0) {
          setFiles(files);
          setServer(serverHost);
          if (other) setEnvVars({});
        }
        setSaved(Object.fromEntries(files.map((f) => [f.path, f.content])));
      } catch (err) {
        if (providerRef.current === provider) {
          console.error('Failed to load files from server:', err);
        }
      }
    };

    const loadConfig = async (): Promise<void> => {
      try {
        const projectConfig = await provider.fetchConfig();
        // Skip update if provider changed while requests were pending
        if (providerRef.current !== provider) return;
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

    loadedRef.current = loadFiles();
    loadConfig();

    return () => {
      leave(provider);
      left.set(serverHost, provider);
    };
  }, [serverHost, setFiles, setServer, setEnvVars, setConfig, setActiveFormatter, setSaved]);

  useEffect(() => {
    onFileEvent(async (event: FileWatchEvent) => {
      const provider = providerRef.current;
      // Only `.prs` files are sources, as on load. The server reports the project config too.
      if (!provider || !serverHost || !event.path.endsWith('.prs')) return;

      await loadedRef.current;
      try {
        await queued(provider, [event.path], () => refresh(provider, serverHost, event.path));
      } catch (err) {
        if (providerRef.current === provider) {
          console.error('Failed to load files from server:', err);
        }
      }
    });
  }, [serverHost, onFileEvent]);

  const saveFile = useCallback(async (path: string, content: string): Promise<void> => {
    const provider = providerRef.current;
    const { saved, setFileError } = usePlaygroundStore.getState();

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

    setFileError(path, null);
    await saveOnServer(provider, path, content);
  }, []);

  return { saveFile, provider: current };
}
