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

import { constants, existsSync, promises as fs, readFileSync } from 'node:fs';
import type { Readable } from 'node:stream';
import { basename, join, sep } from 'node:path';
import { tmpdir } from 'node:os';
import type { SimpleGit, SimpleGitOptions } from 'simple-git';
import { GitError, simpleGit } from 'simple-git';
import { ErrorCode, FileNotFoundError, PSError, isGitTimeoutError } from '@promptscript/core';
import { listRegistryFolder, registryPathExists, type Registry } from './registry.js';
import { buildGitEnvironment } from './git-environment.js';
import { secretForms, withoutSecrets } from './git-secrets.js';
import { getGitCommand } from './git-executable.js';
import { NULL_DEVICE, verifyGitRepositoryCheckout } from './vendor-manifest.js';
import { assertCheckoutLock, withCheckoutLock } from './checkout-lock.js';
import {
  FolderInUseError,
  readReplaceable,
  replaceFolder,
  restoreFolder,
} from './checkout-swap.js';
import { GitCacheManager, GIT_CACHE_META_FILE } from './git-cache-manager.js';
import { isRepositoryTarget, LinkRefusedError } from './repository-files.js';
import type { RegistryCache } from './registry-cache.js';
import {
  assertRepositoryAddress,
  isHiddenUrl,
  parseVersionedPath,
  normalizeGitUrl,
  redactRepoUrl,
  redactAbout,
} from './git-url-utils.js';

/** 24-hour TTL for cached tag lists */
const TAGS_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

/** What the cache had for a ref when a run looked first. */
interface CacheLookup {
  startedAt: number;
  cachedAt: number | undefined;
}

/**
 * A large fetch adds a pack, and only writing all data again takes old commits out of the packs.
 * So this is not done for each update.
 */
const MAX_PACKS = 5;

/**
 * Whether an update takes a file of `.git` along. What a stopped Git command left behind stays
 * out: locks, and objects and packs it was writing. So does the history, which keeps old commits.
 */
function isKeptGitFile(gitDir: string, path: string): boolean {
  if (path.endsWith('.lock') || path === join(gitDir, 'logs')) return false;
  const isObject = path.startsWith(join(gitDir, 'objects') + sep);
  return !isObject || !/^(?:\.tmp-|tmp_)/.test(basename(path));
}

/** Default maximum wall-clock time for a Git operation. */
export const DEFAULT_GIT_TIMEOUT_MS = 60_000;

/** Node makes 1 ms of a longer timer delay, so a longer time limit is cut to this. */
const MAX_TIMER_DELAY_MS = 2_147_483_647;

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
 * checkout. Without long paths Git on Windows stops at 260 characters, and the
 * folder of the cache already takes a part of them.
 */
