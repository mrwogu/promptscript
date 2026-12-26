import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GitRegistry } from '../git-registry.js';
import { assertLinksStayInRepository } from '../repository-files.js';

describe.skipIf(process.platform === 'win32')('links of a Git registry checkout', () => {
  let folder: string;
  let checkout: string;

  async function write(path: string, content: string): Promise<void> {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, content, 'utf-8');
  }

  async function link(path: string, target: string): Promise<void> {
    await mkdir(dirname(path), { recursive: true });
    await symlink(target, path);
  }

  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'prs-checkout-links-'));
    checkout = join(folder, 'checkout');
    await write(join(folder, 'outside', 'secret.prs'), 'secret');
    await write(join(checkout, '.git', 'config'), 'secret');
    await write(join(checkout, '@team', 'base.prs'), 'base');
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await rm(folder, { recursive: true, force: true });
  });

  function registry(): GitRegistry {
    const git = new GitRegistry({ url: 'https://example.invalid/r.git' });
    vi.spyOn(git as unknown as { ensureCloned: () => Promise<string> }, 'ensureCloned')
      // The checkout is made by the test
      .mockResolvedValue(checkout);
    return git;
  }

  it.each([
    ['a file outside', '@team/x.prs', '../../outside/secret.prs'],
    ['a folder outside', '@other', '../outside'],
    ['Git data', '@team/x.prs', '../.git/config'],
    [
      'a file outside, in a folder named like Git data',
      '@team/git~2/x.md',
      '../../../outside/secret.prs',
    ],
    [
      'a file outside, in .promptscript-git',
      '@team/.promptscript-git/x.md',
      '../../../outside/secret.prs',
    ],
  ])('should refuse a checkout with a link to %s', async (_name, path, target) => {
    await link(join(checkout, path), target);

    await expect(assertLinksStayInRepository(checkout)).rejects.toThrow(
      `${join(path)} links outside the repository`
    );
  });

  it.each([
    '../../cache/other/x.prs',
    '/nothing/x.prs',
    '../../nothing',
    '../.git/nothing',
    'folder/../nothing',
    '../@team/../../nothing',
  ])('should refuse a link to %s, which can appear later', async (target) => {
    await link(join(checkout, '@team', 'later.prs'), target);

    await expect(assertLinksStayInRepository(checkout)).rejects.toThrow(
      'links outside the repository'
    );
  });

  it.each(['../missing.prs', '../@other/missing.prs', './missing.prs', '..//@team/x/y.prs'])(
    'should accept a link to %s, which stays inside',
    async (target) => {
      await link(join(checkout, '@team', 'later.prs'), target);

      await expect(assertLinksStayInRepository(checkout)).resolves.toBeUndefined();
    }
  );

  it('should not read a `..` after a linked folder by its text', async () => {
    await link(join(checkout, 'deep', 'a', 'top'), '../..');
    await link(join(checkout, 'y.prs'), 'deep/a/top/../other/x.prs');

    await expect(assertLinksStayInRepository(checkout)).rejects.toThrow('y.prs links outside');
  });

  it('should refuse the second of two links without a target', async () => {
    await link(join(checkout, '@team', 'first'), 'missing');
    await link(join(checkout, '@team', 'second.prs'), 'first/../../x.prs');

    await expect(assertLinksStayInRepository(checkout)).rejects.toThrow('second.prs links');
  });

  it('should accept links inside the repository and links without a target', async () => {
    await link(join(checkout, '@team', 'alias.prs'), 'base.prs');
    await link(join(checkout, '@alias'), '@team');
    await link(join(checkout, 'root'), '.');
    await link(join(checkout, 'broken'), 'nothing');

    await expect(assertLinksStayInRepository(checkout)).resolves.toBeUndefined();
  });

  it.each([
    ['@team/x', '@team/x.prs', '../../outside/secret.prs'],
    ['@other/secret', '@other', '../outside'],
  ])('should not fetch %s through a link which leaves', async (request, path, target) => {
    await link(join(checkout, path), target);

    await expect(registry().fetch(request)).rejects.toThrow('links outside the repository');
  });

  it('should fetch a file behind a link inside the repository', async () => {
    await link(join(checkout, '@team', 'alias.prs'), 'base.prs');

    await expect(registry().fetch('@team/alias')).resolves.toBe('base');
  });

  it('should not list a folder outside the repository', async () => {
    await link(join(checkout, '@other'), '../outside');

    await expect(registry().list('@other')).resolves.toEqual([]);
  });
});
