import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHttpRegistry } from '../registry.js';

const TOKEN = 'dummy-t0ken';
/** The scheme the token must never go over. */
const PLAIN = 'http';

interface Sent {
  url: string;
  authorization: string | undefined;
}

/** A fetch that records what is sent and answers with the redirects of `moves`. */
function fakeFetch(moves: Record<string, string> = {}): Sent[] {
  const sent: Sent[] = [];
  vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
    const headers = new Headers(init.headers);
    sent.push({ url, authorization: headers.get('authorization') ?? undefined });
    const location = moves[url];
    return Promise.resolve(
      location ? new Response(null, { status: 302, headers: { location } }) : new Response('["a"]')
    );
  });
  return sent;
}

describe('the token of an HTTP registry', () => {
  let server: Server | undefined;

  afterEach(() => {
    server?.close();
    server = undefined;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const registry = (baseUrl: string, warnings: string[] = []) =>
    createHttpRegistry({
      baseUrl,
      auth: { type: 'bearer', token: TOKEN },
      retry: { maxRetries: 0, initialDelay: 0 },
      onWarning: (message) => warnings.push(message),
    });

  it.each(['http', 'HTTP'])('is not sent over plain %s, and says why', async (scheme) => {
    const seen: (string | undefined)[] = [];
    server = createServer((request, response) => {
      seen.push(request.headers.authorization);
      response.end('["a"]');
    });
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
    const host = `127.0.0.1:${(server.address() as AddressInfo).port}`;
    const warnings: string[] = [];
    const subject = registry(`${scheme}://${host}`, warnings);

    await subject.fetch('a.prs');
    await subject.exists('a.prs');
    await subject.list('dir');

    expect(seen).toEqual([undefined, undefined, undefined]);
    expect(warnings).toEqual([expect.stringContaining('only over https')]);
    expect(warnings[0]).not.toContain(TOKEN);
  });

  it('warns through Node when no handler is given', () => {
    const warn = vi.spyOn(process, 'emitWarning').mockImplementation(() => undefined);

    createHttpRegistry({ baseUrl: `${PLAIN}://r.invalid`, auth: { type: 'basic', token: TOKEN } });

    expect(warn).toHaveBeenCalledWith(expect.stringContaining('only over https'));
    expect(String(warn.mock.calls)).not.toContain(TOKEN);
  });

  it.each(['https', 'HTTPS'])('is sent over %s without a warning', async (scheme) => {
    const sent = fakeFetch();
    const warnings: string[] = [];

    await registry(`${scheme}://r.invalid`, warnings).fetch('a.prs');

    expect(sent.map((request) => request.authorization)).toEqual([`Bearer ${TOKEN}`]);
    expect(warnings).toEqual([]);
  });

  it.each([
    ['plain http', `${PLAIN}://r.invalid/a.prs`],
    ['another host', 'https://other.invalid/a.prs'],
  ])('does not follow a redirect to %s with it', async (_name, target) => {
    const sent = fakeFetch({ 'https://r.invalid/a.prs': target });

    await expect(registry('https://r.invalid').fetch('a.prs')).resolves.toBe('["a"]');

    expect(sent).toEqual([
      { url: 'https://r.invalid/a.prs', authorization: `Bearer ${TOKEN}` },
      { url: target, authorization: undefined },
    ]);
  });

  it('sends basic auth over https and not to the host a redirect leads to', async () => {
    const sent = fakeFetch({ 'https://r.invalid/a.prs': 'https://other.invalid/a.prs' });

    await createHttpRegistry({
      baseUrl: 'https://r.invalid',
      auth: { type: 'basic', token: TOKEN },
    }).fetch('a.prs');

    expect(sent.map((request) => request.authorization)).toEqual([
      `Basic ${Buffer.from(TOKEN).toString('base64')}`,
      undefined,
    ]);
  });

  it('keeps it on a redirect within the registry', async () => {
    const sent = fakeFetch({ 'https://r.invalid/a.prs': '/b.prs' });

    await registry('https://r.invalid').fetch('a.prs');

    expect(sent.at(-1)).toEqual({
      url: 'https://r.invalid/b.prs',
      authorization: `Bearer ${TOKEN}`,
    });
  });

  it('stops after too many redirects', async () => {
    const sent = fakeFetch({ 'https://r.invalid/a.prs': '/a.prs' });

    await expect(registry('https://r.invalid').fetch('a.prs')).rejects.toThrow(/redirects/);

    expect(sent.length).toBeLessThanOrEqual(21);
  });

  /** A fetch whose first answer has this status and `Location`. */
  function answersWith(status: number, location: string): string[] {
    const asked: string[] = [];
    vi.stubGlobal('fetch', (url: string) => {
      asked.push(url);
      return Promise.resolve(
        asked.length === 1
          ? new Response(null, { status, headers: { location } })
          : new Response('["a"]')
      );
    });
    return asked;
  }

  /** The messages of an error and of all its causes. */
  const messagesOf = async (load: Promise<unknown>): Promise<string> => {
    let error: unknown = await load.then(
      () => undefined,
      (reason: unknown) => reason
    );
    const messages: string[] = [];
    for (; error instanceof Error; error = error.cause) {
      messages.push(error.message, String((error as { input?: string }).input ?? ''));
    }
    return messages.join(' ');
  };

  it.each([
    ['a data: target', 'data:text/plain,s3cretvalue'],
    ['credentials', 'https://bot:s3cretvalue@r.invalid/b.prs'],
    ['a user name', 'https://s3cretvalue@r.invalid/b.prs'],
    ['no URL', 'https://[s3cretvalue'],
  ])('refuses a redirect with %s, without printing it', async (_name, location) => {
    const asked = answersWith(302, location);

    const messages = await messagesOf(registry('https://r.invalid').fetch('a.prs'));

    expect(messages).toContain('Unsupported redirect');
    expect(messages).not.toContain('s3cretvalue');
    expect(asked).toEqual(['https://r.invalid/a.prs']);
  });

  it.each([300, 304])('does not follow the Location of a %i', async (status) => {
    const asked = answersWith(status, 'https://r.invalid/b.prs');

    const messages = await messagesOf(registry('https://r.invalid').fetch('a.prs'));

    expect(messages).toContain(`HTTP ${status}`);
    expect(asked).toEqual(['https://r.invalid/a.prs']);
  });
});
