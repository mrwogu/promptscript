import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { assertLinksStayInRepository } from '../repository-files.js';

describe.skipIf(process.platform === 'win32')('links of a checkout without a target', () => {
  let folder: string;
  let checkout: string;

  async function link(path: string, target: string): Promise<void> {
    await mkdir(dirname(path), { recursive: true });
    await symlink(target, path);
  }

  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'prs-checkout-links-'));
    checkout = join(folder, 'checkout');
    for (const file of [join(checkout, '.git', 'config'), join(checkout, '@team', 'base.prs')]) {
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, 'x', 'utf-8');
    }
  });

  afterEach(async () => {
    await rm(folder, { recursive: true, force: true });
  });

  it.each([
    '../../cache/other/x.prs',
    '/nothing/x.prs',
    '../../nothing',
    '../.git/nothing',
    '../.GIT/nothing',
    'folder/../nothing',
    '../@team/../../nothing',
  ])('refuses a link to %s, which can appear later', async (target) => {
    await link(join(checkout, '@team', 'later.prs'), target);

    await expect(
      assertLinksStayInRepository(checkout, 'https://u:p@example.invalid/r.git')
    ).rejects.toThrow(
      'later.prs links outside the repository. Registry: https://example.invalid/r.git'
    );
  });

  it.each(['../missing.prs', '../@other/missing.prs', './missing.prs', '..//@team/x/y.prs'])(
    'accepts a link to %s, which stays inside',
    async (target) => {
      await link(join(checkout, '@team', 'later.prs'), target);

      await expect(assertLinksStayInRepository(checkout)).resolves.toBeUndefined();
    }
  );

  it('does not read a `..` after a linked folder by its text', async () => {
    await link(join(checkout, 'deep', 'a', 'top'), '../..');
    await link(join(checkout, 'y.prs'), 'deep/a/top/../other/x.prs');

    await expect(assertLinksStayInRepository(checkout)).rejects.toThrow('y.prs links outside');
  });

  it('refuses the second of two links without a target', async () => {
    await link(join(checkout, '@team', 'first'), 'missing');
    await link(join(checkout, '@team', 'second.prs'), 'first/../../x.prs');

    await expect(assertLinksStayInRepository(checkout)).rejects.toThrow('second.prs links');
  });

  it('accepts live links inside and refuses one to a file outside', async () => {
    await link(join(checkout, '@team', 'alias.prs'), 'base.prs');
    await link(join(checkout, 'root'), '.');
    await expect(assertLinksStayInRepository(checkout)).resolves.toBeUndefined();

    await writeFile(join(folder, 'secret.prs'), 'x', 'utf-8');
    await link(join(checkout, '@team', 'x.prs'), '../../secret.prs');
    await expect(assertLinksStayInRepository(checkout)).rejects.toThrow('x.prs links outside');
  });
});
