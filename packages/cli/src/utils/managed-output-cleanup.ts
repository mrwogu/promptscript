import { constants, existsSync, type BigIntStats } from 'node:fs';
import { withoutInjectedHeader } from './output-plan.js';
import { execFile, spawn, type ChildProcessByStdio } from 'node:child_process';
import type { Readable, Writable } from 'node:stream';
import { createHash } from 'node:crypto';
import {
  lstat,
  mkdir,
  open,
  readFile,
  readdir,
  rmdir,
  unlink,
  type FileHandle,
} from 'node:fs/promises';
import { basename, dirname, isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual, promisify } from 'node:util';
import { parse as parseToml } from 'smol-toml';
import type { FormatterOutput } from '@promptscript/compiler';
import { hookMarkerBelongsToBuild, parseHookOwnershipMarker } from '@promptscript/formatters';
import { getRuntimeInfo } from '../runtime/runtime-info.js';
import { resolveSelfInvocation, type SelfInvocation } from '../runtime/self-invocation.js';
import {
  compareCodeUnits,
  ErrorCode,
  hasCompiledMarkerHeader,
  isPromptTarget,
  isUneditedGeneratedFile,
  PSError,
  type OmittedManagedDirectory,
  type RetiredOutputFile,
} from '@promptscript/core';
import { MANAGED_OUTPUT_WORKER_COMMAND, WORKER_SERVE_OPERATION } from '../managed-output-worker.js';
import { jsonObjectProblem, NOT_A_JSON_OBJECT, parseJsonText } from './json-error.js';
import { isVerifiedPromptBundleOutput } from './prompt-bundle-ownership.js';
import { isFactoryHooksPath, unwrapFactoryHooks, wrapFactoryHooks } from './factory-hooks-shape.js';

const execFileAsync = promisify(execFile);
const OWNED_COMMAND_FIELDS = new Set([
  'bash',
  'command',
  'commandWindows',
  'command_windows',
  'cwd',
  'matcher',
  'powershell',
  'statusMessage',
  'status_message',
  'timeout',
  'timeoutSec',
  'type',
  'windows',
  'working_directory',
]);
/**
 * Resolve the managed output worker module path relative to this module.
 *
 * Published installs bundle the worker next to the main bundle
 * (dist/managed-output-worker.js); in development the TypeScript source
 * (src/managed-output-worker.ts) is spawned directly via Node type
 * stripping. Deno standalone binaries never use this path - they re-execute
 * the binary itself.
 */
function resolveWorkerModulePath(): string | undefined {
  // A compiled binary re-executes itself and never loads the module from
  // disk, so probing first would only spend a filesystem read that a
  // restricted Deno runner is free to refuse.
  if (getRuntimeInfo().standalone) return undefined;
  try {
    const bundled = fileURLToPath(new URL('./managed-output-worker.js', import.meta.url));
    if (existsSync(bundled)) return bundled;
    const source = fileURLToPath(new URL('../managed-output-worker.ts', import.meta.url));
    return existsSync(source) ? source : undefined;
  } catch {
    // A refused read (Deno raises NotCapable) or a module URL that is not a
    // filesystem path must surface as an unresolved worker. Letting it throw
    // here would escape the guarded operations, which resolve the invocation
    // outside their own try blocks, and skip the fail-closed warning.
    return undefined;
  }
}

let cachedWorkerModulePath: string | undefined | null = null;

/**
 * Resolve how this process spawns the managed output worker. The worker
 * module path is resolved once; the invocation itself is resolved per
 * operation so the runtime and process.execPath are read fresh, matching
 * the per-spawn reads of the previous inline-script implementation.
 * Undefined means no safe self-invocation exists and every guarded
 * operation fails closed.
 */
function getWorkerSelfInvocation(): SelfInvocation | undefined {
  if (cachedWorkerModulePath === null) {
    cachedWorkerModulePath = resolveWorkerModulePath();
  }
  return resolveSelfInvocation({ workerPath: cachedWorkerModulePath });
}

/** Build the worker argv: <prefix> <hidden command> <operation> <args...> */
function workerSpawnArgs(
  invocation: SelfInvocation,
  operation: string,
  ...operationArgs: string[]
): string[] {
  return [...invocation.prefixArgs, MANAGED_OUTPUT_WORKER_COMMAND, operation, ...operationArgs];
}

/** A serving worker for one output root, shared by guarded creates and mkdirs. */
interface WorkerSession {
  child: ChildProcessByStdio<Writable, Readable, null>;
  pending: Map<number, (status: string | undefined) => void>;
  nextId: number;
  buffer: string;
  idleTimer?: NodeJS.Timeout;
}

/** Close a session this long after its last answer. */
const WORKER_SESSION_IDLE_MS = 500;

const workerSessions = new Map<string, WorkerSession>();

interface Refable {
  ref?: () => void;
  unref?: () => void;
}

/**
 * Keep the event loop alive only while a request waits for its answer, so an
 * idle worker never holds the CLI open.
 */
function setSessionActive(session: WorkerSession, active: boolean): void {
  // Pipe streams are sockets with ref and unref, which the stream types do not show.
  const handles: Refable[] = [
    session.child,
    session.child.stdout as unknown as Refable,
    session.child.stdin as unknown as Refable,
  ];
  for (const handle of handles) {
    if (active) handle.ref?.();
    else handle.unref?.();
  }
}

function closeWorkerSession(root: string, session: WorkerSession): void {
  if (workerSessions.get(root) === session) workerSessions.delete(root);
  if (session.idleTimer) clearTimeout(session.idleTimer);
  for (const resolvePending of session.pending.values()) resolvePending(undefined);
  session.pending.clear();
  session.child.stdin.end();
}

function startWorkerSession(root: string, invocation: SelfInvocation): WorkerSession {
  // The worker starts in the output root: `deno run` scopes its read and
  // write permissions to that directory, and every request stays inside it.
  const child = spawn(invocation.executable, workerSpawnArgs(invocation, WORKER_SERVE_OPERATION), {
    cwd: root,
    stdio: ['pipe', 'pipe', 'ignore'],
    windowsHide: true,
  });
  const session: WorkerSession = { child, pending: new Map(), nextId: 0, buffer: '' };
  child.stdout.setEncoding('utf-8');
  child.stdout.on('data', (chunk: string) => {
    session.buffer += chunk;
    let newline = session.buffer.indexOf('\n');
    while (newline !== -1) {
      answerWorkerRequest(root, session, session.buffer.slice(0, newline));
      session.buffer = session.buffer.slice(newline + 1);
      newline = session.buffer.indexOf('\n');
    }
  });
  child.on('error', () => closeWorkerSession(root, session));
  child.on('close', () => closeWorkerSession(root, session));
  child.stdin.on('error', () => closeWorkerSession(root, session));
  return session;
}

function answerWorkerRequest(root: string, session: WorkerSession, line: string): void {
  let answer: { id?: unknown; status?: unknown };
  try {
    answer = JSON.parse(line) as { id?: unknown; status?: unknown };
    /* v8 ignore next 3 -- the worker writes only JSON lines; a broken line is dropped */
  } catch {
    return;
  }
  if (typeof answer.id !== 'number') return;
  const resolvePending = session.pending.get(answer.id);
  if (!resolvePending) return;
  session.pending.delete(answer.id);
  resolvePending(typeof answer.status === 'string' ? answer.status : undefined);
  if (session.pending.size === 0) {
    setSessionActive(session, false);
    session.idleTimer = setTimeout(() => closeWorkerSession(root, session), WORKER_SESSION_IDLE_MS);
    session.idleTimer.unref();
  }
}

/**
 * Run one guarded operation in the serving worker of an output root. One
 * worker process serves every create and mkdir of a compile, instead of one
 * process per file. Resolves undefined when the worker fails.
 */
function requestWorkerOperation(
  root: string,
  invocation: SelfInvocation,
  directory: string,
  op: string,
  args: string[],
  content?: string
): Promise<string | undefined> {
  let session = workerSessions.get(root);
  if (!session) {
    session = startWorkerSession(root, invocation);
    workerSessions.set(root, session);
  }
  const active = session;
  if (active.idleTimer) {
    clearTimeout(active.idleTimer);
    active.idleTimer = undefined;
  }
  const id = active.nextId++;
  const request = {
    id,
    directory,
    op,
    args,
    ...(content === undefined ? {} : { content: Buffer.from(content).toString('base64') }),
  };
  return new Promise((resolveStatus) => {
    active.pending.set(id, resolveStatus);
    setSessionActive(active, true);
    active.child.stdin.write(`${JSON.stringify(request)}\n`);
  });
}

/** The hooks of PromptScript which go out of one file. */
export interface RemovedHooks {
  path: string;
  names: string[];
}

export interface ManagedOutputCleanupResult {
  /** Generated files which stay because the user edited them. */
  edited?: string[];
  /** Obsolete files removed, or that would be removed in dry-run mode */
  removed: string[];
  /** Mixed hook files rewritten to remove PromptScript-owned entries */
  rewritten?: string[];
  /** Hooks which went with a removed or rewritten file */
  removedHooks?: RemovedHooks[];
  /** Managed directories pruned because they became empty */
  removedDirectories: string[];
  /**
   * True when this runtime could not resolve a safe way to run the guarded
   * worker, so cleanup was skipped and obsolete output was left in place.
   * Callers must warn and exit non-zero.
   */
  unresolvedSelfInvocation?: boolean;
}

export interface ManagedOutputCleanupOptions {
  /** Absolute base directory used to resolve formatter output paths */
  outputRoot: string;
  /** Report actions without modifying the filesystem */
  dryRun?: boolean;
  /**
   * Directories of outputs a formatter omitted, with the owning target. Prompt targets omit
   * their output when a program has no prompts, and their old files still need cleanup.
   */
  omittedDirectories?: readonly OmittedManagedDirectory[];
  /** Hashes of the generated files manifest, by path. A file without a header is known by them. */
  recorded?: Readonly<Record<string, { sha256: string }>>;
  /** Files of another config, build or target in the same directory, by the manifest. They stay. */
  recordedElsewhere?: readonly string[];
  /** Hashes of the files which this run may remove, by path. An edited one stays. */
  recordedHashes?: Readonly<Record<string, string>>;
  /** The configured header, which older versions also wrote into JSON hook files */
  header?: string;
  /** Build profile whose hooks this cleanup may remove. Undefined for a top-level compile. */
  buildName?: string;
  /**
   * Hook files another configured writer can also write. A named build takes
   * every legacy unscoped hook only in a file outside this set.
   */
  sharedHookFiles?: ReadonlySet<string>;
}

interface DirectoryGuard {
  path: string;
  handle: FileHandle;
}

/** Read with `{ bigint: true }`: a file number on NTFS can be too large for a number. */
interface FileIdentity {
  dev: bigint;
  ino: bigint;
}

/**
 * Remove obsolete generated files from formatter-declared managed directories.
 *
 * Only regular files carrying a PromptScript marker are eligible. Directory
 * symlinks and file symlinks are skipped, and unmarked files are preserved.
 */
