import type { StructuredMergePlan } from './structured-output.js';
import { ErrorCode, PSError } from './errors/base.js';

/** A file which an earlier release wrote in place of an artifact. */
export interface RetiredOutputFile {
  /** Relative path. */
  path: string;
  /** What that release would write now. A file with other content is not ours to remove. */
  content: string;
}

/**
 * Formatter output shape understood by the shared output planner.
 *
 * Formatter packages may add fields to this shape, but filesystem consumers
 * must only depend on these portable fields.
 */
export interface OutputArtifact {
  /** Relative output path. */
  path: string;
  /** File contents. */
  content: string;
  /** Optional Unix file mode. */
  mode?: number;
  /** Optional structured merge instructions. */
  merge?: StructuredMergePlan;
  /** Nested resources emitted with this artifact. */
  additionalFiles?: OutputArtifact[];
  /** Relative directories managed by this artifact. */
  managedOutputDirectories?: string[];
  /** Relative files managed by this artifact. */
  managedOutputFiles?: string[];
  /** Files which cleanup removes while they still hold the given content. */
  retiredOutputFiles?: RetiredOutputFile[];
  /**
   * Plan nothing for this artifact. A formatter sets it when it has no file to write,
   * for example a prompt target in a program without prompts.
   */
  omit?: boolean;
}

/** Role an artifact plays in collision resolution. */
export type OutputPlanArtifactRole = 'primary' | 'resource' | 'injected';

/**
 * How much of the source the main file of a target holds, when targets with different
 * content share one path. The lower number wins.
 *
 * - 1: the whole content in a layout of its own
 * - 2: the usual file, the default
 * - 3: only a part of the content
 */
export type SharedFileRank = 1 | 2 | 3;

const DEFAULT_SHARED_FILE_RANK: SharedFileRank = 2;

/**
 * A formatter artifact submitted to the planner.
 */
export interface OutputPlanCandidate {
  /** Artifact to flatten into the plan. */
  output: OutputArtifact;
  /** Formatter or adapter that owns the artifact. */
  owner: string;
  /** Collision precedence role. Defaults to primary. */
  role?: OutputPlanArtifactRole;
  /** Which main file wins on a shared path. Defaults to 2. */
  rank?: SharedFileRank;
}

/**
 * One normalized file in an output plan.
 */
export interface OutputPlanFile extends Omit<OutputArtifact, 'additionalFiles'> {
  /** Normalized project-relative path. */
  path: string;
  /** Original formatter path before normalization. */
  originalPath: string;
  /** Formatter or adapter that owns the file. */
  owner: string;
  /** Artifact role used for collision resolution. */
  role: OutputPlanArtifactRole;
  /** Normalized parent path for nested resources. */
  resourceOf?: string;
}

/** Collision resolution selected by the planner. */
export type OutputPlanCollisionResolution =
  'preserve-existing' | 'replace-existing' | 'merge-identical';

/**
 * Collision observed while constructing an output plan.
 */
export interface OutputPlanCollision {
  /** Normalized colliding path. */
  path: string;
  /** Owner of the already selected artifact. */
  existingOwner: string;
  /** Owner of the incoming artifact. */
  incomingOwner: string;
  /** Role of the already selected artifact. */
  existingRole: OutputPlanArtifactRole;
  /** Role of the incoming artifact. */
  incomingRole: OutputPlanArtifactRole;
  /** Whether write semantics are identical. */
  identical: boolean;
  /** Deterministic resolution applied by the planner. */
  resolution: OutputPlanCollisionResolution;
}

/** Managed paths captured by an output plan. */
export interface OutputPlanManagedPaths {
  /** Normalized managed directories. */
  directories: string[];
  /** Normalized managed files. */
  files: string[];
}

/** A managed directory of an output that a formatter omitted. */
export interface OmittedManagedDirectory {
  /** Target that owns the directory */
  owner: string;
  /** Managed directory, project-relative */
  directory: string;
  /** File name of the omitted output, for example `index.json` */
  primaryFile: string;
}

/**
 * Shared, filesystem-independent output plan.
 *
 * `files` is sorted by normalized path. `outputs` and `owners` use the same
 * deterministic order. Collision resolution happens before any filesystem
 * consumer sees the plan.
 */
