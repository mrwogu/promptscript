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

import { existsSync, promises as fs, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import type { SimpleGit, SimpleGitOptions } from 'simple-git';
import { simpleGit } from 'simple-git';
import { FileNotFoundError, isGitTimeoutError } from '@promptscript/core';
import type { Registry } from './registry.js';
import { buildGitEnvironment } from './git-environment.js';
import { getGitCommand } from './git-executable.js';
import { NULL_DEVICE } from './vendor-manifest.js';
import { GitCacheManager } from './git-cache-manager.js';
import type { RegistryCache } from './registry-cache.js';
import {
  assertRepositoryAddress,
  isHiddenUrl,
  parseVersionedPath,
  normalizeGitUrl,
  redactUrl,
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

/**
 * Config that beats the user's own. CRLF conversion would break the hash check of
 * a clone, and another default remote name would break `fetch origin`. Hooks and
 * the fsmonitor are disabled: a relative path to either is resolved inside the
 * checkout.
 */
const GIT_CONFIG_OVERRIDES = [
  'core.autocrlf=false',
  'core.eol=lf',
  'clone.defaultRemoteName=origin',
  `core.hooksPath=${NULL_DEVICE}`,
  'core.fsmonitor=false',
];

/** The overrides that simple-git rejects unless they are allowed by name. */
const ALLOWED_CONFIG = ['core.hooksPath', 'core.fsmonitor'];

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
  return redactUrl(
    urls.reduce(
      (text, url) => (url ? text.replaceAll(url, () => redactRepoUrl(url)) : text),
      message
    )
  );
}

/**
 * A Git error for a URL which messages show shortened: Git can name any part of such a
 * URL, so only what went wrong stays, in words the checks of Git errors know.
 */
function withoutGitText(error: Error, url: string): Error {
  const { message } = error;
  // Neither holds text of Git: one is a time limit, the other is written here
  if (isGitTimeoutError(error) || message.includes(REDIRECT_MARKER)) return error;
  let cause = 'Git could not reach the repository';
  if (isRefError(error)) cause = "couldn't find remote ref";
  else if (isAuthFailure(error) || /permission denied|invalid credentials/i.test(message)) {
    cause = 'Authentication failed';
  } else if (/(?:repository|project) .*not found/i.test(message)) {
    cause = 'repository not found';
  } else if (isPartialCloneUnsupported(error)) cause = 'filtering not recognized';
  else if (message.includes('mismatched algorithms')) cause = 'mismatched algorithms';
  return new Error(
    `${cause} at ${redactRepoUrl(url)} (Git's message is left out, it may show a part of the address)`
  );
}

/** Run Git against a URL, and keep its text out of the errors when the URL is hidden. */
async function hidingGitText<T>(url: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof Error && isHiddenUrl(url)) throw withoutGitText(error, url);
    throw error;
  }
}

/** Check the address of a clone and of its fallback, before either is given to Git. */
function assertRemotes(url: string, fallbackUrl: string | undefined): void {
  assertRepositoryAddress(url);
  if (fallbackUrl) assertRepositoryAddress(fallbackUrl);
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
    super(redactAbout(message, url), { cause });
    this.url = redactRepoUrl(url);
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
    super(redactAbout(message, url), { cause });
    this.url = redactRepoUrl(url);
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
    this.url = redactRepoUrl(url);
    this.name = 'GitRefNotFoundError';
  }
}

/** Check if an error is a ref not found error. */
function isRefError(error: Error): boolean {
  const message = error.message.toLowerCase();
  return (
    message.includes('could not find remote branch') ||
    message.includes("couldn't find remote ref") ||
    // The answer for a commit hash which the remote does not have
    message.includes('not our ref') ||
    message.includes('pathspec') ||
    message.includes('did not match any') ||
    message.includes('not found in upstream')
  );
}

/**
 * A ref which cannot be the name of a branch, a tag or a commit.
 *
 * @internal
 */
