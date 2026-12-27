import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GitRegistry, validateRemoteAccess } from '../git-registry.js';

const listRemote = vi.hoisted(() => vi.fn());
const clone = vi.hoisted(() => vi.fn());

vi.mock('simple-git', () => {
  const git = { listRemote, clone, env: () => git };
  return { simpleGit: vi.fn(() => git) };
});

// The user part holds a `/`, so messages show the URL shortened and nothing of Git
const HIDDEN = 'https://user:pa/ss@git.example.com/org/repo';

describe('an error of Git for a URL which messages show shortened', () => {
  it.each([
    ['fatal: repository not found', 'repository not found'],
    ['fatal: Authentication failed for url', 'Authentication failed'],
    ['Permission denied (publickey)', 'permission denied'],
    [
      "fatal: 'repo' does not appear to be a git repository",
      'does not appear to be a git repository',
    ],
    ["fatal: repository 'pa/ss' not found", 'the repository was not found'],
    ["fatal: couldn't find remote ref v9", "couldn't find remote ref"],
    ['fatal: server does not support filtering', 'filtering not recognized'],
    ['fatal: mismatched algorithms: client sha1', 'mismatched algorithms'],
    ['fatal: unable to access pa/ss', 'Git could not reach the repository'],
  ])('says only what went wrong for %j', async (message, cause) => {
    listRemote.mockRejectedValue(new Error(message));

    const { error } = await validateRemoteAccess(HIDDEN);

    expect(error).toContain(cause);
    expect(error).not.toContain('pa/ss');
  });

  it('keeps a time limit as it is', async () => {
    listRemote.mockRejectedValue(Object.assign(new Error('block'), { code: 'ETIMEDOUT' }));

    const { error } = await validateRemoteAccess(HIDDEN);

    expect(error).toContain('Timed out');
    expect(error).not.toContain('pa/ss');
  });

  it('takes a thrown value which is no Error', async () => {
    listRemote.mockRejectedValue('fatal: unable to access pa/ss');

    const { error } = await validateRemoteAccess(HIDDEN);

    expect(error).not.toContain('pa/ss');
  });
});

/**
 * A shortened address changes the text of an error, but not its kind. So each text of Git which
 * a check reads is here, and each way to reach a repository gives the same result for both.
 */