export interface OutputPlan {
  /** Selected normalized files. */
  files: OutputPlanFile[];
  /** Selected files indexed by normalized path. */
  outputs: Map<string, OutputPlanFile>;
  /** Selected owner indexed by normalized path. */
  owners: Map<string, string>;
  /** All collisions, in candidate traversal order. */
  collisions: OutputPlanCollision[];
  /** Managed paths declared by selected files. */
  managedPaths: OutputPlanManagedPaths;
  /** Selected nested resources. */
  resources: OutputPlanFile[];
  /** Selected auto-injected files. */
  injected: OutputPlanFile[];
  /** Convenience aliases for managed path consumers. */
  managedOutputDirectories: string[];
  managedOutputFiles: string[];
  /**
   * Managed directories of outputs that formatters omitted, with their owner.
   * An omitted output writes nothing, but cleanup still needs its directory to remove files
   * the owner wrote earlier.
   */
  omittedManagedDirectories?: OmittedManagedDirectory[];
}

/**
 * Error raised when a formatter emits a path that cannot be represented as a
 * project-relative output.
 */
export class OutputPlanPathError extends PSError {
  /** Invalid formatter path. */
  readonly path: string;

  constructor(path: string) {
    super(`Output path must be project-relative and contained: ${path}`, ErrorCode.INVALID_PATH);
    this.name = 'OutputPlanPathError';
    this.path = path;
  }
}

/**
 * Normalize a project-relative output path.
 *
 * Leading `./` and redundant separators are harmless and removed. Absolute
 * paths and parent traversal are rejected instead of being silently repaired.
 */
export function normalizeOutputPath(path: string): string {
  if (typeof path !== 'string' || path.length === 0) {
    throw new OutputPlanPathError(path);
  }

  const normalized = path.replaceAll('\\', '/');
  if (normalized.startsWith('/') || normalized.startsWith('//') || /^[A-Za-z]:/.test(normalized)) {
    throw new OutputPlanPathError(path);
  }

  const segments: string[] = [];
  for (const segment of normalized.split('/')) {
    if (segment.length === 0 || segment === '.') continue;
    if (segment === '..') throw new OutputPlanPathError(path);
    segments.push(segment);
  }

  if (segments.length === 0) throw new OutputPlanPathError(path);
  return segments.join('/');
}

/**
 * Return the stable key used to detect files that cannot coexist on common
 * project filesystems.
 *
 * Collision keys use NFC normalization and locale-independent case folding
 * for every host. Keeping the plan conservative on case-sensitive hosts makes
 * Node and browser consumers produce the same plan before a filesystem exists.
 */
export function normalizeOutputCollisionKey(path: string): string {
  return normalizeOutputPath(path).normalize('NFC').toLocaleLowerCase('en-US');
}

function normalizeManagedPath(path: string): string | undefined {
  if (typeof path !== 'string' || path.length === 0) return undefined;
  const normalized = path.replaceAll('\\', '/');
  if (normalized.startsWith('/') || normalized.startsWith('//') || /^[A-Za-z]:/.test(normalized)) {
    throw new OutputPlanPathError(path);
  }

  const segments: string[] = [];
  for (const segment of normalized.split('/')) {
    if (segment.length === 0 || segment === '.') continue;
    if (segment === '..') throw new OutputPlanPathError(path);
    segments.push(segment);
  }
  return segments.join('/') || '.';
}

function normalizeManagedPaths(output: OutputArtifact): {
  directories?: string[];
  files?: string[];
} {
  const directories = [
    ...new Set(
      (output.managedOutputDirectories ?? [])
        .map(normalizeManagedPath)
        .filter((path): path is string => path !== undefined && path.length > 0)
    ),
  ];
  const files = [
    ...new Set(
      (output.managedOutputFiles ?? [])
        .map(normalizeManagedPath)
        .filter((path): path is string => path !== undefined && path.length > 0)
    ),
  ];

  return {
    ...(directories.length > 0 ? { directories } : {}),
    ...(files.length > 0 ? { files } : {}),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function valuesEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (typeof left !== typeof right || left === null || right === null) return false;

  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) {
      return false;
    }
    return left.every((value, index) => valuesEqual(value, right[index]));
  }

  if (!isRecord(left) || !isRecord(right)) return false;
  const leftKeys = Object.keys(left).sort();
  const rightKeys = Object.keys(right).sort();
  if (leftKeys.length !== rightKeys.length) return false;
  return leftKeys.every(
    (key, index) => key === rightKeys[index] && valuesEqual(left[key], right[key])
  );
}

