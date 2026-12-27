import { describe, expect, it, vi } from 'vitest';
import { validateRemoteAccess } from '../git-registry.js';

const listRemote = vi.hoisted(() => vi.fn());

vi.mock('simple-git', () => {
  const git = { listRemote, env: () => git };
  return { simpleGit: vi.fn(() => git) };
});

// The user part holds a `/`, so messages show the URL shortened and nothing of Git
const HIDDEN = 'https://user:pa/ss@git.example.com/org/repo';

describe('an error of Git for a URL which messages show shortened', () => {
  it.each([
    ['fatal: repository not found', 'repository not found'],
    ['fatal: Authentication failed for url', 'Authentication failed'],
    ['Permission denied (publickey)', 'Authentication failed'],
    ["fatal: 'repo' does not appear to be a git repository", 'repository not found'],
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
