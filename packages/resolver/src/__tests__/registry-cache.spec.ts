import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { promises as fs } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { RegistryCache } from '../registry-cache.js';

const __filename = fileURLToPath(import.meta.url);
void __filename; // referenced to satisfy ESM pattern requirement

describe('RegistryCache', () => {
  let testBaseDir: string;
  let cache: RegistryCache;

  beforeEach(async () => {
    testBaseDir = join(
      tmpdir(),
      `prs-registry-cache-test-${Date.now()}-${Math.random().toString(36).slice(2)}`
    );
    await fs.mkdir(testBaseDir, { recursive: true });
    cache = new RegistryCache(testBaseDir);
  });

  afterEach(async () => {
    try {
      await fs.rm(testBaseDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup errors
    }
  });

  describe('the folder of a version', () => {
    const folderOf = (version: string): string => {
      const url = 'https://github.com/org/repo';
      return relative(dirname(cache.getCachePath(url, 'main')), cache.getCachePath(url, version));
    };

    it.each(['latest', 'main', 'v1.0.0', '1.0.0-rc.1', 'a_b', 'a'.repeat(40)])(
      'should have the name of the version: %s',
      (version) => {
        expect(folderOf(version)).toBe(version);
      }
    );

    it('should differ from the folder of each other version, also without letter case', () => {
      const versions = ['a/b', 'a-b', 'a/B', 'A/b', 'A-b', 'a%2fb', 'a+b', 'ä-b', 'a.', 'a'];
      const devices = ['con', 'CON', 'aux', 'aux.1', 'aux-1', 'com1', 'nul.txt'];
      const long = `feature/${'x'.repeat(300)}`;
      const folders = [...versions, ...devices, long, `${long}y`].map(folderOf);

      expect(new Set(folders.map((folder) => folder.toLowerCase())).size).toBe(folders.length);
      for (const folder of folders) {
        expect(folder).toMatch(/^[a-z0-9._+-]{1,60}$/);
        expect(folder).not.toMatch(/^(?:con|aux|com1|nul)(?:\.|$)/);
      }
    });

    it('should tell which version it is for', () => {
      expect(folderOf('release/1.0')).toMatch(/^release-1\.0\+[0-9a-f]{16}$/);
    });
  });

  describe('the folder of an address', () => {
    const folderOf = (url: string): string =>
      relative(join(testBaseDir, 'checkouts'), dirname(cache.getCachePath(url, 'main')));

    it.each([
      ['https://git.test/org/repo', 'https://git.test/Org/repo'],
      ['https://git.test/org/repo', 'https://git.test/org/Repo'],
      ['https://git.test/Org/repo', 'https://git.test/ORG/repo'],
      ['git@git.test:org/repo', 'git@git.test:Org/Repo'],
      ['https://git.test/org/repo', 'https://git.test/org./repo'],
      ['https://git.test/org/repo', 'https://git.test/org/repo.'],
      ['https://git.test/org/a%2Fb', 'https://git.test/org/a%2fb'],
      ['https://git.test/org/a%2Fb', 'https://git.test/org/a-2fb'],
      ['https://git.test/a/org/repo', 'https://git.test/a/Org/repo'],
    ])('should not be the same for %s and %s on any file system', (left, right) => {
      // macOS and Windows ignore the case, and Windows drops a dot at the end of a name.
      const seen = (url: string): string =>
        folderOf(url)
          .toLowerCase()
          .replace(/\.(?=[\\/]|$)/g, '');

      expect(seen(left)).not.toBe(seen(right));
    });

    it('should tell which repository it is for', () => {
      const [host, owner, repo] = folderOf('https://git.test/Org/My.Repo').split(sep);

      expect(host).toBe('git.test');
      expect(owner).toMatch(/^org\+[0-9a-f]{16}$/);
      expect(repo).toMatch(/^my\.repo\+[0-9a-f]{16}$/);
    });

    it('should be the same for each way to write the address of one repository', () => {
      const folders = [
        'https://git.test/Org/repo',
        'https://Git.Test/Org/repo',
        'https://git.test/Org/repo/',
        'http://git.test/Org/repo',
        'git@git.test:Org/repo',
        'git.test/Org/repo',
      ].map(folderOf);

      expect(new Set(folders).size).toBe(1);
    });

    it('should not be a device of Windows', () => {
      const [, owner, repo] = folderOf('https://git.test/con/aux.git').split(sep);

      expect(owner).toMatch(/^con\+[0-9a-f]{16}$/);
      expect(repo).toMatch(/^aux-git\+[0-9a-f]{16}$/);
    });
  });

  describe('getCachePath', () => {
    it('returns correct hierarchical path for https URL', () => {
      const result = cache.getCachePath('https://github.com/org/repo', 'v1.0.0');
      expect(result).toBe(join(testBaseDir, 'checkouts', 'github.com', 'org', 'repo', 'v1.0.0'));
    });

    it('returns correct hierarchical path for git@ URL', () => {
      const result = cache.getCachePath('git@github.com:org/repo', 'main');
      expect(result).toBe(join(testBaseDir, 'checkouts', 'github.com', 'org', 'repo', 'main'));
    });

    it('returns correct hierarchical path for http URL', () => {
      const result = cache.getCachePath('http://example.com/org/repo', 'develop');
      expect(result).toBe(join(testBaseDir, 'checkouts', 'example.com', 'org', 'repo', 'develop'));
    });
  });

  describe('credentials in the URL', () => {
    const withAccount = 'http://bot:pwsecret@127.0.0.1:7603/org/A.git';

    it.each([
      withAccount,
      'bot:pwsecret@127.0.0.1:7603/org/A.git',
      'bot:pwsecret=(,"@127.0.0.1:7603/org/A.git',
      'bot:pwsecret@gitlab/org/r',
    ])('are not part of the cache path of %s', (url) => {
      const result = cache.getCachePath(url, 'v1.0.0');

      expect(result).not.toContain('pwsecret');
      expect(result).not.toContain('bot:');
      expect(result).not.toContain(join('bot', 'pwsecret'));
      expect(result.startsWith(join(testBaseDir, 'checkouts'))).toBe(true);
    });

    it('keeps the content of one account away from a URL without it', async () => {
      await cache.set(withAccount, 'v1.0.0', 'abc');
      await fs.mkdir(join(cache.getCachePath(withAccount, 'v1.0.0'), '.git'));

      expect(await cache.has(withAccount, 'v1.0.0')).toBe(true);
      expect(await cache.has('http://127.0.0.1:7603/org/A.git', 'v1.0.0')).toBe(false);
      expect(await cache.has('http://bot:other@127.0.0.1:7603/org/A.git', 'v1.0.0')).toBe(false);
    });

    it('keeps them out of the tag list file name and apart from other accounts', async () => {
      await cache.setTagsMeta(withAccount, ['v1.0.0']);

      const files = await fs.readdir(join(testBaseDir, 'meta'));
      expect(files.join()).not.toContain('pwsecret');
      expect((await cache.getTagsMeta(withAccount))?.tags).toEqual(['v1.0.0']);
      expect(await cache.getTagsMeta('http://127.0.0.1:7603/org/A.git')).toBeNull();
    });
  });

  describe('has()', () => {
    it('returns false for empty cache', async () => {
      // Arrange
      const repoUrl = 'https://github.com/org/repo';
      const version = 'v1.0.0';

      // Act
      const result = await cache.has(repoUrl, version);

      // Assert
      expect(result).toBe(false);
    });

    it('returns true after set()', async () => {
      // Arrange
      const repoUrl = 'https://github.com/org/repo';
      const version = 'v1.0.0';
      await cache.set(repoUrl, version, 'abc123');
      await fs.mkdir(join(cache.getCachePath(repoUrl, version), '.git'));

      // Act
      const result = await cache.has(repoUrl, version);

      // Assert
      expect(result).toBe(true);
    });
  });

  describe('isStale()', () => {
    it('returns true for branch refs with TTL 0', async () => {
      // Arrange
      const repoUrl = 'https://github.com/org/repo';
      const version = 'main';
      await cache.set(repoUrl, version, 'abc123');

      // Act
      const result = await cache.isStale(repoUrl, version, 0);

      // Assert
      expect(result).toBe(true);
    });

    it('returns false for tagged semver versions (never stale)', async () => {
      // Arrange
      const repoUrl = 'https://github.com/org/repo';

      // Act & Assert: semver with v prefix
      expect(await cache.isStale(repoUrl, 'v1.0.0', 0)).toBe(false);
      // Act & Assert: semver without v prefix
      expect(await cache.isStale(repoUrl, '2.3.4', 0)).toBe(false);
      // Act & Assert: semver with pre-release suffix
      expect(await cache.isStale(repoUrl, 'v1.2.3-beta.1', 0)).toBe(false);
    });

    it('returns false for branch ref within TTL', async () => {
      // Arrange
      const repoUrl = 'https://github.com/org/repo';
      const version = 'main';
      await cache.set(repoUrl, version, 'abc123');

      // Act — large TTL so it cannot be stale
      const result = await cache.isStale(repoUrl, version, 60_000);

      // Assert
      expect(result).toBe(false);
    });

    it('returns true for missing cache entry', async () => {
      // Arrange / Act / Assert
      expect(await cache.isStale('https://github.com/org/missing', 'main', 60_000)).toBe(true);
    });
  });

  describe('getMeta()', () => {
    it('returns null for missing entries', async () => {
      // Arrange / Act
      const result = await cache.getMeta('https://github.com/org/missing', 'v1.0.0');

      // Assert
      expect(result).toBeNull();
    });

    it('returns correct data after set()', async () => {
      // Arrange
      const repoUrl = 'https://github.com/org/repo';
      const version = 'v1.0.0';
      const commit = 'deadbeef';
      const before = Date.now();
      await cache.set(repoUrl, version, commit);
      const after = Date.now();

      // Act
      const meta = await cache.getMeta(repoUrl, version);

      // Assert
      expect(meta).not.toBeNull();
      expect(meta?.commit).toBe(commit);
      expect(meta?.cachedAt).toBeGreaterThanOrEqual(before);
      expect(meta?.cachedAt).toBeLessThanOrEqual(after);
    });
  });

  describe('path traversal prevention', () => {
    it('rejects version with .. segments in getCachePath', () => {
      expect(() => cache.getCachePath('https://github.com/org/repo', '../../etc')).toThrow(
        /traversal|invalid/i
      );
    });

    it('rejects version with embedded .. in getCachePath', () => {
      expect(() => cache.getCachePath('https://github.com/org/repo', 'foo/../../bar')).toThrow(
        /traversal|invalid/i
      );
    });

    it('rejects version with absolute path in getCachePath', () => {
      expect(() => cache.getCachePath('https://github.com/org/repo', '/etc/passwd')).toThrow(
        /traversal|invalid|absolute/i
      );
    });

    it('accepts normal semver versions in getCachePath', () => {
      expect(() => cache.getCachePath('https://github.com/org/repo', 'v1.0.0')).not.toThrow();
      expect(() => cache.getCachePath('https://github.com/org/repo', 'latest')).not.toThrow();
      expect(() => cache.getCachePath('https://github.com/org/repo', 'main')).not.toThrow();
    });

    it('rejects repoUrl with path traversal segments in getCachePath', () => {
      // The version is valid, but the repoUrl contains .. that escapes cache root
      expect(() => cache.getCachePath('https://../../etc/passwd', 'v1.0.0')).toThrow(/traversal/i);
    });
  });

  describe('symlink metadata protection', () => {
    it('rejects writing metadata when .prs-registry-meta.json is a symlink', async () => {
      const repoUrl = 'https://github.com/org/repo';
      const version = 'v1.0.0';
      const cachePath = cache.getCachePath(repoUrl, version);
      await fs.mkdir(cachePath, { recursive: true });

      const targetFile = join(testBaseDir, 'target.txt');
      await fs.writeFile(targetFile, 'original');
      const metaPath = join(cachePath, '.prs-registry-meta.json');
      await fs.symlink(targetFile, metaPath);

      await expect(cache.set(repoUrl, version, 'abc123')).rejects.toThrow(/symlink/i);
      expect(await fs.readFile(targetFile, 'utf-8')).toBe('original');
    });
  });

  describe('getTagsMeta()', () => {
    it('returns null for uncached repo', async () => {
      // Arrange / Act
      const result = await cache.getTagsMeta('https://github.com/org/repo');

      // Assert
      expect(result).toBeNull();
    });
  });

  describe('setTagsMeta() + getTagsMeta()', () => {
    it('roundtrip works correctly', async () => {
      // Arrange
      const repoUrl = 'https://github.com/org/repo';
      const tags = ['v1.0.0', 'v1.1.0', 'v2.0.0'];
      const before = Date.now();

      // Act
      await cache.setTagsMeta(repoUrl, tags);
      const result = await cache.getTagsMeta(repoUrl);
      const after = Date.now();

      // Assert
      expect(result).not.toBeNull();
      expect(result?.tags).toEqual(tags);
      expect(result?.fetchedAt).toBeGreaterThanOrEqual(before);
      expect(result?.fetchedAt).toBeLessThanOrEqual(after);
    });

    it.each([
      ['https://host.example/a-b/c', 'https://host.example/a/b-c'],
      ['https://host.example/a/b%2Fc', 'https://host.example/a/b/c'],
      ['https://host.example:8443/o/r', 'https://host.example/8443/o/r'],
      ['https://host.example/o/R', 'https://host.example/o/r'],
    ])('keeps the tags of %s and %s apart', async (first, second) => {
      // Arrange
      await cache.setTagsMeta(first, ['v9.0.0']);

      // Act
      const before = await cache.getTagsMeta(second);
      await cache.setTagsMeta(second, ['v1.0.0']);

      // Assert
      expect(before).toBeNull();
      expect((await cache.getTagsMeta(first))?.tags).toEqual(['v9.0.0']);
      expect((await cache.getTagsMeta(second))?.tags).toEqual(['v1.0.0']);
    });

    it('keeps the tags of a long address with many groups', async () => {
      // Arrange
      const repoUrl = `https://host.example/${'group/'.repeat(60)}repo`;

      // Act
      await cache.setTagsMeta(repoUrl, ['v1.0.0']);

      // Assert
      expect((await cache.getTagsMeta(repoUrl))?.tags).toEqual(['v1.0.0']);
    });

    it('does not read a tag list under the file name of an older version', async () => {
      // Arrange
      await fs.mkdir(join(testBaseDir, 'meta'), { recursive: true });
      await fs.writeFile(
        join(testBaseDir, 'meta', 'host.example-a-b-c.json'),
        JSON.stringify({ tags: ['v9.0.0'], fetchedAt: Date.now() })
      );

      // Act
      const result = await cache.getTagsMeta('https://host.example/a/b-c');

      // Assert
      expect(result).toBeNull();
    });

    it('overwrites existing tag meta on second call', async () => {
      // Arrange
      const repoUrl = 'https://github.com/org/repo';
      await cache.setTagsMeta(repoUrl, ['v1.0.0']);

      // Act
      await cache.setTagsMeta(repoUrl, ['v1.0.0', 'v2.0.0']);
      const result = await cache.getTagsMeta(repoUrl);

      // Assert
      expect(result?.tags).toEqual(['v1.0.0', 'v2.0.0']);
    });
  });
});