export async function cleanupManagedOutputs(
  outputs: Map<string, FormatterOutput>,
  options: ManagedOutputCleanupOptions
): Promise<ManagedOutputCleanupResult> {
  const outputRoot = resolve(options.outputRoot);
  const omitted = collectOmittedDirectories(options.omittedDirectories ?? [], outputRoot);
  const managedDirectories = [
    ...new Set([...collectManagedDirectories(outputs, outputRoot), ...omitted.all]),
  ].sort(compareCodeUnits);
  const flatDirectories = new Set([
    ...collectPromptTargetDirectories(outputs, outputRoot),
    ...omitted.prompt,
  ]);
  const managedFiles = collectManagedFiles(outputs, outputRoot);
  const desiredFiles = collectDesiredFiles(outputs, outputRoot);
  addKeptFiles(desiredFiles, options.recordedElsewhere ?? [], outputRoot);
  const removed: string[] = [];
  const rewritten: string[] = [];
  const removedHooks: RemovedHooks[] = [];
  const removedDirectories: string[] = [];
  const edited: string[] = [];
  let unresolvedWorker = false;
  const reportUnresolvedWorker = (): void => {
    unresolvedWorker = true;
  };

  // A config.toml which the user edited holds settings which only they can write again.
  // Decided first, as the steps below take out hooks, after which the hash can match.
  for (const file of await findEditedCodexConfigs(
    managedFiles,
    desiredFiles,
    outputRoot,
    options
  )) {
    edited.push(file);
    desiredFiles.add(file);
  }

  const editedFiles = (await findEditedFiles(options.recordedHashes ?? {}, outputRoot)).filter(
    (file) => !desiredFiles.has(file)
  );
  edited.push(
    ...editedFiles.filter((file) =>
      managedDirectories.some((directory) => isWithin(directory, file))
    )
  );
  addKeptFiles(desiredFiles, editedFiles, outputRoot);

  // An index under a custom name is not found by the walk below, which knows `index.json` only.
  await Promise.all(
    omitted.indexes.map((index) =>
      removeStaleIndex(
        index,
        outputRoot,
        desiredFiles,
        options.dryRun === true,
        removed,
        reportUnresolvedWorker
      )
    )
  );

  for (const directory of managedDirectories) {
    const ancestorGuards = await openAncestorDirectories(outputRoot, directory);
    if (!ancestorGuards) continue;
    try {
      await visitDirectory(
        directory,
        desiredFiles,
        options.dryRun === true,
        removed,
        ancestorGuards,
        reportUnresolvedWorker,
        !flatDirectories.has(directory)
      );
    } finally {
      await closeDirectoryGuards(ancestorGuards);
    }
  }

  for (const file of managedFiles) {
    if (desiredFiles.has(file)) continue;
    await removeManagedFile(
      file,
      outputRoot,
      options.dryRun === true,
      { removed, rewritten, removedHooks },
      reportUnresolvedWorker,
      options.header,
      options.buildName,
      soleWriterOf(file, outputRoot, options.buildName, options.sharedHookFiles)
    );
  }

  removed.push(
    ...(await removeRetiredFiles(outputs, desiredFiles, outputRoot, {
      dryRun: options.dryRun === true,
      onUnresolvedWorker: reportUnresolvedWorker,
    }))
  );

  // Prune managed directories left empty by the removals (e.g. .github/hooks
  // after the obsolete promptscript.json is deleted). Deepest first so a
  // parent can be pruned right after its last child directory disappears.
  // Skipped entirely when nothing was removed so read-only runs never touch
  // directories the cleanup did not empty itself.
  if (removed.length > 0) {
    const prunable = managedDirectories
      .filter((directory) => removed.some((file) => isWithin(directory, file)))
      .sort((a, b) => b.length - a.length);
    const managedDirectorySet = new Set(managedDirectories);
    for (const directory of prunable) {
      await pruneEmptyDirectory(directory, outputRoot, options.dryRun === true, {
        removed,
        removedDirectories,
        managedDirectories: managedDirectorySet,
      });
    }
  }

  return {
    removed,
    ...(rewritten.length > 0 ? { rewritten } : {}),
    ...(removedHooks.length > 0 ? { removedHooks } : {}),
    ...(edited.length > 0 ? { edited } : {}),
    removedDirectories,
    ...(unresolvedWorker ? { unresolvedSelfInvocation: true } : {}),
  };
}

/** Errors of `rmdir` which leave the directory in place instead of failing the cleanup. */
const KEPT_DIRECTORY_CODES = new Set(['ENOTEMPTY', 'ENOENT', 'EBUSY', 'EPERM', 'EACCES']);

interface PruneTracker {
  removed: string[];
  removedDirectories: string[];
  managedDirectories: ReadonlySet<string>;
}

/**
 * Remove a directory when every entry inside it is gone (or, in dry-run mode,
 * would be gone). Returns true when the directory is (or would be) removed.
 * Never removes the output root itself or follows symlinks.
 */
async function pruneEmptyDirectory(
  directory: string,
  outputRoot: string,
  dryRun: boolean,
  tracker: PruneTracker
): Promise<boolean> {
  if (resolve(directory) === outputRoot) return false;
  const ancestorGuards = await openAncestorDirectories(outputRoot, directory);
  if (!ancestorGuards) return false;
  try {
    if (!(await directoryGuardsMatch(ancestorGuards))) return false;
    const directoryStat = await safeLstat(directory);
    if (!directoryStat?.isDirectory() || directoryStat.isSymbolicLink()) return false;
    const directoryHandle = await safeOpenDirectory(directory);
    if (!directoryHandle) return false;

    try {
      const entries = await readdir(directory, { withFileTypes: true });
      let empty = true;
      for (const entry of entries) {
        const entryPath = resolve(directory, entry.name);
        if (entry.isDirectory()) {
          if (!tracker.managedDirectories.has(entryPath)) {
            empty = false;
            continue;
          }
          if (!(await pruneEmptyDirectory(entryPath, outputRoot, dryRun, tracker))) {
            empty = false;
          }
          continue;
        }
        if (!(dryRun && tracker.removed.includes(entryPath))) {
          empty = false;
        }
      }
      if (!empty) return false;

      if (dryRun) {
        tracker.removedDirectories.push(directory);
        return true;
      }

      if (!(await directoryGuardsMatch(ancestorGuards))) return false;
      try {
        await rmdir(directory);
        tracker.removedDirectories.push(directory);
        return true;
      } catch (error: unknown) {
        // Lost a race with an external writer, the directory is already gone, or
        // the system does not let it go, for example while a terminal is open in
        // it on Windows. The managed files are removed, so an empty directory may stay.
        if (isNodeError(error) && KEPT_DIRECTORY_CODES.has(error.code ?? '')) {
          return false;
        }
        throw error;
      }
    } finally {
      await directoryHandle.close();
    }
  } finally {
    await closeDirectoryGuards(ancestorGuards);
  }
}

function collectManagedDirectories(
  outputs: Map<string, FormatterOutput>,
  outputRoot: string
): string[] {
  const directories = new Set<string>();

  for (const output of outputs.values()) {
    for (const directory of output.managedOutputDirectories ?? []) {
      const normalized = directory.replace(/\\/g, '/');
      if (!normalized || isAbsolute(normalized)) continue;
      if (normalized.split('/').some((segment) => segment === '..')) continue;

      const absolutePath = resolve(outputRoot, normalized);
      if (isWithin(outputRoot, absolutePath)) directories.add(absolutePath);
    }
  }

  return [...directories].sort();
}

function containedDirectory(directory: string, outputRoot: string): string | undefined {
  const normalized = directory.replaceAll('\\', '/');
  if (!normalized || isAbsolute(normalized)) return undefined;
  if (normalized.split('/').includes('..')) return undefined;
  const absolutePath = resolve(outputRoot, normalized);
  return isWithin(outputRoot, absolutePath) ? absolutePath : undefined;
}

function collectOmittedDirectories(
  omitted: readonly OmittedManagedDirectory[],
  outputRoot: string
): { all: string[]; prompt: string[]; indexes: StaleIndex[] } {
  const all: string[] = [];
  const prompt: string[] = [];
  const indexes: StaleIndex[] = [];
  for (const { owner, directory, primaryFile } of omitted) {
    const absolutePath = containedDirectory(directory, outputRoot);
    if (absolutePath === undefined) continue;
    all.push(absolutePath);
    if (!isPromptTarget(owner)) continue;
    prompt.push(absolutePath);
    if (primaryFile !== 'index.json') indexes.push({ directory: absolutePath, name: primaryFile });
  }
  return { all, prompt, indexes };
}

/** An index file that a prompt target wrote under a custom name and no longer writes. */
interface StaleIndex {
  directory: string;
  name: string;
}

/**
 * Remove a stale prompt index under a custom file name.
 * The file must be a regular file that parses as an index, like the files the directory walk
 * removes, and it goes through the same guarded unlink.
 */
async function removeStaleIndex(
  index: StaleIndex,
  outputRoot: string,
  desiredFiles: Set<string>,
  dryRun: boolean,
  removed: string[],
  onUnresolvedWorker: () => void
): Promise<void> {
  const filePath = resolve(index.directory, index.name);
  if (desiredFiles.has(filePath)) return;
  const ancestorGuards = await openAncestorDirectories(outputRoot, index.directory);
  if (!ancestorGuards) return;
  try {
    const handle = await safeOpenDirectory(index.directory);
    if (!handle) return;
    const guards = [...ancestorGuards, { path: index.directory, handle }];
    try {
      const fileStat = await safeLstat(filePath);
      if (!fileStat?.isFile() || !(await directoryGuardsMatch(guards))) return;
      const content = await readFile(filePath, 'utf-8').catch(() => '');
      if (!isVerifiedPromptBundleOutput(content, index.name, index.name)) return;
      if (dryRun) {
        removed.push(filePath);
        return;
      }
      const current = await safeLstat(filePath);
      if (!current?.isFile() || !isSameFile(fileStat, current)) return;
      if (!(await directoryGuardsMatch(guards))) return;
      const directoryStat = await handle.stat({ bigint: true });
      const unlinked = await guardedUnlink(
        index.directory,
        index.name,
        directoryStat,
        fileStat,
        undefined,
        onUnresolvedWorker
      );
      if (unlinked) removed.push(filePath);
    } finally {
      await handle.close();
    }
  } finally {
    await closeDirectoryGuards(ancestorGuards);
  }
}

/**
 * Directories owned by a prompt target. They hold files of the target only, so cleanup there
 * stays in the directory itself and never walks into a subdirectory.
 */
function collectPromptTargetDirectories(
  outputs: Map<string, FormatterOutput>,
  outputRoot: string
): Set<string> {
  const directories = new Set<string>();
  for (const output of outputs.values()) {
    if (output.target === undefined || !isPromptTarget(output.target)) continue;
    for (const directory of output.managedOutputDirectories ?? []) {
      directories.add(resolve(outputRoot, directory));
    }
  }
  return directories;
}

function collectDesiredFiles(
  outputs: Map<string, FormatterOutput>,
  outputRoot: string
): Set<string> {
  const files = new Set<string>();
  for (const output of outputs.values()) {
    const absolutePath = resolve(outputRoot, output.path);
    if (isWithin(outputRoot, absolutePath)) files.add(absolutePath);
  }
  return files;
}

function collectManagedFiles(outputs: Map<string, FormatterOutput>, outputRoot: string): string[] {
  const files = new Set<string>();

  for (const output of outputs.values()) {
    for (const file of output.managedOutputFiles ?? []) {
      const normalized = file.replace(/\\/g, '/');
      if (!normalized || isAbsolute(normalized)) continue;
      if (normalized.split('/').some((segment) => segment === '..')) continue;

      const absolutePath = resolve(outputRoot, normalized);
      if (isWithin(outputRoot, absolutePath)) files.add(absolutePath);
    }
  }

  return [...files].sort();
}

