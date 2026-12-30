import { afterEach, describe, expect, it, vi } from 'vitest';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { HttpRegistry } from '../registry.js';

async function listen(server: Server, host: string): Promise<string> {
  await new Promise<void>((resolve) => server.listen(0, host, resolve));
  return `http://${host}:${(server.address() as AddressInfo).port}`;
}

describe('HttpRegistry redirect', () => {
  const servers: Server[] = [];

  afterEach(() => {
    for (const server of servers.splice(0)) {
      server.closeAllConnections();
      server.close();
    }
    vi.unstubAllEnvs();
  });

  it.each(['bearer', 'basic'] as const)(
    'sends no %s auth to an http registry or to the host it redirects to',
    async (type) => {
      const seen: IncomingHttpHeaders[] = [];
      const target = createServer((request, response) => {
        seen.push(request.headers);
        response.end('content');
      });
      servers.push(target);
      const targetUrl = await listen(target, 'localhost');
      let sent: string | undefined;
      const registry = createServer((request, response) => {
        sent = request.headers.authorization;
        response.writeHead(302, { location: `${targetUrl}/a.prs` });
        response.end();
      });
      servers.push(registry);
      const baseUrl = await listen(registry, '127.0.0.1');

      const content = await new HttpRegistry({
        baseUrl,
        auth: { type, token: 'dummy-token' },
        onWarning: () => undefined,
      }).fetch('a.prs');

      expect(content).toBe('content');
      expect(sent).toBeUndefined();
      expect(seen.map((headers) => headers.authorization)).toEqual([undefined]);
    }
  );
});

describe('HttpRegistry errors', () => {
  it('keeps the password of the base URL out of them', async () => {
    const registry = new HttpRegistry({
      baseUrl: 'http://bot:dummy-secret@127.0.0.1:1',
      retry: { maxRetries: 0, initialDelay: 0 },
    });

    const error = await registry.fetch('a.prs').then(
      () => undefined,
      (reason: Error) => reason
    );

    expect(error?.message).toContain('http://127.0.0.1:1');
    expect(error?.message).not.toContain('dummy-secret');
  });
});
