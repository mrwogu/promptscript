import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createServer, startServer } from '../server.js';
import type { ServerOptions } from '../types.js';

let workspace: string;
let server: FastifyInstance | undefined;

beforeEach(async () => {
  workspace = await mkdtemp(join(tmpdir(), 'prs-server-host-'));
  await mkdir(join(workspace, '.promptscript'), { recursive: true });
  await writeFile(join(workspace, '.promptscript/test.prs'), '@identity Test');
});

afterEach(async () => {
  await server?.close();
  server = undefined;
  await rm(workspace, { recursive: true, force: true });
});

function serverOptions(host: string, readOnly = false): ServerOptions {
  return { port: 0, host, workspace, readOnly, corsOrigin: 'https://getpromptscript.dev' };
}

// Resolves only when the server closes the connection.
async function exchange(lines: string[]): Promise<string> {
  server = await createServer(serverOptions('127.0.0.1'));
  await server.listen({ port: 0, host: '127.0.0.1' });
  const address = server.server.address();
  const port = typeof address === 'object' && address ? address.port : 0;

  return new Promise((resolve, reject) => {
    let data = '';
    const socket = connect(port, '127.0.0.1');
    socket.on('data', (chunk) => {
      data += chunk.toString();
    });
    socket.on('end', () => resolve(data));
    socket.on('error', reject);
    socket.write([...lines, '', ''].join('\r\n'));
  });
}

const UPGRADE_HEADERS = [
  'Connection: Upgrade',
  'Upgrade: websocket',
  'Sec-WebSocket-Version: 13',
  'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==',
];

describe('Host header check', () => {
  it.each([
    ['GET', '/api/files'],
    ['PUT', '/api/files/.promptscript/test.prs'],
    ['OPTIONS', '/api/files'],
    ['GET', '/missing'],
  ] as const)('refuses %s %s for a foreign Host header', async (method, url) => {
    server = await createServer(serverOptions('127.0.0.1'));

    const res = await server.inject({
      method,
      url,
      headers: {
        host: 'evil.example:3000',
        'x-forwarded-host': 'localhost',
        origin: 'https://getpromptscript.dev',
        'access-control-request-method': 'PUT',
      },
      ...(method === 'PUT' ? { payload: { content: 'nope' } } : {}),
    });

    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({ error: 'Host not allowed' });
    const content = await readFile(join(workspace, '.promptscript/test.prs'), 'utf-8');
    expect(content).toBe('@identity Test');
  });

  it.each([
    ['127.0.0.1', 'localhost:3000', 200],
    ['127.0.0.1', '127.0.0.1:3000', 200],
    ['127.0.0.1', '[::1]:3000', 200],
    ['127.0.0.1', 'user@localhost', 403],
    ['0.0.0.0', '192.168.1.5:3000', 200],
    ['0.0.0.0', 'evil.example', 403],
    ['mybox.lan', 'mybox.lan:3000', 200],
  ])('bound to %s answers Host "%s" with %i', async (host, header, status) => {
    server = await createServer(serverOptions(host));

    const res = await server.inject({
      method: 'GET',
      url: '/api/files',
      headers: { host: header },
    });

    expect(res.statusCode).toBe(status);
  });

  it('refuses a request without a Host header', async () => {
    const response = await exchange(['GET /api/files HTTP/1.0']);

    expect(response).toContain('403 Forbidden');
  });

  it('refuses a WebSocket upgrade for a foreign Host and closes the socket', async () => {
    const response = await exchange(['GET /ws HTTP/1.1', 'Host: evil.example', ...UPGRADE_HEADERS]);

    expect(response).toContain('403 Forbidden');
    expect(response).toContain('Host not allowed');
  });

  it('accepts a WebSocket upgrade for a loopback Host', async () => {
    server = await createServer(serverOptions('127.0.0.1'));
    await server.listen({ port: 0, host: '127.0.0.1' });
    const address = server.server.address();
    const port = typeof address === 'object' && address ? address.port : 0;

    const { default: WebSocket } = await import('ws');
    const ws = new WebSocket(`ws://localhost:${port}/ws`, { family: 4 });
    await new Promise<void>((resolve, reject) => {
      ws.on('open', resolve);
      ws.on('error', reject);
    });

    expect(ws.readyState).toBe(WebSocket.OPEN);
    ws.close();
  });
});

describe('open bind warning', () => {
  it.each([
    ['0.0.0.0', false, 'read and change'],
    ['0.0.0.0', true, 'can read'],
    ['127.0.0.1', false, undefined],
  ])('startServer on %s (read-only %s) warns: %s', async (host, readOnly, text) => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const exitSpy = vi.spyOn(process, 'exit').mockImplementation(() => undefined as never);
    const signals = new Map<string | symbol, () => void>();
    const onSpy = vi.spyOn(process, 'on').mockImplementation((event, listener) => {
      signals.set(event, listener as () => void);
      return process;
    });

    await startServer(serverOptions(host, readOnly));
    onSpy.mockRestore();
    const warnings = warnSpy.mock.calls.map((call) => String(call[0]));

    // The fake timer drops the forced exit that would fire after this test.
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    signals.get('SIGINT')?.();
    vi.useRealTimers();
    await vi.waitFor(() => expect(exitSpy).toHaveBeenCalledWith(0));
    logSpy.mockRestore();
    warnSpy.mockRestore();
    exitSpy.mockRestore();

    if (text === undefined) {
      expect(warnings).toEqual([]);
    } else {
      expect(warnings).toEqual([expect.stringContaining('no authentication')]);
      expect(warnings[0]).toContain(text);
      expect(warnings[0]).toContain(`${host}:0`);
    }
  });
});
