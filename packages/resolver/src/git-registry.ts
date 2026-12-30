/**
 * Git-based registry implementation.
 *
 * Fetches PromptScript files from Git repositories with:
 * - Lazy cloning (on first use)
 * - Local caching with TTL
 * - Support for branches, tags, and commits
 * - Authentication via token or SSH
 * - Version-tagged paths (@org/package@v1.0.0)
 *
 * @packageDocumentation
 */

import { existsSync, promises as fs, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import type { SimpleGit, SimpleGitOptions } from 'simple-git';
import { GitError, simpleGit } from 'simple-git';
import { FileNotFoundError, isGitTimeoutError } from '@promptscript/core';
import type { Registry } from './registry.js';
import { GitCacheManager } from './git-cache-manager.js';
import { secretForms, withoutSecrets } from './git-secrets.js';
import { isRepositoryTarget, LinkRefusedError } from './repository-files.js';
import type { RegistryCache } from './registry-cache.js';
import {
  normalizeGitUrl,
  parseVersionedPath,
  redactMessage,
  redactRepoUrl,
} from './git-url-utils.js';

/** 24-hour TTL for cached tag lists */
const TAGS_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

/** Default maximum wall-clock time for a Git operation. */
export const DEFAULT_GIT_TIMEOUT_MS = 60_000;

/**
 * Environment variable that overrides the default Git operation timeout.
 * Useful when a registry clone needs more than the default 60 seconds
 * (e.g. large monorepo registries). See issue #455.
 */
export const GIT_TIMEOUT_ENV_VAR = 'PROMPTSCRIPT_GIT_TIMEOUT';

/** Semver tag pattern: optional "v" prefix followed by major.minor.patch */
const SEMVER_TAG_RE = /^v?\d+\.\d+\.\d+/;

/** Read a positive finite timeout (ms) from PROMPTSCRIPT_GIT_TIMEOUT. */
function envGitTimeout(): number | undefined {
  const raw = process.env[GIT_TIMEOUT_ENV_VAR];
  if (raw === undefined || raw.trim() === '') {
    return undefined;
  }
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function normalizeGitTimeout(timeout: number | undefined): number {
  if (timeout !== undefined && Number.isFinite(timeout) && timeout > 0) {
    return timeout;
  }
  const fromEnv = envGitTimeout();
  if (fromEnv !== undefined) {
    return fromEnv;
  }
  return DEFAULT_GIT_TIMEOUT_MS;
}

/**
 * Detect clone failures caused by partial-clone or sparse flags that the
 * server or the local Git version does not support. These are safe to retry
 * with a plain shallow clone.
 */
function isPartialCloneUnsupported(error: Error): boolean {
  const message = error.message.toLowerCase();
  return (
    message.includes('filtering not recognized') ||
    message.includes('does not support filtering') ||
    message.includes('invalid filter') ||
    message.includes('filter is not supported') ||
    /unknown (option|switch)[`' ]*(sparse|filter)/.test(message)
  );
}

/**
 * Authentication options for Git registry.
 */
export interface GitAuthOptions {
  /** Authentication type */
  type: 'token' | 'ssh';
  /** Personal access token (for token auth) */
  token?: string;
  /** Environment variable containing the token */
  tokenEnvVar?: string;
  /** Path to SSH key (for SSH auth, defaults to ~/.ssh/id_rsa) */
  sshKeyPath?: string;
}

/**
 * Options for GitRegistry.
 */
export interface GitRegistryOptions {
  /** Git repository URL */
  url: string;
  /**
   * Fallback Git URL to try when the primary `url` fails with an auth error.
   * Useful when the registry references an HTTPS URL but the user authenticates
   * via SSH (or vice versa).
   */
  fallbackUrl?: string;
  /** Git ref to checkout (branch/tag/commit). Defaults to 'main' */
  ref?: string;
  /** Subdirectory within the repository to use as registry root */
  path?: string;
  /** Cache directory override */
  cacheDir?: string;
  /** Authentication options */
  auth?: GitAuthOptions;
  /** Cache configuration */
  cache?: {
    /** Whether caching is enabled. Defaults to true */
    enabled?: boolean;
    /** Cache TTL in milliseconds. Defaults to 1 hour */
    ttl?: number;
  };
  /** Request timeout in milliseconds for Git operations. Defaults to 60000 (1 minute) */
  timeout?: number;
}

/**
 * A message without the credentials of the URLs it is about, such as Git's own
 * error text. Each of them is removed exactly, then every other URL.
 */
function redactAbout(message: string, ...urls: string[]): string {
  return redactMessage(
    urls.reduce(
      (text, url) => (url ? text.replaceAll(url, () => redactRepoUrl(url)) : text),
      message
    ),
    ...urls
  );
}

/**
 * Rewrites the text of every failed Git command, so no error which is made from it names a
 * secret of these URLs or the token, or a URL which Git prints.
 */
function withoutGitSecrets(
  addresses: readonly string[],
  token?: string
): NonNullable<SimpleGitOptions['errors']> {
  const secrets = secretForms(addresses, token);
  return (error, result) => {
    if (!error) return error;
    const text = error instanceof Error ? error.message : error.toString('utf-8');
    const all = text || Buffer.concat([...result.stdErr, ...result.stdOut]).toString('utf-8');
    return withoutSecrets(Buffer.from(all), addresses, secrets);
  };
}

/** The errors of redirects which are written here. A server can write the same words. */
const redirectErrors = new WeakSet<Error>();

/** A login in an http(s) address. Git itself sends it on to where a redirect leads. */
const ADDRESS_LOGIN = /^(https?:\/\/)[^/?#]*@/i;

/** The keys of the config which turns redirects off, for simple-git to allow them. */
const REDIRECT_CONFIG = ['http.followRedirects', 'http.*.followRedirects'];

/** The same HTTP URL with `.git`, or `undefined` when there is nothing to add. */
function dotGitUrl(url: string): string | undefined {
  let end = url.length;
  while (url[end - 1] === '/') end--;
  const path = url.slice(0, end);
  const hasPath = /^https?:\/\/[^/?#]+\/[^?#]+$/i.test(path);
  return !hasPath || path.endsWith('.git') ? undefined : `${path}.git`;
}

/**
 * Whether Git may not follow a redirect of an address. This is the one rule for every Git call.
 * `withToken` are the addresses which get the token of the config.
 */
function mustNotRedirect(address: string, withToken: readonly string[]): boolean {
  return ADDRESS_LOGIN.test(address) || withToken.includes(address);
}

/**
 * The Git config which turns redirects off for the addresses which may not follow one. None of
 * the entries holds a login or the token.
 */
function noRedirectEntries(
  addresses: readonly string[],
  withToken: readonly string[] = []
): [string, string][] {
  const plain = [...addresses, ...withToken]
    .filter((address) => mustNotRedirect(address, withToken))
    .map((address) => address.replace(ADDRESS_LOGIN, '$1'));
  const urls = new Set([...plain, ...plain.map((url) => dotGitUrl(url) ?? url)]);
  const keys = [...urls].map((url) => `http.${url}.followRedirects`);
  // For a spelling which no key of the address matches. Not for the login of a fallback
  // alone, as it would hold the redirects of the first address too.
  if (ADDRESS_LOGIN.test(addresses[0] ?? '')) keys.push('http.followRedirects');
  return keys.map((key) => [key, 'false']);
}

/**
 * The same entries for `-c`, as Git before 2.31 does not read the variables. Arguments show
 * in the process list, so this is only for entries without a secret.
 */
function configArguments(entries: readonly [string, string][]): string[] {
  // Git ends the name at the first "=", and fails on what is left of such a key
  return entries.filter(([key]) => !key.includes('=')).map(([key, value]) => `${key}=${value}`);
}

/** Give Git config in the variables of its environment. */
function setConfigVariables(git: SimpleGit, entries: readonly [string, string][]): void {
  if (entries.length === 0) return;
  git.env('GIT_CONFIG_COUNT', String(entries.length));
  for (const [index, [key, value]] of entries.entries()) {
    git.env(`GIT_CONFIG_KEY_${index}`, key);
    git.env(`GIT_CONFIG_VALUE_${index}`, value);
  }
}

/** The names of the variables of `setConfigVariables`, for simple-git to allow them. */
function configVariableNames(count: number): string[] {
  if (count === 0) return [];
  const names = Array.from({ length: count }, (_, index) => [
    `GIT_CONFIG_KEY_${index}`,
    `GIT_CONFIG_VALUE_${index}`,
  ]);
  return ['GIT_CONFIG_COUNT', ...names.flat()];
}

/** The addresses of the remotes of a clone, none when there is no clone. */
function remoteAddresses(folder: string): string[] {
  let config: string;
  try {
    config = readFileSync(join(folder, '.git', 'config'), 'utf-8');
  } catch {
    return [];
  }
  // Line by line, as a long row of spaces takes quadratic time in one pass over the whole text
  return config.split(/[\r\n]+/).flatMap((line) => {
    // Git quotes a value with `#` or `;`
    return /^\s*url\s*=\s*"?([^\s"]+)/.exec(line)?.slice(1) ?? [];
  });
}