/** Remove the files of earlier releases which this run does not write. */
async function removeRetiredFiles(
  outputs: Map<string, FormatterOutput>,
  desiredFiles: ReadonlySet<string>,
  outputRoot: string,
  options: { dryRun: boolean; onUnresolvedWorker: () => void }
): Promise<string[]> {
  const removed: string[] = [];
  for (const retired of [...outputs.values()].flatMap((o) => o.retiredOutputFiles ?? [])) {
    if (desiredFiles.has(resolve(outputRoot, retired.path))) continue;
    const path = await removeRetiredFile(
      retired,
      outputRoot,
      options.dryRun,
      options.onUnresolvedWorker
    );
    if (path !== undefined) removed.push(path);
  }
  return removed;
}

/** Remove a file of an earlier release while it holds what that release would write. */
async function removeRetiredFile(
  retired: RetiredOutputFile,
  outputRoot: string,
  dryRun: boolean,
  onUnresolvedWorker: () => void
): Promise<string | undefined> {
  const absolutePath = containedDirectory(retired.path, outputRoot);
  if (absolutePath === undefined || !(await safeLstat(absolutePath))?.isFile()) return undefined;
  const content = await readFile(absolutePath);
  if (content.toString('utf-8').replaceAll('\r\n', '\n') !== retired.content) return undefined;
  const sha256 = createHash('sha256').update(content).digest('hex');
  return removeStaleFile({ path: retired.path, sha256 }, outputRoot, dryRun, onUnresolvedWorker);
}

/** The obsolete config.toml files which were changed since they were generated. */
async function findEditedCodexConfigs(
  managedFiles: Iterable<string>,
  desiredFiles: ReadonlySet<string>,
  outputRoot: string,
  { recorded }: ManagedOutputCleanupOptions
): Promise<string[]> {
  const edited: string[] = [];
  for (const file of managedFiles) {
    if (desiredFiles.has(file) || !isCodexConfigPath(file)) continue;
    const listed = recorded?.[relative(outputRoot, file).replaceAll('\\', '/')];
    if (await isEditedCodexConfig(file, listed?.sha256)) edited.push(file);
  }
  return edited;
}

/** Files which this run does not write and which stay all the same. */
function addKeptFiles(
  desiredFiles: Set<string>,
  paths: readonly string[],
  outputRoot: string
): void {
  for (const path of paths) desiredFiles.add(resolve(outputRoot, path));
}

/** The recorded files which were changed since they were generated. */
async function findEditedFiles(
  recorded: Readonly<Record<string, string>>,
  outputRoot: string
): Promise<string[]> {
  const files = await Promise.all(
    Object.entries(recorded).map(async ([path, sha256]) => {
      const file = resolve(outputRoot, path);
      if (!(await safeLstat(file))?.isFile()) return [];
      return hasHash(await readFile(file), sha256) ? [] : [file];
    })
  );
  return files.flat();
}

const LF_BYTE = Buffer.from([0x0a]);

/** Replace CRLF byte pairs (0x0D 0x0A) with LF (0x0A) without decoding bytes. */
export function crlfToLf(content: Buffer | string): Buffer | string {
  if (typeof content === 'string') return content.replaceAll('\r\n', '\n');
  let start = 0;
  let crlf = content.indexOf('\r\n', start);
  if (crlf === -1) return content;
  const parts: Buffer[] = [];
  while (crlf !== -1) {
    parts.push(content.subarray(start, crlf), LF_BYTE);
    start = crlf + 2;
    crlf = content.indexOf('\r\n', start);
  }
  parts.push(content.subarray(start));
  return Buffer.concat(parts);
}

/** Whether content has that hash, also after a checkout with CRLF. */
function hasHash(content: Buffer | string, sha256: string): boolean {
  return [content, crlfToLf(content)].some(
    (candidate) => createHash('sha256').update(candidate).digest('hex') === sha256
  );
}

/** A header line of a generated config.toml, wherever the user's edit left it. */
const CODEX_CONFIG_HEADER =
  /^\uFEFF?# (?:promptscript-generated: |PromptScript does not overwrite this file)/m;

/**
 * Whether a generated config.toml was changed since. The manifest knows the file which it
 * lists, also without a header. A file which neither knows is not ours.
 */
async function isEditedCodexConfig(file: string, listed?: string): Promise<boolean> {
  if (!(await safeLstat(file))?.isFile()) return false;
  const content = await readFile(file, 'utf-8');
  if (listed !== undefined) return !hasHash(content, listed);
  return CODEX_CONFIG_HEADER.test(content) && !isUneditedGeneratedFile(content);
}

interface ManagedFileChanges {
  removed: string[];
  rewritten: string[];
  removedHooks: RemovedHooks[];
}

async function removeManagedFile(
  file: string,
  outputRoot: string,
  dryRun: boolean,
  { removed, rewritten, removedHooks }: ManagedFileChanges,
  onUnresolvedWorker: () => void,
  header: string | undefined,
  buildName: string | undefined,
  soleWriter: boolean
): Promise<void> {
  const fileStat = await safeLstat(file);
  if (!fileStat?.isFile() || fileStat.isSymbolicLink()) return;
  const content = await readFile(file, 'utf-8');
  const repaired = withoutInjectedHeader(file, content, header);
  const prunedHooks =
    removePromptScriptOwnedHooks(file, repaired, buildName, soleWriter) ??
    removeObsoleteCodexContent(file, content, buildName, soleWriter);
  if (!prunedHooks) {
    if (!(await isPromptScriptGenerated(file, true))) return;
    // This compile owns none of the remaining hooks, so another compile still needs the file.
    if (isHookOutputPath(file) && hookFileHasAnyOwnedMarker(file, repaired)) return;
  }

  // Undefined when nothing of the file stays
  const rest = prunedHooks?.empty === false ? prunedHooks.content : undefined;
  const noteChange = (): void => {
    (rest === undefined ? removed : rewritten).push(file);
    const names = getDroppedHookNames(file, content, rest ?? '');
    if (names.length > 0) removedHooks.push({ path: file, names });
  };

  const guards = await openAncestorDirectories(outputRoot, file);
  if (!guards) return;
  try {
    if (!(await directoryGuardsMatch(guards))) return;
    if (dryRun) {
      noteChange();
      return;
    }

    const directory = dirname(file);
    const directoryStat = await safeLstat(directory);
    if (!directoryStat?.isDirectory() || directoryStat.isSymbolicLink()) return;

    if (rest !== undefined) {
      const didRewrite = await guardedRewrite(
        {
          directory,
          name: basename(file),
          directoryStat,
          fileStat,
          expectedContent: content,
          content: rest,
        },
        onUnresolvedWorker
      );
      if (didRewrite) noteChange();
      return;
    }

    if (
      await guardedUnlink(
        directory,
        basename(file),
        directoryStat,
        fileStat,
        undefined,
        onUnresolvedWorker
      )
    ) {
      noteChange();
    }
  } finally {
    await closeDirectoryGuards(guards);
  }
}

/**
 * Remove generated files that a run no longer produces, listed by the
 * generated files manifest. A file goes only when its content still has the
 * hash from the manifest; the worker checks the hash again right before the
 * unlink. Directories left empty are removed up to the output root.
 *
 * @param files - Output paths relative to the output root, with expected hash
 * @param options - Output root and dry-run flag
 */
export async function removeStaleGeneratedFiles(
  files: ReadonlyArray<{ path: string; sha256: string }>,
  options: { outputRoot: string; dryRun?: boolean }
): Promise<ManagedOutputCleanupResult> {
  const outputRoot = resolve(options.outputRoot);
  const dryRun = options.dryRun === true;
  let unresolvedWorker = false;
  const onUnresolvedWorker = (): void => {
    unresolvedWorker = true;
  };

  const results = await Promise.all(
    files.map((file) => removeStaleFile(file, outputRoot, dryRun, onUnresolvedWorker))
  );
  const removed = results.filter((path): path is string => path !== undefined);
  const removedDirectories = dryRun ? [] : await pruneParentsOf(removed, outputRoot);

  return {
    removed,
    removedDirectories,
    ...(unresolvedWorker ? { unresolvedSelfInvocation: true } : {}),
  };
}

/** Remove one stale file when its hash still matches. Returns its path when removed. */
async function removeStaleFile(
  file: { path: string; sha256: string },
  outputRoot: string,
  dryRun: boolean,
  onUnresolvedWorker: () => void
): Promise<string | undefined> {
  const absolutePath = containedDirectory(file.path, outputRoot);
  if (absolutePath === undefined || absolutePath === outputRoot) return undefined;
  const fileStat = await safeLstat(absolutePath);
  if (!fileStat?.isFile() || fileStat.isSymbolicLink()) return undefined;
  const content = await readFile(absolutePath);
  // A CRLF checkout is not an edit, other changes keep the file
  const unchanged = hasHash(content, file.sha256);
  if (!unchanged) return undefined;

  // A file below a symlinked directory stays, so a dry run must not list it.
  const guards = await openAncestorDirectories(outputRoot, absolutePath);
  if (!guards) return undefined;
  try {
    if (!(await directoryGuardsMatch(guards))) return undefined;
    const directory = dirname(absolutePath);
    const directoryStat = await safeLstat(directory);
    if (!directoryStat?.isDirectory() || directoryStat.isSymbolicLink()) return undefined;
    if (dryRun) return absolutePath;
    const unlinked = await guardedUnlink(
      directory,
      basename(absolutePath),
      directoryStat,
      fileStat,
      content.toString('utf-8'),
      onUnresolvedWorker
    );
    return unlinked ? absolutePath : undefined;
  } finally {
    await closeDirectoryGuards(guards);
  }
}

/**
 * Remove directories that removed files left empty, up to the output root.
 * Each top directory is pruned once; the prune walks into its children.
 */
async function pruneParentsOf(removed: readonly string[], outputRoot: string): Promise<string[]> {
  const parents = new Set<string>();
  for (const file of removed) {
    let directory = dirname(file);
    while (directory !== outputRoot && isWithin(outputRoot, directory)) {
      parents.add(directory);
      directory = dirname(directory);
    }
  }
  const removedDirectories: string[] = [];
  const tracker: PruneTracker = {
    removed: [...removed],
    removedDirectories,
    managedDirectories: parents,
  };
  const tops = [...parents].filter((directory) => !parents.has(dirname(directory)));
  await Promise.all(
    tops.map((directory) => pruneEmptyDirectory(directory, outputRoot, false, tracker))
  );
  return removedDirectories;
}

export async function rewriteHookOutputIfUnchanged(
  file: string,
  outputRoot: string,
  expectedContent: string,
  content: string,
  mode?: number
): Promise<boolean> {
  const root = resolve(outputRoot);
  const candidate = resolve(file);
  if (!isWithin(root, candidate)) return false;

  const fileStat = await safeLstat(candidate);
  if (!fileStat?.isFile() || fileStat.isSymbolicLink()) return false;
  const guards = await openAncestorDirectories(root, candidate);
  if (!guards) return false;
  try {
    if (!(await directoryGuardsMatch(guards))) return false;
    const directory = dirname(candidate);
    const directoryStat = await safeLstat(directory);
    if (!directoryStat?.isDirectory() || directoryStat.isSymbolicLink()) return false;

    return guardedRewrite({
      directory,
      name: basename(candidate),
      directoryStat,
      fileStat,
      expectedContent,
      content,
      mode,
    });
  } finally {
    await closeDirectoryGuards(guards);
  }
}

