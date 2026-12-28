/**
 * Redirects of a registry which gets a token, with real Git. The servers are local, their
 * certificate is made for the test and the token is a dummy.
 */
import { execFileSync, spawn } from 'node:child_process';
import { promises as fs } from 'node:fs';
import { createServer as createPlainServer } from 'node:http';
import { createServer } from 'node:https';
import type { Server } from 'node:https';
import type { IncomingMessage, Server as PlainServer, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { GitRegistry } from '../git-registry.js';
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

/** Serve the bare repositories under `root` with Git's smart HTTP protocol. */
function serveGit(root: string, request: IncomingMessage, response: ServerResponse): void {
  const url = new URL(request.url ?? '/', 'http://localhost');
  const backend = spawn('git', ['http-backend'], {
    env: {
      ...process.env,
      GIT_PROJECT_ROOT: root,
      GIT_HTTP_EXPORT_ALL: '1',
      PATH_INFO: url.pathname,
      QUERY_STRING: url.search.slice(1),
      REQUEST_METHOD: request.method,
      CONTENT_TYPE: request.headers['content-type'] ?? '',
      HTTP_CONTENT_ENCODING: request.headers['content-encoding'] ?? '',
      GIT_PROTOCOL: String(request.headers['git-protocol'] ?? ''),
    },
  });
  request.pipe(backend.stdin);
  const chunks: Buffer[] = [];
  backend.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
  backend.on('close', () => {
    const output = Buffer.concat(chunks);
    const end = output.indexOf('\r\n\r\n');
    const headers = Object.fromEntries(
      output
        .subarray(0, end)
        .toString()
        .split('\r\n')
        .map((line) => line.split(': ', 2) as [string, string])
    );
    const status = Number.parseInt(headers['Status'] ?? '200', 10);
    response.writeHead(status, headers);
    response.end(output.subarray(end + 4));
  });
}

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
    const git = (...args: string[]): void => {
      execFileSync('git', args, { cwd: root, stdio: 'pipe' });
    };
    git('init', '--initial-branch=main', 'work');
    await fs.writeFile(join(root, 'work', 'a.prs'), 'content');
    git('-C', 'work', 'add', '.');
    git('-C', 'work', '-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-m', 'a');
    git('-C', 'work', 'tag', 'v1.0.0');
    git('clone', '--bare', 'work', 'group/repo.git');
    git('clone', '--bare', 'work', 'solo.git');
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
    primary.closeAllConnections();
    primary.close();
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
    for (const server of targets.splice(0)) {
      server.closeAllConnections();
      server.close();
    }
  });

  const calls: [string, (url: string) => Promise<unknown>][] = [
    ['fetch', (url) => registry(url).fetch('a.prs')],
    ['exists', (url) => registry(url).exists('a.prs')],
    ['list', (url) => registry(url).list('.')],
    ['listTags', (url) => registry(url).listTags(url)],
    ['cloneAtTag', (url) => registry(url).cloneAtTag(url, 'v1.0.0', join(cacheDir, 'tag'))],
    ['cloneSparse', (url) => registry(url).cloneSparse(url, 'main', join(cacheDir, 'part'), 'x')],
  ];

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
