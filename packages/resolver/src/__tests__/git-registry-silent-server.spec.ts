import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, type AddressInfo, type Server, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { GitRegistry, normalizeGitTimeout, validateRemoteAccess } from '../git-registry.js';

const pipes = (): number =>
  process.getActiveResourcesInfo().filter((name) => name === 'PipeWrap').length;

describe('a server which never answers', () => {
  const sockets: Socket[] = [];
  let server: Server;
  let url: string;
  let cache: string;

  beforeAll(async () => {
    server = createServer((socket) => {
      sockets.push(socket);
      socket.on('error', () => {});
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/org/repo.git`;
    cache = await mkdtemp(join(tmpdir(), 'prs-silent-'));
  });

  afterAll(async () => {
    // Ends the helpers of Git which still wait
    for (const socket of sockets) socket.destroy();
    server.close();
    await rm(cache, { recursive: true, force: true });
  });

  it('leaves no pipe of Git open after the time limit', async () => {
    const before = pipes();
    const registry = new GitRegistry({ url, timeout: 2000, cacheDir: cache });

    await expect(registry.fetch('a.prs')).rejects.toThrow(/timed out/i);

    await vi.waitFor(() => expect(pipes()).toBeLessThanOrEqual(before), { timeout: 5000 });
  }, 30_000);

  it('leaves no pipe open after a check of the access', async () => {
    const before = pipes();

    const { error } = await validateRemoteAccess(url, undefined, { timeout: 2000 });

    expect(error).toMatch(/timed out/i);
    await vi.waitFor(() => expect(pipes()).toBeLessThanOrEqual(before), { timeout: 5000 });
  }, 30_000);
});

describe('a time limit at the end of the range of a timer', () => {
  let folder: string;

  beforeAll(async () => {
    folder = await mkdtemp(join(tmpdir(), 'prs-long-limit-'));
    const git = (...args: string[]): void => {
      execFileSync('git', args, { cwd: folder });
    };
    git('init', '-q');
    git('config', 'user.name', 'test');
    git('config', 'user.email', 'test@example.com');
    git('config', 'commit.gpgsign', 'false');
    git('commit', '-q', '--allow-empty', '-m', 'first');
  });

  afterAll(async () => {
    await rm(folder, { recursive: true, force: true });
  });

  // With the 500 ms for the pipes the first limit is just over what a timer takes
  it.each([2_147_483_147 + 1, 3_000_000_000])('keeps the output of Git: %d', async (timeout) => {
    const result = await validateRemoteAccess(pathToFileURL(folder).href, undefined, { timeout });

    expect(result).toMatchObject({ accessible: true });
    expect(result.headCommit).toMatch(/^[0-9a-f]{40}$/);
  });

  it('cuts a longer limit to what a timer takes', () => {
    expect(normalizeGitTimeout(3_000_000_000)).toBe(2_147_483_647);
  });
});
