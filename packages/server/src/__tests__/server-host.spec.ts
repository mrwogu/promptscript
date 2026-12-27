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
    expect(res.json()).toEqual({
      error: 'Host not allowed. See the Host header rules of prs serve in the CLI reference.',
    });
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
    ['mybox.lan', '192.168.1.5:3000', 200],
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

  it('answers a WebSocket upgrade to a malformed URL and closes the socket', async () => {
    const response = await exchange(['GET /%zz HTTP/1.1', 'Host: localhost', ...UPGRADE_HEADERS]);

    expect(response).toContain('400 Bad Request');
    expect(response).toContain('is not a valid url component');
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

describe('CORS preflight', () => {
  const ALLOWED = 'https://getpromptscript.dev';

  async function preflight(
    method: string,
    options: Partial<ServerOptions> = {},
    headers: Record<string, string> = {}
  ): Promise<{ status: number; origin: unknown; methods: string[]; bodyHeader: unknown }> {
    server = await createServer({ ...serverOptions('127.0.0.1'), ...options });
    const res = await server.inject({
      method: 'OPTIONS',
      url: '/api/files/.promptscript/test.prs',
      headers: {
        host: 'localhost:3000',
        origin: ALLOWED,
        'access-control-request-method': method,
        'access-control-request-headers': 'content-type',
        ...headers,
      },
    });
    return {
      status: res.statusCode,
      origin: res.headers['access-control-allow-origin'],
      methods: String(res.headers['access-control-allow-methods'] ?? '').split(/,\s*/),
      bodyHeader: res.headers['access-control-allow-headers'],
    };
  }

  it.each(['PUT', 'DELETE', 'POST'])(
    'allows %s with JSON from the allowed origin',
    async (method) => {
      const res = await preflight(method);

      expect(res.status).toBe(204);
      expect(res.origin).toBe(ALLOWED);
      expect(res.methods).toContain(method);
      expect(res.bodyHeader).toBe('content-type');
    }
  );

  it.each(['PUT', 'DELETE'])('does not allow another origin for %s', async (method) => {
    const res = await preflight(method, {}, { origin: 'https://evil.example' });

    // The browser compares this with the origin of the page and blocks the request.
    expect(res.origin).not.toBe('https://evil.example');
    expect(res.origin).not.toBe('*');
  });

  it.each(['PUT', 'DELETE', 'POST'])('does not allow %s in read-only mode', async (method) => {
    const res = await preflight(method, { readOnly: true });

    expect(res.methods).toEqual(['GET', 'HEAD']);
  });

  it.each(['PUT', 'DELETE'])('allows %s from every origin with "*"', async (method) => {
    const res = await preflight(method, { corsOrigin: '*' }, { origin: 'https://other.example' });

    expect(res.origin).toBe('*');
    expect(res.methods).toContain(method);
  });

  it.each(['PUT', 'DELETE'])('refuses %s for a foreign Host header', async (method) => {
    const res = await preflight(method, { corsOrigin: '*' }, { host: 'evil.example:3000' });

    expect(res.status).toBe(403);
    expect(res.origin).toBeUndefined();
  });
});

describe('refused Host log', () => {
  let warnings: string[];

  beforeEach(async () => {
    warnings = [];
    vi.spyOn(console, 'warn').mockImplementation((message) => {
      warnings.push(String(message));
    });
    server = await createServer(serverOptions('127.0.0.1'));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function request(host: string): Promise<void> {
    await server?.inject({ method: 'GET', url: '/api/health', headers: { host } });
  }

  it('warns once for each refused host name', async () => {
    await request('evil.example:3000');
    await request('EVIL.example.:4000');
    await request('other.example');
    await request('localhost');

    expect(warnings).toEqual([
      expect.stringContaining('"evil.example"'),
      expect.stringContaining('"other.example"'),
    ]);
  });

  it('escapes and shortens the name', async () => {
    await request(`bad\u009b"${'a'.repeat(500)}`);

    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain(String.raw`bad<9b>\"a`);
    expect(warnings[0]?.length).toBeLessThan(300);
  });

  it('stops warning after 20 names', async () => {
    for (let i = 0; i < 50; i++) await request(`host${i}.example`);

    expect(warnings).toHaveLength(21);
    expect(warnings[20]).toContain('not logged');
  });
});

describe('open bind warning', () => {
  it.each([
    ['0.0.0.0', false, 'read and change'],
    ['0.0.0.0', true, 'can read'],
    ['127.0.0.1', false, undefined],
    ['127.1', false, undefined],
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

describe('CORS for If-Match', () => {
  const headers = { host: 'localhost:3000', origin: 'https://getpromptscript.dev' };

  it('allows the header and lets the page read the ETag', async () => {
    server = await createServer(serverOptions('127.0.0.1'));

    const preflight = await server.inject({
      method: 'OPTIONS',
      url: '/api/files/.promptscript/test.prs',
      headers: {
        ...headers,
        'access-control-request-method': 'PUT',
        'access-control-request-headers': 'content-type,if-match',
      },
    });
    const read = await server.inject({ method: 'GET', url: '/api/health', headers });

    expect(preflight.headers['access-control-allow-headers']).toContain('if-match');
    expect(read.headers['access-control-expose-headers']).toBe('ETag');
  });
});
