import { ErrorCode, type FileOrigin, type SourceLocation } from '@promptscript/core';
import type { ResolvedAST } from '@promptscript/resolver';
import { readdirSync, statSync, type Dirent } from 'node:fs';
import { join } from 'node:path';
import { DiagnosticSeverity, type Range } from 'vscode-languageserver';
import { TextDocument } from 'vscode-languageserver-textdocument';
import { readNavigation } from './navigation.js';
import { realPathIn, type ProjectPlace } from './project-place.js';
import type { ProjectSettings } from './project-settings.js';
import { splitLines, toRange } from './range.js';
import { whoSet, type WhoSet } from './who-set.js';

/** The most files which a folder import offers. */
const MAX_FOLDER_FILES = 50;

/** Where an import of an open file leads. */
export interface ProjectImport {
  /** The path as it is written, which leads to the same files wherever it is in the file */
  readonly raw: string;
  /** The files to open. A folder gives its skill files */
  readonly targets: readonly string[];
  /** False for a copy of a repository, which nobody compared with its commit */
  readonly isVerified: boolean;
}

/** What only the whole project tells about an open file. */
export interface ProjectFinding {
  readonly range: Range;
  readonly severity: DiagnosticSeverity;
  readonly message: string;
  readonly code?: string;
}

/** What the worker answers about one open file. */
export interface OpenFileResult {
  readonly imports: readonly ProjectImport[];
  readonly findings: readonly ProjectFinding[];
  readonly whoSet: readonly WhoSet[];
}

/** A warning of the resolver with its place. */
export interface PlacedWarning {
  readonly message: string;
  readonly location: SourceLocation;
}

/** What the worker knows after it resolved one entry. */
export interface ResolvedEntry {
  readonly result: Pick<
    ResolvedAST,
    'canonicalAst' | 'imports' | 'origins' | 'provenance' | 'errors'
  >;
  readonly warnings: readonly PlacedWarning[];
}

function isFile(path: string): boolean {
  return statSync(path, { throwIfNoEntry: false })?.isFile() === true;
}

/** The entries of a folder. None when it is gone, or when nobody may read it. */
function entriesOf(folder: string): Dirent[] {
  try {
    return readdirSync(folder, { withFileTypes: true });
  } catch {
    return [];
  }
}

/** Whether a folder has a skill file which is no link. */
function hasSkill(folder: string): boolean {
  return entriesOf(folder).some((entry) => entry.name === 'SKILL.md' && entry.isFile());
}

/** The files to open for a target. The resolver has accepted it, but not each link below it. */
function filesOf(target: string): string[] {
  if (isFile(target)) return [target];
  if (hasSkill(target)) return [join(target, 'SKILL.md')];
  return entriesOf(target)
    .filter((entry) => entry.isDirectory())
    .map(({ name }) => name)
    .sort((left, right) => left.localeCompare(right))
    .slice(0, MAX_FOLDER_FILES)
    .map((name) => join(target, name))
    .filter(hasSkill)
    .map((folder) => join(folder, 'SKILL.md'));
}

/** Whether a file is one of the project. One of an unknown origin counts as a copy. */
function isOfProject(origin: FileOrigin | undefined): boolean {
  if (origin === undefined) return false;
  return origin.kind === 'local' || (origin.kind === 'registry' && !origin.repository);
}

/** Whether nothing else than a missing file can be the reason that an import has no target. */
function isSurelyMissing(
  raw: string,
  { workspace }: ProjectPlace,
  { isComplete, registryPath, registries }: ProjectSettings
): boolean {
  if (raw.includes('${')) return false;
  if (/^\.\.?\//.test(raw)) return true;
  const [name = ''] = raw.split('/');
  // The config of the user can have an alias which the project does not have
  return (
    isComplete &&
    name.startsWith('@') &&
    !Object.hasOwn(registries, name) &&
    realPathIn(workspace, join(registryPath, name)) !== undefined
  );
}

/** The results from which a value can be told. None when a part of the config is not known. */
function completeResults(
  entries: readonly ResolvedEntry[],
  { isComplete }: ProjectSettings
): ResolvedEntry['result'][] {
  return isComplete ? entries.map(({ result }) => result) : [];
}

/**
 * What the resolved entries tell about one open file: where its imports lead, a missing file, and
 * an `@extend` without a target. Everything which another file, the config of the user or a copy
 * which is not on the disk could explain is left out.
 */
export function openFileResult(
  file: string,
  text: string,
  entries: readonly ResolvedEntry[],
  place: ProjectPlace,
  settings: ProjectSettings
): OpenFileResult {
  const document = TextDocument.create(file, 'promptscript', 0, text);
  const imports = new Map<string, ProjectImport>();
  const findings = new Map<string, ProjectFinding>();
  const add = (finding: ProjectFinding): void => {
    // Two entries can share a file
    findings.set(JSON.stringify(finding), finding);
  };

  const written = readNavigation(text).imports;
  for (const { result, warnings } of entries) {
    const missing = new Set(
      result.errors
        .filter(
          ({ code, location }) => code === ErrorCode.FILE_NOT_FOUND && location?.file === file
        )
        .map(({ location }) => location?.line)
    );
    for (const { path, start, end } of written) {
      const { raw, loc } = path;
      const target = result.imports?.targetOf({ raw, loc: { ...loc, file } });
      if (target !== undefined) {
        const isVerified = isOfProject(result.origins?.of(target));
        imports.set(raw, { raw, targets: filesOf(target), isVerified });
      } else if (missing.has(loc.line) && isSurelyMissing(raw, place, settings)) {
        add({
          range: { start: document.positionAt(start), end: document.positionAt(end) },
          severity: DiagnosticSeverity.Error,
          code: ErrorCode.FILE_NOT_FOUND,
          // The message of the resolver has absolute paths
          message: `Cannot read "${raw}". The file does not exist, or a link leads out of the project.`,
        });
      }
    }
    // A file which could not be read can have the target
    if (!settings.isComplete || result.errors.length > 0) continue;
    for (const { message, location } of warnings) {
      if (location.file !== file || message.includes('${')) continue;
      const range = toRange(location, splitLines(text));
      add({ range, severity: DiagnosticSeverity.Warning, message });
    }
  }
  return {
    imports: [...imports.values()],
    findings: [...findings.values()],
    whoSet: whoSet(file, text, completeResults(entries, settings), place),
  };
}
