import { useState, useEffect, useRef, useCallback } from 'react';
import { TIMEOUT_MS } from '../providers/local-file-provider';
import { parseServerAddress, serverBaseUrl } from '../utils/server-address';
import type { FileEvent } from './types';

export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'reconnecting';

interface ServerConfig {
  mode: 'readwrite' | 'readonly';
  workspace: string;
}

interface UseServerConnectionResult {
  status: ConnectionStatus;
  serverHost: string | null;
  config: ServerConfig | null;
  error: string | null;
  connect: (host: string) => Promise<void>;
  disconnect: () => void;
  onFileEvent: (handler: (event: FileEvent) => void) => void;
}

/** A server which does not answer must not leave the page "Connecting..." forever. */
const limit = (): RequestInit => ({
  signal: AbortSignal.timeout(TIMEOUT_MS),
  // prs serve never redirects
  redirect: 'error',
});

export function useServerConnection(): UseServerConnectionResult {
  const [status, setStatus] = useState<ConnectionStatus>('disconnected');
  const [serverHost, setServerHost] = useState<string | null>(null);
  const [config, setConfig] = useState<ServerConfig | null>(null);
  const [error, setError] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const fileEventHandlerRef = useRef<((event: FileEvent) => void) | null>(null);
  const reconnectTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reconnectAttemptRef = useRef(0);
  const hostRef = useRef<string | null>(null);
  // Changes with each connect and disconnect, so a superseded connect stops
  const attemptRef = useRef(0);

  const cleanup = useCallback(() => {
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
    if (reconnectTimeoutRef.current) {
      clearTimeout(reconnectTimeoutRef.current);
      reconnectTimeoutRef.current = null;
    }
  }, []);

  const connectWebSocket = useCallback((host: string) => {
    const ws = new WebSocket(`${serverBaseUrl(host).replace(/^http/, 'ws')}/ws`);

    ws.onopen = () => {
      if (reconnectAttemptRef.current > 0) fileEventHandlerRef.current?.({ type: 'resync' });
      setStatus('connected');
      reconnectAttemptRef.current = 0;
    };

    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data as string) as FileEvent;
        fileEventHandlerRef.current?.(data);
      } catch {
        // Ignore malformed messages
      }
    };

    ws.onclose = () => {
      if (hostRef.current) {
        if (reconnectAttemptRef.current >= 5) {
          hostRef.current = null;
          setStatus('disconnected');
          setServerHost(null);
          setConfig(null);
          setError(`Lost connection to ${host}. Server may be down.`);
          return;
        }
        setStatus('reconnecting');
        const delay = Math.min(1000 * Math.pow(2, reconnectAttemptRef.current), 30000);
        reconnectAttemptRef.current++;
        reconnectTimeoutRef.current = setTimeout(() => {
          connectWebSocket(host);
        }, delay);
      }
    };

    wsRef.current = ws;
  }, []);

  const connect = useCallback(
    async (address: string) => {
      cleanup();
      const attempt = ++attemptRef.current;
      const host = parseServerAddress(address);
      if (host === null) {
        hostRef.current = null;
        setStatus('disconnected');
        setServerHost(null);
        setConfig(null);
        setError(
          'This is not a server address. Use a host name or an IP address with an optional port, such as 127.0.0.1:3000.'
        );
        return;
      }
      setStatus('connecting');
      setError(null);
      hostRef.current = host;
      setServerHost(host);

      try {
        const baseUrl = serverBaseUrl(host);
        const healthRes = await fetch(`${baseUrl}/api/health`, limit());
        if (attempt !== attemptRef.current) return;
        if (!healthRes.ok) throw new Error('Health check failed');

        const configRes = await fetch(`${baseUrl}/api/config`, limit());
        if (attempt !== attemptRef.current) return;
        if (!configRes.ok) throw new Error('Config fetch failed');
        const serverConfig = (await configRes.json()) as ServerConfig;
        if (attempt !== attemptRef.current) return;
        setConfig(serverConfig);

        connectWebSocket(host);
      } catch {
        if (attempt !== attemptRef.current) return;
        setStatus('disconnected');
        setServerHost(null);
        hostRef.current = null;
        setConfig(null);
        setError(`Could not connect to ${host}. Is the server running?`);
      }
    },
    [cleanup, connectWebSocket]
  );

  const disconnect = useCallback(() => {
    attemptRef.current++;
    hostRef.current = null;
    cleanup();
    setStatus('disconnected');
    setServerHost(null);
    setConfig(null);
    setError(null);
  }, [cleanup]);

  const onFileEvent = useCallback((handler: (event: FileEvent) => void) => {
    fileEventHandlerRef.current = handler;
  }, []);

  useEffect(() => {
    return cleanup;
  }, [cleanup]);

  return { status, serverHost, config, error, connect, disconnect, onFileEvent };
}
