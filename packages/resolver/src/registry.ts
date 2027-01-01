import { promises as fs, type Dirent } from 'node:fs';
import { join } from 'node:path';
import { FileNotFoundError } from '@promptscript/core';
import { redactRepoUrl, redactUrl } from './git-url-utils.js';
import { isMissingFile, LinkRefusedError, mayReadPath } from './repository-files.js';
import { readSourceText } from './editor-limits.js';

/**
 * Registry interface for fetching PromptScript files.
 */
export interface Registry {
  /**
   * Fetch the content of a file from the registry.
   *
   * @param path - Path to the file (relative to registry root)
   * @returns File content as string
   * @throws FileNotFoundError if the file doesn't exist
   */
  fetch(path: string): Promise<string>;

  /**
   * Check if a file exists in the registry.
   *
   * @param path - Path to check
   * @returns True if the file exists, false if the registry does not have it
   * @throws When the registry cannot be read, so that nobody takes this for a missing file
   */
  exists(path: string): Promise<boolean>;

  /**
   * List files in a directory.
   *
   * @param path - Directory path
   * @returns Array of file/directory names, empty if the registry does not have the directory
   * @throws When the registry cannot be read, so that nobody takes this for an empty directory
   */
  list(path: string): Promise<string[]>;
}

/**
 * Read a file. An error for a missing one is a {@link FileNotFoundError}.
 *
 * @internal
 */
export async function readRegistryFile(path: string): Promise<string> {
  try {
    return await readSourceText(path);
  } catch (error) {
    throw isMissingFile(error) ? new FileNotFoundError(path) : error;
  }
}

/**
 * Whether there is a file or folder. Other errors, such as a missing permission, are thrown.
 *
 * @internal
 */
export async function registryPathExists(path: string): Promise<boolean> {
  try {
    await fs.stat(path);
    return true;
  } catch (error) {
    if (isMissingFile(error)) return false;
    throw error;
  }
}

/**
 * The entries of a folder, none when it is missing. Other errors are thrown.
 *
 * @internal
 */
export async function listRegistryFolder(path: string): Promise<Dirent[]> {
  try {
    return await fs.readdir(path, { withFileTypes: true });
  } catch (error) {
    if (isMissingFile(error)) return [];
    throw error;
  }
}

/** The names in the index of a folder of an HTTP registry. */
function parseIndex(content: string): string[] {
  let index: unknown;
  try {
    index = JSON.parse(content);
  } catch {
    // Told below, without the text of the answer
  }
  if (Array.isArray(index) && index.every((name): name is string => typeof name === 'string')) {
    return index;
  }
  throw new Error('.index.json is not a JSON list of names');
}

/**
 * Options for FileSystemRegistry.
 */
export interface FileSystemRegistryOptions {
  /** Root directory for the registry */
  rootPath: string;
  /** Project which uses the registry. Links of its files stay in its repository. */
  projectRoot?: string;
}

/**
 * Registry implementation backed by the local filesystem.
 */
export class FileSystemRegistry implements Registry {
  private readonly rootPath: string;
  private readonly projectRoot: string | undefined;

  constructor(options: FileSystemRegistryOptions) {
    this.rootPath = options.rootPath;
    this.projectRoot = options.projectRoot;
  }

  /** Whether a link of the folder leads to a file which an import may not read either. */
  private async isRefused(fullPath: string): Promise<boolean> {
    if (mayReadPath(fullPath, this.rootPath, this.projectRoot)) return false;
    // Throws for a path which cannot be read, such as a loop of links
    await registryPathExists(fullPath);
    return true;
  }

  /**
   * Resolve a path relative to the registry root.
   */
  private resolvePath(path: string): string {
    return join(this.rootPath, path);
  }

  async fetch(path: string): Promise<string> {
    const fullPath = this.resolvePath(path);
    if (await this.isRefused(fullPath)) throw new LinkRefusedError(path);
    return readRegistryFile(fullPath);
  }

  async exists(path: string): Promise<boolean> {
    return registryPathExists(this.resolvePath(path));
  }

  async list(path: string): Promise<string[]> {
    const fullPath = this.resolvePath(path);
    if (await this.isRefused(fullPath)) return [];
    const entries = await listRegistryFolder(fullPath);
    return entries.map((e) => (e.isDirectory() ? `${e.name}/` : e.name));
  }
}

/**
 * Options for HttpRegistry.
 */