/** A clear error for a redirect that Git did not follow, else `undefined`. */
function redirectExplanation(
  stdErr: Buffer[],
  addresses: readonly string[],
  secret: 'token' | 'login'
): Error | undefined {
  const text = Buffer.concat(stdErr).toString('utf-8');
  const status = /(?:returned error: |RPC failed; HTTP )(30[12378])\b/.exec(text)?.[1];
  if (!status) return undefined;
  // Name the address which Git asked, such as the fallback one
  const [first = ''] = addresses;
  const shown = text.replace(/(https?:\/\/)[^/?#\s']*@/gi, '$1');
  const address =
    addresses.find((url) => shown.includes(`'${url.replace(ADDRESS_LOGIN, '$1')}/`)) ?? first;
  const error = new GitError(
    undefined,
    `The registry URL ${redactRepoUrl(address)} answers with a redirect (HTTP ${status}). ` +
      `Redirects are not followed, so that the ${secret} stays on this URL. Set the registry URL ` +
      'to the address it redirects to'
  );
  redirectErrors.add(error);
  return error;
}

/** Also true for an error which was made from a redirect error. */
function isRedirectError(error: unknown): boolean {
  return error instanceof Error && (redirectErrors.has(error) || isRedirectError(error.cause));
}

/** Ask again with `.git` when the server redirects the URL without it. */
async function followingDotGit<T>(url: string, run: (url: string) => Promise<T>): Promise<T> {
  try {
    return await run(url);
  } catch (error) {
    const retryUrl = dotGitUrl(url);
    if (!retryUrl || !isRedirectError(error)) throw error;
    try {
      return await run(retryUrl);
    } catch (retryError) {
      const missing =
        retryError instanceof Error && /repository .* not found/i.test(retryError.message);
      if (isRedirectError(retryError) || missing) throw error;
      throw retryError;
    }
  }
}

/**
 * Git clone error.
 */
export class GitCloneError extends Error {
  override readonly cause?: Error;

  constructor(
    message: string,
    public readonly url: string,
    cause?: Error
  ) {
    super(message, { cause });
    this.name = 'GitCloneError';
    this.cause = cause;
  }
}

/**
 * Git authentication error.
 */
export class GitAuthError extends Error {
  override readonly cause?: Error;

  constructor(
    message: string,
    public readonly url: string,
    cause?: Error
  ) {
    super(message, { cause });
    this.name = 'GitAuthError';
    this.cause = cause;
  }
}

/**
 * Git ref not found error.
 */
export class GitRefNotFoundError extends Error {
  constructor(
    public readonly ref: string,
    public readonly url: string
  ) {
    super(`Git ref not found: ${ref} in ${redactRepoUrl(url)}`);
    this.name = 'GitRefNotFoundError';
  }
}

/**
 * Git-based registry implementation.
 */
export class GitRegistry implements Registry {
  private readonly url: string;
  private readonly transportUrl: string;
  private readonly originalUrl: string;
  private readonly fallbackUrl: string | undefined;
  private readonly defaultRef: string;
  private readonly subPath: string;
  private readonly auth?: GitAuthOptions;
  private readonly cacheEnabled: boolean;
  private readonly timeout: number;
  private readonly cacheManager: GitCacheManager;
  private initialized = false;

  constructor(options: GitRegistryOptions) {
    this.originalUrl = options.url;
    this.url = normalizeGitUrl(options.url);
    this.transportUrl =
      options.url.startsWith('git@') || /^[a-z][a-z\d+.-]*:\/\//i.test(options.url)
        ? options.url
        : this.url;
    this.fallbackUrl = options.fallbackUrl;
    this.defaultRef = options.ref ?? 'main';
    this.subPath = options.path ?? '';
    this.auth = options.auth;
    this.cacheEnabled = options.cache?.enabled ?? true;
    this.timeout = normalizeGitTimeout(options.timeout);
    this.cacheManager = new GitCacheManager({
      cacheDir: options.cacheDir,
      ttl: options.cache?.ttl,
    });
  }

  /**
   * Fetch the content of a file from the registry.
   *
   * @param path - Path to the file (may include version tag)
   * @returns File content as string
   * @throws FileNotFoundError if the file doesn't exist
   * @throws GitCloneError if cloning fails
   * @throws GitRefNotFoundError if the ref doesn't exist
   */
  async fetch(path: string): Promise<string> {
    const { path: basePath, version } = parseVersionedPath(path);
    const ref = version ?? this.defaultRef;

    // Ensure repository is cloned and up-to-date
    const repoPath = await this.ensureCloned(ref);

    // Build full file path
    const filePath = this.resolveFilePath(repoPath, basePath);

    // Check if file exists
    if (!existsSync(filePath)) {
      throw new FileNotFoundError(path);
    }

    if (!(await this.isInRepository(filePath, repoPath))) {
      throw new LinkRefusedError(path, this.url);
    }

    // Read and return content
    return fs.readFile(filePath, 'utf-8');
  }

  /**
   * Check if a file exists in the registry.
   *
   * @param path - Path to check (may include version tag)
   * @returns True if the file exists
   */
  async exists(path: string): Promise<boolean> {
    try {
      const { path: basePath, version } = parseVersionedPath(path);
      const ref = version ?? this.defaultRef;

      const repoPath = await this.ensureCloned(ref);
      const filePath = this.resolveFilePath(repoPath, basePath);

      return existsSync(filePath);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      if (isGitTimeoutError(error)) {
        throw createGitTimeoutError(this.url, this.timeout, error);
      }
      if (isRedirectError(error)) throw error;
      return false;
    }
  }

  /**
   * List files in a directory.
   *
   * @param path - Directory path (may include version tag)
   * @returns Array of file/directory names
   */
  async list(path: string): Promise<string[]> {
    try {
      const { path: basePath, version } = parseVersionedPath(path);
      const ref = version ?? this.defaultRef;

      const repoPath = await this.ensureCloned(ref);
      const dirPath = this.resolveDirectoryPath(repoPath, basePath);

      if (!existsSync(dirPath) || !(await this.isInRepository(dirPath, repoPath))) {
        return [];
      }

      const entries = await fs.readdir(dirPath, { withFileTypes: true });
      return entries.map((e) => (e.isDirectory() ? `${e.name}/` : e.name));
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      if (isGitTimeoutError(error)) {
        throw createGitTimeoutError(this.url, this.timeout, error);
      }
      if (isRedirectError(error)) throw error;
      return [];
    }
  }

  /**
   * Force refresh the cache for a specific ref.
   *
   * @param ref - Git ref to refresh (defaults to defaultRef)
   */
  async refresh(ref?: string): Promise<void> {
    const targetRef = ref ?? this.defaultRef;
    await this.cacheManager.remove(this.url, targetRef);
    await this.ensureCloned(targetRef);
  }

  /**
   * Checkout a specific commit in an already-cloned repository.
   * Used to enforce lockfile pinning: after cloning at a tag/branch,
   * checkout the exact commit recorded in the lockfile.
   *
   * @param targetDir - Path to the cloned repository
   * @param commit - Commit hash to checkout
   */
  async checkoutCommit(targetDir: string, commit: string): Promise<void> {
    const git = this.createGit(targetDir);
    try {
      await git.raw(['config', 'core.autocrlf', 'false']);
      await git.raw(['config', 'core.eol', 'lf']);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      if (isGitTimeoutError(error)) {
        throw createGitTimeoutError(this.url, this.timeout, error);
      }
      throw this.redacted(err);
    }

    try {
      await git.fetch(['origin', commit, '--depth=1']);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      if (isGitTimeoutError(error)) {
        throw createGitTimeoutError(this.url, this.timeout, error);
      }

      // Commit may not be directly fetchable (shallow clone); try unshallow
      try {
        await git.fetch(['--unshallow']);
      } catch (unshallowErr) {
        const error =
          unshallowErr instanceof Error ? unshallowErr : new Error(String(unshallowErr));
        if (isGitTimeoutError(error)) {
          throw createGitTimeoutError(this.url, this.timeout, error);
        }

        // If unshallow fails, try a full fetch
        try {
          await git.fetch(['origin']);
        } catch (fullFetchErr) {
          const error =
            fullFetchErr instanceof Error ? fullFetchErr : new Error(String(fullFetchErr));
          if (isGitTimeoutError(error)) {
            throw createGitTimeoutError(this.url, this.timeout, error);
          }
          throw this.redacted(fullFetchErr);
        }
      }
    }
    try {
      await git.checkout(commit);
      await git.reset(['--hard', commit]);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      if (isGitTimeoutError(error)) {
        throw createGitTimeoutError(this.url, this.timeout, error);
      }
      throw this.redacted(err);
    }
  }

  /** Remove clone transport metadata before a repository is vendored. */
  async removeRemote(targetDir: string): Promise<void> {
    try {
      await this.createGit(targetDir).raw(['remote', 'remove', 'origin']);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      if (isGitTimeoutError(error)) {
        throw createGitTimeoutError(this.url, this.timeout, error);
      }
      throw this.redacted(err);
    }
  }

  /**
   * Get the current commit hash for a ref.
   *
   * @param ref - Git ref (defaults to defaultRef)
   * @returns Commit hash
   */
  async getCommitHash(ref?: string): Promise<string> {
    const targetRef = ref ?? this.defaultRef;
    const repoPath = await this.ensureCloned(targetRef);

    const git = this.createGit(repoPath);
    try {
      const result = await git.revparse(['HEAD']);
      return result.trim();
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      if (isGitTimeoutError(error)) {
        throw createGitTimeoutError(this.url, this.timeout, error);
      }
      throw this.redacted(err);
    }
  }

  /**
   * Clone a repo at a specific Git tag (shallow, depth=1).
   * When a `fallbackRepoUrl` is provided, auth errors trigger an automatic
   * retry with the fallback URL.
   *
   * @param repoUrl - Repository URL to clone
   * @param tag - Git tag to check out, or undefined for the default branch
   * @param targetDir - Directory to clone into
   * @param fallbackRepoUrl - Optional fallback URL to try on auth failure
   * @param sparsePath - Optional subdirectory to limit the checkout to.
   *   Uses `--filter=blob:none --sparse` + `sparse-checkout` so only the
   *   blobs for that subdirectory are fetched. Falls back to a plain
   *   shallow clone when the server does not support partial clones.
   */
  async cloneAtTag(
    repoUrl: string,
    tag: string | undefined,
    targetDir: string,
    fallbackRepoUrl?: string,
    sparsePath?: string
  ): Promise<void> {
    if (existsSync(targetDir)) {
      await fs.rm(targetDir, { recursive: true, force: true });
    }
    await fs.mkdir(targetDir, { recursive: true });

    const cloneUrl = this.auth ? this.transportUrl : repoUrl;
    const git = this.createGit(undefined, cloneUrl, fallbackRepoUrl);
    try {
      await followingDotGit(cloneUrl, (url) =>
        this.performClone(git, url, targetDir, tag, sparsePath)
      );
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      if (isGitTimeoutError(error)) {
        throw createGitTimeoutError(repoUrl, this.timeout, error);
      }
      if (tag && this.isRefError(error)) {
        throw new GitRefNotFoundError(tag, repoUrl);
      }
      if (this.isAccessError(error)) {
        if (fallbackRepoUrl) {
          try {
            await followingDotGit(fallbackRepoUrl, (url) =>
              this.performClone(git, url, targetDir, tag, sparsePath)
            );
            return;
          } catch (fallbackErr) {
            throw this.classifyFallbackCloneError(
              repoUrl,
              fallbackRepoUrl,
              fallbackErr,
              tag,
              'clone'
            );
          }
        }
        throw new GitAuthError(
          `Authentication failed for ${redactRepoUrl(repoUrl)}`,
          repoUrl,
          error
        );
      }
      throw new GitCloneError(
        `Failed to clone ${redactRepoUrl(repoUrl)} at ${tag ?? 'default branch'}: ${error.message}`,
        repoUrl,
        error
      );
    }
  }

  /**
   * Clone shallow, optionally partial (`--filter=blob:none --sparse`) with a
   * sparse-checkout cone of `sparsePath`. Retries without the partial-clone
   * flags when the server or local Git does not support them.
   */
  private async performClone(
    git: SimpleGit,
    url: string,
    targetDir: string,
    tag: string | undefined,
    sparsePath: string | undefined
  ): Promise<void> {
    const tagOptions = tag ? ['--branch=' + tag, '--single-branch'] : [];
    const baseOptions = ['--depth=1', ...tagOptions];

    if (!sparsePath) {
      await git.clone(url, targetDir, baseOptions);
      return;
    }

    try {
      await git.clone(url, targetDir, [...baseOptions, '--filter=blob:none', '--sparse']);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      if (!isPartialCloneUnsupported(error)) {
        throw error;
      }
      // Server or Git version lacks partial clone support; retry plain.
      if (existsSync(targetDir)) {
        await fs.rm(targetDir, { recursive: true, force: true });
      }
      await fs.mkdir(targetDir, { recursive: true });
      await git.clone(url, targetDir, baseOptions);
      return;
    }

    const repoGit = this.createGit(targetDir);
    await repoGit.raw(['sparse-checkout', 'set', sparsePath]);
  }

  /**
   * Check whether the checkout at `targetDir` uses sparse-checkout.
   */
  async isSparseCheckout(targetDir: string): Promise<boolean> {
    const git = this.createGit(targetDir);
    try {
      const out = await git.raw(['config', 'core.sparseCheckout']);
      return out.trim() === 'true';
    } catch {
      return false;
    }
  }

  /**
   * Disable sparse-checkout, materializing the full working tree.
   * Used when a root-level import needs the whole repository but the
   * cached clone is partial.
   */
  async disableSparseCheckout(targetDir: string): Promise<void> {
    try {
      await this.createGit(targetDir).raw(['sparse-checkout', 'disable']);
    } catch (err) {
      this.throwIfGitTimeout(err);
      throw this.redacted(err instanceof Error ? err : new Error(String(err)));
    }
  }

  /**
   * A raw Git error without credentials. Git can name the URL with its user
   * name, which may be a token, and callers print the message.
   */
  private redacted(err: unknown, url: string = this.url): unknown {
    if (err instanceof Error) {
      err.message = redactAbout(err.message, url, this.transportUrl);
      if (err.stack) err.stack = redactAbout(err.stack, url, this.transportUrl);
    }
    return err;
  }

  /** Convert a raw Git error into a GitCloneError when it is a timeout. */
  private throwIfGitTimeout(err: unknown): void {
    const error = err instanceof Error ? err : new Error(String(err));
    if (isGitTimeoutError(error)) {
      throw createGitTimeoutError(this.url, this.timeout, error);
    }
  }

  /**
   * Add paths to an existing sparse checkout so their blobs are fetched
   * on demand. Used when a cached partial clone needs a subdirectory that
   * the original cone did not cover.
   */
  async addSparsePaths(targetDir: string, paths: readonly string[]): Promise<void> {
    const extra = paths.filter((p) => p.length > 0 && p !== '.');
    if (extra.length === 0) {
      return;
    }
    const git = this.createGit(targetDir);
    try {
      await git.raw(['sparse-checkout', 'add', ...extra]);
    } catch (addError) {
      const original = addError instanceof Error ? addError : new Error(String(addError));
      // Git < 2.26 has no `add` subcommand; emulate it with list + set.
      try {
        const listed = await git.raw(['sparse-checkout', 'list']);
        const current = listed
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean);
        await git.raw(['sparse-checkout', 'set', ...new Set([...current, ...extra])]);
      } catch (setErr) {
        this.throwIfGitTimeout(setErr);
        throw this.redacted(original);
      }
    }
  }

  /**
   * List all semver tags from a remote repo.
   * Results are cached via RegistryCache to avoid repeated ls-remote calls.
   *
   * @param repoUrl - Repository URL
   * @param cache - Optional RegistryCache (24-hour TTL for tag lists)
   * @returns Sorted semver tag strings
   */
  async listTags(repoUrl: string, cache?: RegistryCache): Promise<string[]> {
    // Check cache first
    if (cache) {
      const cached = await cache.getTagsMeta(repoUrl);
      if (cached && Date.now() - cached.fetchedAt < TAGS_CACHE_TTL_MS) {
        return cached.tags;
      }
    }

    const address = this.auth ? this.transportUrl : repoUrl;
    const git = this.createGit(undefined, address);
    let raw: string;
    try {
      raw = await followingDotGit(address, (url) => git.listRemote(['--tags', url]));
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      if (isGitTimeoutError(error)) {
        throw createGitTimeoutError(repoUrl, this.timeout, error);
      }
      throw this.redacted(err, repoUrl);
    }

    // Parse "abc123\trefs/tags/v1.0.0" lines; strip peeled tag suffixes (^{})
    const tags = [
      ...new Set(
        raw
          .split('\n')
          .map((line) => line.split('\t')[1]?.trim() ?? '')
          .filter((ref) => ref.startsWith('refs/tags/') && !ref.endsWith('^{}'))
          .map((ref) => ref.replace('refs/tags/', ''))
          .filter((tag) => SEMVER_TAG_RE.test(tag))
      ),
    ];

    if (cache) {
      await cache.setTagsMeta(repoUrl, tags);
    }

    return tags;
  }

  /**
   * Resolve a semver range against available tags from a remote repo.
   *
   * @param repoUrl - Repository URL
   * @param range - One or more semver ranges that the resolved tag must satisfy
   * @param cache - Optional RegistryCache passed through to listTags
   * @returns Best-matching tag string, or null if no tag satisfies the range
   */
  async resolveVersion(
    repoUrl: string,
    range: string | string[],
    cache?: RegistryCache
  ): Promise<string | null> {
    const tags = await this.listTags(repoUrl, cache);
    return maxSatisfying(tags, range);
  }

  /**
   * Clone with sparse checkout — only fetch the requested path within the repo.
   * When a `fallbackRepoUrl` is provided, auth errors trigger an automatic
   * retry with the fallback URL.
   *
   * @param repoUrl - Repository URL
   * @param ref - Git ref (branch, tag, or commit)
   * @param targetDir - Directory to clone into
   * @param sparsePath - Subdirectory path to include in the sparse checkout
   * @param fallbackRepoUrl - Optional fallback URL to try on auth failure
   */
  async cloneSparse(
    repoUrl: string,
    ref: string,
    targetDir: string,
    sparsePath: string,
    fallbackRepoUrl?: string
  ): Promise<void> {
    if (existsSync(targetDir)) {
      await fs.rm(targetDir, { recursive: true, force: true });
    }
    await fs.mkdir(targetDir, { recursive: true });

    const cloneUrl = this.auth ? this.transportUrl : repoUrl;
    const git = this.createGit(undefined, cloneUrl, fallbackRepoUrl);
    try {
      await followingDotGit(cloneUrl, (url) =>
        this.performClone(git, url, targetDir, ref, sparsePath)
      );
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      if (isGitTimeoutError(error)) {
        throw createGitTimeoutError(repoUrl, this.timeout, error);
      }
      if (this.isAccessError(error) && fallbackRepoUrl) {
        try {
          await followingDotGit(fallbackRepoUrl, (url) =>
            this.performClone(git, url, targetDir, ref, sparsePath)
          );
          return;
        } catch (fallbackErr) {
          throw this.classifyFallbackCloneError(
            repoUrl,
            fallbackRepoUrl,
            fallbackErr,
            ref,
            'sparse-clone'
          );
        }
      }
      if (this.isRefError(error)) {
        throw new GitRefNotFoundError(ref, repoUrl);
      }
      if (this.isAuthError(error)) {
        throw new GitAuthError(
          `Authentication failed for ${redactRepoUrl(repoUrl)}`,
          repoUrl,
          error
        );
      }
      throw new GitCloneError(
        `Failed to sparse-clone ${redactRepoUrl(repoUrl)} at ${ref}: ${error.message}`,
        repoUrl,
        error
      );
    }
  }

  /**
   * Classify an error from the fallback clone attempt shared by
   * `cloneAtTag` and `cloneSparse`: timeout, auth, or a plain clone failure.
   */
  private classifyFallbackCloneError(
    repoUrl: string,
    fallbackRepoUrl: string,
    err: unknown,
    ref: string | undefined,
    action: string
  ): Error {
    const fbError = err instanceof Error ? err : new Error(String(err));
    if (isGitTimeoutError(fbError)) {
      return createGitTimeoutError(fallbackRepoUrl, this.timeout, fbError);
    }
    if (this.isAccessError(fbError)) {
      return new GitAuthError(
        `Authentication failed for both ${redactRepoUrl(repoUrl)} and fallback ${redactRepoUrl(fallbackRepoUrl)}`,
        fallbackRepoUrl,
        fbError
      );
    }
    return new GitCloneError(
      `Failed to ${action} ${redactRepoUrl(fallbackRepoUrl)} at ${ref ?? 'default branch'}: ${fbError.message}`,
      fallbackRepoUrl,
      fbError
    );
  }

  /**
   * Ensure the repository is cloned and at the correct ref.
   */
  private async ensureCloned(ref: string): Promise<string> {
    // Check if we have a valid cache
    if (this.cacheEnabled) {
      const entry = await this.cacheManager.get(this.url, ref);

      if (entry && !entry.isStale) {
        return entry.path;
      }

      // If cache exists but is stale, try to update it
      if (entry) {
        try {
          await this.fetchUpdates(entry.path, ref);
          const commitHash = await this.getCurrentCommit(entry.path);
          await this.cacheManager.touch(this.url, ref, commitHash);
          return entry.path;
        } catch (err) {
          if (err instanceof Error && isGitTimeoutError(err)) {
            throw err;
          }
          // If fetch fails, try a fresh clone
          await this.cacheManager.remove(this.url, ref);
        }
      }
    }

    // Clone fresh
    const cachePath = this.cacheManager.getCachePath(this.url, ref);
    await this.clone(cachePath, ref);

    // Update cache metadata
    const commitHash = await this.getCurrentCommit(cachePath);
    await this.cacheManager.set(this.url, ref, commitHash);

    return cachePath;
  }

  /**
   * Clone the repository to the specified path.
   * When a `fallbackUrl` is configured, auth errors trigger an automatic
   * retry with the fallback URL.
   */
  private async clone(targetPath: string, ref: string): Promise<void> {
    // Remove existing directory if present
    if (existsSync(targetPath)) {
      await fs.rm(targetPath, { recursive: true, force: true });
    }

    // Create parent directory
    await fs.mkdir(targetPath, { recursive: true });

    const cloneUrl = this.transportUrl;
    const git = this.createGit();

    try {
      // Clone with shallow depth for efficiency
      await followingDotGit(cloneUrl, (url) =>
        git.clone(url, targetPath, ['--depth=1', `--branch=${ref}`, '--single-branch'])
      );
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));

      if (isGitTimeoutError(error)) {
        throw createGitTimeoutError(this.url, this.timeout, error);
      }

      // Check if ref doesn't exist first (more specific than auth errors)
      // A "branch not found" can sometimes look like an auth error to git
      if (this.isRefError(error)) {
        // Try cloning without branch specification and checkout afterward
        try {
          await followingDotGit(cloneUrl, (url) => git.clone(url, targetPath, ['--depth=1']));
          const repoGit = this.createGit(targetPath);
          await repoGit.fetch(['origin', ref, '--depth=1']);
          await repoGit.checkout(ref);
        } catch (fetchErr) {
          const fetchError = fetchErr instanceof Error ? fetchErr : new Error(String(fetchErr));
          if (isGitTimeoutError(fetchError)) {
            throw createGitTimeoutError(this.url, this.timeout, fetchError);
          }
          if (this.isRefError(fetchError)) {
            throw new GitRefNotFoundError(ref, this.url);
          }
          throw new GitCloneError(
            `Failed to clone repository: ${fetchError.message}`,
            this.url,
            fetchError
          );
        }
        return;
      }

      // Check if it's an auth error — try fallback URL if available
      if (this.isAccessError(error)) {
        if (this.fallbackUrl) {
          try {
            await this.cloneWithUrl(this.fallbackUrl, targetPath, ref, git);
            return;
          } catch (fallbackErr) {
            const fbError =
              fallbackErr instanceof Error ? fallbackErr : new Error(String(fallbackErr));
            // If fallback also fails with auth error, throw combined message
            if (this.isAccessError(fbError)) {
              throw new GitAuthError(
                `Authentication failed for both ${redactRepoUrl(this.url)} and fallback ${redactRepoUrl(this.fallbackUrl)}`,
                this.fallbackUrl,
                fbError
              );
            }
            // Re-throw non-auth fallback errors as-is
            throw fbError;
          }
        }
        throw new GitAuthError(
          `Authentication failed for ${redactRepoUrl(this.url)}`,
          this.url,
          error
        );
      }

      throw new GitCloneError(`Failed to clone repository: ${error.message}`, this.url, error);
    }
  }

  /**
   * Clone using a specific URL (used for fallback attempts).
   * Handles both branch-specific and fallback-to-full-clone strategies.
   */
  private async cloneWithUrl(
    url: string,
    targetPath: string,
    ref: string,
    git: SimpleGit
  ): Promise<void> {
    if (existsSync(targetPath)) {
      await fs.rm(targetPath, { recursive: true, force: true });
    }
    await fs.mkdir(targetPath, { recursive: true });

    try {
      await followingDotGit(url, (address) =>
        git.clone(address, targetPath, ['--depth=1', `--branch=${ref}`, '--single-branch'])
      );
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      if (isGitTimeoutError(error)) {
        throw createGitTimeoutError(url, this.timeout, error);
      }
      if (this.isRefError(error)) {
        try {
          await followingDotGit(url, (address) => git.clone(address, targetPath, ['--depth=1']));
          const repoGit = this.createGit(targetPath);
          await repoGit.fetch(['origin', ref, '--depth=1']);
          await repoGit.checkout(ref);
        } catch (fetchErr) {
          const fetchError = fetchErr instanceof Error ? fetchErr : new Error(String(fetchErr));
          if (isGitTimeoutError(fetchError)) {
            throw createGitTimeoutError(url, this.timeout, fetchError);
          }
          if (this.isRefError(fetchError)) {
            throw new GitRefNotFoundError(ref, url);
          }
          throw new GitCloneError(
            `Failed to clone repository: ${fetchError.message}`,
            url,
            fetchError
          );
        }
        return;
      }
      throw new GitCloneError(`Failed to clone repository: ${error.message}`, url, error);
    }
  }

  /**
   * Fetch updates for an existing clone.
   */
  private async fetchUpdates(repoPath: string, ref: string): Promise<void> {
    const git = this.createGit(repoPath);

    try {
      await git.fetch(['origin', ref, '--depth=1']);
      await git.checkout(ref);
      await git.reset(['--hard', `origin/${ref}`]);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      if (isGitTimeoutError(error)) {
        throw createGitTimeoutError(this.url, this.timeout, error);
      }

      // If ref is a tag or commit, try direct checkout
      if (this.isRefError(error)) {
        try {
          await git.fetch(['origin', '--tags', '--depth=1']);
          await git.checkout(ref);
          return;
        } catch (fallbackErr) {
          const error = fallbackErr instanceof Error ? fallbackErr : new Error(String(fallbackErr));
          if (isGitTimeoutError(error)) {
            throw createGitTimeoutError(this.url, this.timeout, error);
          }
          throw new GitRefNotFoundError(ref, this.url);
        }
      }

      throw this.redacted(error);
    }
  }

  /**
   * Get the current commit hash of a repository.
   */
  private async getCurrentCommit(repoPath: string): Promise<string> {
    const git = this.createGit(repoPath);
    try {
      const result = await git.revparse(['HEAD']);
      return result.trim();
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      if (isGitTimeoutError(error)) {
        throw createGitTimeoutError(this.url, this.timeout, error);
      }
      throw this.redacted(err);
    }
  }

  /**
   * Resolve the authentication token.
   */
  private resolveToken(): string | undefined {
    if (this.auth?.token) {
      // YAML gives a number for an unquoted token of digits
      return String(this.auth.token);
    }

    if (this.auth?.tokenEnvVar) {
      return process.env[this.auth.tokenEnvVar];
    }

    return undefined;
  }

  /**
   * Create a simple-git instance.
   */
  private createGit(baseDir?: string, ...addresses: (string | undefined)[]): SimpleGit {
    const options: Partial<SimpleGitOptions> = {
      timeout: {
        block: this.timeout,
        stdErr: false,
        stdOut: false,
      },
    };

    if (baseDir) {
      options.baseDir = baseDir;
    }

    const token = this.auth?.type === 'token' ? this.resolveToken() : undefined;
    // Not limited to an SSH registry URL: a fallback URL, and the origin of a
    // clone made from it, can be SSH. Git ignores the command over HTTPS.
    const sshKeyPath = this.auth?.type === 'ssh' ? this.auth.sshKeyPath : undefined;

    // simple-git rejects GIT_* variables set with env() unless they are
    // allowed here, and the config count and ssh command also need their
    // unsafe flag.
    // The addresses which this client can ask, the one for a message first
    const asked = [
      ...addresses,
      this.transportUrl,
      this.originalUrl,
      this.fallbackUrl,
      ...(baseDir ? remoteAddresses(baseDir) : []),
    ].filter((address): address is string => Boolean(address));
    // Git requests the transport URL, which can lack the ".git" of the normalized
    // one. `url` can stay http:// and then the token goes over http to it.
    const withToken = token
      ? [this.url, this.transportUrl].filter((url) => url === this.url || /^https:\/\//i.test(url))
      : [];
    const noRedirect = noRedirectEntries(asked, withToken);
    const entries: [string, string][] = [...noRedirect];
    if (token) {
      const login = Buffer.from(`${token}:`).toString('base64');
      const header = `Authorization: Basic ${login}`;
      // And the ".git" form, for the retry after a redirect
      const urls = [this.url, dotGitUrl(this.url)].filter((url): url is string => Boolean(url));
      entries.unshift(...urls.map((url): [string, string] => [`http.${url}.extraHeader`, header]));
    }

    const allowEnvironment = ['GIT_TERMINAL_PROMPT', ...configVariableNames(entries.length)];
    if (sshKeyPath) {
      allowEnvironment.push('GIT_SSH_COMMAND');
    }
    options.allowEnvironment = allowEnvironment;
    options.unsafe = {
      allowUnsafeConfigEnvCount: entries.length > 0,
      allowUnsafeSshCommand: Boolean(sshKeyPath),
    };

    const hideSecrets = withoutGitSecrets([this.url, ...asked], token);
    options.errors = hideSecrets;
    if (noRedirect.length > 0) {
      options.config = configArguments(noRedirect);
      options.allowConfig = REDIRECT_CONFIG;
      options.errors = (error, result) =>
        (error && redirectExplanation(result.stdErr, asked, token ? 'token' : 'login')) ||
        hideSecrets(error, result);
    }

    const git = simpleGit(options);

    // Prevent interactive credential prompts from hanging indefinitely.
    // Without these, git may invoke a GUI credential helper (e.g., GCM on
    // Windows) or wait on stdin, blocking the process forever in a
    // non-interactive CLI context. See issue #320.
    git.env('GIT_TERMINAL_PROMPT', '0');
    git.env('GCM_INTERACTIVE', 'never');

    setConfigVariables(git, entries);

    if (sshKeyPath) {
      const keyPath = sshKeyPath.replaceAll("'", String.raw`'\''`);
      git.env('GIT_SSH_COMMAND', `ssh -i '${keyPath}'`);
    }

    return git;
  }

  /** Whether a path, after all links, is still in the repository and not in Git data. */
  private async isInRepository(path: string, repoPath: string): Promise<boolean> {
    const [target, root] = await Promise.all([fs.realpath(path), fs.realpath(repoPath)]);
    return target === root || isRepositoryTarget(target, root);
  }

  /**
   * Resolve a file path within the repository.
   *
   * Note: The @ prefix is preserved as it's part of the directory name
   * (e.g., @core/base.prs lives in a directory literally named "@core")
   */
  private resolveFilePath(repoPath: string, relativePath: string): string {
    let cleanPath = relativePath;

    // Add .prs extension if not present and path doesn't end with /
    if (!cleanPath.endsWith('.prs') && !cleanPath.endsWith('.md') && !cleanPath.endsWith('/')) {
      cleanPath += '.prs';
    }

    // Build full path with optional subPath
    if (this.subPath) {
      return join(repoPath, this.subPath, cleanPath);
    }

    return join(repoPath, cleanPath);
  }

  /**
   * Resolve a directory path within the repository.
   *
   * Note: The @ prefix is preserved as it's part of the directory name
   * (e.g., @core lives in a directory literally named "@core")
   */
  private resolveDirectoryPath(repoPath: string, relativePath: string): string {
    // Build full path with optional subPath
    if (this.subPath) {
      return join(repoPath, this.subPath, relativePath);
    }

    return join(repoPath, relativePath);
  }

  /**
   * Check if an error is an authentication error.
   */
  private isAuthError(error: Error): boolean {
    // Its URL can hold "401" or "403"
    if (isRedirectError(error)) return false;
    const message = error.message.toLowerCase();
    return (
      message.includes('authentication') ||
      message.includes('permission denied') ||
      message.includes('could not read from remote') ||
      message.includes('invalid credentials') ||
      message.includes('401') ||
      message.includes('403')
    );
  }

  private isAccessError(error: Error): boolean {
    const message = error.message.toLowerCase();
    return (
      this.isAuthError(error) ||
      message.includes('repository not found') ||
      message.includes('project not found')
    );
  }

  /**
   * Check if an error is a ref not found error.
   */
  private isRefError(error: Error): boolean {
    const message = error.message.toLowerCase();
    return (
      message.includes('could not find remote branch') ||
      message.includes("couldn't find remote ref") ||
      message.includes('pathspec') ||
      message.includes('did not match any') ||
      message.includes('not found in upstream')
    );
  }
}

