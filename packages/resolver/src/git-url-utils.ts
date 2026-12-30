/**
 * Git URL parsing and manipulation utilities.
 *
 * Supports various Git URL formats:
 * - HTTPS: https://github.com/org/repo.git
 * - SSH: git@github.com:org/repo.git
 * - Git protocol: git://github.com/org/repo.git
 *
 * @packageDocumentation
 */

import { splitImportVersion } from '@promptscript/core';
import { createHash, scryptSync } from 'node:crypto';

/**
 * Parsed Git URL structure.
 */
export interface ParsedGitUrl {
  /** Full original URL */
  original: string;
  /** Protocol (https, ssh, git) */
  protocol: 'https' | 'ssh' | 'git';
  /** Host (e.g., github.com, gitlab.com) */
  host: string;
  /** Repository owner/organization */
  owner: string;
  /** Repository name (without .git) */
  repo: string;
  /** Port number (if specified) */
  port?: number;
}

/**
 * Parsed versioned path structure.
 */
export interface ParsedVersionedPath {
  /** Path without version (e.g., @company/base) */
  path: string;
  /** Version tag if specified (e.g., v1.0.0) */
  version?: string;
}

/**
 * Git URL patterns for detection and parsing.
 */
const GIT_URL_PATTERNS = {
  // HTTPS: https://github.com/org/repo.git or https://github.com/org/repo
  https:
    /^https?:\/\/(?<host>[^/:]+)(?::(?<port>\d+))?\/(?<owner>[^/]+)\/(?<repo>[^/]+?)(?:\.git)?$/,

  // SSH: git@github.com:org/repo.git or git@github.com:org/repo
  ssh: /^git@(?<host>[^:]+):(?<owner>[^/]+)\/(?<repo>[^/]+?)(?:\.git)?$/,

  // Git protocol: git://github.com/org/repo.git
  git: /^git:\/\/(?<host>[^/:]+)(?::(?<port>\d+))?\/(?<owner>[^/]+)\/(?<repo>[^/]+?)(?:\.git)?$/,
};

/**
 * Known Git hosting providers.
 */
const KNOWN_GIT_HOSTS = new Set([
  'github.com',
  'gitlab.com',
  'bitbucket.org',
  'dev.azure.com',
  'ssh.dev.azure.com',
  'gitea.io',
  'codeberg.org',
  'sr.ht',
]);

/**
 * Check if a URL is a Git repository URL.
 *
 * @param url - URL to check
 * @returns True if the URL is a Git repository URL
 *
 * @example
 * ```typescript
 * isGitUrl('https://github.com/org/repo.git'); // true
 * isGitUrl('git@github.com:org/repo.git'); // true
 * isGitUrl('https://example.com/api'); // false
 * ```
 */
export function isGitUrl(url: string): boolean {
  // Check for SSH pattern first
  if (url.startsWith('git@')) {
    return GIT_URL_PATTERNS.ssh.test(url);
  }

  // Check for git:// protocol
  if (url.startsWith('git://')) {
    return GIT_URL_PATTERNS.git.test(url);
  }

  // Check for HTTPS with known Git hosts or .git suffix
  if (url.startsWith('https://') || url.startsWith('http://')) {
    if (GIT_URL_PATTERNS.https.test(url)) {
      const parsed = parseGitUrl(url);
      if (parsed) {
        // Known Git host or ends with .git
        return KNOWN_GIT_HOSTS.has(parsed.host) || url.endsWith('.git');
      }
    }
  }

  return false;
}

/**
 * A repository address with its scheme: `host.tld/path` means `https://host.tld/path`.
 * Every other form, such as `git@host:path` or `file://`, is returned as written.
 */
export function repositoryAddress(url: string): string {
  const slash = url.indexOf('/');
  if (slash < 0 || url.includes('://')) return url;
  // `user@host:path` is the SSH form, whatever "@" its path holds
  // For any other user than `git`, `:digits/a/b` is taken for a port and a repository path
  if (/^(?:git@[^@/:[\]]+:|[^@/:]+@[^@/:[\]]+:(?!\d+\/[^/]+\/))/.test(url)) return url;
  const host = url
    .slice(0, slash)
    .slice(url.lastIndexOf('@', slash) + 1)
    .replace(/:\d+$/, '');
  // A dot inside the name, and no drive letter or Windows path
  const isHost = !host.startsWith('.') && !/[:\\]/.test(host) && host.slice(1, -1).includes('.');
  return isHost ? `https://${url}` : url;
}

