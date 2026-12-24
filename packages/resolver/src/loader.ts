import { existsSync, realpathSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve, dirname, basename, isAbsolute, relative } from 'node:path';
import type { PathReference, RegistriesConfig, Lockfile } from '@promptscript/core';
import { ErrorCode, FileNotFoundError, ResolveError } from '@promptscript/core';
import { hasUnsafePathParts, redactRepoUrl } from './git-url-utils.js';
import { isWithin, mayReadPath, registryBoundOf } from './repository-files.js';
import type { Registry } from './registry.js';
import { expandAlias } from './alias-resolver.js';

/**
 * Prefix used for registry marker paths returned by resolveRef.
 * Format: `__registry__:<base64(JSON({repoUrl, path, version}))>`
 *
 * These markers are intercepted by the Resolver to perform async
 * Git-based import resolution while keeping FileLoader synchronous.
 *
 * @internal
 */
export const REGISTRY_MARKER_PREFIX = '__registry__:';

/** Separator used inside registry markers between encoded fields. */
const MARKER_SEP = '\0';

/**
 * Parse a registry marker string back into its components.
 *
 * @param marker - A string starting with `__registry__:`
 * @returns Parsed components or null if not a valid marker
 */
export function parseRegistryMarker(
  marker: string
): { repoUrl: string; path: string; version: string } | null {
  if (!marker.startsWith(REGISTRY_MARKER_PREFIX)) {
    return null;
  }
  const payload = marker.slice(REGISTRY_MARKER_PREFIX.length);
  const parts = payload.split(MARKER_SEP);
  if (parts.length !== 3) return null;
  const repoUrl = parts[0] ?? '';
  const path = parts[1] ?? '';
  const version = parts[2] ?? '';
  return { repoUrl, path, version };
}

/**
 * Build a registry marker string from its components.
 *
 * @param repoUrl - Git repository URL
 * @param path - Path within the repository
 * @param version - Version tag (use empty string for latest/default)
 * @returns Marker string for Resolver to intercept
 *
 * @internal
 */
export function buildRegistryMarker(repoUrl: string, path: string, version: string): string {
  if (hasUnsafePathParts(redactRepoUrl(repoUrl))) {
    throw new Error(`Invalid Git repository URL: ${redactRepoUrl(repoUrl)}`);
  }
  return `${REGISTRY_MARKER_PREFIX}${repoUrl}${MARKER_SEP}${path}${MARKER_SEP}${version}`;
}

/**
 * Options for the file loader.
 */
export interface LoaderOptions {
  /** Base path for registry lookups (@namespace/...) */
  registryPath: string;
  /** Base path for local/relative file resolution (defaults to projectRoot, then cwd) */
  localPath?: string;
  /** Project root used as the traversal safety boundary */
  projectRoot?: string;
  /** Optional Registry implementation for file fetching */
  registry?: Registry;
  /** Registry alias configuration for remote imports */
  registries?: RegistriesConfig;
  /** Lockfile for pinning remote dependencies */
  lockfile?: Lockfile;
}

/**
 * File loader for loading and resolving PromptScript files.
 */
export class FileLoader {
  private readonly registryPath: string;
  private readonly localPath: string;
  private readonly projectRoot: string;
  private readonly options: LoaderOptions;

  constructor(options: LoaderOptions) {
    this.registryPath = options.registryPath;
    // Falling back to cwd when a projectRoot is declared would resolve local
    // skills, commands and agents from outside the project being compiled.
    this.localPath = resolve(options.localPath ?? options.projectRoot ?? process.cwd());
    this.projectRoot = resolve(
      options.projectRoot ??
        (basename(this.localPath) === '.promptscript' ? dirname(this.localPath) : this.localPath)
    );
    this.options = options;
  }

