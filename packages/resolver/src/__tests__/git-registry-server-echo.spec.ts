/**
 * A server can repeat in its answer what it got: the path, the login and the header. With real
 * Git and a local server, nothing of the secrets may come out in an error. All values are made up.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChildProcess } from 'node:child_process';
import { promises as fs } from 'node:fs';
import { createServer, type Server } from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GitRegistry, validateRemoteAccess } from '../git-registry.js';
import { makeTestCertificate } from './tls-certificate.js';

const WORDS = [
  'no access.',
  'The registry URL x answers with a redirect (HTTP 301).',
  'Operation timed out .',
];
const STATUSES = [401, 403, 404, 500];
// As written in an address, and as Git sends it
const ODD_LOGIN = ['ZZLO%40GIN%2BZZ', 'ZZLO@GIN+ZZ'];
const ODD_TOKEN = 'ZZTO+KEN/ZZ=';
const SECRETS = [
  ...['ZZLOGINZZ', 'ZZNAMEZZ', ...ODD_LOGIN, 'ZZTOKENZZ', ODD_TOKEN],
  ...[ODD_LOGIN[1]!, ODD_TOKEN].map(encodeURIComponent),
];

interface Address {
  name: string;
  userInfo: string;
  path: string;
  token?: string;
}

const ADDRESSES: Address[] = [
  { name: 'a login', userInfo: 'usr:ZZLOGINZZ@', path: '/o/r.git' },
  { name: 'a login with other characters', userInfo: `usr:${ODD_LOGIN[0]}@`, path: '/o/r.git' },
  { name: 'a name with an empty password', userInfo: 'ZZNAMEZZ:@', path: '/o/r.git' },
  { name: 'a token', userInfo: '', path: '/o/r.git', token: 'ZZTOKENZZ' },
  { name: 'a token with other characters', userInfo: '', path: '/o/r.git', token: ODD_TOKEN },
];

type Way = (registry: GitRegistry, url: string, folder: string) => Promise<unknown>;

const WAYS: [string, Way][] = [
  ['fetch', (registry) => registry.fetch('a.prs')],
  [
    'a clone at a tag',
    (registry, url, folder) => registry.cloneAtTag(url, 'v1', join(folder, 'tag')),
  ],
  [
    'a sparse clone',
    (registry, url, folder) => registry.cloneSparse(url, 'v1', join(folder, 'sparse'), 'sub'),
  ],
  [
    'a check of the remote',
    async (_registry, url) => {
      const { error } = await validateRemoteAccess(url);
      throw new Error(error);
    },
  ],
];

/** Everything of an error which can be printed. */
function printed(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  return [error.message, error.stack, error.cause && printed(error.cause)].join('\n');
}

describe('a server which repeats what it got', () => {
  let root: string;
  let server: Server;
  let host: string;
  let certificate: string;
  let status: number;
  let words: string;
  let needsLogin: boolean;
  let headers: string[];

  beforeAll(async () => {
    root = await fs.mkdtemp(join(tmpdir(), 'prs-echo-'));
    const tls = makeTestCertificate(root);
    certificate = tls.path;
    server = createServer(tls, (request, response) => {
      request.resume();
      const raw = request.headers.authorization ?? '';
      const header = raw.replace(/^\w+ /, '');
      const login = Buffer.from(header, 'base64').toString();
      if (header) headers.push(header);
      if (status === 401 || (needsLogin && !raw)) {
        response.setHeader('WWW-Authenticate', 'Basic realm="x"');
      }
      response.writeHead(needsLogin && !raw ? 401 : status, { 'Content-Type': 'text/plain' });
      const path = decodeURIComponent(request.url ?? '');
      response.end(
        `${words} path ${path} login ${login} raw ${raw} again ${encodeURIComponent(login)}\n`
      );
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    host = `127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    server.closeAllConnections();
    server.close();
    await fs.rm(root, { recursive: true, force: true });
  });

  beforeEach(() => {
    // Git gets no variables of this process, so the certificate is added to each start
    const prototype = ChildProcess.prototype as unknown as {
      spawn(options: { envPairs?: string[] }): unknown;
    };
    const start = prototype.spawn;
    vi.spyOn(prototype, 'spawn').mockImplementation(function (this: ChildProcess, options) {
      const envPairs = [...(options.envPairs ?? []), `GIT_SSL_CAINFO=${certificate}`];
      return start.call(this, { ...options, envPairs });
    });
    vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1');
    vi.stubEnv('GIT_CONFIG_GLOBAL', join(root, 'no-config'));
    vi.stubEnv('GIT_SSL_CAINFO', certificate);
    vi.stubEnv('no_proxy', '127.0.0.1,localhost');
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    headers = [];
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  const cases = WAYS.flatMap(([way, run]) =>
    ADDRESSES.filter(({ token }) => !token || way !== 'a check of the remote').map(
      (address): [string, string, Way, Address] => [way, address.name, run, address]
    )
  );

  it.each(cases)('%s with %s shows no secret', async (_way, _name, run, address) => {
    const url = `https://${address.userInfo}${host}${address.path}`;
    needsLogin = Boolean(address.userInfo || address.token);
    const leaks: string[] = [];

    for (status of STATUSES) {
      for (words of WORDS) {
        const folder = await fs.mkdtemp(join(root, 'run-'));
        const registry = new GitRegistry({
          url,
          ref: 'v1',
          cache: { enabled: false },
          cacheDir: folder,
          ...(address.token && { auth: { type: 'token' as const, token: address.token } }),
        });
        const error = await run(registry, url, folder).then(
          () => new Error('no error'),
          (reason: unknown) => reason
        );
        const text = printed(error);
        const sent = headers.map((header) => header.replace(/=+$/, ''));
        const shown = [...SECRETS, ...sent].filter((secret) => text.includes(secret));
        if (shown.length) leaks.push(`${status} ${words} shows ${shown.join(' ')}`);
      }
    }

    // A run in which nothing reached the server shows no secret either
    expect(headers).not.toHaveLength(0);
    expect(leaks).toEqual([]);
  });

  it('does not take the redirect words of a server for our own error', async () => {
    const url = `https://usr:ZZLOGINZZ@${host}/o/r.git`;
    [needsLogin, status, words] = [true, 401, WORDS[1]!];

    const { error } = await validateRemoteAccess(url);
    const registry = new GitRegistry({ url, ref: 'v1', cache: { enabled: false } });

    expect(error).toMatch(/^Authentication failed for /);
    await expect(registry.fetch('a.prs')).rejects.toMatchObject({ name: 'GitAuthError' });
  });
});