/**
 * Parse a Git URL into its components.
 *
 * @param url - Git URL to parse
 * @returns Parsed URL components or null if invalid
 *
 * @example
 * ```typescript
 * const parsed = parseGitUrl('https://github.com/org/repo.git');
 * // { protocol: 'https', host: 'github.com', owner: 'org', repo: 'repo', original: '...' }
 * ```
 */
export function parseGitUrl(url: string): ParsedGitUrl | null {
  // Try SSH pattern
  if (url.startsWith('git@')) {
    const match = GIT_URL_PATTERNS.ssh.exec(url);
    if (match?.groups) {
      const { host, owner, repo } = match.groups;
      if (host && owner && repo) {
        return {
          original: url,
          protocol: 'ssh',
          host,
          owner,
          repo,
        };
      }
    }
    return null;
  }

  // Try git:// protocol
  if (url.startsWith('git://')) {
    const match = GIT_URL_PATTERNS.git.exec(url);
    if (match?.groups) {
      const { host, owner, repo, port } = match.groups;
      if (host && owner && repo) {
        return {
          original: url,
          protocol: 'git',
          host,
          owner,
          repo,
          port: port ? parseInt(port, 10) : undefined,
        };
      }
    }
    return null;
  }

  // Try HTTPS pattern
  if (url.startsWith('https://') || url.startsWith('http://')) {
    const match = GIT_URL_PATTERNS.https.exec(url);
    if (match?.groups) {
      const { host, owner, repo, port } = match.groups;
      if (host && owner && repo) {
        return {
          original: url,
          protocol: 'https',
          host,
          owner,
          repo,
          port: port ? parseInt(port, 10) : undefined,
        };
      }
    }
  }

  return null;
}

/** Whether the text holds a control character. The URL parser drops some of them. */
function hasControlCharacter(text: string): boolean {
  return [...text].some((character) => character < ' ' || character === '\u007f');
}

/**
 * Whether a repository URL has a part which could move a path built from it: `.`,
 * `..`, an empty part, a backslash or a control character, also percent-encoded.
 */
