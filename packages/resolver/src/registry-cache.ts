import { createHash, scryptSync } from 'node:crypto';
import { mkdir, stat, writeFile, readFile, lstat } from 'node:fs/promises';
import { join, resolve, relative } from 'node:path';
import { assertSafeRepoUrl, cacheIdentity } from './git-url-utils.js';
import { countText, isEditorWork } from './editor-limits.js';
import { MAX_SMALL_FILE_BYTES, readBoundedRegularFile } from './regular-file.js';

interface CacheMeta {
  commit: string;
  cachedAt: number;
}

/**
 * Validate that a path component does not contain traversal segments
 * that could escape the cache root.
 */
function validatePathComponent(component: string, label: string): void {
  if (component.includes('..')) {
    throw new Error(`Invalid ${label}: contains parent directory traversal (..)`);
  }
  if (component.startsWith('/')) {
    throw new Error(`Invalid ${label}: absolute paths are not allowed`);
  }
}

/** A name which is the same on every file system. Windows keeps names such as `con` for devices. */
const PLAIN_NAME =
  /^(?!(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$))[a-z0-9](?:[a-z0-9._-]*[a-z0-9_-])?$/;

/**
 * The folder name of a version or of a part of an address. A version with `/` would lie in the
 * folder of another one, and `Main` would be `main` on macOS and Windows, so such a name gets a
 * key. No plain name has the `+` before the key.
 */
function folderName(name: string): string {
  if (PLAIN_NAME.test(name)) return name;
  const readable = name
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '-')
    // `aux.` is a device on Windows, whatever comes behind it.
    .replace(/^([a-z]{3}\d?)\./, '$1-')
    .slice(0, 40);
  return `${readable}+${createHash('sha256').update(name).digest('hex').slice(0, 16)}`;
}

/**
 * A repository URL as a cache path. Credentials in the URL are left out, and a
 * short key for them keeps one account's entries from any other URL.
 */
function cacheName(repoUrl: string): string {
  const { url, accountKey } = cacheIdentity(repoUrl);
  assertSafeRepoUrl(url);
  const address = url.replace(/^(https?:\/\/|git@|git:\/\/)/, '');
  const path = address.replace(':', '/');
  // A repository of another depth than host/owner/repo could lie in the checkout of another
  // one, so it gets a folder of its own.
  // Outside the scp form, a `:` is a port, which must not read like a path part.
  const plain = url.startsWith('git@') || address === path;
  const hostOwnerRepo =
    plain && !/^(?:_nested|file)\//i.test(path) && /^[^/]+\/[^/]+\/[^/]+\/?$/.test(path);
  // The address still tells a port from a path part.
  const hashed = plain ? path : address;
  const [host = '', ...ownerRepo] = path.split('/').filter(Boolean);
  const name = hostOwnerRepo
    ? [host.toLowerCase(), ...ownerRepo].map(folderName).join('/')
    : `_nested/${createHash('sha256').update(hashed).digest('hex').slice(0, 16)}`;
  return accountKey ? `_${accountKey}/${name}` : name;
}

const tagListFiles = new Map<string, string>();

/** The file name of a tag list: a key, so every repository has its own and its length is fixed. */
function tagListFile(repoUrl: string): string {
  const { url, accountKey = '' } = cacheIdentity(repoUrl);
  const identity = `${accountKey} ${url}`;
  let file = tagListFiles.get(identity);
  if (file === undefined) {
    file = `${scryptSync(identity, 'promptscript-tags', 16).toString('hex')}.json`;
    tagListFiles.set(identity, file);
  }
  return file;
}

/** The file which the cache writes into the folder of each checkout. */
export const CACHE_METADATA_FILE = '.prs-registry-meta.json';

/** Whether a folder is a complete checkout of the cache. */
export async function isRegistryCheckout(folder: string): Promise<boolean> {
  try {
    const metaPath = join(folder, CACHE_METADATA_FILE);
    // An editor does not look where a link leads
    await (isEditorWork() ? lstat(metaPath) : stat(metaPath));
    // Without its own Git data, the folder is no checkout of the repository.
    return (await lstat(join(folder, '.git'))).isDirectory();
  } catch {
    return false;
  }
}

