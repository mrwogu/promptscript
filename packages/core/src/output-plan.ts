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
  /** Executable mode differences are informational when checking this output. */
  modeAdvisory?: boolean;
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
  /**
   * All text of this additional file is in the main file of its target too, so nothing is lost
   * when the main file of another target replaces it.
   */
  repeatsMainFile?: boolean;
  /** Rank of this main file, when it is not the one of its target. */
  rank?: SharedFileRank;
  /** The tool of the target reads only so many bytes of this file. */
  maxBytes?: number;
  /** Cut `content` to `maxBytes` UTF-8 bytes after path tokens, markers, headers, and formatting. */
  truncateToMaxBytes?: boolean;
  /** Full UTF-8 byte length before the output was cut to fit `maxBytes`. */
  truncatedFromBytes?: number;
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
 * - 4: a file which was cut because the tool reads no more, so its text can end anywhere
 */
export type SharedFileRank = 1 | 2 | 3 | 4;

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
export interface OutputPlanFile extends Omit<OutputArtifact, 'additionalFiles' | 'rank'> {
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
  /** Owner of the file which is in the plan at the end, it can be a third one. */
  usedOwner?: string;
  /** Whether write semantics are identical. */
  identical: boolean;
  /** The file which is not written only repeats the main file of its target. */
  lossless?: boolean;
  /** Deterministic resolution applied by the planner. */
  resolution: OutputPlanCollisionResolution;
}

