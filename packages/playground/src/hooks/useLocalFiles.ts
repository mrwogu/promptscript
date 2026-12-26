import { useEffect, useRef, useState, useCallback } from 'react';
import type { KnownTarget } from '@promptscript/core';
import { DEFAULT_CONFIG, usePlaygroundStore, type PlaygroundConfig } from '../store';
import { LocalFileProvider, type ProjectConfig } from '../providers/local-file-provider';
import { FileChangeError } from '../providers/file-provider';
import { queued, readDisk } from '../utils/disk-sync';
import { reportFailure } from '../utils/save-error';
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
  const disk = await readDisk(provider, path);
  const { files, saved, addFile, setServer, deleteFile, markSaved } = usePlaygroundStore.getState();
  if (!saved) return;
  const isShown = files.some((f) => f.path === path);
  // A change of this page comes back as an event. Text which was typed since then stays,
  // and so does a file which the page could not write.
  if (isShown && (disk === saved[path] || !Object.hasOwn(saved, path))) return;
  if (disk === null) {
    deleteFile(path);
  } else {
    addFile(path, disk);
    setServer(host);
  }
  markSaved(path, disk);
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
        if (files.length > 0) {
          setFiles(files);
          setServer(serverHost);
          if (other) setEnvVars({});
        }
        setSaved(Object.fromEntries(files.map((f) => [f.path, f.content])));
      } catch (err) {
        if (!provider.isClosed) console.error('Failed to load files from server:', err);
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

    return () => provider.close();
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
        if (!provider.isClosed) console.error('Failed to load files from server:', err);
      }
    });
  }, [serverHost, onFileEvent]);

  const saveFile = useCallback(async (path: string, content: string): Promise<void> => {
    const provider = providerRef.current;
    const { saved, setFileError, markSaved } = usePlaygroundStore.getState();
    const failed = (error: unknown): void =>
      reportFailure(path, 'save', error, 'The change is only in the browser.');

    if (!provider) {
      // The connection was lost for good, the files still come from that server
      if (saved) failed(new FileChangeError('No server', 'unreachable', 'no answer'));
      return;
    }

    if (!saved) {
      setFileError(path, `${path} was not saved. The project is not loaded.`);
      return;
    }

    setFileError(path, null);
    try {
      await queued(provider, [path], async () => {
        // A rename which was refused or a delete took the name away while the save waited
        if (!usePlaygroundStore.getState().files.some((f) => f.path === path)) return;
        await provider.writeFile(path, content);
        markSaved(path, content);
      });
    } catch (err) {
      failed(err);
    }
  }, []);

  return { saveFile, provider: current };
}
