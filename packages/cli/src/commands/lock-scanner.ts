import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from '@promptscript/parser';
import {
  detectContentType,
  FileLoader,
  isInsideCachePath,
  parseRegistryMarker,
  redactRepoUrl,
  redactUrl,
} from '@promptscript/resolver';
import {
  blockBodyToContent,
  ParseError,
  ResolveError,
  type PathReference,
  type RegistriesConfig,
} from '@promptscript/core';

/**
 * A remote import discovered by scanning `.prs` files.
 */
export interface RemoteImport {
  /** Full repository URL (e.g. `https://github.com/org/repo`) */
  repoUrl: string;
  /** Path within the repository */
  path: string;
  /** Pinned version tag, or empty string for latest */
  version: string;
  /** Source file containing this import when location collection is enabled */
  sourceFile?: string;
  /** Source line containing this import when location collection is enabled */
  sourceLine?: number;
  /** Original reference text when location collection is enabled */
  rawSource?: string;
}

/**
 * Options for the lock scanner.
 */
export interface ScanOptions {
  /** Base path for local/relative file resolution */
  localPath: string;
  /** Base path for unaliased registry references */
  registryPath?: string;
  /** Registry alias configuration (from promptscript.yaml) */
  registries?: RegistriesConfig;
  /** Throw when imports cannot be read, parsed, or resolved */
  strict?: boolean;
  /** Return repeated remote imports instead of deduplicating them */
  deduplicate?: boolean;
  /** Include source file and line metadata in results */
  includeLocations?: boolean;
  /** Files below this folder are not scanned */
  skipFolder?: string;
}

/** The path of `@skills` or of one skill, also behind an import alias. */
const SKILLS_TARGET = /^(?:[^.]+\.)?skills(?:\.[^.]+)?$/;

/**
 * Scan `.prs` files starting from an entry point, recursively follow local
 * references, and collect remote `@use`, `@inherit`, and inline skill imports.
 *
 * Remote references are those that resolve to registry markers — either direct
 * URL-style imports (e.g. `github.com/org/repo/path`) or registry alias
 * imports (e.g. `@company/guards` when a registries config is provided).
 *
 * The scanner does NOT recurse into remote imports — only local files are
 * followed. `prs lock` pins the imports of registry files while it resolves
 * the references.
 *
 * @param entryPath - Absolute path to the entry `.prs` file
 * @param options - Scan options (localPath, registries)
 * @returns Deduplicated list of remote imports found
 */
export async function collectRemoteImports(
  entryPath: string,
  options: ScanOptions
): Promise<RemoteImport[]> {
  if (!existsSync(entryPath)) {
    if (options.strict) {
      throw new Error(`PromptScript entry file not found: ${entryPath}`);
    }
    return [];
  }

  const loader = new FileLoader({
    registryPath: options.registryPath ?? options.localPath,
    localPath: options.localPath,
    registries: options.registries,
  });

  const visited = new Set<string>();
  const seen = new Set<string>();
  const results: RemoteImport[] = [];

  function recordRemoteImport(path: PathReference, sourceFile: string, resolved: string): boolean {
    const marker = parseRegistryMarker(resolved);
    if (!marker) {
      return false;
    }

    const key = `${marker.repoUrl}\0${marker.path}\0${marker.version}`;
    if (options.deduplicate === false || !seen.has(key)) {
      seen.add(key);
      results.push({
        ...marker,
        ...(options.includeLocations
          ? {
              sourceFile,
              sourceLine: path.loc.line,
              rawSource: path.raw,
            }
          : {}),
      });
    }
    return true;
  }

  async function scanLocalReference(resolved: string): Promise<void> {
    if (options.skipFolder && isInsideCachePath(resolved, options.skipFolder)) return;
    if (!resolved.endsWith('.prs') && !resolved.endsWith('.md')) {
      return;
    }
    if (existsSync(resolved)) {
      await scan(resolved);
      return;
    }
    if (resolved.endsWith('.prs')) {
      const skillDirectory = resolved.slice(0, -'.prs'.length);
      if (existsSync(skillDirectory)) {
        const skillFile = join(skillDirectory, 'SKILL.md');
        if (existsSync(skillFile)) {
          await scan(skillFile);
        }
        return;
      }
    }
    if (options.strict) {
      throw new Error(`Imported PromptScript file not found: ${resolved}`);
    }
  }

  async function scanReference(path: PathReference, sourceFile: string): Promise<void> {
    let resolved: string;
    try {
      resolved = loader.resolveRef(path, sourceFile);
    } catch (error) {
      if (options.strict) {
        const reason = redactUrl(error instanceof Error ? error.message : String(error));
        throw new ResolveError(
          `Cannot resolve import '${redactRepoUrl(path.raw)}' in ${sourceFile}: ${reason}`,
          path.loc,
          undefined,
          error instanceof Error ? error : undefined
        );
      }
      return;
    }
    if (!recordRemoteImport(path, sourceFile, resolved)) {
      await scanLocalReference(resolved);
    }
  }

  async function scan(filePath: string): Promise<void> {
    if (visited.has(filePath)) return;
    visited.add(filePath);

    let source: string;
    try {
      source = await readFile(filePath, 'utf-8');
    } catch (error) {
      if (options.strict) {
        throw new Error(`Cannot read PromptScript file: ${filePath}`, { cause: error });
      }
      return;
    }
    if (filePath.endsWith('.md') && detectContentType(source) !== 'prs') {
      return;
    }

    const { ast, errors } = parse(source, { filename: filePath, tolerant: true });
    if (options.strict && errors.length > 0) {
      const { message, location } = errors[0]!;
      throw new ParseError(
        `Cannot scan invalid PromptScript file: ${filePath}: ${message}`,
        location
      );
    }
    if (!ast) return;

    const skillContents = [
      ...ast.blocks.filter((block) => block.name === 'skills').map((block) => block.content),
      ...ast.extends
        .filter(({ targetPath }) => SKILLS_TARGET.test(targetPath))
        .map((extension) => extension.content),
      ...(ast.overrides ?? []).flatMap(({ targetPath, replacement }) =>
        SKILLS_TARGET.test(targetPath) && replacement.type === 'BlockReplacement'
          ? [blockBodyToContent(replacement.body)]
          : []
      ),
    ];
    const inlineUses = skillContents.flatMap((content) =>
      content.type === 'ObjectContent' || content.type === 'MixedContent'
        ? (content.inlineUses ?? [])
        : []
    );
    const paths = [
      ...(ast.inherit ? [ast.inherit.path] : []),
      ...ast.uses.map((use) => use.path),
      ...inlineUses.map((use) => use.path),
    ];
    for (const path of paths) {
      await scanReference(path, filePath);
    }
  }

  await scan(entryPath);

  return results;
}