export async function createHookOutputSafely(
  file: string,
  outputRoot: string,
  content: string,
  mode = 0o666
): Promise<boolean> {
  const root = resolve(outputRoot);
  const candidate = resolve(file);
  if (!isWithin(root, candidate)) return false;

  const guards = await openOrCreateAncestorDirectories(root, candidate);
  if (!guards) return false;
  try {
    if (!(await directoryGuardsMatch(guards))) return false;
    const directory = dirname(candidate);
    const directoryStat = await safeLstat(directory);
    if (!directoryStat?.isDirectory() || directoryStat.isSymbolicLink()) {
      return false;
    }

    return guardedCreate(root, directory, basename(candidate), directoryStat, content, mode);
  } finally {
    await closeDirectoryGuards(guards);
  }
}

export async function removeHookOutputIfUnchanged(
  file: string,
  outputRoot: string,
  expectedContent: string
): Promise<boolean> {
  const root = resolve(outputRoot);
  const candidate = resolve(file);
  if (!isWithin(root, candidate)) return false;

  const fileStat = await safeLstat(candidate);
  if (!fileStat?.isFile() || fileStat.isSymbolicLink()) return false;
  const guards = await openAncestorDirectories(root, candidate);
  if (!guards) return false;
  try {
    if (!(await directoryGuardsMatch(guards))) return false;
    const directory = dirname(candidate);
    const directoryStat = await safeLstat(directory);
    if (!directoryStat?.isDirectory() || directoryStat.isSymbolicLink()) return false;

    return guardedUnlink(directory, basename(candidate), directoryStat, fileStat, expectedContent);
  } finally {
    await closeDirectoryGuards(guards);
  }
}

/** One guarded rewrite request: what to replace and with what. */
interface GuardedRewriteRequest {
  directory: string;
  name: string;
  directoryStat: FileIdentity;
  fileStat: FileIdentity;
  expectedContent: string;
  content: string;
  mode?: number;
}

async function guardedRewrite(
  request: GuardedRewriteRequest,
  onUnresolvedWorker?: () => void
): Promise<boolean> {
  const invocation = getWorkerSelfInvocation();
  if (invocation === undefined) {
    onUnresolvedWorker?.();
    return false;
  }
  const expectedHash = createHash('sha256').update(request.expectedContent).digest('hex');

  return new Promise((resolveResult) => {
    const child = spawn(
      invocation.executable,
      workerSpawnArgs(
        invocation,
        'rewrite',
        request.name,
        String(request.directoryStat.dev),
        String(request.directoryStat.ino),
        String(request.fileStat.dev),
        String(request.fileStat.ino),
        expectedHash,
        request.mode === undefined ? '' : String(request.mode)
      ),
      {
        cwd: request.directory,
        stdio: ['pipe', 'pipe', 'ignore'],
        windowsHide: true,
      }
    );
    let stdout = '';
    child.stdout.setEncoding('utf-8');
    child.stdout.on('data', (chunk: string) => {
      stdout += chunk;
    });
    child.on('error', () => {
      resolveResult(false);
    });
    child.on('close', (code) => {
      resolveResult(code === 0 && stdout === 'rewritten');
    });
    child.stdin.on('error', () => {
      resolveResult(false);
    });
    child.stdin.end(request.content);
  });
}

async function guardedCreate(
  root: string,
  directory: string,
  name: string,
  directoryStat: FileIdentity,
  content: string,
  mode: number
): Promise<boolean> {
  const invocation = getWorkerSelfInvocation();
  if (invocation === undefined) {
    return false;
  }
  const status = await requestWorkerOperation(
    root,
    invocation,
    directory,
    'create',
    [name, String(directoryStat.dev), String(directoryStat.ino), String(mode)],
    content
  );
  return status === 'created';
}

async function visitDirectory(
  directory: string,
  desiredFiles: Set<string>,
  dryRun: boolean,
  removed: string[],
  ancestorGuards: DirectoryGuard[],
  onUnresolvedWorker: () => void,
  recursive = true
): Promise<void> {
  const directoryHandle = await safeOpenDirectory(directory);
  if (!directoryHandle) return;
  const guards = [...ancestorGuards, { path: directory, handle: directoryHandle }];

  try {
    if (!(await directoryGuardsMatch(guards))) return;

    const entries = await readdir(directory, { withFileTypes: true });
    entries.sort((left, right) => left.name.localeCompare(right.name));
    for (const entry of entries) {
      const entryPath = resolve(directory, entry.name);
      const entryStat = await safeLstat(entryPath);
      if (!entryStat || entryStat.isSymbolicLink()) continue;

      // A directory owned by a prompt target is cleaned in place, never below.
      if (entryStat.isDirectory() && !recursive) continue;

      if (entryStat.isDirectory()) {
        await visitDirectory(entryPath, desiredFiles, dryRun, removed, guards, onUnresolvedWorker);
        continue;
      }

      if (!entryStat.isFile() || desiredFiles.has(entryPath)) continue;
      if (!(await isPromptScriptGenerated(entryPath))) continue;
      if (!(await directoryGuardsMatch(guards))) continue;

      if (dryRun) {
        removed.push(entryPath);
        continue;
      }

      const currentStat = await safeLstat(entryPath);
      if (
        currentStat?.isFile() &&
        !currentStat.isSymbolicLink() &&
        isSameFile(entryStat, currentStat) &&
        (await directoryGuardsMatch(guards))
      ) {
        const directoryStat = await directoryHandle.stat({ bigint: true });
        if (
          await guardedUnlink(
            directory,
            entry.name,
            directoryStat,
            entryStat,
            undefined,
            onUnresolvedWorker
          )
        ) {
          removed.push(entryPath);
        }
      }
    }
  } finally {
    await directoryHandle.close();
  }
}

async function guardedUnlink(
  directory: string,
  name: string,
  directoryStat: FileIdentity,
  fileStat: FileIdentity,
  expectedContent?: string,
  onUnresolvedWorker?: () => void
): Promise<boolean> {
  const invocation = getWorkerSelfInvocation();
  if (invocation === undefined) {
    // Fail closed: without a resolvable self-invocation there is no way to
    // run the worker, and guarded operations never degrade to in-process
    // filesystem writes.
    onUnresolvedWorker?.();
    return false;
  }
  const expectedHash =
    expectedContent === undefined
      ? undefined
      : createHash('sha256').update(expectedContent).digest('hex');
  try {
    const result = await execFileAsync(
      invocation.executable,
      workerSpawnArgs(
        invocation,
        'unlink',
        name,
        String(directoryStat.dev),
        String(directoryStat.ino),
        String(fileStat.dev),
        String(fileStat.ino),
        ...(expectedHash === undefined ? [] : [expectedHash])
      ),
      {
        cwd: directory,
        encoding: 'utf-8',
        windowsHide: true,
      }
    );
    return result.stdout === 'removed';
  } catch {
    // Runtimes where the worker cannot be spawned (packaged binaries with a
    // broken executable path, restricted spawn environments) fall back to an
    // in-process guarded unlink that re-verifies the file identity immediately
    // before removing it. Only the unlink without expected content has this
    // fallback; everything else stays failed.
    if (expectedContent !== undefined) return false;
    return removeIfUnchanged(resolve(directory, name), fileStat);
  }
}

/**
 * Remove a file only when it is still a regular (non-symlink) file whose device
 * and inode match the previously observed identity. Used as an in-process
 * fallback when a child process cannot perform the cwd-relative guarded unlink.
 */
export async function removeIfUnchanged(
  entryPath: string,
  fileStat: FileIdentity
): Promise<boolean> {
  const current = await safeLstat(entryPath);
  if (!current?.isFile() || current.isSymbolicLink() || !isSameFile(current, fileStat)) {
    return false;
  }

  try {
    await unlink(entryPath);
  } catch (error: unknown) {
    /* v8 ignore next 2 -- unlink races with external removal between check and delete */
    if (isNodeError(error) && error.code === 'ENOENT') return false;
    throw error;
  }
  return true;
}

async function openAncestorDirectories(
  root: string,
  directory: string
): Promise<DirectoryGuard[] | undefined> {
  const relativePath = relative(root, directory);
  const segments = relativePath === '' ? [] : relativePath.split(/[\\/]+/);
  const paths = [root];
  let current = root;
  for (const segment of segments.slice(0, -1)) {
    current = resolve(current, segment);
    paths.push(current);
  }

  const guards: DirectoryGuard[] = [];
  for (const path of paths) {
    const handle = await safeOpenDirectory(path);
    if (!handle) {
      await closeDirectoryGuards(guards);
      return undefined;
    }
    guards.push({ path, handle });
    if (!(await directoryGuardsMatch(guards))) {
      await closeDirectoryGuards(guards);
      return undefined;
    }
  }
  return guards;
}

async function openOrCreateAncestorDirectories(
  root: string,
  file: string
): Promise<DirectoryGuard[] | undefined> {
  const relativePath = relative(root, file);
  if (relativePath.startsWith('..') || isAbsolute(relativePath)) {
    return undefined;
  }

  await mkdir(root, { recursive: true });
  const guards: DirectoryGuard[] = [];
  const rootHandle = await safeOpenDirectory(root);
  if (!rootHandle) return undefined;
  guards.push({ path: root, handle: rootHandle });

  let current = root;
  const segments = relativePath.split(/[\\/]+/).slice(0, -1);
  for (const segment of segments) {
    if (!(await directoryGuardsMatch(guards))) {
      await closeDirectoryGuards(guards);
      return undefined;
    }
    const parentStat = await guards.at(-1)!.handle.stat({ bigint: true });
    if (!(await guardedMkdir(root, current, segment, parentStat))) {
      await closeDirectoryGuards(guards);
      return undefined;
    }
    current = resolve(current, segment);
    const handle = await safeOpenDirectory(current);
    if (!handle) {
      await closeDirectoryGuards(guards);
      return undefined;
    }
    guards.push({ path: current, handle });
  }

  return guards;
}

async function guardedMkdir(
  root: string,
  directory: string,
  name: string,
  directoryStat: FileIdentity
): Promise<boolean> {
  const invocation = getWorkerSelfInvocation();
  if (invocation === undefined) {
    return false;
  }
  const status = await requestWorkerOperation(root, invocation, directory, 'mkdir', [
    name,
    String(directoryStat.dev),
    String(directoryStat.ino),
  ]);
  return status === 'ready';
}

async function closeDirectoryGuards(guards: DirectoryGuard[]): Promise<void> {
  for (const guard of [...guards].reverse()) {
    await guard.handle.close();
  }
}

/** Platform-optional open flags, probed on first use: 0 where the runtime lacks them. */
let openNofollowFlag: number | undefined;
let openDirectoryFlag: number | undefined;

async function safeOpenDirectory(path: string): Promise<FileHandle | undefined> {
  try {
    // Probed lazily (not at module load) so test doubles that replace
    // node:fs wholesale still load this module.
    openNofollowFlag ??= constants.O_NOFOLLOW ?? 0;
    openDirectoryFlag ??= constants.O_DIRECTORY ?? 0;
    return await open(path, constants.O_RDONLY | openDirectoryFlag | openNofollowFlag);
  } catch (error: unknown) {
    if (
      isNodeError(error) &&
      (error.code === 'ENOENT' || error.code === 'ENOTDIR' || error.code === 'ELOOP')
    ) {
      return undefined;
    }
    throw error;
  }
}

