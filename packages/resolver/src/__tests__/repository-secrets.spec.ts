import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { simpleGit } from 'simple-git';

const hashInputs = vi.hoisted((): string[] => []);

vi.mock('node:crypto', async (importOriginal) => {
  const crypto = await importOriginal<typeof import('node:crypto')>();
  return {
    ...crypto,
    createHash: (algorithm: string) => {
      const hash = crypto.createHash(algorithm);
      const update = hash.update.bind(hash);
      hash.update = (data: string | NodeJS.ArrayBufferView) => {
        hashInputs.push(String(data));
        return update(data as string);
      };
      return hash;
    },
  };
});

import { GitRegistry, validateRemoteAccess } from '../git-registry.js';
import {
  assertSafeRepoUrl,
  getCacheKey,
  redactRepoUrl,
  repositoryAddress,
  secretParts,
} from '../git-url-utils.js';
import { lockRepositoryUrl } from '../lock-credentials.js';
import { RegistryCache } from '../registry-cache.js';

/** Each address, with "pw" and "secret" where a password, a token or a query value stands. */
const accepted = [
  'https://bot:pwsecret@h.test/o/r',
  'https://bot:pwsecret@h.test/g/o/r',
  'https://pwsecret@h.test/g/o/r',
  'bot:pwsecret@h.test/g/o/r',
  'pwsecret@h.test/g/o/r',
  'ssh://bot:pwsecret@h.test/g/o/r',
  'https://bot:pw@secret@h.test/g/o/r',
  'https://bot:pw%2Fsecret@h.test/g/o/r',
  'https://bot:12/pwsecret@h.test/g/o/r',
  'https://pw/secret@h.test/g/o/r',
  'https://bot:pw@secret/x@h.test/g/o/r',
  'https://h.test/g/o/r?token=pwsecret',
  'https://h.test/g/o/r?private_token=pwsecret',
  'https://h.test/g/o/r?jwt=pwsecret',
  'https://h.test/g/o/r?sig=pwsecret',
  'https://h.test/g/o/r?sig=pw/secret',
  'https://h.test/g/o/r?sig=pw//secret',
  'https://h.test/g/o/r?sig=pw%2F%2Fsecret',
  'https://h.test/g/o/r?sig=pw//x@secret',
  'https://h.test/g/o/r?jwt=pw@secret',
  'https://h.test/g/o/r?jwt=pw@secret/x',
  'https://h.test/g/o/r?a=pw&b=secret',
  'https://h.test/g/o/r?pwsecret',
  'https://h.test/g/o/r?secretpw==',
  'https://h.test/g/o/r#pwsecret',
  'https://h.test/o/r?jwt=pwsecret',
  'ssh://bot@h.test/g/o/r?jwt=pwsecret',
  'bot@h.test:g/o/r?jwt=pwsecret',
  'git@pw:secret@h.test/g/o/r',
  ' https://bot:pwsecret@h.test/g/o/r',
  'http://bot:pwsecret@h.test:80/o/r',
  'git://bot:pwsecret@h.test/g/o/r',
];

const refused = [
  'https://bot:pw/secret@h.test/g/o/r',
  'https://bot:pw#secret@h.test/g/o/r',
  'https://bot:pw?secret@h.test/g/o/r',
  'https://pw#secret@h.test/g/o/r',
  'https://pw?secret@h.test/g/o/r',
  'ssh://bot:pw/secret@h.test/g/o/r',
  'https://bot:pw//secret@h.test/o/r',
  'https://pw//secret@h.test/g/o/r',
  'https://bot:pw//x//secret@h.test/g/o/r',
  'https://bot://pwsecret@h.test/g/o/r',
  'ssh://bot:pw//secret@h.test/g/o/r',
  'git://pw//secret@h.test/g/o/r',
  'bot:pw//secret@h.test/g/o/r',
  'pw//secret@h.test/g/o/r',
  'http::https://bot:pw//secret@h.test/g/o/r',
  'bot:pw?x//secret@h.test/g/o/r',
  'git@bot:pwsecret@h.test:o/r',
  'Git@bot:pwsecret@h.test:o/r',
  'bot:pwsecret@h.test:o/r',
  'git@bot:pw/secret@h.test:o/r',
  'git@bot:pw?secret@h.test:o/r',
  'git@bot:pw#secret@h.test:o/r',
  'git@bot:pw@secret@h.test:o/r',
  ' git@bot:pwsecret@h.test:o/r',
  ' https://bot:pw/secret@h.test/g/o/r',
];