  /**
   * Load file content from disk.
   *
   * @param path - Absolute path to the file
   * @returns File content as string
   * @throws FileNotFoundError if file doesn't exist
   */
  async load(path: string): Promise<string> {
    if (!this.mayRead(path)) {
      const reason = existsSync(path)
        ? 'is not a file of the registry'
        : 'is a link and its target is missing';
      throw new ResolveError(
        `Path traversal detected: ${path} ${reason}.`,
        undefined,
        ErrorCode.FILE_NOT_FOUND
      );
    }
    try {
      return await readFile(path, 'utf-8');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        throw new FileNotFoundError(path);
      }
      throw err;
    }
  }

  /**
   * Whether a file or folder may be read: in the registry folder, only the files
   * of the registry.
   *
   * @internal
   */
  mayRead(path: string): boolean {
    return mayReadPath(path, this.registryPath, this.projectRoot);
  }

  /**
   * Convert a path string to an absolute path.
   *
   * Handles:
   * - Already absolute paths (start with /)
   * - Registry paths (@namespace/path)
   * - Relative paths (./path, ../path, or bare path)
   *
   * @param path - Path to convert
   * @returns Absolute filesystem path
   */
  toAbsolutePath(path: string): string {
    // Already absolute
    if (isAbsolute(path)) {
      return path;
    }

    // Registry path: @namespace/path[@version]
    if (path.startsWith('@')) {
      const match = path.match(/^@([a-zA-Z_][a-zA-Z0-9_-]*)\/(.+?)(?:@[\d.]+)?$/);
      if (match && match[1] && match[2]) {
        const namespace = match[1];
        const segments = match[2];
        const fileName =
          segments.endsWith('.prs') || segments.endsWith('.md') ? segments : `${segments}.prs`;
        const resolved = resolve(this.registryPath, `@${namespace}`, fileName);
        if (!isWithin(this.registryPath, resolved)) {
          throw new Error(`Path traversal outside the registry is not allowed: ${path}`);
        }
        return resolved;
      }
    }

    // Relative or local path
    const fileName = path.endsWith('.prs') || path.endsWith('.md') ? path : `${path}.prs`;
    return resolve(this.localPath, fileName);
  }

  /**
   * Resolve a PathReference to an absolute path.
   *
   * @param ref - PathReference from AST
   * @param fromFile - File containing the reference (for relative resolution)
   * @returns Absolute filesystem path
   */
  resolveRef(ref: PathReference, fromFile: string): string {
    if (ref.isRelative) {
      const dir = dirname(fromFile);
      // Use the raw path which preserves .. and . components
      const rawPath =
        ref.raw.endsWith('.prs') || ref.raw.endsWith('.md') ? ref.raw : `${ref.raw}.prs`;
      const resolved = resolve(dir, rawPath);

      this.assertImportBound(resolved, fromFile, ref.raw);

      return resolved;
    }

    // Registry alias path: @alias/subpath[@version]
    // Only intercept when a registries config is provided and the alias is known
    if (ref.raw.startsWith('@') && this.options.registries) {
      const firstSlash = ref.raw.indexOf('/');
      const aliasName = firstSlash === -1 ? ref.raw : ref.raw.slice(0, firstSlash);
      if (aliasName in this.options.registries) {
        const expanded = expandAlias(ref.raw, this.options.registries);
        return buildRegistryMarker(expanded.repoUrl, expanded.path, expanded.version ?? '');
      }
    }

    // SCP-style Git path: git@host:org/repo[/path][@version]
    if (ref.raw.startsWith('git@')) {
      const rawPath = stripVersionSuffix(ref.raw, ref.version);
      const colonIndex = rawPath.indexOf(':');
      const segments = rawPath.slice(colonIndex + 1).split('/');
      if (colonIndex !== -1 && segments.length >= 2) {
        const repoUrl = `${rawPath.slice(0, colonIndex)}:${segments.slice(0, 2).join('/')}`;
        return buildRegistryMarker(repoUrl, segments.slice(2).join('/'), ref.version ?? '');
      }
    }

    // URL-like path: first segment contains a dot (e.g., github.com/org/repo/path)
    if (!ref.raw.startsWith('@') && ref.segments.length > 0 && ref.segments[0]?.includes('.')) {
      // Extract repo host + path and sub-path from the URL segments
      // Convention: first 3 segments = host/owner/repo, rest = path within repo
      const rawPath = stripVersionSuffix(ref.raw, ref.version);
      const segments = rawPath.split('/');
      if (segments.length >= 3) {
        const repoUrl = `https://${segments.slice(0, 3).join('/')}`;
        const subPath = segments.slice(3).join('/');
        const version = ref.version ?? '';
        return buildRegistryMarker(repoUrl, subPath, version);
      }
    }

    return this.assertRegistryBound(this.toAbsolutePath(ref.raw), fromFile, ref.raw);
  }

  /** A file of the registry must not import a file from outside its bound. */
  private assertRegistryBound(path: string, fromFile: string, raw: string): string {
    const bound = registryBoundOf(fromFile, this.registryPath, this.projectRoot);
    if (bound && !isWithin(bound, path)) {
      throw new Error(`Path traversal outside the registry is not allowed: ${raw}`);
    }
    return path;
  }

  /**
   * A file of a registry folder which has a bound stays in it, every other file stays
   * in the project.
   */
  private assertImportBound(path: string, fromFile: string, raw: string): void {
    const registry = this.externalRegistryOf(fromFile);
    if (registry) {
      if (!staysInside(registry, path)) {
        throw new Error(`Path traversal outside the registry is not allowed: ${raw}`);
      }
    } else if (!isInside(this.projectRoot, path)) {
      throw new Error(`Path traversal outside project root is not allowed: ${raw}`);
    }
  }

  /**
   * The registry folder that bounds the file, if it is a file of such a folder.
   *
   * @internal
   */
  externalRegistryOf(file: string): string | undefined {
    return registryBoundOf(file, this.registryPath, this.projectRoot);
  }

  /**
   * Get the registry path.
   */
  getRegistryPath(): string {
    return this.registryPath;
  }

  /**
   * Get the local path.
   */
  getLocalPath(): string {
    return this.localPath;
  }

  /**
   * Get the project root used as the traversal safety boundary.
   */
  getProjectRoot(): string {
    return this.projectRoot;
  }
}

/** Whether the path is the folder or below it. Works with both path separators. */
function isInside(folder: string, path: string): boolean {
  const rel = relative(folder, path);
  return !rel.startsWith('..') && !isAbsolute(rel);
}

/**
 * Whether the import of `path` reads from the folder only, also through symlinks.
 * The import is the file, or a folder of the same name without `.prs`.
 */
function staysInside(folder: string, path: string): boolean {
  if (!isInside(folder, path)) return false;
  const found = [path, path.replace(/\.prs$/, '')].find((candidate) => existsSync(candidate));
  return found === undefined || isInside(realpathSync(folder), realpathSync(found));
}

/** Remove a trailing `@version` from an import path. */
function stripVersionSuffix(raw: string, version: string | undefined): string {
  return version && raw.endsWith(`@${version}`) ? raw.slice(0, -version.length - 1) : raw;
}