async function directoryGuardsMatch(guards: DirectoryGuard[]): Promise<boolean> {
  for (const guard of guards) {
    const pathStat = await safeLstat(guard.path);
    if (!pathStat?.isDirectory() || pathStat.isSymbolicLink()) return false;
    const handleStat = await guard.handle.stat({ bigint: true });
    if (!isSameFile(pathStat, handleStat)) return false;
  }
  return true;
}

function isSameFile(left: FileIdentity, right: FileIdentity): boolean {
  return left.dev === right.dev && left.ino === right.ino;
}

async function safeLstat(path: string): Promise<BigIntStats | undefined> {
  try {
    return await lstat(path, { bigint: true });
  } catch (error: unknown) {
    if (isNodeError(error) && error.code === 'ENOENT') return undefined;
    throw error;
  }
}

async function isPromptScriptGenerated(path: string, allowInlineMarker = false): Promise<boolean> {
  try {
    const content = await readFile(path, 'utf-8');
    // A generated bundle or index is JSON, so it has no comment marker. Its first key and, for
    // a bundle, its content hash tell it from a copied or edited file.
    if (path.endsWith('.json') && isVerifiedPromptBundleOutput(content, basename(path))) {
      return true;
    }
    return (
      hasCompiledMarkerHeader(content) ||
      (allowInlineMarker && isPromptScriptOwnedHookOutput(path, content))
    );
  } catch (error: unknown) {
    if (isNodeError(error) && error.code === 'ENOENT') return false;
    throw error;
  }
}

interface HookOwnershipScan {
  found: boolean;
  valid: boolean;
}

export function hasOnlyOwnedHookCommands(content: string): boolean {
  try {
    const parsed = parseJsonText(content);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return false;
    const hooks = (parsed as Record<string, unknown>)['hooks'];
    const scan = scanHookMap(hooks);
    return scan.found && scan.valid;
  } catch {
    return false;
  }
}

const OWNED_HOOK_OUTPUT_FIELDS: ReadonlyArray<{
  suffix: string;
  fields: ReadonlySet<string>;
}> = [
  { suffix: '.factory/hooks.json', fields: new Set(['hooks']) },
  { suffix: '.factory/settings.json', fields: new Set(['hooks']) },
  { suffix: '.codex/hooks.json', fields: new Set(['hooks']) },
  {
    suffix: '.github/hooks/promptscript.json',
    fields: new Set(['version', 'hooks']),
  },
  {
    suffix: '.github/hooks/promptscript-vscode.json',
    fields: new Set(['hooks']),
  },
  {
    suffix: '.claude/settings.json',
    fields: new Set(['hooks']),
  },
  {
    suffix: '.cursor/hooks.json',
    fields: new Set(['version', 'hooks']),
  },
  { suffix: '.gemini/settings.json', fields: new Set(['hooks']) },
  { suffix: '.windsurf/hooks.json', fields: new Set(['hooks']) },
  {
    suffix: '.grok/hooks/promptscript.json',
    fields: new Set(['hooks']),
  },
];

export function isPromptScriptOwnedHookOutput(path: string, content: string): boolean {
  const normalizedPath = path.replaceAll('\\', '/');
  const contract = getHookOutputContract(normalizedPath);
  if (!contract) return false;

  try {
    const object = parseHookOutputObject(normalizedPath, content);
    if (!object) return false;
    if (Object.keys(object).some((field) => !contract.fields.has(field))) {
      return false;
    }
    const scan = scanHookMap(object['hooks']);
    return scan.found && scan.valid;
  } catch {
    return false;
  }
}

/** Build-scoped identities of the generated hooks in a JSON hook file. */
function getHookIdentities(content: string): Array<{ key: string; hookId: string }> {
  const markers = content.matchAll(
    /# promptscript-generated:((?:build:[^:\s]+:)?([A-Za-z0-9._-]+))\s*"/g
  );
  return [...markers].map((match) => ({ key: match[1]!, hookId: match[2]! }));
}

/** The names in the markers of the hooks which a JSON hook file has before, but not after. */
export function getDroppedHookNames(path: string, before: string, after: string): string[] {
  if (!getHookOutputContract(path.replaceAll('\\', '/'))) return [];
  const kept = new Set(getHookIdentities(after).map((identity) => identity.key));
  const dropped = getHookIdentities(before).filter((identity) => !kept.has(identity.key));
  return [...new Set(dropped.map((identity) => identity.hookId))];
}

/**
 * Whether a compile replaces the hook file instead of merging it: PromptScript wrote all of it,
 * and no hook of another build gets lost.
 */
export function replacesHookOutput(
  output: Pick<FormatterOutput, 'path' | 'content'>,
  existingContent: string,
  isShared = false,
  buildName?: string,
  soleWriter = false
): boolean {
  if (!isPromptScriptOwnedHookOutput(output.path, existingContent)) return false;
  const claim = claimFor(buildName, soleWriter, hookNamesInContent(output.path, output.content));
  if (hookOutputHasForeignHooks(output.path, existingContent, claim)) return false;
  return !isShared || parseHookOutputObject(output.path, output.content)?.['hooks'] != null;
}

/** What a named build may take from legacy unscoped markers in one hook file. */
interface HookClaim {
  buildName?: string;
  soleWriter: boolean;
  hookNames: ReadonlySet<string>;
}

function claimFor(
  buildName: string | undefined,
  soleWriter: boolean,
  hookNames: ReadonlySet<string> = new Set()
): HookClaim {
  return { buildName, soleWriter: buildName !== undefined && soleWriter, hookNames };
}

function soleWriterOf(
  file: string,
  outputRoot: string,
  buildName: string | undefined,
  sharedHookFiles: ReadonlySet<string> | undefined
): boolean {
  if (buildName === undefined) return false;
  const relativePath = relative(outputRoot, file).replaceAll('\\', '/');
  return sharedHookFiles !== undefined && !sharedHookFiles.has(relativePath);
}

function commandClaimedBy(command: string, claim: HookClaim): boolean {
  if (hookMarkerBelongsToBuild(command, claim.buildName)) return true;
  if (claim.buildName === undefined) return false;
  const parsed = parseHookOwnershipMarker(command);
  if (!parsed || parsed.buildName !== undefined) return false;
  return claim.soleWriter || claim.hookNames.has(parsed.hookId);
}