/** The folder of an ordinary address, which must never change without a reason. */
const ordinary: Array<[string, string]> = [
  ['https://h.test/o/r', 'h.test/o/r'],
  ['https://github.com/o/r.git', 'github.com/o/r.git'],
  ['https://h.test/g/o/r', '_nested/d18ffd030089b4d1'],
  ['https://h.test:8443/o/r', '_nested/edb436b89f2eae2c'],
  ['http://h.test/x', '_nested/d7b038730703cc6f'],
  ['git@h.test:o/r', 'h.test/o/r'],
  ['git@h.test:g/o/r', '_nested/d18ffd030089b4d1'],
  ['bot@h.test:g/o/r', '_nested/017f13dff3d0e447'],
  ['ssh://git@h.test/o/r', '_nested/4f5f35471fe5404b'],
  ['ssh://bot@h.test/g/o/r', '_nested/fce7632e5155ba70'],
  ['ssh://git@h.test:22/o/r', '_nested/762d50ab322d1e60'],
  ['git://h.test/g/o/r', '_nested/d18ffd030089b4d1'],
  ['file:///srv/repo.git', '_nested/bf1a20dac3d6fddd'],
  ['file:///srv/c#/repo', '_nested/ceb8709225012ccc'],
  ['h.test/o/r', 'h.test/o/r'],
  ['git@h.test:@scope/x', 'h.test/-scope+68858fe4015a2ab7/x'],
  ['https://h.test/@scope/x', 'h.test/-scope+68858fe4015a2ab7/x'],
  ['https://h.test/o/r@v1', 'h.test/o/r-v1+2e3ed2f7401ea6f6'],
];

const cache = new RegistryCache('/cache');
const folderOf = (url: string): string => cache.getCachePath(url, 'v1.0.0');

afterEach(() => {
  hashInputs.length = 0;
});

describe('an address with a password, a token or a query value', () => {
  it.each(accepted)('keeps the secret of %s out of hashes, folders and messages', async (url) => {
    const folder = folderOf(url);
    const key = getCacheKey(url, 'main');
    await cache.getTagsMeta(url);

    expect([...hashInputs, folder, key, redactRepoUrl(url)].join('\n')).not.toMatch(/pw|secret/);
  });

  // Every new address takes a slow hash, which can pass the default limit on a loaded runner
  it('has a folder and a key of its own', { timeout: 60_000 }, () => {
    const others = accepted.map((url) => url.replace(/secret/, 'other'));
    const urls = [...accepted, ...others];
    // An address without `https://` is the same repository as with it
    const repositories = new Set(urls.map(repositoryAddress));
    const plain = new Set(ordinary.map(([url]) => folderOf(url)));

    const folders = urls.map(folderOf);

    expect(new Set(folders).size).toBe(repositories.size);
    expect(new Set(urls.map((url) => getCacheKey(url, 'main'))).size).toBe(repositories.size);
    expect(folders.filter((folder) => plain.has(folder))).toEqual([]);
  });

  it.each(refused)('is refused before it gets a folder: %s', (url) => {
    for (const use of [folderOf, (value: string) => getCacheKey(value, 'main')]) {
      expect(() => use(url)).toThrow(/^Invalid Git repository URL(?!.*(?:pw|secret))/);
    }
    expect(hashInputs).toEqual([]);
    expect(redactRepoUrl(url)).not.toMatch(/pw|secret/);
  });
});

describe('an ordinary address', () => {
  it.each(ordinary)('keeps the folder of %s', (url, folder) => {
    expect(folderOf(url)).toBe(join('/cache', 'checkouts', folder, 'v1.0.0'));
  });
});

describe('a login before the user of the scp form', () => {
  // SSH connects to h.test here, with all before the last `@` as the user
  it.each(['git@pwsecret@h.test:g/o/r', 'bot@pwsecret@h.test:o/r'])(
    'is in no hash, no folder, no message and no lockfile: %s',
    (url) => {
      const names = [folderOf(url), getCacheKey(url, 'main')];
      const texts = [redactRepoUrl(url), lockRepositoryUrl(url)];

      expect([...hashInputs, ...names, ...texts].join('\n')).not.toMatch(/pw|secret/);
      expect(folderOf(url)).not.toBe(folderOf(url.replace('secret', 'other')));
      expect(redactRepoUrl(url)).toMatch(/^(?:git|bot)@h\.test:(?:g\/)?o\/r$/);
      // Git can repeat a part of the address
      expect(secretParts(url)).toContainEqual(['pwsecret@', '']);
    }
  );

  it.each(['git@h.test:o/r', 'git@h.test:@scope/x', 'git@h.test:o/r@v1'])(
    'is not seen in %s',
    (url) => {
      expect(redactRepoUrl(url)).toBe(url);
    }
  );
});

