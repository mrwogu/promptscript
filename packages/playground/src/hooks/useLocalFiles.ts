import { useEffect, useRef, useCallback } from 'react';
import type { KnownTarget } from '@promptscript/core';
import { DEFAULT_CONFIG, usePlaygroundStore, type PlaygroundConfig } from '../store';
import { LocalFileProvider, type ProjectConfig } from '../providers/local-file-provider';
import { FileChangeError } from '../providers/file-provider';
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
  const updateFile = usePlaygroundStore((s) => s.updateFile);
  const addFile = usePlaygroundStore((s) => s.addFile);
  const deleteFile = usePlaygroundStore((s) => s.deleteFile);

  const setSaved = usePlaygroundStore((s) => s.setSaved);
  const markSaved = usePlaygroundStore((s) => s.markSaved);

  const providerRef = useRef<LocalFileProvider | null>(null);
  const recentSavesRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!serverHost) {
      providerRef.current = null;
      return;
    }

    const provider = new LocalFileProvider(serverHost);
    providerRef.current = provider;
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
        console.error('Failed to load files from server:', err);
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

    loadFiles();
    loadConfig();
  }, [serverHost, setFiles, setServer, setEnvVars, setConfig, setActiveFormatter, setSaved]);

  useEffect(() => {
    onFileEvent(async (event: FileWatchEvent) => {
      // Only `.prs` files are sources, as on load. The server reports the project config too.
      if (!event.path.endsWith('.prs') || recentSavesRef.current.has(event.path)) {
        return;
      }

      const provider = providerRef.current;
      if (!provider) return;

      try {
        switch (event.type) {
          case 'file:changed': {
            const content = await provider.readFile(event.path);
            updateFile(event.path, content);
            markSaved(event.path, content);
            break;
          }
          case 'file:created': {
            const content = await provider.readFile(event.path);
            addFile(event.path, content);
            setServer(serverHost);
            markSaved(event.path, content);
            break;
          }
          case 'file:deleted':
            deleteFile(event.path);
            markSaved(event.path, null);
            break;
        }
      } catch (err) {
        console.error('Failed to load files from server:', err);
      }
    });
  }, [serverHost, onFileEvent, updateFile, addFile, setServer, deleteFile, markSaved]);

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

    recentSavesRef.current.add(path);
    setTimeout(() => recentSavesRef.current.delete(path), 1000);

    setFileError(path, null);
    try {
      await provider.writeFile(path, content);
      markSaved(path, content);
    } catch (err) {
      failed(err);
    }
  }, []);

  return { saveFile, provider: providerRef.current };
}