export interface HttpRegistryOptions {
  /** Base URL of the registry */
  baseUrl: string;
  /** Authentication options. Sent only over `https://`, to the host of `baseUrl`. */
  auth?: {
    /** Auth type: 'bearer' or 'basic' */
    type: 'bearer' | 'basic';
    /** Token for bearer auth, or "username:password" for basic */
    token: string;
    /** Where the token comes from, to name it in errors. Default: `registry.auth.token`. */
    tokenSource?: string;
  };
  /** Cache settings */
  cache?: {
    /** Whether caching is enabled */
    enabled: boolean;
    /** TTL in milliseconds */
    ttl: number;
  };
  /** Retry settings */
  retry?: {
    /** Maximum number of retries */
    maxRetries: number;
    /** Initial delay in ms (doubles each retry) */
    initialDelay: number;
  };
  /** Request timeout in ms */
  timeout?: number;
  /** Told why the token is not sent. Default: a Node warning. */
  onWarning?: (message: string) => void;
}

/** As many redirects as `fetch` follows */
const MAX_REDIRECTS = 20;
/** The statuses whose `Location` `fetch` follows */
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

/**
 * The URL a redirect leads to. As `fetch`, only http and https without
 * credentials. The error holds no text of the `Location`.
 */
function redirectTarget(location: string, from: string): string {
  const next = URL.canParse(location, from) ? new URL(location, from) : undefined;
  if (!next || !/^https?:$/.test(next.protocol) || next.username || next.password) {
    throw new Error('Unsupported redirect');
  }
  return next.href;
}

function isHttps(url: string): boolean {
  return URL.canParse(url) && new URL(url).protocol === 'https:';
}

/** An answer of the registry which is no success. */
class HttpStatusError extends Error {
  constructor(
    readonly status: number,
    statusText: string
  ) {
    super(`HTTP ${status}: ${statusText}`);
  }
}

/** Whether an error is the answer that there is no such file. The text of an error can hold "404" too. */
function isNotFoundAnswer(error: unknown): boolean {
  return error instanceof HttpStatusError && error.status === 404;
}

/** What a header value cannot hold, such as a line break. */
const NOT_IN_A_HEADER = /[^\t\x20-\x7E\x80-\xFF]/;

/** Shorter parts of a token are too common in other words to be replaced. */
const MIN_SECRET_PART = 4;

/** The token in every form an error of a request can hold, the longest first. */
function secretForms(token: string): string[] {
  const parts = [token, token.trim(), ...token.split(/[\s:]+/)];
  return parts
    .flatMap((part) => [part, Buffer.from(part).toString('base64')])
    .filter((part) => part.length >= MIN_SECRET_PART)
    .sort((left, right) => right.length - left.length);
}

/** The code of a network error, such as `ECONNREFUSED`. The text of `fetch` leaves it out. */
function networkErrorCode(error: unknown): string | undefined {
  const cause = error instanceof Error ? error.cause : undefined;
  const code = cause instanceof Error && 'code' in cause ? cause.code : undefined;
  return typeof code === 'string' && /^[A-Z][A-Z0-9_]+$/.test(code) ? code : undefined;
}

interface CacheEntry {
  content: string;
  timestamp: number;
}

/**
 * Registry implementation backed by HTTP.
 */
export class HttpRegistry implements Registry {
  private readonly baseUrl: string;
  private readonly auth?: HttpRegistryOptions['auth'];
  private readonly cacheEnabled: boolean;
  private readonly cacheTtl: number;
  private readonly maxRetries: number;
  private readonly initialDelay: number;
  private readonly timeout: number;
  private readonly cache = new Map<string, CacheEntry>();

  constructor(options: HttpRegistryOptions) {
    this.baseUrl = options.baseUrl.replace(/\/$/, ''); // Remove trailing slash
    if (options.auth) {
      // YAML gives a number for an unquoted token of digits
      const token = options.auth.token.toString();
      // A token read from a file often ends with a line break. Cut off here, so that the value
      // which is checked is the one which is sent.
      this.auth = {
        ...options.auth,
        token: options.auth.type === 'bearer' ? token.trimEnd() : token,
      };
    }
    this.cacheEnabled = options.cache?.enabled ?? false;
    this.cacheTtl = options.cache?.ttl ?? 300000; // 5 minutes default
    this.maxRetries = options.retry?.maxRetries ?? 3;
    this.initialDelay = options.retry?.initialDelay ?? 1000;
    this.timeout = options.timeout ?? 30000;

    if (this.auth && !isHttps(this.baseUrl)) {
      const warn = options.onWarning ?? ((message: string) => process.emitWarning(message));
      warn(
        `Registry token not sent to ${redactRepoUrl(this.baseUrl)}: a token is sent only ` +
          'over https://. Use an https:// URL in registry.url.'
      );
    } else if (this.auth?.type === 'bearer' && NOT_IN_A_HEADER.test(this.auth.token)) {
      // Checked here, because the error of a request would quote the token
      throw new Error(
        `The registry token in ${this.auth.tokenSource ?? 'registry.auth.token'} holds a line ` +
          'break or another character that cannot be sent. Set it to the token only.'
      );
    }
  }