/** How much of a file in the plan the tool of one target reads. */
export interface OutputReadLimit {
  /** Normalized path. */
  path: string;
  /** Target whose tool has the limit. */
  target: string;
  /** How many bytes the tool reads. */
  maxBytes: number;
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
  /** Files which a tool does not read further than a limit. */
  readLimits?: OutputReadLimit[];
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
    existing.modeAdvisory === candidate.modeAdvisory &&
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
    ...(output.modeAdvisory ? { modeAdvisory: true } : {}),
    ...(output.merge !== undefined ? { merge: output.merge } : {}),
    ...(managed.directories !== undefined ? { managedOutputDirectories: managed.directories } : {}),
    ...(managed.files !== undefined ? { managedOutputFiles: managed.files } : {}),
    ...(output.retiredOutputFiles && { retiredOutputFiles: output.retiredOutputFiles }),
    ...(output.repeatsMainFile ? { repeatsMainFile: true } : {}),
    ...(output.maxBytes !== undefined ? { maxBytes: output.maxBytes } : {}),
    ...(output.truncateToMaxBytes !== undefined
      ? { truncateToMaxBytes: output.truncateToMaxBytes }
      : {}),
    ...(output.truncatedFromBytes !== undefined
      ? { truncatedFromBytes: output.truncatedFromBytes }
      : {}),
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

/** Targets which write their main file to a fixed path, `output` does not move it. */
const FIXED_PATH_TARGETS: ReadonlySet<string> = new Set(['grok']);

/** What `PS4001` says about a collision with different content. */
export function describeOutputCollision(collision: OutputPlanCollision): {
  message: string;
  suggestion: string;
} {
  const { path, existingOwner, incomingOwner } = collision;
  const keepsExisting = collision.resolution === 'preserve-existing';
  const [kept, dropped] = keepsExisting
    ? [existingOwner, incomingOwner]
    : [incomingOwner, existingOwner];
  // A later target can have replaced the file which won between these two
  const used = collision.usedOwner ?? kept;
  const both =
    `Output path '${path}' is written by both '${existingOwner}' and '${incomingOwner}' ` +
    'with different content or write settings. ';
  if (!isMainFileCollision(collision)) {
    const result = keepsExisting
      ? 'The first output will be preserved.'
      : 'The latter will overwrite the former.';
    return {
      message: both + (used === kept ? result : `The file of '${used}' is used.`),
      suggestion: 'Configure distinct output paths for these formatters, or disable one of them.',
    };
  }
  const unused =
    used === kept
      ? `the file of '${dropped}' is not written.`
      : `the files of '${existingOwner}' and '${incomingOwner}' are not written.`;
  const movable = [dropped, kept]
    .filter((owner) => !FIXED_PATH_TARGETS.has(owner))
    .map((owner) => `'${owner}'`)
    .join(' or ');
  return {
    message: `${both}The file of '${used}' is used, ${unused}`,
    suggestion:
      `Set \`output\` of ${movable} ` +
      'in promptscript.yaml to another path, or disable one of them.',
  };
}

const UTF8_ENCODER = new TextEncoder();

function utf8CodePointLength(codePoint: number): number {
  if (codePoint <= 0x7f) return 1;
  if (codePoint <= 0x7ff) return 2;
  if (codePoint <= 0xffff) return 3;
  return 4;
}

/** UTF-8 byte length of a string. */
export function utf8ByteLength(text: string): number {
  return UTF8_ENCODER.encode(text).length;
}

/**
 * Truncate a string to at most `maxBytes` UTF-8 bytes without splitting a
 * multi-byte character or UTF-16 surrogate pair.
 */
export function truncateToUtf8Bytes(text: string, maxBytes: number): string {
  let bytes = 0;
  let index = 0;
  while (index < text.length) {
    const codePoint = text.codePointAt(index)!;
    const charBytes = utf8CodePointLength(codePoint);
    if (bytes + charBytes > maxBytes) break;
    bytes += charBytes;
    index += codePoint > 0xffff ? 2 : 1;
  }
  return text.slice(0, index);
}

/**
 * Cut any winning file marked `truncateToMaxBytes` whose UTF-8 byte length
 * exceeds `maxBytes`, recording the uncut byte count in `truncatedFromBytes`.
 * Returns the original plan when nothing needs cutting.
 */
export function truncateOverlongPlan(plan: OutputPlan): OutputPlan {
  let changed = false;
  const files = plan.files.map((file) => {
    if (!file.truncateToMaxBytes || file.maxBytes === undefined) return file;
    const fullBytes = utf8ByteLength(file.content);
    if (fullBytes <= file.maxBytes) return file;
    changed = true;
    return {
      ...file,
      content: truncateToUtf8Bytes(file.content, file.maxBytes),
      truncatedFromBytes: fullBytes,
    };
  });
  if (!changed) return plan;
  return {
    ...plan,
    files,
    outputs: new Map(files.map((file) => [file.path, file])),
    resources: files.filter((file) => file.role === 'resource'),
    injected: files.filter((file) => file.role === 'injected'),
  };
}

/**
 * What `PS4002` says about each file which is longer than the tool of a target reads,
 * or was cut by a formatter to fit that limit.
 * Call it with the final content, because markers, headers, and formatting count too.
 */
export function describeOverlongOutputs({
  files,
  readLimits = [],
}: Pick<OutputPlan, 'files' | 'readLimits'>): { message: string; suggestion: string }[] {
  return readLimits.flatMap(({ path, target, maxBytes }) => {
    const file = files.find((candidate) => candidate.path === path);
    if (!file) return [];
    if (file.truncatedFromBytes !== undefined && file.truncatedFromBytes > maxBytes) {
      return [
        {
          message:
            `'${target}' reads only the first ${maxBytes} bytes of '${path}'. ` +
            `The file of '${file.owner}' was cut from ${file.truncatedFromBytes} bytes.`,
          suggestion:
            'Make the instructions shorter. Another `output` path does not change the limit.',
        },
      ];
    }
    const bytes = UTF8_ENCODER.encode(file.content).length;
    if (bytes <= maxBytes) return [];
    return [
      {
        message:
          `'${target}' reads only the first ${maxBytes} bytes of '${path}'. ` +
          `The file of '${file.owner}' is used, and it has ${bytes} bytes.`,
        suggestion:
          'Make the instructions shorter. Another `output` path does not change the limit.',
      },
    ];
  });
}

function comparePaths(left: OutputPlanFile, right: OutputPlanFile): number {
  if (left.path < right.path) return -1;
  return Number(left.path > right.path);
}

interface RankedFile {
  file: OutputPlanFile;
  rank: SharedFileRank;
}

/**
 * Two equal files stay the one of the first owner. It is a main file when one of the two is,
 * with the better rank of the main files. It repeats the main file of its target only when both do.
 */
function mergeIdentical(existing: RankedFile, incoming: RankedFile): RankedFile {
  const { repeatsMainFile, ...merged } = mergeManagedMetadata(existing.file, incoming.file);
  const keepWholeFile =
    existing.file.role === 'primary' &&
    incoming.file.role === 'primary' &&
    existing.file.truncateToMaxBytes !== incoming.file.truncateToMaxBytes;
  const withTruncation = keepWholeFile ? { ...merged, truncateToMaxBytes: undefined } : merged;
  const file =
    repeatsMainFile && incoming.file.repeatsMainFile
      ? { ...withTruncation, repeatsMainFile }
      : withTruncation;
  if (incoming.file.role !== 'primary') return { file, rank: existing.rank };
  if (existing.file.role !== 'primary') {
    return { file: { ...file, role: 'primary', resourceOf: undefined }, rank: incoming.rank };
  }
  return { file, rank: Math.min(existing.rank, incoming.rank) as SharedFileRank };
}

/** Decide between two candidates with identical write semantics. */
function settleIdentical(
  existing: RankedFile,
  incoming: RankedFile
): { selected: RankedFile; resolution: OutputPlanCollision['resolution'] } {
  const existingWouldCut = wouldTruncate(existing.file);
  const incomingWouldCut = wouldTruncate(incoming.file);
  if (incoming.file.role === 'primary' && existingWouldCut && !incomingWouldCut) {
    return {
      selected: { file: mergeManagedMetadata(incoming.file, existing.file), rank: incoming.rank },
      resolution: 'replace-existing',
    };
  }
  if (existing.file.role === 'primary' && incomingWouldCut && !existingWouldCut) {
    return {
      selected: { file: mergeManagedMetadata(existing.file, incoming.file), rank: existing.rank },
      resolution: 'preserve-existing',
    };
  }
  return { selected: mergeIdentical(existing, incoming), resolution: 'merge-identical' };
}

/** Decide between the file in use and a later one with the same path. */
function settleCollision(
  existing: RankedFile,
  incoming: RankedFile
): { selected: RankedFile; resolution: OutputPlanCollision['resolution'] } {
  if (hasIdenticalWriteSemantics(existing.file, incoming.file)) {
    return settleIdentical(existing, incoming);
  }
  if (incoming.file.role !== 'primary') {
    return { selected: existing, resolution: 'preserve-existing' };
  }
  // Cleanup ownership survives in both cases so stale files from the loser
  // remain eligible for managed cleanup.
  if (existing.file.role === 'primary' && incoming.rank > existing.rank) {
    const file = mergeManagedMetadata(existing.file, incoming.file);
    return { selected: { file, rank: existing.rank }, resolution: 'preserve-existing' };
  }
  return {
    selected: { file: mergeManagedMetadata(incoming.file, existing.file), rank: incoming.rank },
    resolution: 'replace-existing',
  };
}

/** The file which only repeats the main file of its target, when another main file replaces it. */
function findReplacedCopy(left: OutputPlanFile, right: OutputPlanFile): OutputPlanFile | undefined {
  if (hasIdenticalWriteSemantics(left, right)) return undefined;
  const [main, other] = left.role === 'primary' ? [left, right] : [right, left];
  const isCopy = other.role === 'resource' && other.repeatsMainFile === true;
  return main.role === 'primary' && isCopy ? other : undefined;
}

/**
 * Whether the plan still has the main file which a replaced file repeats. When both have one
 * path, the collision of the main file already says what is lost.
 */
function isMainFileUsed(
  copy: OutputPlanFile | undefined,
  candidates: readonly OutputPlanCandidate[],
  selected: ReadonlyMap<string, RankedFile>
): boolean {
  if (copy?.resourceOf === undefined) return false;
  const mainKey = normalizeOutputCollisionKey(copy.resourceOf);
  if (mainKey === normalizeOutputCollisionKey(copy.path)) return true;
  const used = selected.get(mainKey)?.file;
  if (!used) return false;
  // The used file can belong to another target which writes the same content
  return candidates
    .flatMap(flattenCandidate)
    .some(
      (file) =>
        file.owner === copy.owner &&
        normalizeOutputCollisionKey(file.path) === mainKey &&
        hasIdenticalWriteSemantics(file, used)
    );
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

function findReadLimits(
  candidates: readonly OutputPlanCandidate[],
  selected: ReadonlyMap<string, RankedFile>
): OutputReadLimit[] {
  return candidates.flatMap(({ owner, output: { path, maxBytes } }) => {
    const file = selected.get(normalizeOutputCollisionKey(path))?.file;
    return maxBytes === undefined || !file ? [] : [{ path: file.path, target: owner, maxBytes }];
  });
}

function wouldTruncate(
  output: Pick<OutputArtifact, 'content' | 'maxBytes' | 'truncateToMaxBytes'>
): boolean {
  return (
    output.truncateToMaxBytes === true &&
    output.maxBytes !== undefined &&
    utf8ByteLength(output.content) > output.maxBytes
  );
}

function candidateRank(candidate: OutputPlanCandidate): SharedFileRank {
  if (candidate.output.rank !== undefined) return candidate.output.rank;
  if (wouldTruncate(candidate.output)) return 4;
  return candidate.rank ?? DEFAULT_SHARED_FILE_RANK;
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
  const replacedCopies = new Map<OutputPlanCollision, OutputPlanFile | undefined>();

  for (const candidate of candidates) {
    const rank = candidateRank(candidate);
    for (const file of flattenCandidate(candidate)) {
      const collisionKey = normalizeOutputCollisionKey(file.path);
      const existing = selected.get(collisionKey);
      if (!existing) {
        selected.set(collisionKey, { file, rank });
        continue;
      }
      const settled = settleCollision(existing, { file, rank });
      selected.set(collisionKey, settled.selected);
      const collision: OutputPlanCollision = {
        path: file.path,
        existingOwner: existing.file.owner,
        incomingOwner: file.owner,
        existingRole: existing.file.role,
        incomingRole: file.role,
        identical: settled.resolution === 'merge-identical',
        resolution: settled.resolution,
      };
      collisions.push(collision);
      replacedCopies.set(collision, findReplacedCopy(existing.file, file));
    }
  }

  for (const collision of collisions) {
    collision.usedOwner = selected.get(normalizeOutputCollisionKey(collision.path))?.file.owner;
    collision.lossless =
      isMainFileUsed(replacedCopies.get(collision), candidates, selected) || undefined;
  }

  const readLimits = findReadLimits(candidates, selected);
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
    ...(readLimits.length > 0 ? { readLimits } : {}),
    managedPaths,
    resources: files.filter((file) => file.role === 'resource'),
    injected: files.filter((file) => file.role === 'injected'),
    managedOutputDirectories: managedPaths.directories,
    managedOutputFiles: managedPaths.files,
    omittedManagedDirectories: findOmittedManagedDirectories(candidates),
  };
}