export function hasUnsafePathParts(url: string): boolean {
  if (hasControlCharacter(url) || /%(?:[01][\da-f]|7f)/i.test(url)) return true;
  const text = url.replaceAll(/%2e/gi, '.').replaceAll(/%2f/gi, '/').replaceAll(/%5c/gi, '\\');
  if (text.includes('\\')) return true;
  const address = /^[a-z][a-z\d+.-]*:\/\//i.test(text)
    ? text.replace(/^[a-z][a-z\d+.-]*:\/\/\/*/i, '')
    : text.replace(/^([^/:]+):\/?/, '$1/');
  return address
    .replace(/^[^/@]*@/, '')
    .replace(/(?<!\/)\/+$/, '')
    .split('/')
    .some((part) => part === '' || part === '.' || part === '..');
}

/**
 * A refused repository URL for a message. Such a value may have any form, so the URL
 * redaction cannot be relied on: everything up to the last `@` and any query is left out.
 *
 * @internal
 */
export function shownRefusedUrl(url: string): string {
  const at = url.lastIndexOf('@');
  const query = url.search(/[?#]/);
  if (query >= 0 && query < at) return '(not shown, it may hold credentials)';
  const scheme = at < 0 ? '' : (/^[a-z][a-z\d+.-]*:\/\//i.exec(url)?.[0] ?? '');
  return scheme + url.slice(at + 1, query < 0 ? url.length : query);
}

/** The scheme of a URL, also behind the name of a remote helper, such as `http::https://`. */
const URL_SCHEME = /^(?:[a-z][a-z\d+.-]*::)?[a-z][a-z\d+.-]*:\/\//i;

/** The schemes whose URL has a host and a port to check. */
const CHECKED_SCHEME = /^(?:https?|ssh|git):\/\//i;

/** A local path, an import name or a drive letter: no URL with a user part. */
const LOCAL_PATH = /^(?:file:\/\/|[./\\~@]|[a-z]:[/\\])/i;

/** The SSH user `git`, which is no secret. */
const PLAIN_GIT_USER = /^(?:ssh:\/\/git@|git@[^/@:]+:)/i;

/** What stands behind `:` in a host. An IPv6 address has its own colons. */
function portOf(host: string): string | undefined {
  const colon = host.indexOf(':', host.startsWith('[') ? host.indexOf(']') : 0);
  return colon < 0 ? undefined : host.slice(colon + 1);
}

/** The part of a URL up to the first `/`, `?` or `#`, and what follows it. */
function splitAuthority(rest: string): { host: string; behind: string } {
  const end = rest.search(/[/?#]/);
  const authority = end < 0 ? rest : rest.slice(0, end);
  return {
    host: authority.slice(authority.lastIndexOf('@') + 1),
    behind: end < 0 ? '' : rest.slice(end + 1),
  };
}

/** Whether a `//` behind the scheme, and before any query, has an `@` behind it. */
function hasSlashesInUserPart(address: string): boolean {
  if (LOCAL_PATH.test(address)) return false;
  // Words before a URL, as in `-u https://host/r`, do not make its scheme a user part
  const url = address.slice(/^[^/?#@]*\s/.exec(address)?.[0].length ?? 0);
  const rest = url.slice(URL_SCHEME.exec(url)?.[0].length ?? 0);
  // A `?` or `#` before the first `/` starts no query, it stands in the user part too
  const hasPath = rest[rest.search(/[/?#]/)] === '/';
  const mark = hasPath ? rest.search(/\/\/|[?#]/) : rest.indexOf('//');
  return rest[mark] === '/' && rest.includes('@', mark);
}

/**
 * Whether an address without a scheme has a password, as in `git@bot:pw@host:o/r`. Git and SSH
 * read the host up to the first `:`, so here it is `bot`, and the rest is sent there as a path.
 */
function hasPasswordWithoutScheme(url: string): boolean {
  const address = repositoryAddress(url.trim());
  if (address.includes('://') || LOCAL_PATH.test(address)) return false;
  return /^[^/:]*:.*@[^/@]*:/.test(address);
}

/**
 * A value which cannot be one URL: a `/`, `?` or `#` in its user part was not encoded, so
 * the start of the user part stands where the host and the port do.
 */
function hasSplitUserPart(value: string): boolean {
  const written = value.trim();
  if (hasSlashesInUserPart(written) || hasPasswordWithoutScheme(written)) return true;
  const address = repositoryAddress(written);
  const scheme = CHECKED_SCHEME.exec(address)?.[0];
  if (!scheme) return false;
  const rest = address.slice(scheme.length);
  // Git ends the host at a `?` or `#`. Behind the path, they start a legal query.
  const mark = rest.search(/[/?#]/);
  if (mark >= 0 && rest[mark] !== '/' && rest.includes('@', mark)) return true;
  const { host, behind } = splitAuthority(rest);
  const port = portOf(host);
  return Boolean(port) && !/^\d+$/.test(port ?? '') && behind.includes('@');
}

/**
 * Whether a message has to leave a part of the URL out: an `@` in its path may be the end
 * of a user part which was not encoded. Git gets the URL as it is.
 */
function mayHoldSplitUserPart(url: string): boolean {
  if (LOCAL_PATH.test(url)) return false;
  const scheme = /^[a-z][a-z\d+.-]*:\/\//i.exec(url)?.[0] ?? '';
  const { host, behind } = splitAuthority(url.slice(scheme.length));
  if (KNOWN_GIT_HOSTS.has(host.toLowerCase())) return false;
  const oddHost = !host.includes('.') || portOf(host) !== undefined;
  const parts = behind.split(/[/?#]/);
  return parts.some((part, index) => {
    const at = part.lastIndexOf('@');
    if (at < 0 || !parts[index + 1]) return false;
    const after = part.slice(at + 1);
    return after !== '' && (at > 0 || oddHost || after.includes('.'));
  });
}

/**
 * Whether messages show this URL shortened, and leave out what Git says about it.
 *
 * @internal
 */
export function isHiddenUrl(url: string): boolean {
  // Credentials which the redaction finds are not a reason to shorten a URL. But the message
  // redaction can take a part of a split user part, so that is looked for before it.
  if (hasSplitUserPart(redactOwnCredentials(url.trim()))) return true;
  const value = stripUrlCredentials(url.trim());
  // The redaction drops the user, so the user `git` is looked for in the URL as given
  return !PLAIN_GIT_USER.test(url.trim()) && mayHoldSplitUserPart(value);
}

/**
 * Refuse a URL whose user part holds a `/`, `?` or `#`, or a password without a scheme. Git
 * would take a part of it for the host and the port.
 *
 * @internal
 */
export function assertWholeUserPart(url: string): void {
  if (hasPasswordWithoutScheme(url)) {
    throw new Error(
      'Invalid Git repository URL (not shown, it may hold credentials): Git cannot use a password ' +
        'in the form "user@host:path". Use an SSH key, or an https:// URL with `auth.tokenEnvVar`.'
    );
  }
  if (hasSplitUserPart(url)) {
    throw new Error(
      `Invalid Git repository URL: ${shownRefusedUrl(url)}. Write "/" in a user part as %2F.`
    );
  }
}

/** What Git would read as an option, or as `<name>::<address>`, which runs a helper program. */
const NOT_AN_ADDRESS = /^(?:-|[a-z\d][a-z\d+.-]*::)/i;

/**
 * Check a repository address before it is given to Git.
 *
 * @internal
 */
export function assertRepositoryAddress(url: string): void {
  if (NOT_AN_ADDRESS.test(url)) {
    throw new Error(
      `Invalid Git repository URL: ${shownRefusedUrl(url)}. ` +
        'Write a URL, a path or "host:path", not an option or "<name>::".'
    );
  }
  assertWholeUserPart(url);
}

/**
 * Refuse a repository URL with unsafe path parts.
 *
 * @throws Error which also says how to write a local repository, when the URL is a path
 * @internal
 */
export function assertSafeRepoUrl(repoUrl: string): void {
  assertRepositoryAddress(repoUrl);
  const address = stripUrlCredentials(repoUrl);
  // A query names no folder. In a local path, `?` is a character like any other.
  const path = LOCAL_PATH.test(address) ? address : address.split('?', 1)[0]!;
  if (!hasControlCharacter(address) && !hasUnsafePathParts(path)) return;
  const shown = shownRefusedUrl(repoUrl);
  // A `//host` value or one with user info is a URL which lacks its scheme, not a path.
  const local = /^(?:\/(?!\/)|\.|[a-z]:[/\\])/i.test(repoUrl) && !/[@?#]/.test(repoUrl);
  if (!local) {
    throw new Error(`Invalid Git repository URL (path traversal): ${shown}`);
  }
  const localPath = shown.replaceAll('\\', '/');
  const example = localPath.startsWith('.')
    ? 'file://<full path>'
    : `file:///${localPath.replace(/^\//, '')}`;
  throw new Error(
    `Invalid Git repository URL: ${shown}. A local repository is written as a file:// URL: ` +
      `write ${example} instead.`
  );
}

/**
 * Normalize a Git URL to a canonical HTTPS form.
 *
 * @param url - Git URL to normalize
 * @returns Normalized HTTPS URL
 *
 * @example
 * ```typescript
 * normalizeGitUrl('git@github.com:org/repo.git');
 * // 'https://github.com/org/repo.git'
 * ```
 */
export function normalizeGitUrl(url: string): string {
  const address = repositoryAddress(url);
  const parsed = parseGitUrl(address);
  if (!parsed) {
    return address;
  }

  // Build normalized HTTPS URL
  const portPart = parsed.port ? `:${parsed.port}` : '';
  return `https://${parsed.host}${portPart}/${parsed.owner}/${parsed.repo}.git`;
}

/**
 * Build an authenticated Git URL with a token.
 *
 * @param url - Original Git URL
 * @param token - Authentication token (PAT)
 * @returns URL with embedded token for HTTPS auth
 *
 * @example
 * ```typescript
 * buildAuthenticatedUrl('https://github.com/org/repo.git', 'ghp_xxxx');
 * // 'https://ghp_xxxx@github.com/org/repo.git'
 * ```
 */
export function buildAuthenticatedUrl(url: string, token: string): string {
  const parsed = parseGitUrl(url);
  if (!parsed) {
    return url;
  }

  // SSH URLs don't use token auth in URL
  if (parsed.protocol === 'ssh') {
    return url;
  }

  // Build authenticated HTTPS URL
  const portPart = parsed.port ? `:${parsed.port}` : '';
  return `https://${token}@${parsed.host}${portPart}/${parsed.owner}/${parsed.repo}.git`;
}

/**
 * Generate a deterministic cache key for a Git URL.
 *
 * @param url - Git URL
 * @param ref - Optional Git ref (branch/tag/commit)
 * @returns Cache key string
 *
 * @example
 * ```typescript
 * getCacheKey('https://github.com/org/repo.git', 'main');
 * // 'github.com-org-repo-main-abc123'
 * ```
 */
export function getCacheKey(url: string, ref?: string): string {
  const identity = cacheIdentity(url);
  const key = plainCacheKey(identity.url, ref);
  return identity.accountKey ? `${key}-${identity.accountKey}` : key;
}

function plainCacheKey(url: string, ref?: string): string {
  const parsed = parseGitUrl(url);
  if (!parsed) {
    // Fallback to a hash of the URL and the ref
    const source = ref ? `${url}\0${ref}` : url;
    const hash = createHash('sha256').update(source).digest('hex').slice(0, 8);
    return `unknown-${hash}`;
  }

  // Create deterministic key: host-owner-repo-ref-hash
  const components = [parsed.host, parsed.owner, parsed.repo];
  if (ref) {
    components.push(ref);
  }

  // Add short hash for collision avoidance
  const hash = createHash('sha256').update(components.join('/')).digest('hex').slice(0, 8);

  return `${parsed.host}-${parsed.owner}-${parsed.repo}${ref ? `-${ref}` : ''}-${hash}`;
}

/**
 * Parse a versioned path to extract path and version.
 *
 * @param path - Path that may contain version (e.g., @company/base@v1.0.0)
 * @returns Parsed path and version
 *
 * @example
 * ```typescript
 * parseVersionedPath('@company/base@v1.0.0');
 * // { path: '@company/base', version: 'v1.0.0' }
 *
 * parseVersionedPath('@company/base');
 * // { path: '@company/base', version: undefined }
 * ```
 */
export function parseVersionedPath(path: string): ParsedVersionedPath {
  const { path: basePath, version } = splitImportVersion(path);
  return { path: basePath, version: version || undefined };
}

/**
 * Check if a host is a known Git hosting provider.
 *
 * @param host - Hostname to check
 * @returns True if it's a known Git host
 */
export function isKnownGitHost(host: string): boolean {
  return KNOWN_GIT_HOSTS.has(host);
}

/**
 * Get the web URL for a Git repository.
 *
 * @param url - Git URL
 * @returns Web URL for browsing the repository
 *
 * @example
 * ```typescript
 * getWebUrl('git@github.com:org/repo.git');
 * // 'https://github.com/org/repo'
 * ```
 */
export function getWebUrl(url: string): string {
  const parsed = parseGitUrl(url);
  if (!parsed) {
    return url;
  }

  return `https://${parsed.host}/${parsed.owner}/${parsed.repo}`;
}

/** A host as written after `user:password@` in a URL that has no scheme. */
function isHost(host: string): boolean {
  return (
    host === 'localhost' ||
    /:\d+$/.test(host) ||
    /\.[a-z]{2,}$/i.test(host) ||
    /^(?:\d{1,3}\.){3}\d{1,3}$/.test(host)
  );
}

/** Characters that may stand before a user name inside a word of a message. */
const BEFORE_USER_NAME = ['(', '=', ',', '"', "'", '`'];

/**
 * Where the user name starts in the part of a word before its `@`: ahead of
 * the first `:` that follows a name. What comes after that `:` is the password,
 * whatever characters it holds.
 */
function userNameStart(before: string): number | undefined {
  let from = 0;
  for (let colon = before.indexOf(':'); colon >= 0; colon = before.indexOf(':', from)) {
    const segment = before.slice(from, colon);
    const start = from + Math.max(...BEFORE_USER_NAME.map((mark) => segment.lastIndexOf(mark))) + 1;
    if (start < colon) {
      return start;
    }
    from = colon + 1;
  }
  return undefined;
}

/**
 * Drop `user:password@` from one part of a word, the text between two slashes.
 * An e-mail address, a `git@host:path` address and a package name do not have
 * it. A later part is a URL of its own only if a mark such as `,` or `(` starts
 * the user name, and is a path otherwise.
 */
function redactPart(part: string, isFirst: boolean): string {
  const at = part.lastIndexOf('@');
  if (at < 0 || !isHost(part.slice(at + 1))) {
    return part;
  }
  const before = part.slice(0, at);
  const from = isFirst ? 0 : before.search(/[(=,"'`]/);
  const found = from < 0 ? undefined : userNameStart(before.slice(from));
  if (found === undefined || before.indexOf(':', from + found) === before.length - 1) {
    return part;
  }
  const start = from + found;
  return before.slice(0, start) + part.slice(at + 1);
}

/** Every `user:password@host/` of a word that has no scheme before it. */
function redactWithoutScheme(word: string): string {
  const parts = word.split('/');
  const last = parts.length - 1;
  return parts
    .map((part, index) => (index === last ? part : redactPart(part, index === 0)))
    .join('/');
}

/**
 * A message that holds URLs, without their user names and passwords. A password
 * may hold a raw `@`, so everything up to the last one before the path is
 * removed. A raw `/` or `#` in a password cannot be told apart from the path,
 * so such a password has to be percent-encoded. Where a URL starts in free text
 * is a guess: use {@link redactRepoUrl} for a value known to be one URL.
 */
export function redactUrl(text: string): string {
  return text
    .replaceAll(/\/\/[^/?#\s]*@/g, '//')
    .replaceAll(SECRET_PARAMETER, '$1***')
    .replaceAll(/\S+/g, redactWithoutScheme);
}

/** Whether the part before `@` of a URL without a scheme is a token. */
function isBareToken(user: string, host: string): boolean {
  return user !== 'git' && /^[^:@\s]+$/.test(user) && isHost(host);
}

/** A query parameter that carries a secret, such as `?private_token=`. */
const SECRET_PARAMETER = /([?&][\w-]{0,40}(?:token|password|secret|key|auth)=)[^&#\s'"]+/gi;

/** The credentials of the URL that the value starts with. */
function redactOwnCredentials(url: string): string {
  const scheme = URL_SCHEME.exec(url)?.[0] ?? '';
  const rest = url.slice(scheme.length);
  const end = rest.search(scheme ? /[/?#]/ : /\//);
  const authority = end < 0 ? rest : rest.slice(0, end);
  const at = authority.lastIndexOf('@');
  if (at < 0) {
    return url;
  }
  // `token@host/path` is a URL with a token. `git@` is a plain SSH user.
  // One path segment only, as in `user@host/r`, is taken for an address.
  const hasRepositoryPath = end >= 0 && rest.includes('/', end + 1);
  if (
    !scheme &&
    hasRepositoryPath &&
    isBareToken(authority.slice(0, at), authority.slice(at + 1))
  ) {
    return rest.slice(at + 1);
  }
  if (!scheme) {
    // Without a scheme only `user:password@host/` is a URL with credentials.
    // The value is a URL, so a host may be a bare name, but not a version.
    const colon = authority.indexOf(':');
    const host = authority.slice(at + 1);
    const named = isHost(host) || /^[a-z][a-z\d-]*$/i.test(host);
    if (end < 0 || colon < 1 || colon >= at - 1 || !named) {
      return url;
    }
  }
  return scheme + rest.slice(at + 1);
}

/**
 * One repository URL without its user name and password. The value is not split
 * into words, so the password may hold any character but `/`, `?` and `#`.
 * Anything else the value holds is treated as a message.
 */
export function stripUrlCredentials(url: string): string {
  const trimmed = url.trim();
  const own = redactOwnCredentials(trimmed);
  return redactUrl(own === trimmed ? url : own);
}

/**
 * A URL without the values of its query, whatever their names: any of them may be a
 * secret. A `#` starts a fragment in an HTTP URL only. A local path has no query.
 */
function redactQuery(url: string): string {
  if (LOCAL_PATH.test(url)) return url;
  const start = url.search(/^(?:https?|git):/i.test(url) ? /[?#]/ : /\?/);
  if (start < 0) return url;
  const query = url
    .slice(start)
    .replaceAll(/([?&#])([\w.-]+=(?=[^&#=]))?[^&#]+/g, (_, mark: string, name = '') => {
      return `${mark}${name}***`;
    });
  return url.slice(0, start) + query;
}

/** SSH takes all before the last `@` of `git@login@host:path` for the user, so it can be a login. */
const SCP_LOGIN = /^([^/:@]+@)([^/:]+@)(?=[^/:@]*:)/;

/**
 * One repository URL for a message: without its credentials and the values of its query,
 * and shortened when an `@` in its path may end a user part. To store or compare a URL,
 * use {@link stripUrlCredentials}.
 */
export function redactRepoUrl(url: string): string {
  if (isHiddenUrl(url)) return shownRefusedUrl(url.trim());
  return redactQuery(stripUrlCredentials(url)).replace(SCP_LOGIN, '$1');
}

/** The user part of a URL with its `@`. It is empty for an SSH login name, which is no secret. */
function secretUserPart(url: string): string {
  const login = SCP_LOGIN.exec(url)?.[2];
  if (login !== undefined) return login;
  const scheme = URL_SCHEME.exec(url)?.[0] ?? '';
  const end = isHiddenUrl(url)
    ? url.lastIndexOf('@') + 1
    : scheme.length + url.length - redactOwnCredentials(url).length;
  const user = url.slice(scheme.length, end);
  return /^ssh:/i.test(scheme) && !/[:/]/.test(user) ? '' : user;
}

/** Text with its percent-encoding resolved, or as it is when that is not valid. */
function decoded(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/**
 * The parts of a repository URL which a message must not hold, each with the text to show
 * in its place. Git can write the URL in another form, for example after an `insteadOf`
 * rule, so the parts are looked for on their own.
 *
 * @internal
 */
export function secretParts(url: string): Array<[part: string, shown: string]> {
  const trimmed = url.trim();
  const user = secretUserPart(trimmed);
  const password = user.slice(user.indexOf(':') + 1);
  const shown = redactQuery(trimmed);
  const start = shown === trimmed ? trimmed.length : trimmed.search(/[?#]/);
  const query = trimmed.slice(start);
  const values = query.split(/[?&#]/).map((item) => item.replace(/^[\w.-]+=(?=[^=])/, ''));
  const parts: Array<[string, string]> = [
    [user, ''],
    [password === '@' ? '' : password, ''],
    [query, shown.slice(start)],
    // A shorter value also stands in other words. The whole query covers it.
    ...values.filter((value) => value.length > 3).map((value): [string, string] => [value, '***']),
  ];
  return parts
    .flatMap(([part, text]): Array<[string, string]> => [
      [part, text],
      [decoded(part), text],
    ])
    .filter(([part]) => part !== '');
}

/**
 * A message without the credentials of the URLs it is about, such as Git's own
 * error text. Each of them is removed exactly, also as Git shows it, without its user
 * part. Then their secret parts are removed, and the credentials of every other URL.
 */
export function redactAbout(message: string, ...urls: string[]): string {
  const given = urls.filter(Boolean);
  const forms = given.flatMap((url) =>
    [url, stripUrlCredentials(url)].map((form): [string, string] => [form, redactRepoUrl(url)])
  );
  // A short part can stand in a longer one, so the longest comes first
  const parts = given.flatMap(secretParts).sort(([left], [right]) => right.length - left.length);
  return redactUrl(
    [...forms, ...parts].reduce(
      (text, [form, shown]) => text.replaceAll(form, () => shown),
      message
    )
  );
}

/**
 * The name a cache may use for a repository: its URL without the credentials,
 * and a key that keeps what one account fetched apart from every other URL.
 * The key is slow to compute on purpose, because the name is printed and a weak
 * password must not be easy to guess from it. The URL here holds no password, token or
 * query value. The user name of an SSH URL can stay: it is no secret and tells accounts apart.
 *
 * @throws Error when the user part of the URL is not encoded
 */
export function cacheIdentity(url: string): { url: string; accountKey?: string } {
  assertWholeUserPart(url);
  const address = repositoryAddress(url);
  const hasSshUser =
    /^ssh:\/\/[^/?#:@]*@[^/?#@]*(?:[/?#]|$)/i.test(address) && !isHiddenUrl(address);
  const clean = hasSshUser ? redactQuery(address) : redactRepoUrl(address);
  if (clean === address) return { url: address };
  let accountKey = accountKeys.get(address);
  if (accountKey === undefined) {
    accountKey = `auth-${scryptSync(address, 'promptscript-cache', 6).toString('hex')}`;
    accountKeys.set(address, accountKey);
  }
  return { url: clean, accountKey };
}

const accountKeys = new Map<string, string>();