function hasIdenticalWriteSemantics(existing: OutputPlanFile, candidate: OutputPlanFile): boolean {
  return (
    existing.content === candidate.content &&
    existing.mode === candidate.mode &&
    valuesEqual(existing.merge, candidate.merge)
  );
}

function mergeManagedMetadata(existing: OutputPlanFile, candidate: OutputPlanFile): OutputPlanFile {
  const directories = [
    ...new Set([
      ...(existing.managedOutputDirectories ?? []),
      ...(candidate.managedOutputDirectories ?? []),
    ]),
  ];
  const files = [
    ...new Set([...(existing.managedOutputFiles ?? []), ...(candidate.managedOutputFiles ?? [])]),
  ];

  const retired = [...(existing.retiredOutputFiles ?? []), ...(candidate.retiredOutputFiles ?? [])];

  return {
    ...existing,
    ...(retired.length > 0 ? { retiredOutputFiles: retired } : {}),
    managedOutputDirectories: directories.length > 0 ? directories : undefined,
    managedOutputFiles: files.length > 0 ? files : undefined,
  };
}

function toPlanFile(
  output: OutputArtifact,
  owner: string,
  role: OutputPlanArtifactRole,
  resourceOf?: string
): OutputPlanFile {
  const path = normalizeOutputPath(output.path);
  const managed = normalizeManagedPaths(output);
  return {
    path,
    originalPath: output.path,
    content: output.content,
    ...(output.mode !== undefined ? { mode: output.mode } : {}),
    ...(output.merge !== undefined ? { merge: output.merge } : {}),
    ...(managed.directories !== undefined ? { managedOutputDirectories: managed.directories } : {}),
    ...(managed.files !== undefined ? { managedOutputFiles: managed.files } : {}),
    ...(output.retiredOutputFiles && { retiredOutputFiles: output.retiredOutputFiles }),
    owner,
    role,
    ...(resourceOf !== undefined ? { resourceOf } : {}),
  };
}

function flattenCandidate(candidate: OutputPlanCandidate): OutputPlanFile[] {
  const role = candidate.role ?? 'primary';
  const files: OutputPlanFile[] = [];
  if (candidate.output.omit === true) return files;

  const visit = (
    output: OutputArtifact,
    currentRole: OutputPlanArtifactRole,
    resourceOf: string | undefined
  ): void => {
    const file = toPlanFile(output, candidate.owner, currentRole, resourceOf);
    files.push(file);
    for (const child of output.additionalFiles ?? []) {
      visit(child, 'resource', file.path);
    }
  };

  visit(candidate.output, role, undefined);
  return files;
}

/**
 * Whether two targets write their main file to one path with different content. Then the
 * file of one target is not written.
 */
export function isMainFileCollision(collision: OutputPlanCollision): boolean {
  return (
    !collision.identical &&
    collision.existingRole === 'primary' &&
    collision.incomingRole === 'primary'
  );
}

/** What `PS4001` says about a collision with different content. */
export function describeOutputCollision(collision: OutputPlanCollision): {
  message: string;
  suggestion: string;
} {
  const { path, existingOwner, incomingOwner } = collision;
  const keepsExisting = collision.resolution === 'preserve-existing';
  const both =
    `Output path '${path}' is written by both '${existingOwner}' and '${incomingOwner}' ` +
    'with different content or write settings. ';
  if (!isMainFileCollision(collision)) {
    return {
      message:
        both +
        (keepsExisting
          ? 'The first output will be preserved.'
          : 'The latter will overwrite the former.'),
      suggestion: 'Configure distinct output paths for these formatters, or disable one of them.',
    };
  }
  const [used, unused] = keepsExisting
    ? [existingOwner, incomingOwner]
    : [incomingOwner, existingOwner];
  return {
    message: `${both}The file of '${used}' is used, the file of '${unused}' is not written.`,
    suggestion:
      `Set \`output\` of '${unused}' or '${used}' in promptscript.yaml to another path, ` +
      'or disable one of them.',
  };
}