// ---------------------------------------------------------------------------
// Internal semver helpers (avoids requiring the semver package)
// ---------------------------------------------------------------------------

interface SemverParts {
  major: number;
  minor: number;
  patch: number;
  pre: string;
  raw: string;
}

function parseSemver(tag: string): SemverParts | null {
  const stripped = tag.startsWith('v') ? tag.slice(1) : tag;
  const match = /^(\d+)\.(\d+)\.(\d+)(-(.+))?$/.exec(stripped);
  if (!match) return null;
  return {
    major: parseInt(match[1] ?? '0', 10),
    minor: parseInt(match[2] ?? '0', 10),
    patch: parseInt(match[3] ?? '0', 10),
    pre: match[5] ?? '',
    raw: tag,
  };
}

function compareSemver(a: SemverParts, b: SemverParts): number {
  if (a.major !== b.major) return a.major - b.major;
  if (a.minor !== b.minor) return a.minor - b.minor;
  if (a.patch !== b.patch) return a.patch - b.patch;
  // Pre-release versions sort lower than release versions
  if (a.pre && !b.pre) return -1;
  if (!a.pre && b.pre) return 1;
  return a.pre.localeCompare(b.pre);
}

/**
 * Return the highest tag from `tags` that satisfies `range`.
 * Supports: exact versions, caret ranges (^1.2.3),
 * tilde ranges (~1.2.3), wildcards (1.x, 1.*), and
 * comparison operators (>=1.0.0 <2.0.0).
 */