describe('the kind of an error for a shortened and for a plain address', () => {
  const PRIMARY = 'https://github.com/org/repo.git';
  const SHORTENED = 'alice@host.example:o/r@x/repo';
  const PLAIN = 'git@host.example:o/repo';
  let directory: string;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'prs-error-kind-'));
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await rm(directory, { recursive: true, force: true });
  });

  const registryFor = (url: string, fallbackUrl?: string): GitRegistry =>
    new GitRegistry({ url, ref: 'v9', cacheDir: join(directory, 'cache'), fallbackUrl });

  const WAYS = {
    fetch: (url: string, fallback?: string) => registryFor(url, fallback).fetch('@company/base'),
    cloneAtTag: (url: string, fallback?: string) =>
      registryFor(url).cloneAtTag(url, 'v9', join(directory, 'tag'), fallback),
    cloneSparse: (url: string, fallback?: string) =>
      registryFor(url).cloneSparse(url, 'v9', join(directory, 'sparse'), 'src', fallback),
  };

  /** The code of each way, for the address alone and as the fallback of a refused one. */
  async function codesFor(address: string, message: string): Promise<Record<string, unknown>> {
    clone.mockImplementation(async (url: string) => {
      throw new Error(url === PRIMARY ? 'Authentication failed' : message);
    });
    const codes: Record<string, unknown> = {};
    for (const [name, run] of Object.entries(WAYS)) {
      const alone = await run(address).catch((error: unknown) => error);
      const asFallback = await run(PRIMARY, address).catch((error: unknown) => error);
      clone.mockClear();
      await run(address, PRIMARY).catch((error: unknown) => error);
      const triesFallback = clone.mock.calls.some(([url]) => url === PRIMARY);
      codes[name] = [alone, asFallback].map((error) => (error as { code: string }).code);
      codes[`${name}: tries the fallback`] = triesFallback;
    }
    listRemote.mockRejectedValue(new Error(message));
    const { error } = await validateRemoteAccess(address);
    codes['check'] = /^(?:Timed out|Authentication failed|Failed to reach)/.exec(error!)?.[0];
    return codes;
  }

  const expected = (code: string, triesFallback: boolean, check: string): object => ({
    ...Object.fromEntries(
      Object.keys(WAYS).flatMap((name) => [
        [name, [code, code]],
        [`${name}: tries the fallback`, triesFallback],
      ])
    ),
    check,
  });
  const LOGIN = 'Authentication failed';
  const OTHER = 'Failed to reach';

  it.each([
    ['fatal: Authentication failed for host', 'PS2005', true, LOGIN],
    ['fatal: Could not read from remote repository.', 'PS2005', true, LOGIN],
    ['fatal: could not read Username for host: terminal prompts disabled', 'PS2005', true, LOGIN],
    ['fatal: could not read Password for host', 'PS2005', true, LOGIN],
    ['The requested URL returned error: 403', 'PS2005', true, LOGIN],
    ['remote: TF401019: The Git repository does not exist', 'PS2005', true, LOGIN],
    ['Permission denied (publickey).', 'PS2005', true, OTHER],
    ['remote: Invalid credentials', 'PS2005', true, OTHER],
    ['remote: Repository not found.', 'PS2005', true, OTHER],
    ['remote: Project not found', 'PS2005', true, OTHER],
    ["fatal: repository 'https://host.example/x/' not found", 'PS2004', false, OTHER],
    [
      "fatal: 'x' does not appear to be a git repository\nfatal: Could not read from remote repository.",
      'PS2004',
      true,
      OTHER,
    ],
    ["fatal: 'authentication' does not appear to be a git repository", 'PS2004', true, OTHER],
    ["fatal: couldn't find remote ref v9", 'PS2006', false, OTHER],
    ['fatal: Remote branch v9 not found in upstream origin', 'PS2006', false, OTHER],
    ['warning: Could not find remote branch v9 to clone.', 'PS2006', false, OTHER],
    ["error: pathspec 'v9' did not match any file(s)", 'PS2006', false, OTHER],
    ['fatal: server does not support filtering', 'PS2004', false, OTHER],
    ['fatal: mismatched algorithms: client sha1; server sha256', 'PS2004', false, OTHER],
    ['ssh: connect to host x port 22: Operation timed out', 'PS2004', false, 'Timed out'],
    ['The registry URL x answers with a redirect (HTTP 301).', 'PS2004', false, OTHER],
    ['Could not resolve host: authentication.example.com', 'PS2004', false, OTHER],
    ['Failed to connect to git.403.example port 443: refused', 'PS2004', false, OTHER],
    ['fatal: early EOF', 'PS2004', false, OTHER],
  ])('is the same for %j', async (message, code, triesFallback, check) => {
    const result = {
      ...expected(code, triesFallback, check),
      // Without a fallback, a sparse clone does not take "not found" for a refused login
      ...(/(?:repository|project) not found/i.test(message) && { cloneSparse: ['PS2004', code] }),
    };

    expect(await codesFor(PLAIN, message)).toEqual(result);
    expect(await codesFor(SHORTENED, message)).toEqual(result);
  });

  it.each(Object.entries(WAYS))('says that there is no repository: %s', async (_name, run) => {
    clone.mockRejectedValue(
      new Error("fatal: 'o/r@x/repo' does not appear to be a git repository")
    );

    const error = (await run(SHORTENED).catch((thrown: unknown) => thrown)) as Error;

    expect(error.message).toMatch(/^No Git repository at /);
    expect(`${error.message} ${String(error.cause)}`).not.toContain('r@x');
  });
});