function comparePaths(left: OutputPlanFile, right: OutputPlanFile): number {
  if (left.path < right.path) return -1;
  return Number(left.path > right.path);
}

interface RankedFile {
  file: OutputPlanFile;
  rank: SharedFileRank;
}

/** Decide between the file in use and a later one with the same path. */
function settleCollision(
  existing: RankedFile,
  incoming: RankedFile
): { selected: RankedFile; resolution: OutputPlanCollision['resolution'] } {
  const keepExisting: RankedFile = {
    file: mergeManagedMetadata(existing.file, incoming.file),
    rank: existing.rank,
  };
  if (hasIdenticalWriteSemantics(existing.file, incoming.file)) {
    return { selected: keepExisting, resolution: 'merge-identical' };
  }
  if (incoming.file.role !== 'primary') {
    return { selected: existing, resolution: 'preserve-existing' };
  }
  // Cleanup ownership survives in both cases so stale files from the loser
  // remain eligible for managed cleanup.
  if (existing.file.role === 'primary' && incoming.rank > existing.rank) {
    return { selected: keepExisting, resolution: 'preserve-existing' };
  }
  return {
    selected: { file: mergeManagedMetadata(incoming.file, existing.file), rank: incoming.rank },
    resolution: 'replace-existing',
  };
}

function findOmittedManagedDirectories(
  candidates: readonly OutputPlanCandidate[]
): OmittedManagedDirectory[] {
  return candidates
    .filter(({ output }) => output.omit === true)
    .flatMap(({ owner, output }) =>
      (normalizeManagedPaths(output).directories ?? []).map((directory) => ({
        owner,
        directory,
        primaryFile: normalizeOutputPath(output.path).split('/').at(-1) ?? '',
      }))
    );
}

/**
 * Build a deterministic output plan from formatter artifacts.
 *
 * Between primary artifacts the better rank wins, and with the same rank the later one,
 * matching compiler target precedence. A primary artifact replaces a resource. Resources
 * and injected artifacts preserve the first owner so a nested resource cannot clobber an
 * already selected file.
 */
export function createOutputPlan(candidates: readonly OutputPlanCandidate[]): OutputPlan {
  const selected = new Map<string, RankedFile>();
  const collisions: OutputPlanCollision[] = [];

  for (const candidate of candidates) {
    const rank = candidate.rank ?? DEFAULT_SHARED_FILE_RANK;
    for (const file of flattenCandidate(candidate)) {
      const collisionKey = normalizeOutputCollisionKey(file.path);
      const existing = selected.get(collisionKey);
      if (!existing) {
        selected.set(collisionKey, { file, rank });
        continue;
      }
      const settled = settleCollision(existing, { file, rank });
      selected.set(collisionKey, settled.selected);
      collisions.push({
        path: file.path,
        existingOwner: existing.file.owner,
        incomingOwner: file.owner,
        existingRole: existing.file.role,
        incomingRole: file.role,
        identical: settled.resolution === 'merge-identical',
        resolution: settled.resolution,
      });
    }
  }

  const files = [...selected.values()].map(({ file }) => file).sort(comparePaths);
  const outputs = new Map<string, OutputPlanFile>();
  const owners = new Map<string, string>();
  for (const file of files) {
    outputs.set(file.path, file);
    owners.set(file.path, file.owner);
  }

  const managedDirectories = new Set<string>();
  const managedFiles = new Set<string>();
  for (const file of files) {
    for (const directory of file.managedOutputDirectories ?? []) {
      managedDirectories.add(directory);
    }
    for (const managedFile of file.managedOutputFiles ?? []) {
      managedFiles.add(managedFile);
    }
  }

  const managedPaths = {
    directories: [...managedDirectories].sort(),
    files: [...managedFiles].sort(),
  };

  return {
    files,
    outputs,
    owners,
    collisions,
    managedPaths,
    resources: files.filter((file) => file.role === 'resource'),
    injected: files.filter((file) => file.role === 'injected'),
    managedOutputDirectories: managedPaths.directories,
    managedOutputFiles: managedPaths.files,
    omittedManagedDirectories: findOmittedManagedDirectories(candidates),
  };
}