function maxSatisfying(tags: string[], range: string | string[]): string | null {
  const ranges = Array.isArray(range) ? range : [range];
  const parsed = tags.map(parseSemver).filter((v): v is SemverParts => v !== null);
  const satisfying = parsed.filter((v) => ranges.every((item) => satisfiesRange(v, item)));
  if (satisfying.length === 0) return null;
  satisfying.sort(compareSemver);
  const best = satisfying[satisfying.length - 1];
  return best ? best.raw : null;
}

export function versionSatisfiesRange(version: string, range: string): boolean {
  const parsed = parseSemver(version);
  return parsed !== null && satisfiesRange(parsed, range);
}

function parseXRange(range: string): RegExpExecArray | null {
  const match = /^v?(\d+)(?:\.([0-9xX*]+))?(?:\.([0-9xX*]+))?$/.exec(range);
  if (match?.[2] && /^[xX*]$/.test(match[2]) && match[3]) {
    return null;
  }
  return match;
}

export function isSemverRange(range: string): boolean {
  const trimmed = range.trim();
  if (/^[*xX]$/.test(trimmed) || trimmed === '') return true;
  if (parseSemver(trimmed)) return true;
  if (parseXRange(trimmed)) return true;
  const unaryMatch = /^(\^|~)(.+)$/.exec(trimmed);
  if (unaryMatch) return parseSemver(unaryMatch[2] ?? '') !== null;
  if (trimmed.includes(' ')) {
    return trimmed.split(/\s+/).every(isSemverRange);
  }
  const comparatorMatch = /^(>=|<=|>|<|=)(.+)$/.exec(trimmed);
  return comparatorMatch ? parseSemver(comparatorMatch[2] ?? '') !== null : false;
}

