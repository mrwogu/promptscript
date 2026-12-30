/** What the redirect specs share: a repository, its server and the ways to ask a registry. */
import { execFileSync, spawn } from 'node:child_process';
import { promises as fs } from 'node:fs';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { join } from 'node:path';
import { afterEach, beforeEach, vi } from 'vitest';
import type { GitRegistry } from '../git-registry.js';

/** What Git asks a repository for first. */
export const REFS = '/info/refs?service=git-upload-pack';

/** Make a repository with one file and one tag, and a bare clone of it at each path. */
export async function makeRepositories(root: string, paths: string[]): Promise<void> {
  const git = (...args: string[]): void => {
    execFileSync('git', args, { cwd: root, stdio: 'pipe' });
  };
  git('init', '--initial-branch=main', 'work');
  await fs.writeFile(join(root, 'work', 'a.prs'), 'content');
  git('-C', 'work', 'add', '.');
  git('-C', 'work', '-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-m', 'a');
  git('-C', 'work', 'tag', 'v1.0.0');
  for (const path of paths) git('clone', '--bare', 'work', path);
}

/** Serve the bare repositories under `root` with Git's smart HTTP protocol. */
export function serveGit(root: string, request: IncomingMessage, response: ServerResponse): void {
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

type Closable = Pick<Server, 'close' | 'closeAllConnections'>;

/** Close a server, also when a client still holds a connection. */
function close(server: Closable): void {
  server.closeAllConnections();
  server.close();
}

export async function closeAndRemove(server: Closable, folder: string): Promise<void> {
  close(server);
  await fs.rm(folder, { recursive: true, force: true });
}

/** A list for the servers of one test, which are closed after it. Warnings are not printed. */
export function useServers<T extends Closable>(): T[] {
  const servers: T[] = [];
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
    servers.splice(0).forEach(close);
  });
  return servers;
}

/** Send the first request of Git to another repository. */
export function redirect(response: ServerResponse, status: number, repository: string): void {
  response.writeHead(status, { location: `${repository}${REFS}` });
  response.end();
}

/** Every call of a registry which asks its server. */
export function registryCalls(
  registry: (url: string) => GitRegistry,
  folder: () => string
): [string, (url: string) => Promise<unknown>][] {
  return [
    ['fetch', (url) => registry(url).fetch('a.prs')],
    ['exists', (url) => registry(url).exists('a.prs')],
    ['list', (url) => registry(url).list('.')],
    ['listTags', (url) => registry(url).listTags(url)],
    ['cloneAtTag', (url) => registry(url).cloneAtTag(url, 'v1.0.0', join(folder(), 'tag'))],
    ['cloneSparse', (url) => registry(url).cloneSparse(url, 'main', join(folder(), 'part'), 'x')],
  ];
}