  /**
   * Build full URL for a path.
   */
  private buildUrl(path: string): string {
    const normalizedPath = path.startsWith('/') ? path : `/${path}`;
    return `${this.baseUrl}${normalizedPath}`;
  }

  /**
   * The headers for a URL. The token goes only over https to the registry itself.
   */
  private buildHeaders(url: string): Record<string, string> {
    if (!this.auth || !isHttps(url) || new URL(url).origin !== new URL(this.baseUrl).origin) {
      return {};
    }
    const { type, token } = this.auth;
    if (type === 'bearer') return { Authorization: `Bearer ${token}` };
    return { Authorization: `Basic ${Buffer.from(token).toString('base64')}` };
  }

  /**
   * `fetch` that checks every redirect before it sends the token there.
   */
  private async request(url: string, options: RequestInit): Promise<Response> {
    if (!this.auth || !isHttps(this.baseUrl)) {
      return fetch(url, { ...options, headers: {} });
    }
    let target = url;
    for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects++) {
      const response = await fetch(target, {
        ...options,
        headers: this.buildHeaders(target),
        redirect: 'manual',
      });
      const location = REDIRECT_STATUSES.has(response.status)
        ? response.headers.get('location')
        : null;
      if (!location) return response;
      target = redirectTarget(location, target);
    }
    throw new Error('Too many redirects');
  }

  /**
   * Sleep for specified milliseconds.
   */
  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /**
   * Fetch with timeout.
   */
  private async fetchWithTimeout(url: string, options: RequestInit): Promise<Response> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), this.timeout);

    try {
      return await this.request(url, {
        ...options,
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timeoutId);
    }
  }

  /**
   * Check if an error should not be retried.
   */
  private isNonRetryableError(error: Error): boolean {
    const isClientError =
      error instanceof HttpStatusError && error.status >= 400 && error.status < 500;
    return isClientError || error.name === 'AbortError';
  }

  /**
   * Handle HTTP response, throwing for errors.
   */
  private handleResponse(response: Response): Response {
    if (response.ok) {
      return response;
    }

    throw new HttpStatusError(response.status, response.statusText);
  }

  /**
   * Fetch with retry logic.
   */
  private async fetchWithRetry(url: string): Promise<Response> {
    let lastError: Error | undefined;
    let delay = this.initialDelay;

    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      try {
        const response = await this.fetchWithTimeout(url, {
          method: 'GET',
        });

        return this.handleResponse(response);
      } catch (err) {
        const error = err instanceof Error ? err : new Error(String(err));

        if (this.isNonRetryableError(error)) {
          throw error;
        }

        lastError = error;
      }

      // Wait before retry (except on last attempt)
      if (attempt < this.maxRetries) {
        await this.sleep(delay);
        delay *= 2; // Exponential backoff
      }
    }

    throw lastError ?? new Error('Unknown fetch error');
  }

  /** The error to show for a request which failed. */
  private requestError(action: string, path: string, error: unknown): Error {
    const registry = redactRepoUrl(this.baseUrl);
    let message = error instanceof Error ? error.message : String(error);
    if (error instanceof Error && error.name === 'AbortError') {
      message = `Request timeout after ${this.timeout}ms`;
    }
    let clean = redactUrl(message.replaceAll(this.baseUrl, () => registry));
    for (const secret of this.auth ? secretForms(this.auth.token) : []) {
      clean = clean.replaceAll(secret, '***');
    }
    const code = networkErrorCode(error);
    const reason = code ? `${clean} (${code})` : clean;
    // Without the cause, which can hold more than the message shows
    return new Error(`Failed to ${action} ${path} from ${registry}: ${reason}`);
  }

  /**
   * Check if cached entry is still valid.
   */
  private isCacheValid(entry: CacheEntry): boolean {
    return Date.now() - entry.timestamp < this.cacheTtl;
  }

  async fetch(path: string): Promise<string> {
    // Check cache first
    if (this.cacheEnabled) {
      const cached = this.cache.get(path);
      if (cached && this.isCacheValid(cached)) {
        return cached.content;
      }
    }

    const url = this.buildUrl(path);

    try {
      const response = await this.fetchWithRetry(url);
      const content = await response.text();

      // Store in cache
      if (this.cacheEnabled) {
        this.cache.set(path, {
          content,
          timestamp: Date.now(),
        });
      }

      return content;
    } catch (err) {
      if (isNotFoundAnswer(err)) {
        throw new FileNotFoundError(path);
      }
      throw this.requestError('fetch', path, err);
    }
  }

  async exists(path: string): Promise<boolean> {
    try {
      const url = this.buildUrl(path);
      this.handleResponse(await this.fetchWithTimeout(url, { method: 'HEAD' }));
      return true;
    } catch (err) {
      if (isNotFoundAnswer(err)) return false;
      throw this.requestError('check', path, err);
    }
  }

  async list(path: string): Promise<string[]> {
    // HTTP registries typically don't support listing
    // This would need a specific API endpoint (e.g., .index.json)
    const url = this.buildUrl(`${path}/.index.json`);

    try {
      const response = this.handleResponse(await this.fetchWithTimeout(url, { method: 'GET' }));
      return parseIndex(await response.text());
    } catch (err) {
      if (isNotFoundAnswer(err)) return [];
      throw this.requestError('list', path, err);
    }
  }

  /**
   * Clear the cache.
   */
  clearCache(): void {
    this.cache.clear();
  }
}