function satisfiesRange(v: SemverParts, range: string): boolean {
  const trimmed = range.trim();

  // Wildcard / x-range
  if (/^[*xX]$/.test(trimmed) || trimmed === '') return true;

  const xRangeMatch = parseXRange(trimmed);
  if (xRangeMatch) {
    const maj = xRangeMatch[1] ?? '0';
    const min = xRangeMatch[2];
    const pat = xRangeMatch[3];
    if (v.major !== parseInt(maj, 10)) return false;
    if (!min || /^[xX*]$/.test(min)) return true;
    if (v.minor !== parseInt(min, 10)) return false;
    if (!pat || /^[xX*]$/.test(pat)) return true;
    return v.patch === parseInt(pat, 10);
  }

  // Caret range: ^1.2.3
  const caretMatch = /^\^(.+)$/.exec(trimmed);
  if (caretMatch) {
    const base = parseSemver(caretMatch[1] ?? '');
    if (!base) return false;
    if (compareSemver(v, base) < 0) return false;
    if (base.major > 0) return v.major === base.major;
    if (base.minor > 0) return v.major === 0 && v.minor === base.minor;
    return v.major === 0 && v.minor === 0 && v.patch === base.patch;
  }

  // Tilde range: ~1.2.3
  const tildeMatch = /^~(.+)$/.exec(trimmed);
  if (tildeMatch) {
    const base = parseSemver(tildeMatch[1] ?? '');
    if (!base) return false;
    if (v.major !== base.major || v.minor !== base.minor) return false;
    return compareSemver(v, base) >= 0;
  }

  // Compound range (space-separated comparators): >=1.0.0 <2.0.0
  if (trimmed.includes(' ')) {
    return trimmed.split(/\s+/).every((part) => satisfiesRange(v, part));
  }

  // Single comparator: >=1.0.0, >1.0.0, <=1.0.0, <1.0.0, =1.0.0
  const compMatch = /^(>=|<=|>|<|=?)(.+)$/.exec(trimmed);
  if (compMatch) {
    const op = compMatch[1] ?? '';
    const ver = compMatch[2] ?? '';
    const base = parseSemver(ver);
    if (!base) return false;
    const cmp = compareSemver(v, base);
    if (op === '>=') return cmp >= 0;
    if (op === '<=') return cmp <= 0;
    if (op === '>') return cmp > 0;
    if (op === '<') return cmp < 0;
    return cmp === 0;
  }

  return false;
}

