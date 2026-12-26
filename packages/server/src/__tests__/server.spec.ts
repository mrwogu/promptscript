import { mkdtemp, writeFile, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FSWatcher } from 'chokidar';
import { vi } from 'vitest';
import { createServer, startServer } from '../server.js';
import type { FastifyInstance } from 'fastify';
import type { ServerOptions } from '../types.js';

describe('createServer', () => {
  let workspace: string;
  let server: FastifyInstance;

  beforeEach(async () => {
    workspace = await mkdtemp(join(tmpdir(), 'prs-server-'));
    await mkdir(join(workspace, '.promptscript'), { recursive: true });
    await writeFile(join(workspace, '.promptscript/test.prs'), '@identity Test');
  });

  function options(overrides: Partial<ServerOptions> = {}): ServerOptions {
    return {
      port: 0,
      host: '127.0.0.1',
      workspace,
      readOnly: false,
      corsOrigin: 'https://getpromptscript.dev',
      ...overrides,
    };
  }

  /** Start a server with process.exit mocked, and get its own SIGINT handler. */
  async function start(overrides: Partial<ServerOptions> = {}) {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const exitSpy = vi.spyOn(process, 'exit').mockImplementation(() => undefined as never);
    const before = process.listeners('SIGINT');
    await startServer(options(overrides));
    const shutdown = process.listeners('SIGINT').find((listener) => !before.includes(listener))!;
    const stop = async (code = 0): Promise<void> => {
      shutdown('SIGINT');
      await vi.waitFor(() => expect(exitSpy).toHaveBeenCalledWith(code));
    };
    return { logSpy, stop };
  }

  afterEach(async () => {
    vi.restoreAllMocks();
    if (server) await server.close();
    await rm(workspace, { recursive: true, force: true });
  });

  it('creates a Fastify server with all routes registered', async () => {
    server = await createServer(options());
    await server.ready();

    const health = await server.inject({ method: 'GET', url: '/api/health' });
    expect(health.statusCode).toBe(200);

    const config = await server.inject({ method: 'GET', url: '/api/config' });
    expect(config.statusCode).toBe(200);
    expect(config.json().mode).toBe('readwrite');

    const files = await server.inject({ method: 'GET', url: '/api/files' });
    expect(files.statusCode).toBe(200);
    expect(files.json().files.length).toBeGreaterThan(0);
  });

  it('sets CORS headers for allowed origin', async () => {
    server = await createServer(options());
    await server.ready();

    const res = await server.inject({
      method: 'OPTIONS',
      url: '/api/health',
      headers: {
        origin: 'https://getpromptscript.dev',
        'access-control-request-method': 'GET',
      },
    });
    expect(res.headers['access-control-allow-origin']).toBe('https://getpromptscript.dev');
  });

  it.each(['PUT', 'POST', 'DELETE'] as const)(
    'allows %s preflight requests from the allowed origin',
    async (method) => {
      server = await createServer(options());
      await server.ready();

      const res = await server.inject({
        method: 'OPTIONS',
        url: '/api/files/.promptscript/test.prs',
        headers: {
          origin: 'https://getpromptscript.dev',
          'access-control-request-method': method,
          ...(method !== 'DELETE' && { 'access-control-request-headers': 'content-type' }),
        },
      });

      expect(res.statusCode).toBe(204);
      expect(res.headers['access-control-allow-origin']).toBe('https://getpromptscript.dev');
      const allowedMethods = String(res.headers['access-control-allow-methods'] ?? '')
        .split(',')
        .map((m) => m.trim());
      expect(allowedMethods).toContain(method);
      if (method !== 'DELETE') {
        expect(res.headers['access-control-allow-headers']).toBe('content-type');
      }
    }
  );

  it('rejects CORS for disallowed origin', async () => {
    server = await createServer(options());
    await server.ready();

    const res = await server.inject({
      method: 'OPTIONS',
      url: '/api/health',
      headers: {
        origin: 'https://evil.example.com',
        'access-control-request-method': 'GET',
      },
    });
    expect(res.headers['access-control-allow-origin']).not.toBe('https://evil.example.com');
  });

  it('startServer listens and can be stopped', async () => {
    const { logSpy, stop } = await start();

    expect(logSpy).toHaveBeenCalledWith(expect.stringContaining('PromptScript server running'));
    expect(logSpy).toHaveBeenCalledWith(expect.stringContaining('Open playground:'));
    await stop();
  });

  it.each([
    [0, 'has closed'],
    [1, 'fails to close'],
  ])(
    'startServer exits with %i and clears the force exit timer when the server %s',
    async (code) => {
      const { stop } = await start();
      const close = FSWatcher.prototype.close;
      const closeSpy = vi.spyOn(FSWatcher.prototype, 'close').mockImplementation(function (
        this: FSWatcher
      ) {
        return code === 0 ? close.call(this) : Promise.reject(new Error('close failed'));
      });
      const setSpy = vi.spyOn(global, 'setTimeout');
      const clearSpy = vi.spyOn(global, 'clearTimeout');

      const stopped = stop(code);
      const index = setSpy.mock.calls.findIndex(([, delay]) => delay === 3000);
      await stopped;

      expect(clearSpy).toHaveBeenCalledWith(setSpy.mock.results[index]!.value);
      await close.call(closeSpy.mock.contexts[0] as FSWatcher);
    }
  );

  it('startServer uses localhost display for 0.0.0.0 host', async () => {
    const { logSpy, stop } = await start({ host: '0.0.0.0' });

    expect(logSpy).toHaveBeenCalledWith(expect.stringContaining('http://localhost:'));
    await stop();
  });

  it('startServer handles EADDRINUSE error', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const exitSpy = vi.spyOn(process, 'exit').mockImplementation(() => undefined as never);

    // Occupy a port with a raw TCP server
    const net = await import('net');
    const blocker = net.createServer();
    const usedPort = await new Promise<number>((resolve) => {
      blocker.listen(0, '127.0.0.1', () => {
        const addr = blocker.address();
        resolve(typeof addr === 'object' && addr ? addr.port : 0);
      });
    });

    try {
      // startServer will hit EADDRINUSE and call process.exit(1)
      await startServer(options({ port: usedPort }));
    } catch {
      // startServer may throw after mocked process.exit returns
    }

    expect(consoleSpy).toHaveBeenCalledWith(expect.stringContaining('already in use'));
    expect(exitSpy).toHaveBeenCalledWith(1);

    blocker.close();
  });

  it('onClose hook cleans up WebSocket clients', async () => {
    server = await createServer(options({ corsOrigin: '*' }));
    await server.listen({ port: 0, host: '127.0.0.1' });
    const address = server.server.address();
    const port = typeof address === 'object' && address ? address.port : 0;

    // Connect a WebSocket client
    const { default: WebSocket } = await import('ws');
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);

    await new Promise<void>((resolve) => {
      ws.on('open', resolve);
    });

    // Close server should close ws clients too
    const closePromise = new Promise<void>((resolve) => {
      ws.on('close', resolve);
    });
    await server.close();
    await closePromise;

    expect(ws.readyState).toBe(WebSocket.CLOSED);
    // Prevent afterEach from double-closing
    server = undefined as unknown as FastifyInstance;
  });

  it('accepts WebSocket connection from allowed origin', async () => {
    server = await createServer(options());
    await server.listen({ port: 0, host: '127.0.0.1' });
    const address = server.server.address();
    const port = typeof address === 'object' && address ? address.port : 0;

    const { default: WebSocket } = await import('ws');
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, {
      headers: { origin: 'https://getpromptscript.dev' },
    });

    await new Promise<void>((resolve, reject) => {
      ws.on('open', resolve);
      ws.on('error', reject);
    });

    expect(ws.readyState).toBe(WebSocket.OPEN);
    ws.close();
  });

  it('rejects WebSocket connection from disallowed origin', async () => {
    server = await createServer(options());
    await server.listen({ port: 0, host: '127.0.0.1' });
    const address = server.server.address();
    const port = typeof address === 'object' && address ? address.port : 0;

    const { default: WebSocket } = await import('ws');
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, {
      headers: { origin: 'https://evil.example.com' },
    });

    const result = await new Promise<'rejected' | 'opened'>((resolve) => {
      ws.on('open', () => resolve('opened'));
      ws.on('error', () => resolve('rejected'));
      ws.on('close', () => resolve('rejected'));
    });

    expect(result).toBe('rejected');
    expect(ws.readyState).toBe(WebSocket.CLOSED);
  });

  it('startServer re-throws non-EADDRINUSE listen errors', async () => {
    // Binding to an invalid host triggers EADDRNOTAVAIL, not EADDRINUSE
    await expect(
      startServer(
        options({ host: '192.0.2.1' }) // TEST-NET-1, not assignable locally
      )
    ).rejects.toThrow();
  });

  it('creates server in read-only mode', async () => {
    server = await createServer(options({ readOnly: true }));
    await server.ready();

    const config = await server.inject({ method: 'GET', url: '/api/config' });
    expect(config.json().mode).toBe('readonly');

    const put = await server.inject({
      method: 'PUT',
      url: '/api/files/.promptscript/test.prs',
      payload: { content: 'nope' },
    });
    expect(put.statusCode).toBe(403);
  });
});