export class GitRefNameError extends GitRefNotFoundError {
  constructor(ref: string, url: string) {
    super(ref, url);
    this.message = redactAbout(
      `Invalid Git ref ${JSON.stringify(ref)} for ${redactRepoUrl(url)}. ` +
        'Use a branch, a tag or a commit hash.' +
        (ref && isSemverRange(ref) ? ' Run `prs lock` to resolve a version range.' : ''),
      url
    );
    this.name = 'GitRefNameError';
  }
}

const NOT_A_REF_NAME = /^$|^[-+]|[:*^~?[\\\s\p{Cc}]|\.\.|@\{/u;

/** An empty segment or a `.` segment, which would move the cache folder of the ref. */
const EMPTY_SEGMENT = /(?:^|\/)\.?(?:\/|$)/;

/**
 * Check a ref before it is given to Git. A version range has to be resolved first.
 * Without a ref, Git takes the default branch, so there is nothing to check.
 *
 * @throws GitRefNameError when the ref is not a name
 * @internal
 */
export function assertGitRef(ref: string | undefined, url: string): void {
  if (ref !== undefined && (NOT_A_REF_NAME.test(ref) || EMPTY_SEGMENT.test(ref))) {
    throw new GitRefNameError(ref, url);
  }
}

/**
 * On Windows, run Git by its absolute path: a bare `git` would be searched for
 * in the working directory first. The unsafe flag is needed because simple-git
 * rejects paths such as `C:\Program Files (x86)\...`; the path is our own lookup.
 */
function useAbsoluteGit(options: Partial<SimpleGitOptions>): void {
  if (process.platform !== 'win32') {
    return;
  }
  options.binary = getGitCommand();
  options.unsafe = { ...options.unsafe, allowUnsafeCustomBinary: true };
}

/** Part of every error for a redirect that was not followed. */
const REDIRECT_MARKER = 'answers with a redirect (HTTP ';

function isRedirectError(error: unknown): error is Error {
  return error instanceof Error && error.message.includes(REDIRECT_MARKER);
}

function isMissingRepository(error: unknown): boolean {
  return error instanceof Error && /repository .* not found/i.test(error.message);
}

/**
 * Whether Git failed because of missing or wrong credentials. Words with a slash
 * are URLs and paths. They are left out, because a name or a port there can hold
 * "403" or "authentication" too.
 */
function isAuthFailure(error: Error): boolean {
  const message = error.message
    .toLowerCase()
    .split(/\s+/)
    .filter((word) => !word.includes('/'))
    .join(' ');
  return (
    message.includes('authentication') ||
    message.includes('could not read from remote') ||
    // A 401 without a credential helper, with GIT_TERMINAL_PROMPT=0
    message.includes('could not read username') ||
    message.includes('could not read password') ||
    // Azure DevOps: no such repository, or no access to it
    message.includes('tf401019') ||
    // Not the time in "after 403 ms"
    /\b40[13]\b(?! ms)/.test(message)
  );
}

/**
 * The same HTTP URL with `.git`, or `undefined` when there is nothing to add.
 * Without a path, ".git" would end up in the host name, which is another host.
 */
export function dotGitUrl(url: string): string | undefined {
  let end = url.length;
  while (url[end - 1] === '/') end--;
  const path = url.slice(0, end);
  const hasPath = /^https?:\/\/[^/?#]+\/[^?#]+$/i.test(path);
  return !hasPath || path.endsWith('.git') ? undefined : `${path}.git`;
}

/** Tell that the fallback URL gave the content. */
export function warnFallbackUsed(url: string, fallbackUrl: string): void {
  console.warn(
    `Warning: access to ${redactRepoUrl(url)} failed, using fallback ${redactRepoUrl(fallbackUrl)}.`
  );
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
    assertRepositoryAddress(options.url);
    if (options.fallbackUrl) assertRepositoryAddress(options.fallbackUrl);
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

      if (!existsSync(dirPath)) {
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
    assertGitRef(targetRef, this.url);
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
    assertGitRef(commit, this.url);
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
    assertRemotes(repoUrl, fallbackRepoUrl);
    assertGitRef(tag, repoUrl);
    if (existsSync(targetDir)) {
      await fs.rm(targetDir, { recursive: true, force: true });
    }
    await fs.mkdir(targetDir, { recursive: true });

    const git = this.createGit();
    const cloneUrl = this.auth ? this.transportUrl : repoUrl;
    try {
      await this.atRemote(cloneUrl, (url) =>
        this.performClone(git, url, targetDir, tag, sparsePath)
      );
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      if (isGitTimeoutError(error)) {
        throw createGitTimeoutError(repoUrl, this.timeout, error);
      }
      if (tag && isRefError(error)) {
        throw new GitRefNotFoundError(tag, repoUrl);
      }
      if (this.isAccessError(error)) {
        if (fallbackRepoUrl) {
          try {
            await this.performClone(git, fallbackRepoUrl, targetDir, tag, sparsePath);
            warnFallbackUsed(repoUrl, fallbackRepoUrl);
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
        `Failed to clone ${redactRepoUrl(repoUrl)} at ${tag ?? 'default branch'}: ${redactAbout(error.message, repoUrl)}`,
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
  private performClone(
    git: SimpleGit,
    url: string,
    targetDir: string,
    tag: string | undefined,
    sparsePath: string | undefined
  ): Promise<void> {
    assertRepositoryAddress(url);
    return hidingGitText(url, () => this.cloneInto(git, url, targetDir, tag, sparsePath));
  }

  private async cloneInto(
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

    const raw = await this.listRemote(repoUrl, ['--tags']);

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

  private async listRemote(repoUrl: string, flags: string[], refs: string[] = []): Promise<string> {
    assertRepositoryAddress(repoUrl);
    const git = this.createGit();
    try {
      return await this.atRemote(this.auth ? this.transportUrl : repoUrl, (url) =>
        git.listRemote([...flags, '--', url, ...refs])
      );
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      if (isGitTimeoutError(error)) {
        throw createGitTimeoutError(repoUrl, this.timeout, error);
      }
      throw this.redacted(err, repoUrl);
    }
  }

  /** Whether the repository has a branch or a tag with exactly this name. */
  private async hasRef(repoUrl: string, name: string): Promise<boolean> {
    const refs = [`refs/heads/${name}`, `refs/tags/${name}`];
    const raw = await this.listRemote(repoUrl, ['--heads', '--tags'], refs);
    return raw.split('\n').some((line) => refs.includes(line.split('\t')[1]?.trim() ?? ''));
  }

  /**
   * Resolve a semver range against available tags from a remote repo.
   * A branch or a tag with the literal name of the range wins.
   *
   * @param repoUrl - Repository URL
   * @param range - One or more semver ranges that the resolved tag must satisfy
   * @param cache - Optional RegistryCache passed through to listTags
   * @returns Name of the branch or tag to use, or null if there is none
   */
  async resolveVersion(
    repoUrl: string,
    range: string | string[],
    cache?: RegistryCache
  ): Promise<string | null> {
    const tags = await this.listTags(repoUrl, cache);
    const best = maxSatisfying(tags, range);
    const [name, ...others] = new Set([range].flat());
    // `^1.0.0` cannot name a ref, and a tag with the asked name is already found
    const literal =
      name !== undefined && others.length === 0 && name !== best && !/[\^~*<>=\s]/.test(name);
    return literal && (await this.hasRef(repoUrl, name)) ? name : best;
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
    assertRemotes(repoUrl, fallbackRepoUrl);
    assertGitRef(ref, repoUrl);
    if (existsSync(targetDir)) {
      await fs.rm(targetDir, { recursive: true, force: true });
    }
    await fs.mkdir(targetDir, { recursive: true });

    const git = this.createGit();
    const cloneUrl = this.auth ? this.transportUrl : repoUrl;
    try {
      await this.atRemote(cloneUrl, (url) =>
        this.performClone(git, url, targetDir, ref, sparsePath)
      );
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      if (isGitTimeoutError(error)) {
        throw createGitTimeoutError(repoUrl, this.timeout, error);
      }
      if (this.isAccessError(error) && fallbackRepoUrl) {
        try {
          await this.performClone(git, fallbackRepoUrl, targetDir, ref, sparsePath);
          warnFallbackUsed(repoUrl, fallbackRepoUrl);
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
      if (isRefError(error)) {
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
        `Failed to sparse-clone ${redactRepoUrl(repoUrl)} at ${ref}: ${redactAbout(error.message, repoUrl)}`,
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
      `Failed to ${action} ${redactRepoUrl(fallbackRepoUrl)} at ${ref ?? 'default branch'}: ${redactAbout(fbError.message, repoUrl, fallbackRepoUrl)}`,
      fallbackRepoUrl,
      fbError
    );
  }

  /**
   * Ensure the repository is cloned and at the correct ref.
   */
  private async ensureCloned(ref: string): Promise<string> {
    assertGitRef(ref, this.url);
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
   * The branch or tag for a version, as `prs lock` picks it.
   *
   * @throws GitRefNotFoundError when the repository has no such version
   */
  async findVersion(
    version: string,
    repoUrl: string = this.transportUrl,
    fallbackUrl: string | undefined = this.fallbackUrl
  ): Promise<string> {
    assertRepositoryAddress(repoUrl);
    if (fallbackUrl) assertRepositoryAddress(fallbackUrl);
    let found: string | null;
    try {
      found = await this.resolveVersion(repoUrl, version);
    } catch (error) {
      if (!fallbackUrl) throw error;
      // With a token this registry asks its own URL only, and the token stays with it
      const fallback = this.auth
        ? new GitRegistry({ url: fallbackUrl, timeout: this.timeout })
        : this;
      found = await fallback.resolveVersion(fallbackUrl, version);
    }
    if (found === null) {
      throw new GitRefNotFoundError(version, repoUrl);
    }
    assertGitRef(found, repoUrl);
    return found;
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
      await this.atRemote(cloneUrl, (url) =>
        git.clone(url, targetPath, ['--depth=1', `--branch=${ref}`, '--single-branch'])
      );
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));

      if (isGitTimeoutError(error)) {
        throw createGitTimeoutError(this.url, this.timeout, error);
      }

      // Check if ref doesn't exist first (more specific than auth errors)
      // A "branch not found" can sometimes look like an auth error to git
      if (isRefError(error)) {
        // --branch cannot name a commit hash, so fetch the ref itself
        try {
          await this.atRemote(cloneUrl, (url) => this.fetchRef(url, targetPath, ref));
        } catch (fetchErr) {
          const fetchError = fetchErr instanceof Error ? fetchErr : new Error(String(fetchErr));
          if (isGitTimeoutError(fetchError)) {
            throw createGitTimeoutError(this.url, this.timeout, fetchError);
          }
          if (isRefError(fetchError)) {
            throw new GitRefNotFoundError(ref, this.url);
          }
          throw new GitCloneError(
            `Failed to clone repository: ${redactAbout(fetchError.message, this.url, this.transportUrl)}`,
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
            warnFallbackUsed(this.url, this.fallbackUrl);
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

      throw new GitCloneError(
        `Failed to clone repository: ${redactAbout(error.message, this.url, this.transportUrl)}`,
        this.url,
        error
      );
    }
  }

  /**
   * Clone using a specific URL (used for fallback attempts).
   * Clones a branch or a tag, and fetches any other ref into an empty repository.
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
      await hidingGitText(url, () =>
        git.clone(url, targetPath, ['--depth=1', `--branch=${ref}`, '--single-branch'])
      );
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      if (isGitTimeoutError(error)) {
        throw createGitTimeoutError(url, this.timeout, error);
      }
      if (isRefError(error)) {
        try {
          await hidingGitText(url, () => this.fetchRef(url, targetPath, ref));
        } catch (fetchErr) {
          const fetchError = fetchErr instanceof Error ? fetchErr : new Error(String(fetchErr));
          if (isGitTimeoutError(fetchError)) {
            throw createGitTimeoutError(url, this.timeout, fetchError);
          }
          if (isRefError(fetchError)) {
            throw new GitRefNotFoundError(ref, url);
          }
          throw new GitCloneError(
            `Failed to clone repository: ${redactAbout(fetchError.message, url, this.transportUrl)}`,
            url,
            fetchError
          );
        }
        return;
      }
      throw new GitCloneError(
        `Failed to clone repository: ${redactAbout(error.message, url, this.transportUrl)}`,
        url,
        error
      );
    }
  }

  /**
   * Check out one ref in a new repository. Unlike a clone, this downloads nothing
   * of the default branch.
   */
  private async fetchRef(url: string, targetPath: string, ref: string): Promise<void> {
    // A clone takes the hash format of the remote, an empty repository has to be told
    const sha256 = /^[0-9a-f]{64}$/i.test(ref);
    try {
      await this.fetchIntoNew(url, targetPath, ref, sha256);
    } catch (err) {
      if (!(err instanceof Error && err.message.includes('mismatched algorithms'))) throw err;
      await this.fetchIntoNew(url, targetPath, ref, !sha256);
    }
  }

  private async fetchIntoNew(
    url: string,
    targetPath: string,
    ref: string,
    sha256: boolean
  ): Promise<void> {
    await fs.rm(targetPath, { recursive: true, force: true });
    await fs.mkdir(targetPath, { recursive: true });

    const git = this.createGit(targetPath);
    await git.init(sha256 ? ['--object-format=sha256'] : []);
    await git.addRemote('origin', url);
    await git.fetch(['origin', ref, '--depth=1']);
    // A new repository has no local name for the ref
    await git.checkout('FETCH_HEAD');
  }

  /**
   * Fetch updates for an existing clone.
   */
  private async fetchUpdates(repoPath: string, ref: string): Promise<void> {
    const git = this.createGit(repoPath);

    try {
      await hidingGitText(this.url, () => git.fetch(['origin', ref, '--depth=1']));
      await git.checkout(ref);
      await git.reset(['--hard', `origin/${ref}`]);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      if (isGitTimeoutError(error)) {
        throw createGitTimeoutError(this.url, this.timeout, error);
      }

      // If ref is a tag or commit, try direct checkout
      if (isRefError(error)) {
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
      return this.auth.token;
    }

    if (this.auth?.tokenEnvVar) {
      return process.env[this.auth.tokenEnvVar];
    }

    return undefined;
  }

  /**
   * Create a simple-git instance.
   */
  private createGit(baseDir?: string): SimpleGit {
    const options: Partial<SimpleGitOptions> = {
      timeout: {
        block: this.timeout,
        stdErr: false,
        stdOut: false,
      },
      config: [...GIT_CONFIG_OVERRIDES],
      allowConfig: [...ALLOWED_CONFIG],
    };

    if (baseDir) {
      options.baseDir = baseDir;
    }

    const token = this.auth?.type === 'token' ? this.resolveToken() : undefined;
    // Not limited to an SSH registry URL: a fallback URL, and the origin of a
    // clone made from it, can be SSH. Git ignores the command over HTTPS.
    const sshKeyPath = this.auth?.type === 'ssh' ? this.auth.sshKeyPath : undefined;

    const overrides: Record<string, string> = token ? this.tokenConfig(token) : {};
    if (sshKeyPath) {
      const keyPath = sshKeyPath.replaceAll("'", String.raw`'\''`);
      // IdentitiesOnly: otherwise ssh offers every agent key before this one.
      overrides['GIT_SSH_COMMAND'] = `ssh -o IdentitiesOnly=yes -i '${keyPath}'`;
    }

    // Git stays in the folder: without a repository there it would use one above.
    // It compares real paths. A `:` in the parent path would split the value on POSIX.
    if (baseDir) {
      const folder = existsSync(baseDir) ? realpathSync(baseDir) : resolve(baseDir);
      overrides['GIT_CEILING_DIRECTORIES'] = dirname(folder);
    }

    // Prevent interactive credential prompts from hanging indefinitely.
    // Without this, git may invoke a GUI credential helper (e.g., GCM on
    // Windows) or wait on stdin, blocking the process forever in a
    // non-interactive CLI context. See issue #320. The user's GIT_* variables
    // are filtered, see buildGitEnvironment.
    const { env, allowEnvironment } = buildGitEnvironment(overrides);

    // simple-git rejects GIT_* variables set with env() unless they are
    // allowed here, and the config count and ssh command also need their
    // unsafe flag.
    options.allowEnvironment = allowEnvironment;
    options.unsafe = {
      allowUnsafeConfigEnvCount: Boolean(token),
      allowUnsafeSshCommand: Boolean(sshKeyPath),
    };
    if (token) {
      // Else simple-git warns about the key of tokenConfig, and prints its URL
      options.allowConfig = [...ALLOWED_CONFIG, 'http.*.followRedirects'];
      options.errors = (error, result) => this.explainRedirect(result.stdErr) ?? error;
    }
    useAbsoluteGit(options);

    const git = simpleGit(options);
    git.env(env);

    return git;
  }

  /**
   * Git config, passed in the environment, that sends the token to the registry
   * URL only. Redirects are off: Git would send the header to the new address.
   */
  private tokenConfig(token: string): Record<string, string> {
    const credentials = Buffer.from(`${token}:`).toString('base64');
    const header = `Authorization: Basic ${credentials}`;
    // Git requests the transport URL, which can lack the ".git" of the normalized
    // one. A token is never sent over plain http.
    const written = [this.url, this.transportUrl].filter((url) => /^https:\/\//i.test(url));
    // And the ".git" form, for the retry after a redirect
    const urls = new Set([...written, ...written.map((url) => dotGitUrl(url) ?? url)]);
    const entries = [...urls].flatMap((url): [string, string][] => [
      // The empty value drops the headers of the user's config for this URL, so
      // that only one Authorization header is sent.
      [`http.${url}.extraHeader`, ''],
      [`http.${url}.extraHeader`, header],
      [`http.${url}.followRedirects`, 'false'],
    ]);
    const config: Record<string, string> = { GIT_CONFIG_COUNT: String(entries.length) };
    for (const [index, [key, value]] of entries.entries()) {
      config[`GIT_CONFIG_KEY_${index}`] = key;
      config[`GIT_CONFIG_VALUE_${index}`] = value;
    }
    return config;
  }

  /**
   * Run a Git command against `url`. GitLab redirects a URL without `.git`, so a
   * redirected one is tried once more with it, on the same host. Anything else
   * fails with the redirect error.
   */
  private atRemote<T>(url: string, run: (url: string) => Promise<T>): Promise<T> {
    return hidingGitText(url, () => this.followingDotGit(url, run));
  }

  /** Ask again with `.git` when the server redirects the URL without it. */
  private async followingDotGit<T>(url: string, run: (url: string) => Promise<T>): Promise<T> {
    try {
      return await run(url);
    } catch (error) {
      const retryUrl = dotGitUrl(url);
      if (!retryUrl || !isRedirectError(error)) throw error;
      try {
        return await run(retryUrl);
      } catch (retryError) {
        if (isRedirectError(retryError) || isMissingRepository(retryError)) throw error;
        throw retryError;
      }
    }
  }

  /** A clear error for a redirect that Git did not follow, else `undefined`. */
  private explainRedirect(stdErr: Buffer[]): Buffer | undefined {
    const status = /(?:returned error: |RPC failed; HTTP )(30[12378])\b/.exec(
      Buffer.concat(stdErr).toString('utf-8')
    )?.[1];
    if (!status) return undefined;
    return Buffer.from(
      `The registry URL ${redactRepoUrl(this.transportUrl)} ${REDIRECT_MARKER}${status}). Redirects are not ` +
        'followed, so that the token stays on this URL. Set the registry URL to the address ' +
        'it redirects to.'
    );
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
    const message = error.message.toLowerCase();
    return (
      isAuthFailure(error) ||
      message.includes('permission denied') ||
      message.includes('invalid credentials')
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
  // Semver compares the numbers of `beta.2` and `beta.10` as numbers
  return a.pre.localeCompare(b.pre, 'en', { numeric: true });
}

/** As in semver, a range takes a pre-release only when it names one of the same version. */
function allowsPrerelease(v: SemverParts, range: string): boolean {
  if (!v.pre) return true;
  return range.split(/\s+/).some((part) => {
    const base = parseSemver(part.replace(/^[\^~<>=]+/, ''));
    return (
      !!base?.pre && base.major === v.major && base.minor === v.minor && base.patch === v.patch
    );
  });
}

function matchesRange(v: SemverParts, range: string): boolean {
  return allowsPrerelease(v, range) && satisfiesRange(v, range);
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
  const satisfying = parsed.filter((v) => ranges.every((item) => matchesRange(v, item)));
  if (satisfying.length === 0) return null;
  const named = satisfying.find((v) => ranges.includes(v.raw));
  if (named) return named.raw;
  satisfying.sort(compareSemver);
  const best = satisfying[satisfying.length - 1];
  return best ? best.raw : null;
}

export function versionSatisfiesRange(version: string, range: string): boolean {
  const parsed = parseSemver(version);
  return parsed !== null && matchesRange(parsed, range);
}

function parseXRange(range: string): RegExpExecArray | null {
  const match = /^v?(\d+)(?:\.([0-9xX*]+))?(?:\.([0-9xX*]+))?$/.exec(range);
  if (match?.[2] && /^[xX*]$/.test(match[2]) && match[3]) {
    return null;
  }
  return match;
}

/** The version behind `^`, `~` or a comparator, which may lack its minor or patch number. */
interface Bound {
  base: SemverParts;
  given: 1 | 2 | 3;
}

function parseBound(text: string): Bound | null {
  const full = parseSemver(text);
  if (full) return { base: full, given: 3 };
  const match = /^v?(\d+)(?:\.(\d+))?$/.exec(text);
  if (!match) return null;
  const base = {
    major: Number(match[1]),
    minor: Number(match[2] ?? 0),
    patch: 0,
    pre: '',
    raw: text,
  };
  return { base, given: match[2] === undefined ? 1 : 2 };
}

export function isSemverRange(range: string): boolean {
  const trimmed = range.trim();
  if (/^[*xX]$/.test(trimmed) || trimmed === '') return true;
  if (parseSemver(trimmed)) return true;
  if (parseXRange(trimmed)) return true;
  const unaryMatch = /^([~^])(.+)$/.exec(trimmed);
  if (unaryMatch) return parseBound(unaryMatch[2] ?? '') !== null;
  if (trimmed.includes(' ')) {
    return trimmed.split(/\s+/).every(isSemverRange);
  }
  const comparatorMatch = /^(>=|<=|>|<|=)(.+)$/.exec(trimmed);
  return comparatorMatch ? parseBound(comparatorMatch[2] ?? '') !== null : false;
}

function satisfiesXRange(v: SemverParts, match: RegExpExecArray): boolean {
  const [, major = '0', minor, patch] = match;
  if (v.major !== Number.parseInt(major, 10)) return false;
  if (!minor || /^[xX*]$/.test(minor)) return true;
  if (v.minor !== Number.parseInt(minor, 10)) return false;
  if (!patch || /^[xX*]$/.test(patch)) return true;
  return v.patch === Number.parseInt(patch, 10);
}

/** `^1.2.3`: no change of the first number which is not zero. */
function satisfiesCaret(v: SemverParts, { base, given }: Bound): boolean {
  if (compareSemver(v, base) < 0) return false;
  if (base.major > 0 || given === 1) return v.major === base.major;
  if (base.minor > 0 || given === 2) return v.major === 0 && v.minor === base.minor;
  return v.major === 0 && v.minor === 0 && v.patch === base.patch;
}

/** `~1.2.3` takes later patches, `~1` later minor versions too. */
function satisfiesTilde(v: SemverParts, { base, given }: Bound): boolean {
  if (compareSemver(v, base) < 0 || v.major !== base.major) return false;
  return given === 1 || v.minor === base.minor;
}

/** `>=1.0`, `>1`, `<=1.2.3`, `<2` and `=1.2`. A version without patch stands for all of them. */
function satisfiesComparator(v: SemverParts, operator: string, { base, given }: Bound): boolean {
  const cmp = compareSemver(v, base);
  if (operator === '>=') return cmp >= 0;
  if (operator === '<') return cmp < 0;
  const within =
    given === 3 ? cmp === 0 : v.major === base.major && (given === 1 || v.minor === base.minor);
  if (operator === '>') return cmp > 0 && !within;
  if (operator === '<=') return cmp <= 0 || within;
  return within;
}

function satisfiesRange(v: SemverParts, range: string): boolean {
  const trimmed = range.trim();

  // Wildcard / x-range
  if (/^[*xX]$/.test(trimmed) || trimmed === '') return true;

  const xRangeMatch = parseXRange(trimmed);
  if (xRangeMatch) return satisfiesXRange(v, xRangeMatch);

  const unaryMatch = /^([~^])(.+)$/.exec(trimmed);
  if (unaryMatch) {
    const bound = parseBound(unaryMatch[2] ?? '');
    if (!bound) return false;
    return unaryMatch[1] === '^' ? satisfiesCaret(v, bound) : satisfiesTilde(v, bound);
  }

  // Compound range (space-separated comparators): >=1.0.0 <2.0.0
  if (trimmed.includes(' ')) {
    return trimmed.split(/\s+/).every((part) => satisfiesRange(v, part));
  }

  const compMatch = /^(>=|<=|>|<|=?)(.+)$/.exec(trimmed);
  const bound = compMatch ? parseBound(compMatch[2] ?? '') : null;
  return bound !== null && satisfiesComparator(v, compMatch?.[1] ?? '', bound);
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
function createRemoteValidationGit(baseDir: string | undefined, timeout: number): SimpleGit {
  const { env, allowEnvironment } = buildGitEnvironment({});
  const options: Partial<SimpleGitOptions> = {
    timeout: {
      block: timeout,
      stdErr: false,
      stdOut: false,
    },
    config: [...GIT_CONFIG_OVERRIDES],
    allowConfig: [...ALLOWED_CONFIG],
    allowEnvironment,
  };
  useAbsoluteGit(options);
  const git = baseDir ? simpleGit(baseDir, options) : simpleGit(options);
  git.env(env);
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
  try {
    assertRepositoryAddress(repoUrl);
    assertGitRef(ref, repoUrl);
  } catch (error) {
    return { accessible: false, error: (error as Error).message };
  }
  return probeRemote(repoUrl, ref, options);
}

/** Ask the remote for the commit of a ref which was checked. */
async function probeRemote(
  repoUrl: string,
  ref: string | undefined,
  options: RemoteValidationOptions
): Promise<RemoteValidation> {
  const timeout = normalizeGitTimeout(options.timeout);
  const git = createRemoteValidationGit(undefined, timeout);
  try {
    const isCommit = ref !== undefined && /^[0-9a-f]{40}$/i.test(ref);
    if (isCommit) {
      const probeDir = await fs.mkdtemp(join(tmpdir(), 'promptscript-ref-'));
      try {
        const probe = createRemoteValidationGit(probeDir, timeout);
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

    const result = await git.listRemote(ref ? ['--', repoUrl, ref, `${ref}^{}`] : ['--', repoUrl]);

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
      headCommit: /^[0-9a-f]{40}$/.exec(commitHash ?? '')?.[0],
    };
  } catch (err) {
    return probeFailure(err, repoUrl, ref, timeout);
  }
}

/** Tell why the remote did not answer for the ref. */
function probeFailure(
  err: unknown,
  repoUrl: string,
  ref: string | undefined,
  timeout: number
): RemoteValidation {
  const raw = err instanceof Error ? err : new Error(String(err));
  const error = isHiddenUrl(repoUrl) ? withoutGitText(raw, repoUrl) : raw;

  if (isGitTimeoutError(error)) {
    return {
      accessible: false,
      error: `Timed out after ${timeout}ms while contacting ${redactRepoUrl(repoUrl)}. Check your network connection and VPN settings.`,
    };
  }

  if (isAuthFailure(error)) {
    return {
      accessible: false,
      error: `Authentication failed for ${redactRepoUrl(repoUrl)}. If behind a firewall/VPN, configure a GitHub personal access token.`,
    };
  }

  if (ref !== undefined && isRefError(error)) {
    return { accessible: false, error: new GitRefNotFoundError(ref, repoUrl).message };
  }

  return {
    accessible: false,
    error: `Failed to reach ${redactRepoUrl(repoUrl)}: ${redactAbout(error.message, repoUrl)}. Check your network connection and VPN settings.`,
  };
}