/**
 * Create a new GitRegistry instance.
 *
 * @param options - Git registry options
 * @returns GitRegistry instance
 *
 * @example
 * ```typescript
 * // Public repository
 * const registry = createGitRegistry({
 *   url: 'https://github.com/org/promptscript-registry.git',
 *   ref: 'main',
 *   path: 'registry/',
 * });
 *
 * // Private repository with token
 * const privateRegistry = createGitRegistry({
 *   url: 'https://github.com/org/private-registry.git',
 *   auth: {
 *     type: 'token',
 *     tokenEnvVar: 'GITHUB_TOKEN',
 *   },
 * });
 *
 * // Fetch a file
 * const content = await registry.fetch('@company/base');
 *
 * // Fetch a specific version
 * const v1Content = await registry.fetch('@company/base@v1.0.0');
 * ```
 */
export function createGitRegistry(options: GitRegistryOptions): GitRegistry {
  return new GitRegistry(options);
}

/**
 * Result of validating remote repository accessibility.
 */
export interface RemoteValidation {
  /** Whether the remote repository is accessible */
  accessible: boolean;
  /** HEAD or default branch commit hash (only present when accessible) */
  headCommit?: string;
  /** Error message describing why the repository is not accessible */
  error?: string;
}

/**
 * Options for validating remote repository accessibility.
 */
