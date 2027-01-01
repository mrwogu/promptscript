import { ErrorCode, type FileOrigin, type SourceLocation } from '@promptscript/core';
import type { ResolvedAST } from '@promptscript/resolver';
import { join } from 'node:path';
import { filesOf } from './folder-skills.js';
import { DiagnosticSeverity, type Range } from 'vscode-languageserver';
import { TextDocument } from 'vscode-languageserver-textdocument';
import { readNavigation } from './navigation.js';
import { realPathIn, type ProjectPlace } from './project-place.js';
import type { ProjectSettings } from './project-settings.js';
import { isInCopy } from './repository-copy.js';
import { splitLines, toRange } from './range.js';
import { whoSet, type WhoSet } from './who-set.js';

/** The most findings of one file. More of them help nobody. */
const MAX_FINDINGS = 1000;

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

/** Whether a file is one of the project. One of an unknown origin counts as a copy. */
function isOfProject(origin: FileOrigin | undefined): boolean {
  if (origin === undefined) return false;
  return origin.kind === 'local' || (origin.kind === 'registry' && !origin.repository);
}

/** What decides which findings and links are sure. */
export interface ProjectKnowledge {
  readonly place: ProjectPlace;
  readonly settings: ProjectSettings;
  readonly cacheDir: string;
  /** False when a config which is not read here can lead an import to another registry */
  readonly isNameKnown: (name: string) => boolean;
  /** Whether all files of the project are surely the ones which `prs` takes */
  readonly isSure: boolean;
  /** The open files whose text is another one than the resolver read, so places in it are wrong */
  readonly outdated: ReadonlySet<string>;
}

/** The registry name of an import, such as `@company`. */
function registryNameOf(raw: string): string | undefined {
  const [name = ''] = raw.split('/');
  return name.startsWith('@') ? name : undefined;
}

/** Whether nothing else than a missing file can be the reason that an import has no target. */
function isSurelyMissing(
  raw: string,
  { place, settings: { isComplete, registryPath, registries }, isNameKnown }: ProjectKnowledge
): boolean {
  if (raw.includes('${')) return false;
  if (/^\.\.?\//.test(raw)) return true;
  const name = registryNameOf(raw);
  return (
    isComplete &&
    name !== undefined &&
    isNameKnown(name) &&
    !Object.hasOwn(registries, name) &&
    realPathIn(place.workspace, join(registryPath, name)) !== undefined
  );
}

/** The lines of a file with an import whose file the resolver did not find. */
function missingLines(file: string, { errors }: ResolvedEntry['result']): Set<number | undefined> {
  const found = errors.filter(
    ({ code, location }) => code === ErrorCode.FILE_NOT_FOUND && location?.file === file
  );
  return new Set(found.map(({ location }) => location?.line));
}

/** The warnings of the resolver about a file. */
function warningsOf(
  file: string,
  lines: readonly string[],
  { result, warnings }: ResolvedEntry,
  { isSure }: ProjectKnowledge
): ProjectFinding[] {
  // A file which could not be read can have the target
  if (!isSure || result.errors.length > 0) return [];
  return warnings
    .filter(({ message, location }) => location.file === file && !message.includes('${'))
    .slice(0, MAX_FINDINGS)
    .map(({ message, location }) => ({
      range: toRange(location, lines),
      severity: DiagnosticSeverity.Warning,
      message,
    }));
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
  knowledge: ProjectKnowledge
): OpenFileResult {
  const document = TextDocument.create(file, 'promptscript', 0, text);
  const lines = splitLines(text);
  const written = readNavigation(text).imports.filter(({ path }) => {
    const name = registryNameOf(path.raw);
    return name === undefined || knowledge.isNameKnown(name);
  });
  const imports = new Map<string, ProjectImport>();
  // Two entries can share a file
  const findings = new Map<string, ProjectFinding>();
  for (const entry of entries) {
    const { result } = entry;
    const missing = missingLines(file, result);
    const found = warningsOf(file, lines, entry, knowledge);
    for (const { path, start, end } of written) {
      const { raw, loc } = path;
      const target = result.imports?.targetOf({ raw, loc: { ...loc, file } });
      if (target !== undefined) {
        const isVerified =
          isOfProject(result.origins?.of(target)) && !isInCopy(target, knowledge.cacheDir);
        imports.set(raw, { raw, targets: filesOf(target), isVerified });
      } else if (missing.has(loc.line) && isSurelyMissing(raw, knowledge)) {
        found.push({
          range: { start: document.positionAt(start), end: document.positionAt(end) },
          severity: DiagnosticSeverity.Error,
          code: ErrorCode.FILE_NOT_FOUND,
          // The message of the resolver has absolute paths
          message: `Cannot read "${raw}". The file does not exist, or a link leads out of the project.`,
        });
      }
    }
    for (const finding of found) findings.set(JSON.stringify(finding), finding);
  }
  const results = knowledge.isSure ? entries.map(({ result }) => result) : [];
  return {
    imports: [...imports.values()],
    findings: [...findings.values()].slice(0, MAX_FINDINGS),
    whoSet: whoSet(file, text, results, knowledge),
  };
}
