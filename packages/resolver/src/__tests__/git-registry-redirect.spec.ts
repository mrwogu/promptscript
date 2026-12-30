/**
 * Redirects of a registry address with a login, with real Git. The servers are local and the
 * logins are made up. A login with a password is only used where no request succeeds, so that
 * no credential helper stores it.
 */
import { promises as fs } from 'node:fs';
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { GitRegistry, validateRemoteAccess } from '../git-registry.js';
import { closeServers, makeRepositories, registryCalls, serveGit } from './git-test-server.js';

const REFS = '/info/refs?service=git-upload-pack';

async function listen(server: Server, host: string): Promise<string> {
  await new Promise<void>((resolve) => server.listen(0, host, resolve));
  return `http://${host}:${(server.address() as AddressInfo).port}`;
}

// Git gets no PATH here, so on Windows it may not be found
describe.skipIf(process.platform === 'win32')('GitRegistry and a login in the address', () => {
  let root: string;
  let cacheDir: string;
  let primary: Server;
  let primaryUrl: string;
  const targets: Server[] = [];
  let targetSeen: string[] = [];
  let primarySeen: string[] = [];
  let redirectBase: string | undefined;

  const withLogin = (url: string, login = 'bot:dummy-secret@'): string =>
    url.replace('//', `//${login}`);

  const registry = (url: string, extra: { fallbackUrl?: string } = {}): GitRegistry =>
    new GitRegistry({ url, cacheDir, ...extra });

  async function target(host: string): Promise<string> {
    const server = createServer((request, response) => {
      targetSeen.push(request.url ?? '');
      serveGit(root, request, response);
    });
    targets.push(server);
    return listen(server, host);
  }

  async function messageOf(run: Promise<unknown>): Promise<string> {
    return run.then(
      (value) => (value as { error?: string } | undefined)?.error ?? '',
      (reason: Error) => reason.message
    );
  }

  beforeAll(async () => {
    root = await fs.mkdtemp(join(tmpdir(), 'prs-redirect-'));
    await makeRepositories(root, ['repo.git']);

    primary = createServer((request, response) => {
      primarySeen.push(request.url ?? '');
      // Fixed targets only: nothing of the request goes into a Location header
      const renamed = ['repo', 'gone', 'broken'].find((name) => request.url === `/${name}${REFS}`);
      if (renamed) {
        response.writeHead(301, { location: `/${renamed}.git${REFS}` });
        response.end();
        return;
      }
      if (request.url === `/broken.git${REFS}`) {
        response.writeHead(500);
        response.end();
        return;
      }
      if (redirectBase === undefined || request.url?.startsWith('/moved/')) {
        serveGit(root, request, response);
        return;
      }
      response.writeHead(302, { location: `${redirectBase}/repo.git${REFS}` });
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

  const calls: [string, (url: string) => Promise<unknown>][] = [
    ...registryCalls(registry, () => cacheDir),
    ['validateRemoteAccess', (url) => validateRemoteAccess(url)],
    ['validateRemoteAccess of a commit', (url) => validateRemoteAccess(url, 'a'.repeat(40))],
  ];

  describe.each([
    ['another host', 'localhost'],
    ['another port', '127.0.0.1'],
    ['the same host', undefined],
  ])('and a redirect to %s', (_name, host) => {
    it.each(calls)('does not follow it on %s', async (_call, run) => {
      redirectBase = host ? await target(host) : `${primaryUrl}/moved`;

      const message = await messageOf(run(withLogin(`${primaryUrl}/repo.git`)));

      expect(message).toContain(`${primaryUrl}/repo.git answers with a redirect (HTTP 302)`);
      expect(message).toContain('so that the login stays on this URL');
      expect(message).not.toMatch(/bot|dummy-secret/);
      expect(targetSeen).toEqual([]);
      expect(primarySeen.filter((url) => url.startsWith('/moved'))).toEqual([]);
    });
  });

  it.each([
    ['a name alone', 'dummy-secret@'],
    ['an empty password', 'dummy-secret:@'],
  ])('takes %s as a login', async (_name, login) => {
    redirectBase = await target('localhost');

    const message = await messageOf(
      registry(withLogin(`${primaryUrl}/repo.git`, login)).fetch('a.prs')
    );

    expect(message).toContain('answers with a redirect (HTTP 302)');
    expect(message).not.toContain('dummy-secret');
    expect(targetSeen).toEqual([]);
  });

  it('asks again with .git on the same host', async () => {
    const url = withLogin(`${primaryUrl}/repo`, 'dummy-name@');

    await expect(registry(url).fetch('a.prs')).resolves.toBe('content');
    await expect(validateRemoteAccess(url)).resolves.toMatchObject({ accessible: true });
  });

  it('takes a slash at the end of the address', async () => {
    const url = withLogin(`${primaryUrl}/repo/`, 'dummy-name@');

    await expect(validateRemoteAccess(url)).resolves.toMatchObject({ accessible: true });
  });

  it.each([
    ['is redirected too', 'repo', true],
    ['is no repository', 'gone', false],
  ])('keeps the first error when the .git address %s', async (_what, name, redirected) => {
    if (redirected) redirectBase = await target('localhost');

    const message = await messageOf(
      registry(withLogin(`${primaryUrl}/${name}`, 'dummy-name@')).fetch('a.prs')
    );

    expect(message).toContain(`${primaryUrl}/${name} answers with a redirect (HTTP 30`);
  });

  it('gives the error of the .git address when it fails in another way', async () => {
    const message = await messageOf(
      registry(withLogin(`${primaryUrl}/broken`, 'dummy-name@')).fetch('a.prs')
    );

    expect(message).toContain('500');
  });

  it('does not follow a redirect of the fallback URL', async () => {
    redirectBase = await target('localhost');
    const denied = createServer((_request, response) => {
      response.writeHead(403);
      response.end();
    });
    targets.push(denied);
    const url = `${await listen(denied, '127.0.0.1')}/repo.git`;

    const message = await messageOf(
      registry(url, { fallbackUrl: withLogin(`${primaryUrl}/repo.git`) }).fetch('a.prs')
    );

    expect(message).toContain(`${primaryUrl}/repo.git answers with a redirect (HTTP 302)`);
    expect(message).not.toContain('dummy-secret');
    expect(primarySeen).toEqual([`/repo.git${REFS}`]);
    expect(targetSeen).toEqual([]);
  });

  it('does not follow a redirect of the remote of a clone', async () => {
    const dir = join(cacheDir, 'clone');
    const url = withLogin(`${primaryUrl}/repo.git`, 'dummy-name@');
    await registry(url).cloneAtTag(url, 'v1.0.0', dir);
    redirectBase = await target('localhost');

    // This client does not know the login, only the clone has it
    await expect(
      registry(`${primaryUrl}/other.git`).checkoutCommit(dir, 'f'.repeat(40))
    ).rejects.toThrow();
    expect(targetSeen).toEqual([]);
  });

  it('follows a redirect when the address has no login', async () => {
    redirectBase = await target('localhost');

    await expect(registry(`${primaryUrl}/repo.git`).fetch('a.prs')).resolves.toBe('content');
    expect(targetSeen.length).toBeGreaterThan(0);
  });
});