export interface RemoteValidationOptions {
  /** Maximum wall-clock time for each Git operation in milliseconds */
  timeout?: number;
}

/**
 * Create a non-interactive Git client with a hard operation timeout.
 */
function createRemoteValidationGit(
  baseDir: string | undefined,
  timeout: number,
  address: string
): SimpleGit {
  const entries = noRedirectEntries([address]);
  const options: Partial<SimpleGitOptions> = {
    timeout: {
      block: timeout,
      stdErr: false,
      stdOut: false,
    },
    allowEnvironment: ['GIT_TERMINAL_PROMPT', ...configVariableNames(entries.length)],
    errors: withoutGitSecrets([address]),
  };
  if (entries.length > 0) {
    const hideSecrets = withoutGitSecrets([address]);
    options.config = configArguments(entries);
    options.allowConfig = REDIRECT_CONFIG;
    options.unsafe = { allowUnsafeConfigEnvCount: true };
    options.errors = (error, result) =>
      (error && redirectExplanation(result.stdErr, [address], 'login')) ||
      hideSecrets(error, result);
  }
  const git = baseDir ? simpleGit(baseDir, options) : simpleGit(options);
  git.env('GIT_TERMINAL_PROMPT', '0');
  git.env('GCM_INTERACTIVE', 'never');
  setConfigVariables(git, entries);
  return git;
}