const GIT_CONFIG_OVERRIDES = [
  'core.autocrlf=false',
  'core.eol=lf',
  'core.longpaths=true',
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

/**
 * The timeout of a Git operation: the configured one, else the one of the environment, else the
 * default.
 *
 * @internal
 */
export function normalizeGitTimeout(timeout: number | undefined): number {
  return Math.min(chosenGitTimeout(timeout), MAX_TIMER_DELAY_MS);
}

function chosenGitTimeout(timeout: number | undefined): number {
  if (timeout !== undefined && Number.isFinite(timeout) && timeout > 0) {
    return timeout;
  }
  const fromEnv = envGitTimeout();
  if (fromEnv !== undefined) {
    return fromEnv;
  }
  return DEFAULT_GIT_TIMEOUT_MS;
}

/** Whether another Git process changes the same checkout. */
export function isGitLockError(error: unknown): boolean {
  return error instanceof Error && /\.lock\b|could not lock/.test(error.message);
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
 * What went wrong, in fixed words. Each check of a Git error gives the same answer for these
 * words as for the text of Git.
 */
function knownCause(error: Error): string {
  const { message } = error;
  if (isRefError(error)) return "couldn't find remote ref";
  if (isNoRepository(error)) return 'this does not appear to be a git repository';
  if (isAuthFailure(error)) return 'Authentication failed';
  const words = REFUSED_WORDS.find((refused) => message.toLowerCase().includes(refused));
  if (words) return words;
  // Git says this for a 404, and it is no refused login
  if (/(?:repository|project) .*not found/i.test(message)) return 'the repository was not found';
  if (isPartialCloneUnsupported(error)) return 'filtering not recognized';
  if (message.includes('mismatched algorithms')) return 'mismatched algorithms';
  return 'Git could not reach the repository';
}

/**
 * A Git error for a URL which messages show shortened: Git can name any part of such a
 * URL, so only what went wrong stays, in words the checks of Git errors know.
 */
function withoutGitText(error: Error, url: string): Error {
  // Written here, so it holds no text of Git
  if (redirectErrors.has(error)) return error;
  const note = `at ${redactRepoUrl(url)} (Git's message is left out, it may show a part of the address)`;
  // A server can write the words of a time limit too, so only the kind of the error stays
  if (isGitTimeoutError(error)) {
    return Object.assign(new Error(`Git operation timed out ${note}`), { code: 'ETIMEDOUT' });
  }
  return new Error(`${knownCause(error)} ${note}`);
}

/** What a message may use of an error of Git for a URL. */
function shownGitError(thrown: unknown, url: string): Error {
  const error = thrown instanceof Error ? thrown : new Error(String(thrown));
  return isHiddenUrl(url) ? withoutGitText(error, url) : error;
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

/** The cause of an error, with the same text as messages show. */
function shownCause(cause: Error | undefined, url: string): Error | undefined {
  if (cause === undefined || cause instanceof PSError) return cause;
  const shown = new Error(redactAbout(cause.message, url));
  const code = 'code' in cause ? cause.code : undefined;
  return code === undefined ? shown : Object.assign(shown, { code });
}

/** Check the address of a clone and of its fallback, before either is given to Git. */
function assertRemotes(url: string, fallbackUrl: string | undefined): void {
  assertRepositoryAddress(url);
  if (fallbackUrl) assertRepositoryAddress(fallbackUrl);
}

/**
 * Git clone error.
 */
export class GitCloneError extends PSError {
  constructor(
    message: string,
    public readonly url: string,
    cause?: Error
  ) {
    super(redactAbout(message, url), ErrorCode.GIT_CLONE_ERROR, { cause: shownCause(cause, url) });
    this.url = redactRepoUrl(url);
    this.name = 'GitCloneError';
  }
}

/**
 * Git authentication error.
 */
export class GitAuthError extends PSError {
  constructor(
    message: string,
    public readonly url: string,
    cause?: Error
  ) {
    super(redactAbout(message, url), ErrorCode.GIT_AUTH_ERROR, { cause: shownCause(cause, url) });
    this.url = redactRepoUrl(url);
    this.name = 'GitAuthError';
  }
}

/**
 * Git ref not found error.
 */
export class GitRefNotFoundError extends PSError {
  constructor(
    public readonly ref: string,
    public readonly url: string,
    cause?: Error
  ) {
    super(`Git ref not found: ${ref} in ${redactRepoUrl(url)}`, ErrorCode.GIT_REF_NOT_FOUND, {
      cause: shownCause(cause, url),
    });
    this.url = redactRepoUrl(url);
    this.name = 'GitRefNotFoundError';
  }
}

/**
 * A message without its URLs, hosts and paths. A name or a port there can hold the words
 * and numbers which tell the errors of Git apart.
 */
function withoutPaths(message: string): string {
  return message
    .split(/\s+/)
    .filter((word) => !/[/@]|\w\.\w/.test(word))
    .join(' ');
}

/**
 * Check if an error is a ref not found error.
 */
function isRefError(error: Error): boolean {
  const message = withoutPaths(error.message.toLowerCase());
  return (
    message.includes('could not find remote branch') ||
    message.includes("couldn't find remote ref") ||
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

/** Time for Git to end by itself after it is stopped. */
const PIPE_RELEASE_DELAY_MS = 500;

/**
 * simple-git stops Git after the time limit. A helper of Git, such as git-remote-http, can
 * live on and hold the pipes, and then our process does not end. So let go of them.
 */
function releasePipesAfter(git: SimpleGit, timeout: number): void {
  git.outputHandler?.((_command, stdout, stderr) => {
    const pipes = [stdout, stderr] as Readable[];
    const timer = setTimeout(
      () => pipes.forEach((pipe) => pipe.destroy()),
      Math.min(timeout + PIPE_RELEASE_DELAY_MS, MAX_TIMER_DELAY_MS)
    );
    // The pipes keep the process alive, the timer alone must not
    timer.unref();
    let open = pipes.length;
    for (const pipe of pipes) {
      pipe.once('close', () => {
        if (--open === 0) clearTimeout(timer);
      });
    }
  });
}

/** The errors of redirects which are written here. A server can write the same words. */
const redirectErrors = new WeakSet<Error>();
/** The keys of the config which turns redirects off, for simple-git to allow them. */
const REDIRECT_CONFIG = ['http.followRedirects', 'http.*.followRedirects'];

function isRedirectError(error: unknown): error is Error {
  return error instanceof Error && redirectErrors.has(error);
}

function isMissingRepository(error: unknown): boolean {
  return error instanceof Error && /repository .* not found/i.test(error.message);
}

/** Git found no repository in the folder, or no folder. It then says "could not read" as well. */
function isNoRepository(error: Error): boolean {
  return error.message.includes('does not appear to be a git repository');
}

/**
 * The error of a repository which Git could not find or may not read.
 * `note` says more about a refused login.
 */
function accessError(url: string, cause: Error, note = ''): GitCloneError | GitAuthError {
  const shown = redactRepoUrl(url);
  return isNoRepository(cause)
    ? new GitCloneError(`No Git repository at ${shown}`, url, cause)
    : new GitAuthError(`Authentication failed for ${shown}${note}`, url, cause);
}

const LOGIN_WORDS = ['permission denied', 'invalid credentials'];

/** A server also hides a private repository as one which is not found. */
const REFUSED_WORDS = [...LOGIN_WORDS, 'repository not found', 'project not found'];

/** A login in an http(s) address. Git itself sends it on to where a redirect leads. */
const ADDRESS_LOGIN = /^(https?:\/\/)[^/?#]*@/i;

/**
 * Whether Git may not follow a redirect of an address. This is the one rule for every Git call.
 * `withToken` are the addresses which get the token of the config.
 */
function mustNotRedirect(address: string, withToken: readonly string[]): boolean {
  return ADDRESS_LOGIN.test(address) || withToken.includes(address);
}

/** The Git config which turns redirects off for the addresses which may not follow one. */
function noRedirectEntries(
  addresses: readonly string[],
  withToken: readonly string[] = []
): [string, string][] {
  const held = [...addresses, ...withToken].filter((url) => mustNotRedirect(url, withToken));
  const plain = held.map((address) => address.replace(ADDRESS_LOGIN, '$1'));
  const urls = new Set([...plain, ...plain.map((url) => dotGitUrl(url) ?? url)]);
  const keys = [...urls].map((url) => `http.${url}.followRedirects`);
  // For a spelling which no key of the address matches. Not for the login of a fallback
  // alone, as it would hold the redirects of the first address too.
  if (addresses.slice(0, 1).some((address) => ADDRESS_LOGIN.test(address))) {
    keys.push('http.followRedirects');
  }
  return keys.map((key) => [key, 'false']);
}

/** Git config as the variables of the environment. */
function configVariables(entries: readonly [string, string][]): Record<string, string> {
  const config: Record<string, string> = { GIT_CONFIG_COUNT: String(entries.length) };
  for (const [index, [key, value]] of entries.entries()) {
    config[`GIT_CONFIG_KEY_${index}`] = key;
    config[`GIT_CONFIG_VALUE_${index}`] = value;
  }
  return config;
}

/**
 * The same entries for `-c`, as Git before 2.31 does not read the variables. Arguments show
 * in the process list, so this is only for entries without a secret.
 */
function configArguments(entries: readonly [string, string][]): string[] {
  // Git ends the name at the first "=", and fails on what is left of such a key
  return entries.filter(([key]) => !key.includes('=')).map(([key, value]) => `${key}=${value}`);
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
  const shown = text.replaceAll(/(https?:\/\/)[^/?#\s']*@/gi, '$1');
  const address =
    addresses.find((url) => shown.includes(`'${url.replace(ADDRESS_LOGIN, '$1')}/`)) ?? first;
  const explanation = new GitError(
    undefined,
    `The registry URL ${redactRepoUrl(address)} answers with a redirect (HTTP ${status}). ` +
      `Redirects are not followed, so that the ${secret} stays on this URL. ` +
      'Set the registry URL to the address it redirects to'
  );
  redirectErrors.add(explanation);
  return explanation;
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
      if (isRedirectError(retryError) || isMissingRepository(retryError)) throw error;
      throw retryError;
    }
  }
}

/**
 * Whether Git failed because of missing or wrong credentials.
 */
function isAuthFailure(error: Error): boolean {
  // The name of the repository is in this message, and can hold any word
  if (isNoRepository(error)) return false;
  const message = withoutPaths(error.message.toLowerCase());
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

    return this.readCheckout(
      ref,
      async (repoPath) => {
        const filePath = this.resolveFilePath(repoPath, basePath);
        if (!(await registryPathExists(filePath))) throw new FileNotFoundError(path);
        // Next to the read, so no other run can swap the folder in between
        if (!(await this.isInRepository(filePath, repoPath))) {
          throw new LinkRefusedError(
            path,
            `Path traversal detected: ${path} links outside the repository. ` +
              `Registry: ${redactRepoUrl(this.url)}`
          );
        }
        return await fs.readFile(filePath, 'utf-8');
      },
      true
    );
  }

  /**
   * Check if a file exists in the registry.
   *
   * @param path - Path to check (may include version tag)
   * @returns True if the file exists, false if the repository does not have it
   * @throws GitCloneError if cloning fails
   * @throws GitRefNotFoundError if the ref doesn't exist
   */
  async exists(path: string): Promise<boolean> {
    const { path: basePath, version } = parseVersionedPath(path);
    return this.readCheckout(
      version ?? this.defaultRef,
      (repoPath) => registryPathExists(this.resolveFilePath(repoPath, basePath)),
      true
    );
  }

  /**
   * List files in a directory.
   *
   * @param path - Directory path (may include version tag)
   * @returns Array of file/directory names, empty if the repository does not have the directory
   * @throws GitCloneError if cloning fails
   * @throws GitRefNotFoundError if the ref doesn't exist
   */
  async list(path: string): Promise<string[]> {
    const { path: basePath, version } = parseVersionedPath(path);
    const entries = await this.readCheckout(
      version ?? this.defaultRef,
      async (repoPath) => {
        const dirPath = this.resolveDirectoryPath(repoPath, basePath);
        const leaves =
          (await registryPathExists(dirPath)) && !(await this.isInRepository(dirPath, repoPath));
        return leaves ? [] : await listRegistryFolder(dirPath);
      },
      true
    );
    return entries.map((e) => (e.isDirectory() ? `${e.name}/` : e.name));
  }

  /**
   * Force refresh the cache for a specific ref.
   *
   * @param ref - Git ref to refresh (defaults to defaultRef)
   */
  async refresh(ref?: string): Promise<void> {
    const targetRef = ref ?? this.defaultRef;
    assertGitRef(targetRef, this.transportUrl);
    await this.lockCheckout(targetRef, (lookup) => this.cloneIntoCache(targetRef, { lookup }));
  }

  /**
   * Clone the default ref into the cache again, at a locked commit. The cached copy stays
   * until the new one is complete and matches the commit.
   *
   * @param commit - Commit hash to check out
   * @returns Path to the cached repository
   */
  async cloneAtCommit(commit: string): Promise<string> {
    assertGitRef(this.defaultRef, this.transportUrl);
    return this.lockCheckout(this.defaultRef, (lookup) =>
      this.cloneIntoCache(this.defaultRef, { commit, lookup })
    );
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
    assertGitRef(commit, this.transportUrl);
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
    return this.readCheckout(targetRef, (repoPath) => this.getCurrentCommit(repoPath));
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

    const cloneUrl = this.auth ? this.transportUrl : repoUrl;
    const git = this.createGit(undefined, cloneUrl, fallbackRepoUrl);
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
        throw new GitRefNotFoundError(tag, repoUrl, error);
      }
      if (this.isAccessError(error)) {
        if (fallbackRepoUrl) {
          try {
            await this.atRemote(fallbackRepoUrl, (url) =>
              this.performClone(git, url, targetDir, tag, sparsePath)
            );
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
        throw accessError(repoUrl, error, this.heldBackNote());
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
      // The origin of a clone can be the URL as given
      const urls = [url, this.originalUrl, this.transportUrl];
      err.message = redactAbout(err.message, ...urls);
      if (err.stack) err.stack = redactAbout(err.stack, ...urls);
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
      // `set` would drop what the other process adds
      if (isGitLockError(original)) throw this.redacted(original);
      // Another process fetched all files meanwhile
      if (original.message.includes('no sparse-checkout to add to')) return;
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
   * The folders of a sparse checkout, without names which have special characters.
   *
   * @internal
   */
  async listSparsePaths(targetDir: string): Promise<string[]> {
    const listed = await this.createGit(targetDir).raw([
      '-c',
      'core.quotePath=false',
      'sparse-checkout',
      'list',
    ]);
    // Git still quotes a name with special characters
    return listed.split('\n').filter((line) => line !== '' && !line.startsWith('"'));
  }

  /**
   * Give a new sparse checkout the folders of the one it replaces. A folder which cannot be
   * added is fetched when an import needs it.
   *
   * @param used - Folders which the old checkout has and which were used, empty for all files
   */
  async copySparsePaths(fromDir: string, toDir: string, used: readonly string[]): Promise<void> {
    if (!(await this.isSparseCheckout(toDir))) return;
    try {
      if (used.includes('')) {
        await this.disableSparseCheckout(toDir);
        return;
      }
      await this.addSparsePaths(toDir, used);
      if (!(await this.isSparseCheckout(fromDir))) return;
      await this.addSparsePaths(toDir, await this.listSparsePaths(fromDir));
    } catch {
      // The new checkout has the folder it was cloned for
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
    const address = this.auth ? this.transportUrl : repoUrl;
    const git = this.createGit(undefined, address);
    try {
      return await this.atRemote(address, (url) => git.listRemote([...flags, '--', url, ...refs]));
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

    const cloneUrl = this.auth ? this.transportUrl : repoUrl;
    const git = this.createGit(undefined, cloneUrl, fallbackRepoUrl);
    try {
      await this.atRemote(cloneUrl, (url) =>
        this.performClone(git, url, targetDir, ref, sparsePath)
      );
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      if (isGitTimeoutError(error)) {
        throw createGitTimeoutError(repoUrl, this.timeout, error);
      }
      // Before the login: the name of the ref is in the message of Git, and can hold its words
      if (isRefError(error)) {
        throw new GitRefNotFoundError(ref, repoUrl, error);
      }
      if (this.isAccessError(error) && fallbackRepoUrl) {
        try {
          await this.atRemote(fallbackRepoUrl, (url) =>
            this.performClone(git, url, targetDir, ref, sparsePath)
          );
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
      if (this.isAuthError(error) || isNoRepository(error)) {
        throw accessError(repoUrl, error, this.heldBackNote());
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
   * `cloneAtTag` and `cloneSparse`: timeout, missing ref, auth, or a plain clone failure.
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
    if (ref && isRefError(fbError)) {
      return new GitRefNotFoundError(ref, fallbackRepoUrl, fbError);
    }
    if (this.isRefused(fbError)) {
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
   * Read from the checkout of a ref, which another run can replace meanwhile.
   *
   * @param mustSettle - For a read which takes a missing checkout for a missing file
   */
  private readCheckout<T>(
    ref: string,
    read: (repoPath: string) => Promise<T>,
    mustSettle = false
  ): Promise<T> {
    return readReplaceable(() => this.ensureCloned(ref), read, mustSettle);
  }

  private async lookUpCache(ref: string): Promise<CacheLookup> {
    const startedAt = Date.now();
    const entry = await this.cacheManager.get(this.url, ref);
    return { startedAt, cachedAt: entry?.metadata.lastUpdated };
  }

  /** Change the checkout of a ref while no other run does, and look it up before. */
  private async lockCheckout(
    ref: string,
    change: (lookup: CacheLookup) => Promise<string>
  ): Promise<string> {
    // Before the wait, so that a copy which another run adds after it is a new one
    const lookup = await this.lookUpCache(ref);
    return withCheckoutLock(this.cacheManager.getCachePath(this.url, ref), this.timeout, () =>
      change(lookup)
    );
  }

  /**
   * Ensure the repository is cloned and at the correct ref.
   */
  private async ensureCloned(ref: string): Promise<string> {
    assertGitRef(ref, this.transportUrl);
    if (!this.cacheEnabled) {
      return this.lockCheckout(ref, (lookup) => this.cloneIntoCache(ref, { lookup }));
    }
    const entry = await this.cacheManager.get(this.url, ref);
    if (entry && !entry.isStale) return entry.path;
    return this.lockCheckout(ref, (lookup) => this.provideCopy(ref, lookup));
  }

  /** The cached copy, which is updated or cloned when it is missing or expired. */
  private async provideCopy(ref: string, lookup: CacheLookup): Promise<string> {
    await restoreFolder(
      this.cacheManager.getCachePath(this.url, ref),
      async (folder) => (await this.cacheManager.get(this.url, ref, folder)) !== null
    );
    // Another run can have updated it while this one waited
    const entry = await this.cacheManager.get(this.url, ref);
    if (entry && !entry.isStale) return entry.path;
    if (entry) {
      try {
        return await this.updateCopy(entry.path, ref, lookup);
      } catch (err) {
        if (err instanceof FolderInUseError) throw err;
        if (err instanceof Error && isGitTimeoutError(err)) throw err;
        // If the update fails, try a fresh clone
      }
    }
    return this.cloneIntoCache(ref, { lookup, acceptsCached: true });
  }

  /**
   * Clone next to the cached copy, which stays until the new one is complete.
   *
   * @param options.build - Fills the folder of the new copy, a clone by default
   */
  private async cloneIntoCache(
    ref: string,
    options: {
      lookup: CacheLookup;
      commit?: string;
      acceptsCached?: boolean;
      build?: (folder: string) => Promise<void>;
    }
  ): Promise<string> {
    const { commit, acceptsCached = false } = options;
    const build = options.build ?? ((folder: string) => this.clone(folder, ref));
    const cachePath = this.cacheManager.getCachePath(this.url, ref);
    const { startedAt, cachedAt } = options.lookup;
    const verify = (folder: string, expected: string): Promise<void> =>
      verifyGitRepositoryCheckout(folder, '.git', expected, new Set([GIT_CACHE_META_FILE]));
    const isUsable = async (folder: string): Promise<boolean> => {
      const entry = await this.cacheManager.get(this.url, ref, folder);
      if (!entry) return false;
      // Without a commit, an older copy is what this clone replaces
      if (commit === undefined) {
        // Another run can write the time of its copy before our look, and add the copy after
        if (acceptsCached && !entry.isStale) return true;
        const { lastUpdated } = entry.metadata;
        // A clock which went back makes the copy which was there look new
        return lastUpdated !== cachedAt && lastUpdated >= startedAt;
      }
      try {
        await verify(folder, commit);
        return true;
      } catch {
        return false;
      }
    };
    // Another run can have added it while this one waited
    if (!(await isUsable(cachePath))) {
      await replaceFolder(
        cachePath,
        async (folder) => {
          await build(folder);
          if (commit !== undefined) await this.checkoutCommit(folder, commit);
          const commitHash = commit ?? (await this.getCurrentCommit(folder));
          await this.cacheManager.set(this.url, ref, commitHash, folder);
          if (commit !== undefined) await verify(folder, commit);
          assertCheckoutLock(cachePath);
        },
        isUsable
      );
    }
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
        // Try cloning without branch specification and checkout afterward
        try {
          await this.atRemote(cloneUrl, (url) => git.clone(url, targetPath, ['--depth=1']));
          const repoGit = this.createGit(targetPath);
          await hidingGitText(cloneUrl, () => repoGit.fetch(['origin', ref, '--depth=1']));
          await repoGit.checkout(ref);
        } catch (fetchErr) {
          const fetchError = fetchErr instanceof Error ? fetchErr : new Error(String(fetchErr));
          if (isGitTimeoutError(fetchError)) {
            throw createGitTimeoutError(this.url, this.timeout, fetchError);
          }
          if (isRefError(fetchError)) {
            throw new GitRefNotFoundError(ref, this.transportUrl, fetchError);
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
          await this.cloneFallback(this.fallbackUrl, targetPath, ref, git);
          warnFallbackUsed(this.url, this.fallbackUrl);
          return;
        }
        throw accessError(this.url, error, this.heldBackNote());
      }

      throw new GitCloneError(
        `Failed to clone repository: ${redactAbout(error.message, this.url, this.transportUrl)}`,
        this.url,
        error
      );
    }
  }

  /**
   * Clone from the fallback URL after the first one refused.
   * Handles both branch-specific and fallback-to-full-clone strategies.
   */
  private async cloneFallback(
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
      await this.atRemote(url, (address) =>
        git.clone(address, targetPath, ['--depth=1', `--branch=${ref}`, '--single-branch'])
      );
      return;
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      if (isGitTimeoutError(error) || !isRefError(error)) {
        throw this.fallbackError(url, ref, error);
      }
    }

    // Try cloning without branch specification and checkout afterward
    try {
      await this.atRemote(url, (address) => git.clone(address, targetPath, ['--depth=1']));
      const repoGit = this.createGit(targetPath);
      await hidingGitText(url, () => repoGit.fetch(['origin', ref, '--depth=1']));
      await repoGit.checkout(ref);
    } catch (err) {
      throw this.fallbackError(url, ref, err instanceof Error ? err : new Error(String(err)));
    }
  }

  /** The error when the fallback URL fails too: timeout, missing ref, auth, or a plain failure. */
  private fallbackError(url: string, ref: string, error: Error): Error {
    if (isGitTimeoutError(error)) {
      return createGitTimeoutError(url, this.timeout, error);
    }
    if (isRefError(error)) {
      return new GitRefNotFoundError(ref, url, error);
    }
    if (this.isRefused(error)) {
      return new GitAuthError(
        `Authentication failed for both ${redactRepoUrl(this.url)} and fallback ${redactRepoUrl(url)}`,
        url,
        error
      );
    }
    return new GitCloneError(
      `Failed to clone repository: ${redactAbout(error.message, url, this.transportUrl)}`,
      url,
      error
    );
  }

  /**
   * Fetch the ref into the Git data of a cached copy. Its files and its commit stay, because
   * other runs read them.
   *
   * @returns The commit of the ref
   */
  private async fetchCommit(repoPath: string, ref: string): Promise<string> {
    const git = this.createGit(repoPath);

    try {
      // The Git data can be copied next, so nothing may tidy it up in the background
      await hidingGitText(this.url, () => git.fetch(['origin', ref, '--depth=1', '--no-auto-gc']));
      return (await git.revparse(['FETCH_HEAD^{commit}'])).trim();
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      if (isGitTimeoutError(error)) {
        throw createGitTimeoutError(this.url, this.timeout, error);
      }

      // The copy still has a ref which was deleted in the repository, so it is not used here
      if (isRefError(error)) throw new GitRefNotFoundError(ref, this.transportUrl, error);

      throw this.redacted(error);
    }
  }

  /** Whether a file of the commit was changed or deleted in a cached copy. */
  private async hasChangedFiles(repoPath: string): Promise<boolean> {
    const status = await this.createGit(repoPath).raw([
      'status',
      '--porcelain',
      '--untracked-files=no',
    ]);
    return status.trim() !== '';
  }

  /**
   * Remove the Git data of replaced commits, which each update would copy again. Only for a
   * folder which no other run reads yet.
   */
  private async dropOldCommits(folder: string): Promise<void> {
    const gitDir = join(folder, '.git');
    const git = this.createGit(folder);
    const objectsDir = join(gitDir, 'objects');
    const packDir = join(objectsDir, 'pack');
    try {
      // Behind a link is a repository of the user
      for (const path of [gitDir, objectsDir]) {
        if (!(await fs.lstat(path)).isDirectory()) return;
      }
      const inside = await fs.readdir(objectsDir, { withFileTypes: true });
      if (inside.some((entry) => entry.isSymbolicLink())) return;
      // Both keep the commit which was there before
      await fs.rm(join(gitDir, 'logs'), { recursive: true, force: true });
      await fs.rm(join(gitDir, 'ORIG_HEAD'), { force: true });
      await git.raw(['prune', '--expire=now']);
      const packs = (await fs.readdir(packDir)).filter((name) => /^pack-.*\.pack$/.test(name));
      if (packs.length > MAX_PACKS) {
        await git.raw(['repack', '-a', '-d', '-q']);
      }
    } catch {
      // The copy is right, only larger than it has to be
    }
  }

  /**
   * Update an expired copy. A new commit is checked out next to it, in a copy of its Git data,
   * so that nobody reads files of two commits or half of a file.
   */
  private async updateCopy(repoPath: string, ref: string, lookup: CacheLookup): Promise<string> {
    const commit = await this.fetchCommit(repoPath, ref);
    if (
      commit === (await this.getCurrentCommit(repoPath)) &&
      !(await this.hasChangedFiles(repoPath))
    ) {
      await this.cacheManager.touch(this.url, ref, commit);
      return repoPath;
    }
    return this.cloneIntoCache(ref, {
      lookup,
      acceptsCached: true,
      build: async (folder) => {
        await fs.mkdir(folder);
        await fs.cp(join(repoPath, '.git'), join(folder, '.git'), {
          recursive: true,
          verbatimSymlinks: true,
          mode: constants.COPYFILE_FICLONE,
          filter: (path) => isKeptGitFile(join(repoPath, '.git'), path),
        });
        // Has the time when the copy was created
        await fs.copyFile(join(repoPath, GIT_CACHE_META_FILE), join(folder, GIT_CACHE_META_FILE));
        await this.createGit(folder).reset(['--hard', commit]);
        await this.dropOldCommits(folder);
      },
    });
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
      allowConfig: [...ALLOWED_CONFIG],
    };

    if (baseDir) {
      options.baseDir = baseDir;
    }

    const token = this.auth?.type === 'token' ? this.resolveToken() : undefined;
    // Not limited to an SSH registry URL: a fallback URL, and the origin of a
    // clone made from it, can be SSH. Git ignores the command over HTTPS.
    const sshKeyPath = this.auth?.type === 'ssh' ? this.auth.sshKeyPath : undefined;

    // The addresses which this client can ask, the one for a message first
    const asked = [
      ...addresses,
      this.transportUrl,
      this.originalUrl,
      this.fallbackUrl,
      ...(baseDir ? remoteAddresses(baseDir) : []),
    ].filter((address): address is string => Boolean(address));
    const withToken = token ? this.tokenAddresses() : [];
    const noRedirect = noRedirectEntries(asked, withToken);
    const entries = [...(token ? this.tokenConfig(token) : []), ...noRedirect];
    options.config = [...GIT_CONFIG_OVERRIDES, ...configArguments(noRedirect)];
    const overrides: Record<string, string> = entries.length ? configVariables(entries) : {};
    if (sshKeyPath) {
      const keyPath = sshKeyPath.replaceAll("'", String.raw`'\''`);
      // IdentitiesOnly: otherwise ssh offers every agent key before this one.
      overrides['GIT_SSH_COMMAND'] = `ssh -o IdentitiesOnly=yes -i '${keyPath}'`;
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
      allowUnsafeConfigEnvCount: entries.length > 0,
      allowUnsafeSshCommand: Boolean(sshKeyPath),
    };
    if (entries.length) {
      // Else simple-git warns about the keys of these entries, and prints their URLs
      options.allowConfig = [...ALLOWED_CONFIG, ...REDIRECT_CONFIG];
    }
    // The one place which sees the text of each failed command first
    const secrets = secretForms(asked, token);
    const secret = token ? 'token' : 'login';
    if (entries.length || secrets.length) {
      options.errors = (error, result) =>
        (entries.length ? redirectExplanation(result.stdErr, asked, secret) : undefined) ??
        withoutSecrets(error, asked, secrets);
    }
    useAbsoluteGit(options);

    const git = simpleGit(options);
    git.env(env);
    releasePipesAfter(git, this.timeout);

    return git;
  }

  /** Why a configured token did not reach a URL, for the message of a failed login. */
  private heldBackNote(): string {
    // With auth, Git is asked for this URL. It keeps the http:// which `url` loses.
    const url = this.transportUrl;
    const token = this.auth?.type === 'token' ? this.resolveToken() : undefined;
    if (!token || !/^http:\/\//i.test(url)) return '';
    return (
      `. Registry token not sent to ${redactRepoUrl(url)}: a token is sent only over https://. ` +
      'Use an https:// URL in registry.git.url or in `registries`.'
    );
  }

  /** The addresses which get the token of the config. */
  private tokenAddresses(): string[] {
    // Git requests the transport URL, which can lack the ".git" of the normalized
    // one. A token is never sent over plain http.
    return [this.url, this.transportUrl].filter((url) => /^https:\/\//i.test(url));
  }

  /**
   * Git config, passed in the environment, that sends the token to the registry
   * URL only. Redirects are off, see mustNotRedirect: Git would send the header
   * to the new address.
   */
  private tokenConfig(token: string): [string, string][] {
    const credentials = Buffer.from(`${token}:`).toString('base64');
    const header = `Authorization: Basic ${credentials}`;
    const written = this.tokenAddresses();
    // And the ".git" form, for the retry after a redirect
    const urls = new Set([...written, ...written.map((url) => dotGitUrl(url) ?? url)]);
    return [...urls].flatMap((url): [string, string][] => [
      // The empty value drops the headers of the user's config for this URL, so
      // that only one Authorization header is sent.
      [`http.${url}.extraHeader`, ''],
      [`http.${url}.extraHeader`, header],
    ]);
  }

  /**
   * Run a Git command against `url`. GitLab redirects a URL without `.git`, so a
   * redirected one is tried once more with it, on the same host. Anything else
   * fails with the redirect error.
   */
  private atRemote<T>(url: string, run: (url: string) => Promise<T>): Promise<T> {
    return hidingGitText(url, () => followingDotGit(url, run));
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
    const message = error.message.toLowerCase();
    return isAuthFailure(error) || LOGIN_WORDS.some((words) => message.includes(words));
  }

  /** A server also hides a private repository as one which is not found. */
  private isRefused(error: Error): boolean {
    if (isNoRepository(error)) return false;
    const message = error.message.toLowerCase();
    return isAuthFailure(error) || REFUSED_WORDS.some((words) => message.includes(words));
  }

  /** Whether another URL may still give the repository. */
  private isAccessError(error: Error): boolean {
    return this.isRefused(error) || isNoRepository(error);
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
  if (unaryMatch) return parseBound(unaryMatch[2]!) !== null;
  if (trimmed.includes(' ')) {
    return trimmed.split(/\s+/).every(isSemverRange);
  }
  const comparatorMatch = /^(>=|<=|>|<|=)(.+)$/.exec(trimmed);
  return comparatorMatch ? parseBound(comparatorMatch[2]!) !== null : false;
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
    const bound = parseBound(unaryMatch[2]!);
    if (!bound) return false;
    return unaryMatch[1] === '^' ? satisfiesCaret(v, bound) : satisfiesTilde(v, bound);
  }

  // Compound range (space-separated comparators): >=1.0.0 <2.0.0
  if (trimmed.includes(' ')) {
    return trimmed.split(/\s+/).every((part) => satisfiesRange(v, part));
  }

  const compMatch = /^(>=|<=|>|<|=?)(.+)$/.exec(trimmed);
  if (!compMatch) return false;
  const bound = parseBound(compMatch[2]!);
  return bound !== null && satisfiesComparator(v, compMatch[1]!, bound);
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
  const { env, allowEnvironment } = buildGitEnvironment(
    entries.length ? configVariables(entries) : {}
  );
  const options: Partial<SimpleGitOptions> = {
    timeout: {
      block: timeout,
      stdErr: false,
      stdOut: false,
    },
    config: [...GIT_CONFIG_OVERRIDES, ...configArguments(entries)],
    allowConfig: [...ALLOWED_CONFIG],
    allowEnvironment,
  };
  if (entries.length) {
    options.allowConfig = [...ALLOWED_CONFIG, ...REDIRECT_CONFIG];
    options.unsafe = { allowUnsafeConfigEnvCount: true };
  }
  const secrets = secretForms([address]);
  if (entries.length || secrets.length) {
    options.errors = (error, result) =>
      (entries.length ? redirectExplanation(result.stdErr, [address], 'login') : undefined) ??
      withoutSecrets(error, [address], secrets);
  }
  useAbsoluteGit(options);
  const git = baseDir ? simpleGit(baseDir, options) : simpleGit(options);
  git.env(env);
  releasePipesAfter(git, timeout);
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
  const timeout = normalizeGitTimeout(options.timeout);
  try {
    return await followingDotGit(repoUrl, (url) => probeRemote(url, ref, timeout));
  } catch (err) {
    const error = shownGitError(err, repoUrl);

    if (isGitTimeoutError(error)) {
      return {
        accessible: false,
        error: `Timed out after ${timeout}ms while contacting ${redactRepoUrl(repoUrl)}. Check your network connection and VPN settings.`,
      };
    }

    if (redirectErrors.has(error)) {
      return { accessible: false, error: error.message };
    }

    if (isAuthFailure(error)) {
      return {
        accessible: false,
        error: `Authentication failed for ${redactRepoUrl(repoUrl)}. If behind a firewall/VPN, configure a GitHub personal access token.`,
      };
    }

    return {
      accessible: false,
      error: `Failed to reach ${redactRepoUrl(repoUrl)}: ${redactAbout(error.message, repoUrl)}. Check your network connection and VPN settings.`,
    };
  }
}