function hookNamesInContent(path: string, content: string): Set<string> {
  const names = new Set<string>();
  const visit = (value: unknown): void => {
    const object = getJsonObject(value);
    if (!object) return;
    for (const field of ['command', 'commandWindows', 'command_windows', 'bash', 'powershell', 'windows']) {
      const command = object[field];
      if (typeof command !== 'string') continue;
      const parsed = parseHookOwnershipMarker(command);
      if (parsed) names.add(parsed.hookId);
    }
    if (Array.isArray(object['hooks'])) object['hooks'].forEach(visit);
  };
  if (isCodexConfigPath(path)) {
    for (const match of content.matchAll(/# promptscript-generated:(?:build:[^:\s]+:)?([A-Za-z0-9._-]+)/g)) {
      names.add(match[1]!);
    }
    return names;
  }
  const hooks = parseHookOutputObject(path, content)?.['hooks'];
  const map = getJsonObject(hooks);
  if (!map) return names;
  for (const entries of Object.values(map)) {
    if (Array.isArray(entries)) entries.forEach(visit);
  }
  return names;
}

/** Whether a hook file still holds any PromptScript-owned command marker. */
function hookFileHasAnyOwnedMarker(path: string, content: string): boolean {
  if (isCodexConfigPath(path)) {
    return /# promptscript-generated:(?:build:[^:\s]+:)?[A-Za-z0-9._-]+/.test(content);
  }
  const object = parseHookOutputObject(path, content);
  const hooks = object ? getJsonObject(object['hooks']) : undefined;
  return hooks !== undefined && hookMapHasOwnedMarker(hooks);
}

function hookMapHasOwnedMarker(hooks: Record<string, unknown>): boolean {
  return Object.values(hooks).some((entries) => {
    if (!Array.isArray(entries)) return false;
    return entries.some((entry) => hookEntryHasOwnedMarker(entry));
  });
}

function hookEntryHasOwnedMarker(value: unknown): boolean {
  const object = getJsonObject(value);
  if (!object) return false;
  const commands = ['command', 'commandWindows', 'command_windows', 'bash', 'powershell', 'windows']
    .map((field) => object[field])
    .filter((command): command is string => typeof command === 'string');
  if (commands.some((command) => parseHookOwnershipMarker(command) !== undefined)) {
    return true;
  }
  const handlers = object['hooks'];
  return Array.isArray(handlers) && handlers.some((entry) => hookEntryHasOwnedMarker(entry));
}

/** Whether a hook file holds PromptScript hooks that this compile does not own. */
function hookOutputHasForeignHooks(path: string, content: string, claim: HookClaim): boolean {
  const object = parseHookOutputObject(path, content);
  const hooks = object ? getJsonObject(object['hooks']) : undefined;
  if (!hooks) return false;
  return hookMapHasForeignHooks(hooks, claim);
}

function hookMapHasForeignHooks(hooks: Record<string, unknown>, claim: HookClaim): boolean {
  return Object.values(hooks).some((entries) => {
    if (!Array.isArray(entries)) return false;
    return entries.some((entry) => hookEntryHasForeignHooks(entry, claim));
  });
}

function hookEntryHasForeignHooks(value: unknown, claim: HookClaim): boolean {
  const object = getJsonObject(value);
  if (!object) return false;
  const commands = ['command', 'commandWindows', 'command_windows', 'bash', 'powershell', 'windows']
    .map((field) => object[field])
    .filter((command): command is string => typeof command === 'string');
  if (commands.some((command) => parseHookOwnershipMarker(command) !== undefined)) {
    return commands.some(
      (command) => parseHookOwnershipMarker(command) !== undefined && !commandClaimedBy(command, claim)
    );
  }
  const handlers = object['hooks'];
  return Array.isArray(handlers) && handlers.some((entry) => hookEntryHasForeignHooks(entry, claim));
}

export function isHookOutputPath(path: string): boolean {
  const normalized = path.replaceAll('\\', '/');
  return getHookOutputContract(normalized) !== undefined || isCodexConfigPath(normalized);
}

export function isCodexConfigPath(path: string): boolean {
  return path.replaceAll('\\', '/').endsWith('.codex/config.toml');
}

/**
 * Content to write over an existing `.codex/config.toml` which carries no marker,
 * or undefined when the file belongs to the user.
 */
export function migrateCodexConfig(
  path: string,
  existingContent: string,
  generatedContent: string,
  buildName?: string,
  soleWriter = false
): string | undefined {
  const pruned = removePromptScriptOwnedCodexHooks(
    path,
    existingContent,
    buildName,
    soleWriter,
    hookNamesInContent(path, generatedContent)
  );
  if (pruned) {
    return pruned.empty
      ? generatedContent
      : mergePromptScriptCodexConfig(pruned.content, generatedContent);
  }
  if (!isCodexConfigPath(path)) return undefined;

  // Earlier releases wrote the settings without a marker. Nothing is lost when
  // each limit of the file is generated again, and Codex never read agents_file.
  const generated = new Set(generatedContent.split('\n'));
  const lines = existingContent.split(/\r?\n/).filter((line) => line.trim().length > 0);
  const settingsOnly =
    lines.length > 0 &&
    lines.every((line) => /^(?:max_threads|max_depth|agents_file) = /.test(line));
  if (settingsOnly && lines.every((line) => isAgentsFile(line) || generated.has(line))) {
    return generatedContent;
  }
  return mergeAgain(existingContent, generatedContent);
}

/**
 * The merge of a later run, over a file which holds settings of the user. A line
 * which PromptScript merged in carries a mark and follows the config, a line of
 * the user is never changed.
 */
function mergeAgain(existingContent: string, generatedContent: string): string | undefined {
  // A file with the header is owned or refused as a whole
  if (CODEX_CONFIG_HEADER.test(existingContent)) return undefined;
  const existing = parseTomlTable(existingContent.replace(/\r$/, ''));
  if (!existing) return undefined;
  const marked = existingContent.split('\n').some(isMergedLine);
  if (!marked && holdsOldLimits(existing, generatedContent)) {
    return mergePromptScriptCodexConfig(existingContent, generatedContent);
  }
  // Without a mark only a file which clearly is the user's: the settings alone or
  // MCP servers can be what PromptScript wrote before, which the ownership check judges.
  // A file which holds just what is generated has nothing left over from the config
  if (
    !marked &&
    looksGenerated(existing) &&
    !isDeepStrictEqual(existing, parseTomlTable(generatedContent))
  ) {
    return undefined;
  }
  const merged = mergePromptScriptCodexConfig(existingContent, generatedContent, true);
  if (merged === undefined) return undefined;
  if (isDeepStrictEqual(parseTomlTable(merged), existing)) return existingContent;
  return marked ? merged : undefined;
}

/**
 * Whether a file has the limits of the config at the top, where 1.29.1 merged them into a
 * file of the user without a mark. Codex ignores them there, so they can move.
 */
function holdsOldLimits(existing: Record<string, unknown>, generatedContent: string): boolean {
  const limits = getJsonObject(parseTomlTable(generatedContent)?.['agents']);
  const found = Object.keys(limits ?? {}).filter((key) => Object.hasOwn(existing, key));
  return found.length > 0 && found.every((key) => existing[key] === limits![key]);
}

/** Whether a file without a mark can be one which compile wrote as a whole. */
function looksGenerated(config: Record<string, unknown>): boolean {
  if ('mcp_servers' in config) return true;
  return Object.entries(config).every(([key, value]) => {
    if (CODEX_SETTINGS.has(key)) return true;
    const agents = key === 'agents' ? getJsonObject(value) : undefined;
    return agents !== undefined && Object.keys(agents).every((name) => CODEX_SETTINGS.has(name));
  });
}

function parseTomlTable(content: string): Record<string, unknown> | undefined {
  try {
    return parseToml(content);
  } catch {
    return undefined;
  }
}

/** The limits which PromptScript generates, and what earlier releases wrote at the top. */
const CODEX_SETTINGS: ReadonlySet<string> = new Set(['max_threads', 'max_depth', 'agents_file']);

/** Marks a line which PromptScript merged into a file of the user, as hooks carry one. */
const MERGED_MARK = ' # set by PromptScript';

function isAgentsFile(line: string): boolean {
  return settingKey(line) === 'agents_file';
}

function isMergedLine(line: string): boolean {
  return line.trimEnd().endsWith(MERGED_MARK);
}

function withoutMergedMark(line: string): string {
  return isMergedLine(line) ? line.trimEnd().slice(0, -MERGED_MARK.length) : line;
}

function getHookOutputContract(
  path: string
): (typeof OWNED_HOOK_OUTPUT_FIELDS)[number] | undefined {
  return OWNED_HOOK_OUTPUT_FIELDS.find((candidate) => path.endsWith(candidate.suffix));
}

export function mergePromptScriptHookOutput(
  path: string,
  existingContent: string,
  generatedContent: string,
  _isShared = false,
  buildName?: string,
  soleWriter = false
): string | undefined {
  if (!isHookOutputPath(path)) return undefined;

  const existing = parseHookOutputObject(path, existingContent);
  const generated = parseHookOutputObject(path, generatedContent);
  if (!existing || !generated) return undefined;

  const existingHooks = getJsonObject(existing['hooks']);
  const generatedHooks = getJsonObject(generated['hooks']);
  if (existing['hooks'] != null && !existingHooks) {
    throw unmergeable(path, '"hooks" is not an object');
  }
  if (!generatedHooks) {
    const generatedFields = Object.keys(generated);
    if (
      !isSettingsOutputPath(path) ||
      generatedFields.length === 0 ||
      generatedFields.some((field) => !GENERATED_SETTINGS_KEYS.has(field))
    ) {
      return undefined;
    }
    const settings = mergeGeneratedSettings(path, existing, generated);
    const claim = claimFor(buildName, soleWriter);
    // Keep hooks of other builds, unclaimed legacy hooks, and the user.
    return JSON.stringify(withoutOwnedHooks(settings, claim), null, 2) + '\n';
  }
  if (
    isSettingsOutputPath(path) &&
    Object.keys(generated).some((field) => field !== 'hooks' && !GENERATED_SETTINGS_KEYS.has(field))
  ) {
    return undefined;
  }

  return (
    JSON.stringify(
      toHookOutputShape(path, {
        ...mergeGeneratedSettings(path, existing, generated),
        hooks: mergeHookEvents(
          path,
          existingHooks ?? {},
          generatedHooks,
          claimFor(buildName, soleWriter, hookNamesInContent(path, generatedContent))
        ),
      }),
      null,
      2
    ) + '\n'
  );
}

/**
 * A settings file without the hooks of PromptScript, for a config which has none any more.
 * What the user added stays, and `hooks` goes only when the removal left it empty.
 */
function withoutOwnedHooks(
  settings: Record<string, unknown>,
  claim: HookClaim
): Record<string, unknown> {
  const hooks = getJsonObject(settings['hooks']);
  if (!hooks) return settings;
  const pruned = pruneOwnedHookEvents(hooks, claim);
  if (!pruned.removed) return settings;

  const result: Record<string, unknown> = { ...settings, hooks: pruned.events };
  if (Object.keys(pruned.events).length === 0) delete result['hooks'];
  return result;
}

/** An event map without the hooks of PromptScript, and without the events they leave empty. */
function pruneOwnedHookEvents(
  hooks: Record<string, unknown>,
  claim: HookClaim
): {
  events: Record<string, unknown>;
  removed: boolean;
} {
  let removed = false;
  const events: Record<string, unknown> = {};
  for (const [event, entries] of Object.entries(hooks)) {
    if (!Array.isArray(entries)) {
      events[event] = entries;
      continue;
    }
    const pruned = pruneOwnedHookEntries(entries, claim);
    if (pruned.removed) removed = true;
    // A list which was empty before is not one which the removal emptied.
    if (pruned.entries.length > 0 || entries.length === 0) events[event] = pruned.entries;
  }
  return { events, removed };
}

const SETTINGS_OUTPUT_SUFFIXES = ['.claude/settings.json', '.factory/settings.json'];
// Settings keys the Claude and Factory formatters generate next to `hooks`.
const GENERATED_SETTINGS_KEYS: ReadonlySet<string> = new Set([
  'autoMode',
  'model',
  'permissions',
  'env',
  'enabledPlugins',
]);

function isSettingsOutputPath(path: string): boolean {
  const normalized = path.replaceAll('\\', '/');
  return SETTINGS_OUTPUT_SUFFIXES.some((suffix) => normalized.endsWith(suffix));
}

// Lists under `permissions` which both the user and the config add rules to.
const PERMISSION_LISTS = ['allow', 'ask', 'deny', 'additionalDirectories'] as const;

/**
 * Merge generated settings keys into an existing settings object.
 *
 * Keys PromptScript does not generate stay as they are. For object values
 * (`permissions`, `env`, `enabledPlugins`) only the generated sub-keys are
 * replaced, so a user's `permissions.defaultMode` or own `env` entries survive.
 * The permission lists are joined, so no rule of the user is lost.
 * The `hooks` key is left to the hook merge.
 *
 * @throws PSError when a value of the file cannot be merged.
 */
export function mergeGeneratedSettings(
  path: string,
  existing: Record<string, unknown>,
  generated: Record<string, unknown>
): Record<string, unknown> {
  const merged: Record<string, unknown> = { ...existing };
  for (const [key, value] of Object.entries(generated)) {
    if (key === 'hooks') continue;
    // A key set to null holds nothing of the user, so it counts as absent.
    const own = existing[key] ?? undefined;
    if (key === 'permissions' && own !== undefined) {
      merged[key] = mergePermissions(path, own, value);
      continue;
    }
    const existingObject = getJsonObject(own);
    const generatedObject = getJsonObject(value);
    if (generatedObject && own !== undefined && !existingObject) {
      throw unmergeable(path, `"${key}" is not an object`);
    }
    merged[key] =
      existingObject && generatedObject ? { ...existingObject, ...generatedObject } : value;
  }
  return merged;
}

function mergePermissions(
  path: string,
  existing: unknown,
  generated: unknown
): Record<string, unknown> {
  const own = getJsonObject(existing);
  if (!own) throw unmergeable(path, '"permissions" is not an object');
  const added = getJsonObject(generated) ?? {};

  const merged: Record<string, unknown> = { ...own, ...added };
  for (const list of PERMISSION_LISTS) {
    const rules = added[list];
    const kept = own[list];
    if (!Array.isArray(rules) || kept === undefined || kept === null) continue;
    if (!Array.isArray(kept) || !kept.every((rule) => typeof rule === 'string')) {
      throw unmergeable(path, `"permissions.${list}" is not a list of strings`);
    }
    merged[list] = [...new Set([...kept, ...rules])];
  }
  return merged;
}

/** The `allow` rules of a settings file which are not in `configured`, each once. */
export function findKeptAllowRules(content: string, configured: readonly string[]): string[] {
  const permissions = getJsonObject(parseJsonObject(content)?.['permissions']);
  if (!Array.isArray(permissions?.['allow'])) return [];
  const rules = permissions['allow'].filter(
    (rule): rule is string => typeof rule === 'string' && !configured.includes(rule)
  );
  return [...new Set(rules)];
}

function unmergeable(path: string, problem: string): PSError {
  return new PSError(
    `Cannot merge the settings into ${path}: ${problem} in that file. Fix it, then compile again. No file was written.`,
    ErrorCode.RESOLVE_ERROR,
    { location: { file: path, line: 1, column: 1 } }
  );
}

/**
 * The note for a file which compile merges into but cannot read, so that the
 * user knows what `--force` would do with it.
 */
export function unreadableMergeNote(path: string, content: string): string | undefined {
  // The Codex file is TOML.
  if (!getHookOutputContract(path.replaceAll('\\', '/'))) return undefined;
  const problem = jsonObjectProblem(content);
  if (!problem) return undefined;
  const reason = problem === NOT_A_JSON_OBJECT ? problem : `could not be read as JSON: ${problem}`;
  return ` (${reason}. --force replaces all of it)`;
}

export interface RemovedOwnedHooks {
  content: string;
  empty: boolean;
}

/**
 * What stays of a config.toml which compile no longer writes, without the old hooks
 * and the merged lines of PromptScript. Undefined when it holds neither.
 */
export function removeObsoleteCodexContent(
  path: string,
  content: string,
  buildName?: string,
  soleWriter = false
): RemovedOwnedHooks | undefined {
  if (!isCodexConfigPath(path)) return undefined;
  const hooks = removePromptScriptOwnedCodexHooks(path, content, buildName, soleWriter);
  const lines = (hooks?.content ?? content).split('\n');
  const kept = withoutMergedSettings(lines);
  if (kept.length === lines.length) return hooks;
  const remaining = withoutEmptyAgentsTable(kept)
    .join('\n')
    .replace(/^(?:\r?\n)+/, '');
  return { content: remaining, empty: remaining.trim().length === 0 };
}

/**
 * The lines without the settings which PromptScript merged in. The parsed file
 * must only lose that setting, at the root or in [agents], so a marked line which
 * is part of a string or of another table of the user stays.
 */
function withoutMergedSettings(lines: string[]): string[] {
  let kept = lines;
  for (let index = 0; index < kept.length;) {
    const key = settingKey(kept[index]!);
    if (isMergedLine(kept[index]!) && CODEX_SETTINGS.has(key)) {
      const without = kept.filter((_, position) => position !== index);
      const result = parseLines(without);
      const losesOnly = (inAgents: boolean): boolean => {
        const expected = parseLines(kept);
        const table = inAgents ? getJsonObject(expected?.['agents']) : expected;
        if (!table || !Object.hasOwn(table, key)) return false;
        delete table[key];
        return isDeepStrictEqual(result, expected);
      };
      if (losesOnly(false) || losesOnly(true)) {
        kept = without;
        continue;
      }
    }
    index += 1;
  }
  return kept;
}

/** The parsed lines of a file, where pruned hooks can have left a lone CR at the end. */
function parseLines(lines: string[]): Record<string, unknown> | undefined {
  return parseTomlTable(lines.join('\n').replace(/\r$/, ''));
}

export function removePromptScriptOwnedCodexHooks(
  path: string,
  content: string,
  buildName?: string,
  soleWriter = false,
  hookNames: ReadonlySet<string> = new Set()
): RemovedOwnedHooks | undefined {
  if (!path.replaceAll('\\', '/').endsWith('.codex/config.toml')) {
    return undefined;
  }
  const claim = claimFor(buildName, soleWriter, hookNames);

  const lines = content.split('\n');
  const remaining: string[] = [];
  let removed = false;
  for (let index = 0; index < lines.length;) {
    const eventMatch = lines[index]!.match(/^\s*\[\[hooks\.([A-Za-z][A-Za-z0-9_]*)\]\]\s*$/);
    if (!eventMatch) {
      remaining.push(lines[index]!);
      index += 1;
      continue;
    }

    const event = eventMatch[1]!;
    const group: string[] = [];
    while (index < lines.length) {
      const line = lines[index]!;
      if (
        group.length > 0 &&
        /^\s*\[/.test(line) &&
        !new RegExp(`^\\s*\\[\\[hooks\\.${event}\\.hooks\\]\\]\\s*$`).test(line)
      ) {
        break;
      }
      group.push(line);
      index += 1;
    }

    if (
      isOwnedCodexHookGroup(group, event, claim) ||
      (buildName === undefined && isLegacyOwnedCodexHookGroup(group, event))
    ) {
      removed = true;
    } else {
      remaining.push(...group);
    }
  }

  if (!removed) return undefined;
  const prunedContent = remaining.join('\n');
  return {
    content: prunedContent,
    empty: prunedContent.trim().length === 0,
  };
}

/** What stays of a file of the user when the generated limits go into it. */
interface CodexSplit {
  lines: string[];
  /** Limits of the user in [agents], by the name in the file */
  own: Set<string>;
  /** Comments behind the replaced lines, by the generated name */
  comments: Map<string, string>;
  droppedRoot: Set<string>;
  droppedAgents: Set<string>;
}

/** The generated limits, or undefined when there is more, such as MCP servers. */
function plannedLimits(generatedContent: string): string[] | undefined {
  const [header, ...limits] = generatedContent
    .split('\n')
    .filter((line) => line.trim().length > 0 && !line.startsWith('#'));
  const onlyLimits = limits.every((line) => /^max_(?:threads|depth) = \d+$/.test(line));
  return header === '[agents]' && limits.length > 0 && onlyLimits ? limits : undefined;
}

/** Codex reads both names into one setting, so a table needs only one of them. */
function generatedName(key: string, limits: ReadonlySet<string>): string {
  const isAlias = key === 'max_concurrent_threads_per_session' && limits.has('max_threads');
  return isAlias ? 'max_threads' : key;
}

/** Whether a line at the root (no table) or in a table is one which PromptScript wrote. */
function isReplacedLimit(
  line: string,
  table: string | undefined,
  limits: ReadonlySet<string>,
  keepOwn: boolean
): boolean {
  const key = settingKey(line);
  if (table !== undefined && table !== 'agents') return false;
  if (isMergedLine(line) && CODEX_SETTINGS.has(key)) return true;
  // Codex ignores the settings at the root, where earlier releases wrote them
  return table === undefined && !keepOwn && (limits.has(key) || isAgentsFile(line));
}

function splitCodexConfig(text: string, limits: ReadonlySet<string>, keepOwn: boolean): CodexSplit {
  const split: CodexSplit = {
    lines: [],
    own: new Set(),
    comments: new Map(),
    droppedRoot: new Set(),
    droppedAgents: new Set(),
  };
  let table: string | undefined;
  for (const line of text.split('\n')) {
    table = tableOfHeader(line) ?? table;
    const key = settingKey(line);
    if (isReplacedLimit(line, table, limits, keepOwn)) {
      const comment = trailingComment(withoutMergedMark(line));
      if (comment) split.comments.set(generatedName(key, limits), comment);
      (table === undefined ? split.droppedRoot : split.droppedAgents).add(key);
      continue;
    }
    if (table === 'agents' && limits.has(generatedName(key, limits))) split.own.add(key);
    split.lines.push(line);
  }
  return split;
}

/**
 * The user's `.codex/config.toml` with the generated `[agents]` keys, or undefined
 * when that cannot be written without changing anything else in the file.
 *
 * @param keepOwn - Keep the lines without a mark at the root too. One in a table is
 *   always kept, as no release wrote a table
 */
export function mergePromptScriptCodexConfig(
  existingContent: string,
  generatedContent: string,
  keepOwn = false
): string | undefined {
  // The merged file holds settings of the user, so it does not take the marker
  const limits = plannedLimits(generatedContent);
  if (!limits) return undefined;
  const names = new Set(limits.map(settingKey));

  const eol = existingContent.includes('\r\n') ? '\r\n' : '\n';
  // Taking out the old hooks can leave a lone CR at the end
  const text = existingContent.replace(/\r$/, '').replaceAll('\r\n', '\n');
  const split = splitCodexConfig(text, names, keepOwn);
  const held = new Set([...split.own].map((key) => generatedName(key, names)));
  const added = limits
    .filter((line) => !held.has(settingKey(line)))
    .map((line) => `${line}${split.comments.get(settingKey(line)) ?? ''}${MERGED_MARK}`);

  const lines = [...split.lines];
  const at = lines.findIndex((line) => tableOfHeader(line) === 'agents');
  if (at >= 0) lines.splice(at + 1, 0, ...added);
  const appended = at < 0 && added.length > 0 ? ['[agents]', ...added].join('\n') : '';
  const content = `${[lines.join('\n').trim(), appended].filter(Boolean).join('\n\n')}\n`;

  // Only the generated settings may differ, also where a line based edit goes wrong
  const expected = expectedMerge(text, generatedContent, split);
  return expected && isDeepStrictEqual(parseTomlTable(content), expected)
    ? content.replaceAll('\n', eol)
    : undefined;
}

/** The parsed file after the merge, or undefined when a limit of the user has another value. */
function expectedMerge(
  text: string,
  generatedContent: string,
  { own, droppedRoot, droppedAgents }: CodexSplit
): Record<string, unknown> | undefined {
  // Edited copies of parsed tables, as smol-toml gives no plain objects
  const expected = parseTomlTable(text);
  const generated = getJsonObject(parseTomlTable(generatedContent)?.['agents']);
  if (!expected || !generated) return undefined;
  for (const key of droppedRoot) delete expected[key];
  if (expected['agents'] === undefined) {
    expected['agents'] = generated;
    return expected;
  }
  const agents = getJsonObject(expected['agents']);
  if (!agents) return undefined;
  for (const key of droppedAgents) delete agents[key];
  const limits = new Set(Object.keys(generated));
  for (const key of own) {
    const name = generatedName(key, limits);
    if (agents[key] !== generated[name]) return undefined;
    delete generated[name];
  }
  Object.assign(agents, generated);
  return expected;
}

/**
 * An [agents] table without a line says nothing, and can be the one of a merge.
 * A header with a comment is the user's, as a merge writes none.
 */
function withoutEmptyAgentsTable(lines: string[]): string[] {
  const expected = parseLines(lines);
  const agents = getJsonObject(expected?.['agents']);
  if (!expected || !agents || Object.keys(agents).length > 0) return lines;
  delete expected['agents'];
  for (const [at, line] of lines.entries()) {
    if (line.includes('#') || tableOfHeader(line) !== 'agents') continue;
    const next = lines.findIndex((other, index) => index > at && other.trim().length > 0);
    const before = lines.slice(0, at);
    if (next < 0) {
      while (before.at(-1)?.trim() === '') before.pop();
    }
    const without = [...before, ...(next < 0 ? [''] : lines.slice(next))];
    // A header which is part of a string is not the table
    if (isDeepStrictEqual(parseLines(without), expected)) return without;
  }
  return lines;
}

/** The name of the table which a line opens, in any spelling TOML allows for it. */
function tableOfHeader(line: string): string | undefined {
  if (!line.trimStart().startsWith('[')) return undefined;
  const parsed = parseTomlTable(line.trimEnd());
  if (!parsed) return undefined;
  const [name, value] = Object.entries(parsed)[0]!;
  // A dotted header opens a table below the named one
  const isTable = typeof value === 'object' && value !== null && !Array.isArray(value);
  return isTable && Object.keys(value).length === 0 ? name : '';
}

/**
 * The comment behind a number or a plain string of a `key = value` line, with the
 * space before it. No regular expression, as one backtracks on a long line.
 */
function trailingComment(line: string): string | undefined {
  const value = line.slice(line.indexOf('=') + 1).trimStart();
  const quoted = value.startsWith('"');
  const end = quoted ? value.indexOf('"', 1) + 1 : (/^\d+/.exec(value)?.[0].length ?? 0);
  if (end === 0 || (quoted && value.slice(0, end).includes('\\'))) return undefined;
  const rest = value.slice(end).trimEnd();
  return rest.trimStart().startsWith('#') ? rest : undefined;
}

/** The key of a `key = value` line, or an empty string. */
function settingKey(line: string): string {
  return /^\s*(["']?)(\w+)\1\s*=/.exec(line)?.[2] ?? '';
}

export function removePromptScriptOwnedHooks(
  path: string,
  content: string,
  buildName?: string,
  soleWriter = false
): RemovedOwnedHooks | undefined {
  const contract = getHookOutputContract(path.replaceAll('\\', '/'));
  if (!contract) return undefined;

  const parsed = parseHookOutputObject(path, content);
  const hooks = parsed ? getJsonObject(parsed['hooks']) : undefined;
  if (!parsed || !hooks) return undefined;

  const { events: remainingHooks, removed } = pruneOwnedHookEvents(
    hooks,
    claimFor(buildName, soleWriter)
  );
  if (!removed) return undefined;

  const remainingTopLevel = Object.keys(parsed).filter(
    (field) => field !== 'hooks' && !isDisposableHookMetadata(contract.suffix, field)
  );
  const empty = Object.keys(remainingHooks).length === 0 && remainingTopLevel.length === 0;
  return {
    content:
      JSON.stringify(toHookOutputShape(path, { ...parsed, hooks: remainingHooks }), null, 2) + '\n',
    empty,
  };
}

function mergeHookEvents(
  path: string,
  existing: Record<string, unknown>,
  generated: Record<string, unknown>,
  claim: HookClaim
): Record<string, unknown> {
  const merged: Record<string, unknown> = {};
  const insertAt = new Map<string, number>();
  for (const [event, entries] of Object.entries(existing)) {
    if (!Array.isArray(entries)) {
      merged[event] = entries;
      continue;
    }
    const kept: unknown[] = [];
    for (const entry of entries) {
      const pruned = pruneOwnedHookEntries([entry], claim);
      // Replace this compile's hooks where they stood, so a later compile stays idempotent.
      if (pruned.removed && pruned.entries.length === 0 && !insertAt.has(event)) {
        insertAt.set(event, kept.length);
      }
      kept.push(...pruned.entries);
    }
    // Keep the original key even when this compile emptied the event, so a
    // generated refill does not move the key behind later events.
    if (kept.length > 0 || Object.hasOwn(generated, event)) merged[event] = kept;
  }
  for (const [event, entries] of Object.entries(generated)) {
    if (!Array.isArray(entries)) {
      merged[event] = entries;
      continue;
    }
    const previous = merged[event] ?? [];
    if (!Array.isArray(previous)) throw unmergeable(path, `"hooks.${event}" is not a list`);
    const at = insertAt.get(event);
    merged[event] =
      at === undefined
        ? [...previous, ...entries]
        : [...previous.slice(0, at), ...entries, ...previous.slice(at)];
  }
  for (const event of Object.keys(merged)) {
    const entries = merged[event];
    if (Array.isArray(entries) && entries.length === 0 && !Object.hasOwn(generated, event)) {
      delete merged[event];
    }
  }
  return merged;
}

function isOwnedHookEntry(value: unknown, claim: HookClaim): boolean {
  return hookEntryOwnedByBuild(value, claim);
}

/** Whether every generated command in the entry belongs to this compile. */
function hookEntryOwnedByBuild(value: unknown, claim: HookClaim): boolean {
  const object = getJsonObject(value);
  if (!object) return false;

  const commands = ['command', 'commandWindows', 'command_windows', 'bash', 'powershell', 'windows']
    .map((field) => object[field])
    .filter((command): command is string => typeof command === 'string');
  if (typeof object['type'] === 'string' || commands.length > 0) {
    if (typeof object['type'] === 'string' && object['type'] !== 'command') return false;
    return (
      Object.keys(object).every((field) => OWNED_COMMAND_FIELDS.has(field)) &&
      commands.length > 0 &&
      commands.every((command) => commandClaimedBy(command, claim))
    );
  }

  const handlers = object['hooks'];
  if (!Array.isArray(handlers) || handlers.length === 0) return false;
  return (
    handlers.every((handler) => hookEntryOwnedByBuild(handler, claim)) &&
    hasOnlyGroupFields(object)
  );
}

interface PrunedHookEntries {
  entries: unknown[];
  removed: boolean;
}

function pruneOwnedHookEntries(entries: unknown[], claim: HookClaim): PrunedHookEntries {
  const remaining: unknown[] = [];
  let removed = false;

  for (const entry of entries) {
    const object = getJsonObject(entry);
    const handlers = object?.['hooks'];
    if (Array.isArray(handlers)) {
      const prunedHandlers = pruneOwnedHookEntries(handlers, claim);
      if (prunedHandlers.removed) {
        removed = true;
        // A field which PromptScript does not write belongs to the user, so its group stays
        if (prunedHandlers.entries.length > 0 || !hasOnlyGroupFields(object ?? {})) {
          remaining.push({ ...object, hooks: prunedHandlers.entries });
        }
        continue;
      }
    }

    if (isOwnedHookEntry(entry, claim)) {
      removed = true;
    } else {
      remaining.push(entry);
    }
  }

  return { entries: remaining, removed };
}

/**
 * Parse a hook output file into the `{ hooks: eventMap }` form the merge and
 * ownership code works on. `.factory/hooks.json` is a bare event map on disk;
 * the wrapped shape older versions wrote is read as well.
 */
function parseHookOutputObject(path: string, content: string): Record<string, unknown> | undefined {
  const parsed = parseJsonObject(content);
  return parsed && isFactoryHooksPath(path) ? wrapFactoryHooks(parsed) : parsed;
}

/** Back to the on-disk shape: a bare event map for `.factory/hooks.json`. */
function toHookOutputShape(path: string, object: Record<string, unknown>): Record<string, unknown> {
  return isFactoryHooksPath(path) ? unwrapFactoryHooks(object) : object;
}

function parseJsonObject(content: string): Record<string, unknown> | undefined {
  try {
    return getJsonObject(parseJsonText(content));
  } catch {
    return undefined;
  }
}

function getJsonObject(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function isDisposableHookMetadata(suffix: string, field: string): boolean {
  return (
    field === 'version' &&
    (suffix === '.github/hooks/promptscript.json' || suffix === '.cursor/hooks.json')
  );
}

function isOwnedCodexHookGroup(lines: string[], event: string, claim: HookClaim): boolean {
  let commandCount = 0;
  for (const line of lines) {
    const trimmed = line.trim();
    if (
      trimmed.length === 0 ||
      trimmed === `[[hooks.${event}]]` ||
      trimmed === `[[hooks.${event}.hooks]]` ||
      isTomlStringAssignment(trimmed, 'matcher') ||
      isTomlStringAssignment(trimmed, 'statusMessage') ||
      /^timeout\s*=\s*\d+\s*$/.test(trimmed) ||
      /^type\s*=\s*"command"\s*$/.test(trimmed)
    ) {
      continue;
    }

    const command = trimmed.match(/^(?:command|command_windows)\s*=\s*"(.*)"\s*$/);
    // Ownership contract: hook-adapters.ts appends the marker as the final token
    // of every emitted command; parseHookOwnershipMarker keeps both in sync.
    if (!command || !commandClaimedBy(command[1]!, claim)) {
      return false;
    }
    commandCount += 1;
  }
  return commandCount > 0;
}

/**
 * Codex event names emitted by PromptScript through syntax 1.15.x.
 *
 * Those releases wrote hooks as inline `[[hooks.<snake_case_event>]]` tables in
 * `.codex/config.toml` with no ownership marker. Codex still discovers inline
 * config tables next to `.codex/hooks.json`, so a stale group left behind by an
 * upgrade would run alongside the current output.
 */
const LEGACY_CODEX_EVENTS = new Set([
  'pre_tool_use',
  'post_tool_use',
  'session_start',
  'subagent_start',
  'notification',
  'stop',
]);

const LEGACY_CODEX_METADATA_FIELDS = ['matcher', 'status_message'] as const;

/**
 * Detect an unmarked hook group emitted by PromptScript through syntax 1.15.x.
 *
 * The legacy shape is unambiguous: native Codex hooks use PascalCase events,
 * a nested `[[hooks.<Event>.hooks]]` table, a string `command`, and neither
 * `id` nor the snake_case metadata keys below. A group only counts as owned
 * when it carries an `id`, an array `command`, no nested table, and nothing
 * beyond the fields the legacy emitter produced.
 */
function isLegacyOwnedCodexHookGroup(lines: string[], event: string): boolean {
  if (!LEGACY_CODEX_EVENTS.has(event)) return false;

  let hasId = false;
  let hasArrayCommand = false;
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.length === 0 || trimmed === `[[hooks.${event}]]`) continue;

    // A nested handler table means the group follows the native Codex schema.
    if (trimmed.startsWith('[')) return false;

    if (isTomlStringAssignment(trimmed, 'id')) {
      if (hasId) return false;
      hasId = true;
      continue;
    }
    if (/^command\s*=\s*\[.*\]$/.test(trimmed)) {
      if (hasArrayCommand) return false;
      hasArrayCommand = true;
      continue;
    }
    if (/^timeout_ms\s*=\s*\d+$/.test(trimmed)) continue;
    if (/^continue_on_failure\s*=\s*(?:true|false)$/.test(trimmed)) continue;
    if (LEGACY_CODEX_METADATA_FIELDS.some((field) => isTomlStringAssignment(trimmed, field))) {
      continue;
    }

    return false;
  }

  return hasId && hasArrayCommand;
}

function isTomlStringAssignment(line: string, field: string): boolean {
  if (!line.startsWith(field)) return false;
  let index = field.length;
  while (index < line.length && /\s/.test(line[index]!)) index++;
  if (line[index] !== '=') return false;
  index++;
  while (index < line.length && /\s/.test(line[index]!)) index++;
  if (line[index] !== '"' || line.at(-1) !== '"' || index === line.length - 1) {
    return false;
  }

  for (let valueIndex = index + 1; valueIndex < line.length - 1; valueIndex++) {
    if (line[valueIndex] === '\\') valueIndex++;
    else if (line[valueIndex] === '"') return false;
  }
  return true;
}

/**
 * Whether an event map holds hooks of PromptScript (`found`) and nothing else (`valid`).
 * What is not recognised belongs to the user, and makes a file not only ours.
 */
function scanHookMap(value: unknown): HookOwnershipScan {
  if (value === undefined || value === null) return { found: false, valid: true };
  const events = getJsonObject(value);
  if (!events) return { found: false, valid: false };

  return combineScans(
    Object.values(events).map((entries) => {
      if (entries === null) return { found: false, valid: true };
      return Array.isArray(entries)
        ? combineScans(entries.map(scanHookEntry))
        : { found: false, valid: false };
    })
  );
}

function combineScans(scans: HookOwnershipScan[]): HookOwnershipScan {
  return {
    found: scans.some((scan) => scan.found),
    valid: scans.every((scan) => scan.valid),
  };
}

function scanHookEntry(value: unknown): HookOwnershipScan {
  const object = getJsonObject(value);
  if (!object) return { found: false, valid: false };

  const commands = ['command', 'commandWindows', 'command_windows', 'bash', 'powershell', 'windows']
    .map((field) => object[field])
    .filter((command): command is string => typeof command === 'string');
  if (typeof object['type'] === 'string' || commands.length > 0) {
    if (typeof object['type'] === 'string' && object['type'] !== 'command') {
      return { found: true, valid: false };
    }
    return {
      found: true,
      valid:
        Object.keys(object).every((field) => OWNED_COMMAND_FIELDS.has(field)) &&
        commands.length > 0 &&
        // Ownership contract: the marker must be the final token of the command
        // (see HOOK_OWNERSHIP_MARKER in packages/formatters/src/hook-adapters.ts).
        commands.every((command) => parseHookOwnershipMarker(command) !== undefined),
    };
  }

  const handlers = object['hooks'];
  if (!Array.isArray(handlers) || handlers.length === 0) return { found: false, valid: false };
  const nested = combineScans(handlers.map(scanHookEntry));
  return { found: nested.found, valid: nested.valid && hasOnlyGroupFields(object) };
}

/** Whether a group of handlers has only the fields which PromptScript writes. */
function hasOnlyGroupFields(group: Record<string, unknown>): boolean {
  return Object.keys(group).every((field) => field === 'matcher' || field === 'hooks');
}

function isWithin(root: string, candidate: string): boolean {
  const relativePath = relative(root, candidate);
  return relativePath === '' || (!relativePath.startsWith('..') && !isAbsolute(relativePath));
}

function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && 'code' in error;
}
