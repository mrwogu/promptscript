/**
 * Redirects of a registry which gets a token, with real Git. The servers are local, their
 * certificate is made for the test and the token is a dummy.
 */
import { promises as fs } from 'node:fs';
import { createServer as createPlainServer } from 'node:http';
import { createServer } from 'node:https';
import type { Server } from 'node:https';
import type { Server as PlainServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { GitRegistry } from '../git-registry.js';
import { closeServers, makeRepositories, registryCalls, serveGit } from './git-test-server.js';
import { makeTestCertificate } from './tls-certificate.js';

const trusted = vi.hoisted(() => ({ certificate: '' }));

// Git is started without the variables of the test, so the certificate is added here
vi.mock('simple-git', async (importActual) => {
  const actual = await importActual<typeof import('simple-git')>();
  return {
    ...actual,
    simpleGit: (...args: Parameters<typeof actual.simpleGit>) => {
      const options = args.at(-1) as { allowEnvironment?: string[] };
      options.allowEnvironment?.push('GIT_SSL_CAINFO');
      const git = actual.simpleGit(...args);
      git.env('GIT_SSL_CAINFO', trusted.certificate);
      return git;
    },
  };
});

const TOKEN = 'dummy-token';
const HEADER = `Basic ${Buffer.from(`${TOKEN}:`).toString('base64')}`;
const REFS = '/info/refs?service=git-upload-pack';

// Git gets no PATH here, so on Windows it may not be found
describe.skipIf(process.platform === 'win32')('GitRegistry, a token and a redirect', () => {
  let root: string;
  let cacheDir: string;
  let tls: ReturnType<typeof makeTestCertificate>;
  let primary: Server;
  let primaryUrl: string;
  const targets: (Server | PlainServer)[] = [];
  let targetSeen: string[] = [];
  let primarySeen: { url: string; authorization: string | undefined }[] = [];
  let redirectBase: string | undefined;

  const registry = (url: string, extra: { fallbackUrl?: string } = {}): GitRegistry =>
    new GitRegistry({ url, cacheDir, auth: { type: 'token', token: TOKEN }, ...extra });

  async function listen(server: Server, host: string): Promise<string> {
    await new Promise<void>((resolve) => server.listen(0, host, resolve));
    return `https://${host}:${(server.address() as AddressInfo).port}`;
  }

  async function target(host: string): Promise<string> {
    const server = createServer(tls, (request, response) => {
      targetSeen.push(request.url ?? '');
      serveGit(root, request, response);
    });
    targets.push(server);
    return listen(server, host);
  }

  async function messageOf(run: Promise<unknown>): Promise<string> {
    return run.then(
      () => '',
      (reason: Error) => reason.message
    );
  }

  beforeAll(async () => {
    root = await fs.mkdtemp(join(tmpdir(), 'prs-redirect-token-'));
    await makeRepositories(root, ['group/repo.git', 'solo.git']);
    tls = makeTestCertificate(root);
    trusted.certificate = tls.path;

    primary = createServer(tls, (request, response) => {
      primarySeen.push({
        url: request.url ?? '',
        authorization: request.headers.authorization,
      });
      // Fixed targets only: nothing of the request goes into a Location header
      if (request.url === `/group/repo${REFS}`) {
        response.writeHead(301, { location: `/group/repo.git${REFS}` });
        response.end();
        return;
      }
      if (request.url === `/solo${REFS}`) {
        response.writeHead(301, { location: `/solo.git${REFS}` });
        response.end();
        return;
      }
      if (request.url?.startsWith('/group/private')) {
        response.writeHead(403);
        response.end();
        return;
      }
      if (redirectBase === undefined || request.url?.startsWith('/moved/')) {
        serveGit(root, request, response);
        return;
      }
      response.writeHead(302, { location: `${redirectBase}/group/repo.git${REFS}` });
      response.end();
    });
    primaryUrl = await listen(primary, '127.0.0.1');
  });

  afterAll(async () => {
    closeServers([primary]);
    await fs.rm(root, { recursive: true, force: true });
  });

  beforeEach(async () => {
    cacheDir = await fs.mkdtemp(join(root, 'cache-'));
    primarySeen = [];
    targetSeen = [];
    redirectBase = undefined;
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    closeServers(targets.splice(0));
  });

  const calls = registryCalls(registry, () => cacheDir);

  it('sends the token to the registry', async () => {
    await expect(registry(`${primaryUrl}/group/repo.git`).fetch('a.prs')).resolves.toBe('content');

    expect(primarySeen.length).toBeGreaterThan(0);
    expect(primarySeen.every((seen) => seen.authorization === HEADER)).toBe(true);
  });

  // YAML reads an unquoted token of digits as a number
  it('sends a token which is a number', async () => {
    const url = `${primaryUrl}/group/repo.git`;
    const token = 123456 as unknown as string;
    const numeric = new GitRegistry({ url, cacheDir, auth: { type: 'token', token } });

    await expect(numeric.fetch('a.prs')).resolves.toBe('content');

    const header = `Basic ${Buffer.from('123456:').toString('base64')}`;
    expect(primarySeen.length).toBeGreaterThan(0);
    expect(primarySeen.every((seen) => seen.authorization === header)).toBe(true);
  });

  describe.each([
    ['another host', 'localhost'],
    ['another port', '127.0.0.1'],
    ['the same host', undefined],
  ])('and a redirect to %s', (_name, host) => {
    it.each(calls)('does not follow it on %s', async (_call, run) => {
      redirectBase = host ? await target(host) : `${primaryUrl}/moved`;

      const message = await messageOf(run(`${primaryUrl}/group/repo.git`));

      expect(message).toContain(`${primaryUrl}/group/repo.git answers with a redirect (HTTP 302)`);
      expect(message).toContain('so that the token stays on this URL');
      expect(message).not.toContain(TOKEN);
      expect(targetSeen).toEqual([]);
      expect(primarySeen.filter(({ url }) => url.startsWith('/moved'))).toEqual([]);
    });
  });

  it('asks again with .git on the same host, with the token', async () => {
    await expect(registry(`${primaryUrl}/group/repo`).fetch('a.prs')).resolves.toBe('content');

    const after = primarySeen.filter(({ url }) => url.startsWith('/group/repo.git/'));
    expect(after.length).toBeGreaterThan(0);
    expect(after.every((seen) => seen.authorization === HEADER)).toBe(true);
  });

  // A URL with one part of a path is used as written
  it('sends the token again after the .git redirect of a short URL', async () => {
    await expect(registry(`${primaryUrl}/solo`).fetch('a.prs')).resolves.toBe('content');

    const after = primarySeen.filter(({ url }) => url.startsWith('/solo.git/'));
    expect(after.length).toBeGreaterThan(0);
    expect(after.every((seen) => seen.authorization === HEADER)).toBe(true);
  });

  async function plainRedirect(path: string): Promise<{
    url: string;
    own: (string | undefined)[];
    other: (string | undefined)[];
  }> {
    const own: (string | undefined)[] = [];
    const other: (string | undefined)[] = [];
    const elsewhere = createPlainServer((request, response) => {
      other.push(request.headers.authorization);
      serveGit(root, request, response);
    });
    await new Promise<void>((resolve) => elsewhere.listen(0, '127.0.0.1', resolve));
    const location = `http://127.0.0.1:${(elsewhere.address() as AddressInfo).port}`;
    const plain = createPlainServer((request, response) => {
      own.push(request.headers.authorization);
      response.writeHead(302, { location: `${location}/solo.git${REFS}` });
      response.end();
    });
    await new Promise<void>((resolve) => plain.listen(0, '127.0.0.1', resolve));
    targets.push(plain, elsewhere);
    return { url: `http://127.0.0.1:${(plain.address() as AddressInfo).port}${path}`, own, other };
  }

  // These URLs are used as written, so the token goes over http to them
  it.each(['/solo.git', '/group/sub/repo.git'])(
    'does not follow a redirect of an http URL which gets the token, %s',
    async (path) => {
      const { url, own, other } = await plainRedirect(path);

      const message = await messageOf(registry(url).fetch('a.prs'));

      expect(message).toContain('so that the token stays on this URL');
      expect(own).toContain(HEADER);
      expect(other).toEqual([]);
    }
  );

  // Git is given this token for the https form of the URL only
  it('sends no token anywhere for an http URL of owner and repository', async () => {
    const { url, own, other } = await plainRedirect('/group/repo.git');

    await expect(registry(url).fetch('a.prs')).resolves.toBe('content');

    expect(own.length).toBeGreaterThan(0);
    expect(other.length).toBeGreaterThan(0);
    expect([...own, ...other].filter(Boolean)).toEqual([]);
  });

  it('follows a redirect of a public fallback URL', async () => {
    const fallback = createServer(tls, (request, response) => {
      if (request.url === `/old.git${REFS}`) {
        response.writeHead(301, { location: `${primaryUrl}/group/repo.git${REFS}` });
        response.end();
        return;
      }
      serveGit(root, request, response);
    });
    targets.push(fallback);
    const fallbackUrl = `${await listen(fallback, 'localhost')}/old.git`;

    await expect(
      registry(`${primaryUrl}/group/private.git`, { fallbackUrl }).fetch('a.prs')
    ).resolves.toBe('content');
  });
});