function createGitTimeoutError(url: string, timeout: number, cause: Error): GitCloneError {
  if (cause instanceof GitCloneError && isGitTimeoutError(cause)) {
    return cause;
  }
  return new GitCloneError(
    `Git operation timed out after ${timeout}ms while contacting ${redactRepoUrl(url)}. ` +
      `Raise the limit with the 'timeout' field on the registry entry ` +
      `or the ${GIT_TIMEOUT_ENV_VAR} environment variable.`,
    url,
    cause
  );
}

/** Ask one address for the commit of `ref`, or of its default branch. */
async function probeRemote(
  repoUrl: string,
  ref: string | undefined,
  timeout: number
): Promise<RemoteValidation> {
  const git = createRemoteValidationGit(undefined, timeout, repoUrl);
  const isCommit = ref !== undefined && /^[0-9a-f]{40}$/i.test(ref);
  if (isCommit) {
    const probeDir = await fs.mkdtemp(join(tmpdir(), 'promptscript-ref-'));
    try {
      const probe = createRemoteValidationGit(probeDir, timeout, repoUrl);
      await probe.init();
      await probe.addRemote('origin', repoUrl);
      await probe.fetch(['origin', ref, '--depth=1']);
      const fetchedCommit = (await probe.revparse(['FETCH_HEAD'])).trim();
      const matches = fetchedCommit.toLowerCase() === ref.toLowerCase();
      return {
        accessible: matches,
        headCommit: matches ? ref : undefined,
      };
    } finally {
      await fs.rm(probeDir, { recursive: true, force: true });
    }
  }

  const result = await git.listRemote(ref ? [repoUrl, ref, `${ref}^{}`] : [repoUrl]);

  // Parse HEAD commit from ls-remote output
  const lines = result.split('\n').filter(Boolean);
  const peeledTagLine = lines.find((l) => l.endsWith('^{}'));
  const headLine = lines.find((l) => l.endsWith('\tHEAD'));
  const mainLine = lines.find((l) => l.includes('refs/heads/main'));
  const masterLine = lines.find((l) => l.includes('refs/heads/master'));
  const commitLine = ref
    ? (peeledTagLine ?? lines[0])
    : (headLine ?? mainLine ?? masterLine ?? lines[0]);
  const commitHash = commitLine?.split('\t')[0]?.trim();

  return {
    accessible: true,
    headCommit: commitHash && /^[0-9a-f]{40}$/.test(commitHash) ? commitHash : undefined,
  };
}

/**
 * Validate that a remote Git repository is accessible via `git ls-remote`.
 *
 * Use this before writing a lockfile entry to catch auth/network problems early
 * and surface actionable error messages rather than failing silently at clone time.
 *
 * @param repoUrl - Repository URL to check (HTTPS or SSH)
 * @param ref - Optional branch, tag, or commit to resolve
 * @param options - Optional Git operation timeout
 * @returns RemoteValidation result with accessibility status and optional commit hash
 */
export async function validateRemoteAccess(
  repoUrl: string,
  ref?: string,
  options: RemoteValidationOptions = {}
): Promise<RemoteValidation> {
  const timeout = normalizeGitTimeout(options.timeout);
  try {
    return await followingDotGit(repoUrl, (url) => probeRemote(url, ref, timeout));
  } catch (err) {
    const error = err instanceof Error ? err : new Error(String(err));
    const msg = error.message.toLowerCase();

    if (isGitTimeoutError(error)) {
      return {
        accessible: false,
        error: `Timed out after ${timeout}ms while contacting ${redactRepoUrl(repoUrl)}. Check your network connection and VPN settings.`,
      };
    }

    if (isRedirectError(error)) {
      return { accessible: false, error: redactMessage(error.message, repoUrl) };
    }

    if (
      msg.includes('authentication') ||
      msg.includes('could not read from remote') ||
      msg.includes('403') ||
      msg.includes('401')
    ) {
      return {
        accessible: false,
        error: `Authentication failed for ${redactRepoUrl(repoUrl)}. If behind a firewall/VPN, configure a GitHub personal access token.`,
      };
    }

    return {
      accessible: false,
      error: `Failed to reach ${redactRepoUrl(repoUrl)}: ${redactMessage(error.message, repoUrl)}. Check your network connection and VPN settings.`,
    };
  }
}