/** The commit which the cache wrote down for a checkout. It does not look at the files. */
export async function readRecordedCommit(folder: string): Promise<string | undefined> {
  try {
    const text = await readCacheMetadata(folder);
    countText(join(folder, CACHE_METADATA_FILE), text);
    const meta: unknown = JSON.parse(text);
    if (typeof meta !== 'object' || meta === null || !('commit' in meta)) return undefined;
    return typeof meta.commit === 'string' ? meta.commit : undefined;
  } catch {
    return undefined;
  }
}

/** Record the commit of a checkout in its folder. */
export async function writeRegistryMeta(folder: string, commit: string): Promise<void> {
  const metaPath = join(folder, CACHE_METADATA_FILE);

  // Reject symlinks: a cloned repo could contain .prs-registry-meta.json as a
  // symlink to an arbitrary host path, causing this write to overwrite that target.
  try {
    const statResult = await lstat(metaPath);
    if (statResult.isSymbolicLink()) {
      throw new Error(
        `Refusing to write metadata: ${metaPath} is a symlink (possible supply-chain attack)`
      );
    }
  } catch (err) {
    // ENOENT is expected when no meta file exists yet
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
  }

  const meta: CacheMeta = { commit, cachedAt: Date.now() };
  await writeFile(metaPath, JSON.stringify(meta, null, 2));
}

/** The text of the metadata in a cached folder. */
async function readCacheMetadata(folder: string): Promise<string> {
  const path = join(folder, CACHE_METADATA_FILE);
  return (await readBoundedRegularFile(path, MAX_SMALL_FILE_BYTES, 'Cache metadata')).toString();
}

/**
 * Hierarchical cache for registry imports.
 * Layout: <baseDir>/checkouts/<host>/<owner>/<repo>/<folder of the version>/
 * Separate from the existing GitCacheManager flat hash cache.
 */
export class RegistryCache {
  constructor(private readonly baseDir: string) {}

  getCachePath(repoUrl: string, version: string): string {
    const normalized = cacheName(repoUrl);
    validatePathComponent(version, 'version');
    // The folders `registries` and `repositories` are not read: there, a version can lie in
    // the folder of another one.
    const result = join(this.baseDir, 'checkouts', normalized, folderName(version));
    // Verify the resolved path stays within baseDir
    const rel = relative(resolve(this.baseDir), resolve(result));
    if (rel.startsWith('..')) {
      throw new Error(`Path traversal detected: version "${version}" escapes cache root`);
    }
    return result;
  }

  async has(repoUrl: string, version: string): Promise<boolean> {
    try {
      return await isRegistryCheckout(this.getCachePath(repoUrl, version));
    } catch {
      return false;
    }
  }

  async set(repoUrl: string, version: string, commit: string): Promise<string> {
    const cachePath = this.getCachePath(repoUrl, version);
    await mkdir(cachePath, { recursive: true });
    await writeRegistryMeta(cachePath, commit);
    return cachePath;
  }

  async isStale(repoUrl: string, version: string, ttlMs: number): Promise<boolean> {
    // Tagged semver versions are never stale
    if (/^v?\d+\.\d+\.\d+/.test(version)) {
      return false;
    }
    try {
      const raw = await readCacheMetadata(this.getCachePath(repoUrl, version));
      const parsed: unknown = JSON.parse(raw);
      const meta = parsed as CacheMeta;
      return Date.now() - meta.cachedAt >= ttlMs;
    } catch {
      return true;
    }
  }

  async getMeta(repoUrl: string, version: string): Promise<CacheMeta | null> {
    try {
      const raw = await readCacheMetadata(this.getCachePath(repoUrl, version));
      const parsed: unknown = JSON.parse(raw);
      return parsed as CacheMeta;
    } catch {
      return null;
    }
  }

  /** Get cached tag list for a repo (for semver range resolution) */
  async getTagsMeta(repoUrl: string): Promise<{ tags: string[]; fetchedAt: number } | null> {
    try {
      const metaPath = join(this.baseDir, 'meta', tagListFile(repoUrl));
      const raw = await readFile(metaPath, 'utf-8');
      const parsed: unknown = JSON.parse(raw);
      return parsed as { tags: string[]; fetchedAt: number };
    } catch {
      return null;
    }
  }

  /** Cache tag list for a repo */
  async setTagsMeta(repoUrl: string, tags: string[]): Promise<void> {
    const metaDir = join(this.baseDir, 'meta');
    await mkdir(metaDir, { recursive: true });
    const metaPath = join(metaDir, tagListFile(repoUrl));
    await writeFile(metaPath, JSON.stringify({ tags, fetchedAt: Date.now() }, null, 2));
  }
}