describe('a part of an address which could move a path', () => {
  it.each(['https://h.test/o/r?sig=a//b', 'h.test/o/r?sig=a%2F%2Fb', 'git@h.test:o/r?sig=a//b'])(
    'may stand in the query of %s',
    (url) => {
      expect(() => assertSafeRepoUrl(url)).not.toThrow();
    }
  );

  it.each([
    'https://h.test/o//r?sig=a',
    'https://h.test/o/../r?sig=a',
    'https://h.test/o/r?sig=a\nb',
    'file:///srv/a?/../r',
  ])('is refused in %j', (url) => {
    expect(() => assertSafeRepoUrl(url)).toThrow('path traversal');
  });
});

describe('the names of a query', () => {
  it.each([
    ['https://h.test/o/r?jwt=pwsecret&ref=pw', 'https://h.test/o/r?jwt=***&ref=***'],
    ['https://h.test/o/r?pwsecret', 'https://h.test/o/r?***'],
    ['https://h.test/o/r?', 'https://h.test/o/r?'],
    ['https://h.test/o/r?a=1#pw', 'https://h.test/o/r?a=***#***'],
    ['git@h.test:o/c#lib', 'git@h.test:o/c#lib'],
    ['file:///srv/c#/what?=x', 'file:///srv/c#/what?=x'],
  ])('stay in a message: %s', (url, expected) => {
    expect(redactRepoUrl(url)).toBe(expected);
  });
});

describe('an error about an address which Git cannot reach', () => {
  // Nothing listens on this port, so Git fails at once and repeats the address.
  const host = '127.0.0.1:1';

  it.each([
    `http://${host}/o/r?jwt=pwsecret`,
    `http://bot:pwsecret@${host}/o/r?sig=pwsecret`,
    `http://bot:pw@secret.invalid/x@${host}/o/r`,
  ])('does not show the secret of %s', async (url) => {
    const folder = await mkdtemp(join(tmpdir(), 'prs-address-'));
    const cloning = new GitRegistry({ url }).cloneAtTag(url, 'v1.0.0', join(folder, 'clone'));

    const error = await cloning.then(
      () => undefined,
      (reason: Error) => reason
    );
    const probe = await validateRemoteAccess(url);
    await rm(folder, { recursive: true, force: true });

    expect(error?.message).toMatch(/^(?:Failed to clone|Authentication failed)/);
    expect(probe.accessible).toBe(false);
    // The random name of the folder can hold "pw"
    const shown = `${error?.message}\n${probe.error}`.replaceAll(folder, '');
    expect(shown).not.toMatch(/pw|secret/);
  });
});

describe('an error of Git which names the address in another form', () => {
  let folder = '';

  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'prs-rewritten-'));
    vi.stubEnv('GIT_CONFIG_GLOBAL', join(folder, '.gitconfig'));
    // Nothing listens on this port, so Git fails at once and repeats the rewritten address.
    await writeFile(
      join(folder, '.gitconfig'),
      '[url "http://127.0.0.1:1/mirror/"]\n  insteadOf = https://\n'
    );
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(folder, { recursive: true, force: true });
  });

  it.each([
    'https://h.invalid/o/r?jwt=pwsecret',
    'https://h.invalid/o/r?jwt=pwsecret&ref=pw',
    'https://h.invalid/o/r?secretpw==',
    'https://h.invalid/o/r?jwt=%zzpwsecret',
    'https://bot:pwsecret@h.invalid/o/r',
    'https://bot:pw%2Fsecret@h.invalid/o/r',
    'https://pwsecret@h.invalid/o/r',
    'https://bot:pw@secret/x@h.invalid/o/r',
  ])('does not show the secret of %s', async (url) => {
    const registry = new GitRegistry({ url });
    const clone = join(folder, 'clone');
    await simpleGit(folder).init(['clone']);
    await simpleGit(clone).addRemote('origin', url);
    const reasonOf = (work: Promise<unknown>): Promise<string> =>
      work.then(
        () => 'no error',
        // The first lines of a stack repeat the message, the others name files
        (reason: Error) => `${reason.message}\n${reason.stack?.replaceAll(/^ +at .*$/gm, '')}`
      );

    const messages = [
      await reasonOf(registry.cloneAtTag(url, 'v1.0.0', join(folder, 'other'))),
      await reasonOf(registry.listTags(url)),
      await reasonOf(registry.checkoutCommit(clone, 'a'.repeat(40))),
      (await validateRemoteAccess(url)).error,
      (await validateRemoteAccess(url, 'a'.repeat(40))).error,
    ];

    expect(messages).not.toContain(undefined);
    expect(messages.join('\n')).toContain('127.0.0.1');
    // The random name of the folder can hold "pw"
    const shown = messages.join('\n').replaceAll(folder, '');
    expect(shown).not.toMatch(/no error|pw|secret/);
  });
});
