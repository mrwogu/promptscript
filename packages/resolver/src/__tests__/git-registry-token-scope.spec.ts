/**
 * The registry token with real Git: which requests carry it. The servers are
 * local, their certificate is made for the test and the token is a dummy.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { execFileSync, spawn } from 'node:child_process';
import { promises as fs } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { createServer as createHttpsServer, Server as HttpsServer } from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { SimpleGit } from 'simple-git';
import {
  dotGitUrl,
  GitAuthError,
  GitCloneError,
  GitRefNotFoundError,
  GitRegistry,
  validateRemoteAccess,
} from '../git-registry.js';
import { Resolver } from '../resolver.js';
import { makeTestCertificate } from './tls-certificate.js';

const TOKEN = 'dummy-token';
const HEADER = `Authorization: Basic ${Buffer.from(`${TOKEN}:`).toString('base64')}`;

interface Seen {
  method: string;
  authorization: string | undefined;
  url?: string;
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

const REFS = '/info/refs?service=git-upload-pack';
const REDIRECTS = [
  { from: 'repo', to: '/repo.git' },
  { from: 'group/sub/repo', to: '/group/sub/repo.git' },
  { from: 'missing', to: '/missing.git' },
];

async function listen(server: Server, host: string): Promise<string> {
  await new Promise<void>((resolve) => server.listen(0, host, resolve));
  const scheme = server instanceof HttpsServer ? 'https' : 'http';
  return `${scheme}://${host}:${(server.address() as AddressInfo).port}`;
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
  let certificate: string;
  let tls: ReturnType<typeof makeTestCertificate>;
  let primaryStatus: number;
  let redirectBase: string;
  let primaryNeedsDotGit: boolean;
  let warn: ReturnType<typeof vi.spyOn>;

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
    git('clone', '--bare', 'work', 'group/sub/repo.git');
    tls = makeTestCertificate(root);
    certificate = tls.path;

    primary = createHttpsServer(tls, (request, response) => {
      primarySeen.push({
        method: request.method ?? '',
        url: request.url,
        authorization: request.headers.authorization,
      });
      // Fixed targets only: nothing of the request goes into a Location header
      const redirect = REDIRECTS.find((entry) => request.url === `/${entry.from}${REFS}`);
      if (primaryNeedsDotGit && redirect) {
        response.writeHead(301, { location: `${redirect.to}${REFS}` });
        response.end();
        return;
      }
      if (primaryStatus === 200) {
        serveGit(root, request, response);
        return;
      }
      response.writeHead(primaryStatus, { location: `${redirectBase}/repo.git${REFS}` });
      response.end();
    });
    other = createHttpsServer(tls, (request, response) => {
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
    vi.stubEnv('GIT_SSL_CAINFO', certificate);
    vi.stubEnv('no_proxy', '127.0.0.1,localhost');
    cacheDir = await fs.mkdtemp(join(root, 'cache-'));
    primarySeen = [];
    otherSeen = [];
    primaryStatus = 200;
    redirectBase = otherUrl;
    primaryNeedsDotGit = false;
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('sends the token to the registry', async () => {
    await expect(registry(`${primaryUrl}/repo.git`).fetch('a.prs')).resolves.toBe('content');

    expect(primarySeen.length).toBeGreaterThan(0);
    expect(primarySeen.every((seen) => HEADER.endsWith(seen.authorization ?? 'none'))).toBe(true);
  });

  // YAML reads an unquoted token of digits as a number
  it('sends a token which is a number', async () => {
    const url = `${primaryUrl}/repo.git`;
    const token = 123456 as unknown as string;
    const numeric = new GitRegistry({ url, cacheDir, auth: { type: 'token', token } });

    await expect(numeric.fetch('a.prs')).resolves.toBe('content');

    const header = `Basic ${Buffer.from('123456:').toString('base64')}`;
    expect(primarySeen.length).toBeGreaterThan(0);
    expect(primarySeen.every((seen) => seen.authorization === header)).toBe(true);
  });

  it.each([
    ['a URL with a user name and a password', 'someone:dummy-secret@'],
    ['a plain URL', ''],
  ])('sends no token over plain http to %s', async (_name, userInfo) => {
    const authorizations: (string | undefined)[] = [];
    const plain = createServer((request, response) => {
      authorizations.push(request.headers.authorization);
      serveGit(root, request, response);
    });
    const url = (await listen(plain, '127.0.0.1')).replace('//', `//${userInfo}`);

    await expect(registry(`${url}/repo.git`).fetch('a.prs')).resolves.toBe('content');

    plain.closeAllConnections();
    plain.close();
    expect(authorizations.length).toBeGreaterThan(0);
    expect(
      authorizations.filter((value) => value === HEADER.slice('Authorization: '.length))
    ).toEqual([]);
  });

  it.each<[string, (git: GitRegistry, url: string) => Promise<unknown>]>([
    ['a fetch', (git) => git.fetch('a.prs')],
    ['a clone at a tag', (git, url) => git.cloneAtTag(url, 'v1.0.0', join(cacheDir, 'tag'))],
    [
      'a sparse clone',
      (git, url) => git.cloneSparse(url, 'v1.0.0', join(cacheDir, 'sparse'), 'sub'),
    ],
  ])('says that the token was held back when %s needs a login over http', async (_what, run) => {
    const plain = createServer((_request, response) => {
      response.writeHead(401, { 'www-authenticate': 'Basic realm="git"' });
      response.end();
    });
    const url = `${await listen(plain, '127.0.0.1')}/repo.git`;

    const error = await run(registry(url), url).then(
      () => undefined,
      (reason: Error) => reason
    );

    plain.closeAllConnections();
    plain.close();
    expect(error?.message).toContain(`Registry token not sent to ${url}`);
    expect(error?.message).not.toContain(TOKEN);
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

  it.each(['team-403', '401', 'authentication'])(
    'does not take "%s" in the URL for an authentication error',
    async (name) => {
      primaryStatus = 302;
      const url = `${primaryUrl}/group/${name}/repo.git`;

      await expect(registry(url).fetch('a.prs')).rejects.toThrow(
        'answers with a redirect (HTTP 302)'
      );
      primaryStatus = 500;
      await expect(registry(url).fetch('a.prs')).rejects.toThrow('Failed to clone repository');
      const result = await validateRemoteAccess(url);
      expect(result.error).toContain('Failed to reach');
    }
  );

  it.each([401, 403])('reports a %i answer as an authentication error', async (status) => {
    primaryStatus = status;

    await expect(registry(`${primaryUrl}/repo.git`).fetch('a.prs')).rejects.toThrow(GitAuthError);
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

  it.each([
    ['without a user name', ''],
    ['with a user name, so Git asks for the password', 'bot@'],
    ['with a password', 'bot:dummy-secret@'],
  ])('tries the fallback URL on a 401 %s and says so', async (_name, userInfo) => {
    primaryStatus = 401;
    const url = `${primaryUrl.replace('//', `//${userInfo}`)}/repo.git`;
    const fallbackUrl = `${otherUrl}/repo.git`;

    await expect(registry(url, { fallbackUrl }).fetch('a.prs')).resolves.toBe('content');

    expect(otherSeen.length).toBeGreaterThan(0);
    expect(otherSeen.every((seen) => seen.authorization === undefined)).toBe(true);
    expect(warn.mock.calls).toEqual([
      [`Warning: access to ${primaryUrl}/repo.git failed, using fallback ${fallbackUrl}.`],
    ]);
  });

  it.each<[string, (git: GitRegistry) => Promise<unknown>]>([
    [
      'cloneAtTag',
      (git) =>
        git.cloneAtTag(
          `${primaryUrl}/repo.git`,
          'v1.0.0',
          join(cacheDir, 'tag'),
          `${otherUrl}/repo.git`
        ),
    ],
    [
      'cloneSparse',
      (git) =>
        git.cloneSparse(
          `${primaryUrl}/repo.git`,
          'main',
          join(cacheDir, 'sparse'),
          'x',
          `${otherUrl}/repo.git`
        ),
    ],
  ])('says that %s used the fallback URL', async (_name, run) => {
    primaryStatus = 401;

    await run(registry(`${primaryUrl}/repo.git`));

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('using fallback'));
  });

  it.each(['', 'bot@'])('calls a 401 for "%s" an authentication failure', async (userInfo) => {
    primaryStatus = 401;

    const result = await validateRemoteAccess(
      `${primaryUrl.replace('//', `//${userInfo}`)}/repo.git`
    );

    expect(result.error).toContain('Authentication failed for');
  });

  it('emits no process warning for a URL with credentials', async () => {
    const emit = vi.spyOn(process, 'emitWarning');

    await registry(`${primaryUrl.replace('//', '//quiet:dummy-secret@')}/repo.git`).fetch('a.prs');

    expect(emit).not.toHaveBeenCalled();
  });

  it.each<[string, (git: GitRegistry) => Promise<unknown>]>([
    ['exists', (git) => git.exists('a.prs')],
    ['list', (git) => git.list('.')],
  ])('does not hide the redirect error in %s', async (_name, run) => {
    primaryStatus = 302;

    await expect(run(registry(`${primaryUrl}/repo.git`))).rejects.toThrow(
      'answers with a redirect (HTTP 302)'
    );
  });

  describe.each(['repo', 'group/sub/repo'])('a redirect of /%s to the .git URL', (path) => {
    let url: string;

    beforeEach(() => {
      primaryNeedsDotGit = true;
      url = `${primaryUrl}/${path}`;
    });

    it.each<[string, (git: GitRegistry) => Promise<unknown>]>([
      ['fetch', (git) => git.fetch('a.prs')],
      ['listTags', (git) => git.listTags(url)],
      ['cloneAtTag', (git) => git.cloneAtTag(url, 'v1.0.0', join(cacheDir, 'tag'))],
      ['cloneSparse', (git) => git.cloneSparse(url, 'main', join(cacheDir, 'sparse'), 'x')],
    ])('is retried on the same host by %s', async (_name, run) => {
      await run(registry(url));

      expect(otherSeen).toEqual([]);
      expect(primarySeen.at(-1)?.authorization).toBeDefined();
    });

    it('still reports a missing ref of the .git URL', async () => {
      const run = registry(url).cloneAtTag(url, 'v9.9.9', join(cacheDir, 'tag'));

      await expect(run).rejects.toThrow('Git ref not found');
    });

    it('checks out a ref that is not a branch', { timeout: 30_000 }, async () => {
      const commit = execFileSync('git', ['-C', join(root, 'work'), 'rev-parse', 'HEAD'])
        .toString()
        .trim();

      await expect(registry(url).fetch('a.prs')).resolves.toBe('content');
      await expect(
        new GitRegistry({
          url,
          ref: commit,
          cacheDir,
          auth: { type: 'token', token: TOKEN },
        }).fetch('a.prs')
      ).resolves.toBe('content');
    });
  });

  it('reports the redirect when the .git URL does not exist', async () => {
    primaryNeedsDotGit = true;
    const url = `${primaryUrl}/missing`;

    await expect(registry(url).listTags(url)).rejects.toThrow(
      `${url} answers with a redirect (HTTP 301)`
    );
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
    ['https://git.example/group/sub/repo', 'https://git.example/group/sub/repo.git/info/refs'],
    ['https://git.example/group/sub/repo/', 'https://git.example/group/sub/repo.git/info/refs'],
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

  it.each([
    'https://host.example',
    'https://host.example/',
    'https://host.example//',
    'https://host.example?a=/b',
    'https://host.example/org/repo?a=b',
    'https://host.example/org/repo#a',
    'https://host.example/org/repo.git/',
    'git@host.example:org/repo',
  ])('has no .git form of %s', (url) => {
    expect(dotGitUrl(url)).toBeUndefined();
  });

  it('adds .git to the path', () => {
    expect(dotGitUrl('https://host.example/org/repo/')).toBe('https://host.example/org/repo.git');
  });

  it.each(['https://git.example', 'https://git.example/'])(
    'does not send the token of %s to another host',
    async (registryUrl) => {
      await expect(headerFor(registryUrl, 'https://git.example/info/refs')).resolves.toBe(HEADER);
      await expect(headerFor(registryUrl, 'https://git.example.git/info/refs')).resolves.toBe('');
    }
  );

  it.each([
    new GitCloneError('Failed https://bot:dummy@a.example/r', 'https://bot:dummy@a.example/r'),
    new GitAuthError('Failed https://bot:dummy@a.example/r', 'https://bot:dummy@a.example/r'),
    new GitRefNotFoundError('v1', 'https://bot:dummy@a.example/r'),
  ])('keeps the password out of $name', (error) => {
    expect(error.message).toContain('https://a.example/r');
    expect(error.message).not.toContain('dummy');
    expect(error.url).toBe('https://a.example/r');
  });

  it('keeps the password out of the validation error', async () => {
    primaryStatus = 401;

    const result = await validateRemoteAccess(
      `${primaryUrl.replace('//', '//bot:dummy-secret@')}/repo.git`
    );

    expect(result.error).toContain(`${primaryUrl}/repo.git`);
    expect(result.error).not.toContain('dummy-secret');
  });

  describe('a login written in the address', () => {
    const targets: Server[] = [];
    let targetSeen: string[] = [];

    const withLogin = (url: string): string => url.replace('//', '//bot:dummy-secret@');

    const plainRegistry = (url: string, extra: { fallbackUrl?: string } = {}): GitRegistry =>
      new GitRegistry({ url, cacheDir, ...extra });

    /** A server which asks for no login and notes every request. */
    async function target(scheme: 'http' | 'https', host: string): Promise<string> {
      const handle = (request: IncomingMessage, response: ServerResponse): void => {
        targetSeen.push(request.url ?? '');
        serveGit(root, request, response);
      };
      const server = scheme === 'https' ? createHttpsServer(tls, handle) : createServer(handle);
      targets.push(server);
      return listen(server, host);
    }

    async function messageOf(run: Promise<unknown>): Promise<string> {
      return run.then(
        (value) => (value as { error?: string } | undefined)?.error ?? '',
        (reason: Error) => reason.message
      );
    }

    beforeEach(() => {
      targetSeen = [];
    });

    afterEach(() => {
      for (const server of targets.splice(0)) {
        server.closeAllConnections();
        server.close();
      }
    });

    const calls: [string, (url: string) => Promise<unknown>][] = [
      ['fetch', (url) => plainRegistry(url).fetch('a.prs')],
      ['listTags', (url) => plainRegistry(url).listTags(url)],
      ['getCommitHash', (url) => plainRegistry(url).getCommitHash()],
      ['cloneAtTag', (url) => plainRegistry(url).cloneAtTag(url, 'v1.0.0', join(cacheDir, 'tag'))],
      ['validateRemoteAccess', (url) => validateRemoteAccess(url)],
      ['validateRemoteAccess of a commit', (url) => validateRemoteAccess(url, 'a'.repeat(40))],
    ];

    describe.each([
      ['another host', 'https', 'localhost'],
      ['another port', 'https', '127.0.0.1'],
      ['plain http', 'http', '127.0.0.1'],
    ] as const)('and a redirect to %s', (_name, scheme, host) => {
      it.each(calls)('does not follow it on %s', async (_call, run) => {
        redirectBase = await target(scheme, host);
        primaryStatus = 302;

        const message = await messageOf(run(withLogin(`${primaryUrl}/repo.git`)));

        expect(message).toContain(`${primaryUrl}/repo.git answers with a redirect (HTTP 302)`);
        expect(message).toContain('so that the login stays on this URL');
        expect(message).not.toMatch(/bot|dummy-secret/);
        expect(targetSeen).toEqual([]);
      });
    });

    it.each(calls)('does not follow a redirect to the same host on %s', async (_call, run) => {
      redirectBase = `${primaryUrl}/moved`;
      primaryStatus = 302;

      const message = await messageOf(run(withLogin(`${primaryUrl}/repo.git`)));

      expect(message).toContain('answers with a redirect (HTTP 302)');
      expect(message).not.toMatch(/bot|dummy-secret/);
      expect(primarySeen.filter(({ url }) => url?.startsWith('/moved'))).toEqual([]);
    });

    it.each([
      ['a name alone', 'dummy-secret@'],
      ['an empty password', 'dummy-secret:@'],
    ])('takes %s as a login', async (_name, login) => {
      redirectBase = await target('https', 'localhost');
      primaryStatus = 302;
      const url = `${primaryUrl}/repo.git`.replace('//', `//${login}`);

      for (const [, run] of calls) {
        const message = await messageOf(run(url));

        expect(message).toContain('so that the login stays on this URL');
        expect(message).not.toContain('dummy-secret');
      }
      expect(targetSeen).toEqual([]);
    });

    it('asks again with .git on the same host', async () => {
      primaryNeedsDotGit = true;
      const url = withLogin(`${primaryUrl}/repo`);

      await expect(plainRegistry(url).fetch('a.prs')).resolves.toBe('content');
      await expect(validateRemoteAccess(url)).resolves.toMatchObject({ accessible: true });
    });

    it('does not follow a redirect of the fallback URL', async () => {
      redirectBase = await target('https', 'localhost');
      primaryStatus = 302;
      const denied = createServer((_request, response) => {
        response.writeHead(401, { 'www-authenticate': 'Basic realm="git"' });
        response.end();
      });
      targets.push(denied);
      const url = `${await listen(denied, '127.0.0.1')}/repo.git`;

      const message = await messageOf(
        plainRegistry(url, { fallbackUrl: withLogin(`${primaryUrl}/repo.git`) }).fetch('a.prs')
      );

      expect(message).not.toBe('');
      expect(message).not.toContain('dummy-secret');
      expect(targetSeen).toEqual([]);
    });

    it('does not follow a redirect of the remote of a clone', async () => {
      const dir = join(cacheDir, 'clone');
      await plainRegistry(withLogin(`${primaryUrl}/repo.git`)).cloneAtTag(
        withLogin(`${primaryUrl}/repo.git`),
        'v1.0.0',
        dir
      );
      redirectBase = await target('https', 'localhost');
      primaryStatus = 302;

      // This client does not know the login, only the clone has it
      await expect(
        plainRegistry(`${otherUrl}/repo.git`).checkoutCommit(dir, 'f'.repeat(40))
      ).rejects.toThrow();
      expect(targetSeen).toEqual([]);
    });

    it('does not follow a redirect of a later request, which Git names no address for', async () => {
      const moved = await target('https', 'localhost');
      const server = createHttpsServer(tls, (request, response) => {
        if (request.method !== 'POST') return serveGit(root, request, response);
        response.writeHead(302, { location: `${moved}/repo.git/git-upload-pack` });
        response.end();
      });
      targets.push(server);
      const url = `${await listen(server, '127.0.0.1')}/repo.git`;

      const message = await messageOf(plainRegistry(withLogin(url)).fetch('a.prs'));

      expect(message).toContain(`${url} answers with a redirect (HTTP 302)`);
      expect(message).not.toMatch(/bot|dummy-secret/);
      expect(targetSeen).toEqual([]);
    });

    it.skipIf(process.platform === 'win32')(
      'hides the login of an SSH address which the SSH program repeats',
      async () => {
        const ssh = join(cacheDir, 'ssh');
        // Says the password alone, and no refused login, which would leave out Git's text
        const script = [
          '#!/bin/sh',
          'for part; do case "$part" in *@*) login="${part%@*}"; esac; done',
          'echo "asked with ${login#*:}" >&2',
          'echo no-git',
        ];
        await fs.writeFile(ssh, script.join('\n'), { mode: 0o755 });
        vi.stubEnv('GIT_SSH_COMMAND', ssh);

        const message = await messageOf(
          validateRemoteAccess(withLogin('ssh://git.example.invalid/o/r'))
        );

        expect(message).toContain('asked with ***');
        expect(message).toContain('git.example.invalid');
        expect(message).not.toContain('dummy-secret');
      }
    );

    it('explains the redirect of an address which messages show shortened', async () => {
      primaryStatus = 302;
      const url = withLogin(`${primaryUrl}/pa/ss@git.example/repo.git`);

      const message = await messageOf(plainRegistry(url).fetch('a.prs'));

      expect(message).toContain('answers with a redirect (HTTP 302)');
      expect(message).not.toMatch(/bot|dummy-secret|pa\/ss/);
    });

    it('holds the redirects of a remote whose first address is empty', async () => {
      const dir = await fs.mkdtemp(join(cacheDir, 'clone-'));
      execFileSync('git', ['init', '-q', dir]);
      await fs.appendFile(
        join(dir, '.git', 'config'),
        `[remote "origin"]\n\turl =\n\turl = ${withLogin('https://git.example.invalid/o/r.git')}\n`
      );
      const client = plainRegistry(`${otherUrl}/repo.git`) as unknown as {
        createGit(baseDir: string): SimpleGit;
      };

      const held = await client
        .createGit(dir)
        .raw(['config', '--get', 'http.https://git.example.invalid/o/r.git.followRedirects']);

      expect(held.trim()).toBe('false');
    });

    it('does not follow a redirect of an alias', async () => {
      redirectBase = await target('https', 'localhost');
      primaryStatus = 302;
      const project = await fs.mkdtemp(join(root, 'project-'));
      await fs.writeFile(
        join(project, 'main.prs'),
        '@meta { id: "m" syntax: "1.0.0" }\n@use @acme/a\n'
      );
      const resolver = new Resolver({
        registryPath: join(project, 'registry'),
        localPath: project,
        cacheDir,
        registries: { '@acme': withLogin(`${primaryUrl}/repo.git`) },
      });

      const { errors } = await resolver.resolve(join(project, 'main.prs'));
      const messages = errors.map(({ message }) => message).join('\n');

      expect(messages).toContain('answers with a redirect (HTTP 302)');
      expect(messages).not.toContain('dummy-secret');
      expect(targetSeen).toEqual([]);
    });

    it('leaves a redirect alone when the address has no login', async () => {
      primaryStatus = 302;

      await expect(plainRegistry(`${primaryUrl}/repo.git`).fetch('a.prs')).resolves.toBe('content');
    });
  });
});
