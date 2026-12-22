/**
 * The registry token with real Git: which requests carry it. The servers are
 * local and the token is a dummy.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { execFileSync, spawn } from 'node:child_process';
import { promises as fs } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { SimpleGit } from 'simple-git';
import { GitRegistry } from '../git-registry.js';

const TOKEN = 'dummy-token';
const HEADER = `Authorization: Basic ${Buffer.from(`${TOKEN}:`).toString('base64')}`;

interface Seen {
  method: string;
  authorization: string | undefined;
}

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

async function listen(server: Server, host: string): Promise<string> {
  await new Promise<void>((resolve) => server.listen(0, host, resolve));
  return `http://${host}:${(server.address() as AddressInfo).port}`;
}

describe('GitRegistry token scope', () => {
  let root: string;
  let cacheDir: string;
  let primary: Server;
  let other: Server;
  let primaryUrl: string;
  let otherUrl: string;
  let primarySeen: Seen[];
  let otherSeen: Seen[];
  let primaryStatus: number;

  const registry = (url: string, extra: { fallbackUrl?: string } = {}): GitRegistry =>
    new GitRegistry({ url, cacheDir, auth: { type: 'token', token: TOKEN }, ...extra });

  beforeAll(async () => {
    root = await fs.mkdtemp(join(tmpdir(), 'prs-token-scope-'));
    const git = (...args: string[]): void => {
      execFileSync('git', args, { cwd: root, stdio: 'pipe' });
    };
    git('init', '--initial-branch=main', 'work');
    await fs.writeFile(join(root, 'work', 'a.prs'), 'content');
    git('-C', 'work', 'add', '.');
    git('-C', 'work', '-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-m', 'a');
    git('-C', 'work', 'tag', 'v1.0.0');
    git('clone', '--bare', 'work', 'repo.git');

    primary = createServer((request, response) => {
      primarySeen.push({
        method: request.method ?? '',
        authorization: request.headers.authorization,
      });
      if (primaryStatus === 200) {
        serveGit(root, request, response);
        return;
      }
      response.writeHead(primaryStatus, { location: `${otherUrl}${request.url}` });
      response.end();
    });
    other = createServer((request, response) => {
      otherSeen.push({
        method: request.method ?? '',
        authorization: request.headers.authorization,
      });
      serveGit(root, request, response);
    });
    primaryUrl = await listen(primary, '127.0.0.1');
    otherUrl = await listen(other, 'localhost');
  });

  afterAll(async () => {
    for (const server of [primary, other]) {
      server.closeAllConnections();
      server.close();
    }
    await fs.rm(root, { recursive: true, force: true });
  });

  beforeEach(async () => {
    vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1');
    vi.stubEnv('GIT_CONFIG_GLOBAL', join(root, 'no-config'));
    vi.stubEnv('no_proxy', '127.0.0.1,localhost');
    cacheDir = await fs.mkdtemp(join(root, 'cache-'));
    primarySeen = [];
    otherSeen = [];
    primaryStatus = 200;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('sends the token to the registry', async () => {
    await expect(registry(`${primaryUrl}/repo.git`).fetch('a.prs')).resolves.toBe('content');

    expect(primarySeen.length).toBeGreaterThan(0);
    expect(primarySeen.every((seen) => HEADER.endsWith(seen.authorization ?? 'none'))).toBe(true);
  });

  it.each([301, 302, 307])('does not follow a %i redirect with the token', async (status) => {
    primaryStatus = status;
    const url = `${primaryUrl}/repo.git`;

    const error = await registry(url)
      .fetch('a.prs')
      .then(
        () => undefined,
        (reason: Error) => reason
      );

    expect(error?.message).toContain(`${url} answers with a redirect (HTTP ${status})`);
    expect(error?.message).toContain('Set the registry URL to the address it redirects to');
    expect(error?.message).not.toContain(TOKEN);
    expect(otherSeen).toEqual([]);
  });

  it.each<[string, (git: GitRegistry, url: string) => Promise<unknown>]>([
    ['listTags', (git, url) => git.listTags(url)],
    ['cloneAtTag', (git, url) => git.cloneAtTag(url, 'v1.0.0', join(cacheDir, 'tag'))],
    ['cloneSparse', (git, url) => git.cloneSparse(url, 'main', join(cacheDir, 'sparse'), 'x')],
    ['getCommitHash', (git) => git.getCommitHash()],
  ])('reports the redirect from %s', async (_name, run) => {
    primaryStatus = 302;
    const url = `${primaryUrl}/repo.git`;

    await expect(run(registry(url), url)).rejects.toThrow('answers with a redirect (HTTP 302)');
    expect(otherSeen).toEqual([]);
  });

  it('does not show credentials of the URL in the redirect error', async () => {
    primaryStatus = 302;
    const url = `${primaryUrl.replace('//', '//someone:dummy-secret@')}/repo.git`;

    const error = await registry(url)
      .listTags(url)
      .then(
        () => undefined,
        (reason: Error) => reason
      );

    expect(error?.message).toContain(`${primaryUrl}/repo.git answers with a redirect`);
    expect(error?.message).not.toContain('dummy-secret');
  });

  it('tries the fallback URL on a 401, without the token on the other host', async () => {
    primaryStatus = 401;
    const git = registry(`${primaryUrl}/repo.git`, { fallbackUrl: `${otherUrl}/repo.git` });

    await expect(git.fetch('a.prs')).resolves.toBe('content');

    expect(otherSeen.length).toBeGreaterThan(0);
    expect(otherSeen.every((seen) => seen.authorization === undefined)).toBe(true);
  });

  /** The `http.extraHeader` Git itself picks for a request to `requestUrl`. */
  const headerFor = async (registryUrl: string, requestUrl: string): Promise<string> => {
    const git = (registry(registryUrl) as unknown as { createGit(): SimpleGit }).createGit();
    try {
      return (await git.raw(['config', '--get-urlmatch', 'http.extraHeader', requestUrl])).trim();
    } catch {
      return '';
    }
  };

  it.each([
    ['https://git.example/org/repo', 'https://git.example/org/repo/info/refs'],
    ['https://git.example/org/repo', 'https://git.example/org/repo.git/info/refs'],
    ['https://git.example/org/repo.git', 'https://git.example/org/repo.git/info/refs'],
    ['https://git.example/group/sub/repo', 'https://git.example/group/sub/repo/info/refs'],
    ['git@git.example:org/repo', 'https://git.example/org/repo.git/info/refs'],
  ])('sets the header of %s for %s', async (registryUrl, requestUrl) => {
    await expect(headerFor(registryUrl, requestUrl)).resolves.toBe(HEADER);
  });

  it.each([
    ['https://git.example/org/repo', 'https://git.example/org/repository/info/refs'],
    ['https://git.example/org/repo', 'https://git.example/org/info/refs'],
    ['https://git.example/org/repo', 'https://other.example/org/repo/info/refs'],
    ['http://git.example/org/repo', 'http://git.example/org/repo/info/refs'],
  ])('does not set the header of %s for %s', async (registryUrl, requestUrl) => {
    await expect(headerFor(registryUrl, requestUrl)).resolves.toBe('');
  });
});