/**
 * Options for CompositeRegistry.
 */
export interface CompositeRegistryOptions {
  /** Registries to compose (checked in order) */
  registries: Registry[];
}

/**
 * Registry that combines multiple registries with fallback.
 */
export class CompositeRegistry implements Registry {
  private readonly registries: Registry[];

  constructor(options: CompositeRegistryOptions) {
    this.registries = options.registries;
  }

  async fetch(path: string): Promise<string> {
    let missing: FileNotFoundError | undefined;
    const failures: unknown[] = [];

    for (const registry of this.registries) {
      try {
        return await registry.fetch(path);
      } catch (err) {
        // Continue to next registry
        if (err instanceof FileNotFoundError) missing = err;
        else failures.push(err);
      }
    }

    // A registry which cannot be read could have the file
    if (failures.length > 0) throw failures.at(-1);
    throw missing ?? new FileNotFoundError(path);
  }

  async exists(path: string): Promise<boolean> {
    const failures: unknown[] = [];

    for (const registry of this.registries) {
      try {
        if (await registry.exists(path)) return true;
      } catch (err) {
        // As in fetch(), the next registry can have the file
        failures.push(err);
      }
    }

    if (failures.length > 0) throw failures.at(-1);
    return false;
  }

  async list(path: string): Promise<string[]> {
    const allEntries = new Set<string>();

    // An error is thrown: without the entries of one registry the list would be incomplete
    for (const registry of this.registries) {
      const entries = await registry.list(path);
      entries.forEach((e) => allEntries.add(e));
    }

    return [...allEntries];
  }
}

/**
 * Create a filesystem-based registry.
 *
 * @param rootPath - Root directory for the registry
 * @returns FileSystemRegistry instance
 *
 * @example
 * ```typescript
 * const registry = createFileSystemRegistry('/path/to/registry');
 * const content = await registry.fetch('@core/guards/compliance.prs');
 * ```
 */
export function createFileSystemRegistry(
  rootPath: string,
  projectRoot?: string
): FileSystemRegistry {
  return new FileSystemRegistry({ rootPath, projectRoot });
}

/**
 * Create an HTTP-based registry.
 *
 * @param options - HTTP registry options
 * @returns HttpRegistry instance
 *
 * @example
 * ```typescript
 * const registry = createHttpRegistry({
 *   baseUrl: 'https://registry.example.com',
 *   auth: { type: 'bearer', token: 'your-token' },
 *   cache: { enabled: true, ttl: 300000 },
 *   retry: { maxRetries: 3, initialDelay: 1000 },
 * });
 * ```
 */
export function createHttpRegistry(options: HttpRegistryOptions): HttpRegistry {
  return new HttpRegistry(options);
}

/**
 * Create a composite registry from multiple sources.
 *
 * @param registries - Registries to combine
 * @returns CompositeRegistry instance
 *
 * @example
 * ```typescript
 * const registry = createCompositeRegistry([
 *   createFileSystemRegistry('/local/registry'),
 *   createHttpRegistry({ baseUrl: 'https://registry.example.com' }),
 * ]);
 * ```
 */
export function createCompositeRegistry(registries: Registry[]): CompositeRegistry {
  return new CompositeRegistry({ registries });
}
