import { createHash } from 'node:crypto';
import { execFile, spawn } from 'node:child_process';
import { existsSync, lstatSync } from 'node:fs';
import { lstat, mkdir, readFile, readdir, readlink, realpath } from 'node:fs/promises';
import { basename, dirname, join, posix, relative, resolve, sep } from 'node:path';
import { promisify } from 'node:util';
import { getGitCommand } from './git-executable.js';
import { absolutePathEnvironment } from './git-environment.js';
import { isInsideCachePath } from './reference-hasher.js';
import {
  assertSafeRepoUrl,
  redactRepoUrl,
  repositoryAddress,
  shownRefusedUrl,
} from './git-url-utils.js';
import { lockRepositoryUrl } from './lock-credentials.js';
import { isRepositoryTarget, mayLookAt } from './repository-files.js';
import { MAX_SMALL_FILE_BYTES, readBoundedRegularFile } from './regular-file.js';
import { countBoundedBytes, makeOnce, readBytesToHash } from './editor-limits.js';

export const VENDOR_MANIFEST_FILE = '.vendor-manifest.json';
export const VENDOR_GIT_DIR = '.promptscript-git';
/** The vendored repositories which are not `host/owner/repo`. */
const NESTED_VENDOR_DIR = '_nested';
const execFileAsync = promisify(execFile);
export const NULL_DEVICE = process.platform === 'win32' ? 'NUL' : '/dev/null';
const MAX_GIT_STDERR_BYTES = 64 * 1024;
const MAX_GIT_TREE_RECORD_BYTES = 1024 * 1024;
const MAX_VENDOR_MANIFEST_BYTES = 8 * 1024 * 1024;

export interface VendorManifestEntry {
  commit: string;
  integrity: string;
  path: string;
  version: string;
}

export interface VendorManifest {
  version: 1;
  dependencies: Record<string, VendorManifestEntry>;
}

interface GitProcessResult {
  code: number | null;
  signal: NodeJS.Signals | null;
}

interface TrackedGitFile {
  objectId: string;
  executable: boolean;
  symbolicLink: boolean;
}

function hashGitBlob(content: Buffer): string {
  return createHash('sha1').update(`blob ${content.length}\0`).update(content).digest('hex');
}

async function readOptionalBoundedRegularFile(
  filePath: string,
  description: string
): Promise<Buffer> {
  try {
    return await readBoundedRegularFile(filePath, MAX_SMALL_FILE_BYTES, description);
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT') {
      return Buffer.alloc(0);
    }
    throw error;
  }
}

async function readGitBooleanConfig(
  filePath: string,
  key: string,
  description: string
): Promise<boolean> {
  // Outside the try: a missing Git is not an invalid config.
  const git = getGitCommand();
  try {
    const result = await execFileAsync(
      git,
      ['config', '--no-includes', '--file', filePath, '--bool', '--get', key],
      {
        env: {
          ...absolutePathEnvironment({ PATH: process.env['PATH'] }),
          GIT_CONFIG_GLOBAL: NULL_DEVICE,
          GIT_CONFIG_NOSYSTEM: '1',
        },
      }
    );
    return result.stdout.trim() === 'true';
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 1) {
      return false;
    }
    throw new Error(`Invalid ${description}: ${filePath}`, { cause: error });
  }
}

function linkOutsideError(path: string, cause?: unknown): Error {
  const message = `Symbolic links must resolve inside vendor repositories: ${path}`;
  return cause === undefined ? new Error(message) : new Error(message, { cause });
}

async function resolveSafeRepositorySymlink(
  symlinkPath: string,
  repositoryRoot: string,
  gitMetadataRoot: string
): Promise<string> {
  let targetPath: string;
  try {
    targetPath = await realpath(symlinkPath);
  } catch (error) {
    throw linkOutsideError(symlinkPath, error);
  }
  if (
    targetPath === repositoryRoot ||
    !isInsideCachePath(targetPath, repositoryRoot) ||
    isInsideCachePath(targetPath, gitMetadataRoot) ||
    !isRepositoryTarget(targetPath, repositoryRoot)
  ) {
    throw linkOutsideError(symlinkPath);
  }
  const targetMetadata = await lstat(targetPath);
  if (!targetMetadata.isFile()) {
    throw new Error(
      `Symbolic links must resolve to regular files in vendor repositories: ${symlinkPath}`
    );
  }
  return targetPath;
}

/** The hash which keeps the folders of two repositories with the same name apart. */
function shortHash(value: string): string {
  return createHash('sha256').update(value).digest('hex').slice(0, 16);
}

/** The name of a repository as one safe folder name. */
function vendorFolderName(name: string): string {
  const safeName = name.replace(/[^A-Za-z0-9._-]/g, '-').slice(0, 64);
  return safeName === '' || safeName === '.' || safeName === '..' ? 'repository' : safeName;
}

/** The vendor directory of a local repository, which has no host or owner. */
function localVendorPath(repoUrl: string, pathname: string): string {
  const path = pathname.replace(/(?<!\/)\/+$/, '');
  if (path === '') {
    throw new Error(`Invalid Git repository URL: ${redactRepoUrl(repoUrl)}`);
  }
  const name = vendorFolderName(path.slice(path.lastIndexOf('/') + 1).replace(/\.git$/, ''));
  // The whole path is hashed, `.git` included: `a` and `a.git` can both exist.
  return posix.join('file', `${name}-${shortHash(path)}`);
}

interface VendorPaths {
  /** Where `prs vendor sync` puts the repository. */
  readonly current: string;
  /** Where 2.0.2 and older put it, when that is another folder. */
  readonly old?: string;
}

function vendorPaths(repoUrl: string): VendorPaths {
  // The URL parser drops `..` parts, which would name the folder of another repository.
  assertSafeRepoUrl(repoUrl);
  const sshMatch = /^git@([^:]+):(.+)$/.exec(repoUrl);
  const candidate = sshMatch
    ? `https://${sshMatch[1]}/${sshMatch[2]}`
    : /^[a-z][a-z\d+.-]*:\/\//i.test(repoUrl)
      ? repoUrl
      : `https://${repoUrl}`;
  let url: URL;
  try {
    url = new URL(candidate.replace(/^git:\/\//, 'https://'));
  } catch {
    throw new Error(`Invalid Git repository URL: ${shownRefusedUrl(repoUrl)}`);
  }
  if (url.protocol === 'file:' && url.hostname === '') {
    return { current: localVendorPath(repoUrl, url.pathname) };
  }
  const host = url.port ? `${url.hostname}_${url.port}` : url.hostname;
  const segments = url.pathname
    .split('/')
    .filter(Boolean)
    .map((segment, index, all) =>
      index === all.length - 1 ? segment.replace(/\.git$/, '') : segment
    );
  if (
    !host ||
    url.hostname === '.' ||
    url.hostname === '..' ||
    segments.length < 2 ||
    segments.some((segment) => !segment || segment === '.' || segment === '..')
  ) {
    throw new Error(`Invalid Git repository URL: ${shownRefusedUrl(repoUrl)}`);
  }
  // `host/group/project/other` would lie in the folder of `host/group/project`, so a repository
  // of another depth gets a folder of its own, as in the registry cache. So does one of a host
  // with the name of such a folder. The case is ignored: `ssh://` URLs keep that of the host, and
  // on some disks `_NESTED` and `_nested` are the same folder.
  if (segments.length !== 2 || ['file', NESTED_VENDOR_DIR].includes(host.toLowerCase())) {
    const name = vendorFolderName(segments.at(-1) ?? '');
    const hash = shortHash(posix.join(url.host, ...segments));
    return {
      current: posix.join(NESTED_VENDOR_DIR, `${name}-${hash}`),
      old: posix.join(host, ...segments),
    };
  }
  return { current: posix.join(host, ...segments) };
}

/**
 * The path of a repository inside the vendor directory: `host/owner/repo`,
 * `file/<name>-<hash of the path>` for a `file://` URL without a host, or
 * `_nested/<name>-<hash of the address>` for a repository of another depth.
 *
 * @throws Error when the URL has no usable host and path
 */
export function getVendorRepositoryRelativePath(repoUrl: string): string {
  return vendorPaths(repoUrl).current;
}

/** The entry of a repository. The key has no credentials, an old one can still have them. */
function findVendorEntry(
  manifest: VendorManifest,
  repoUrl: string
): VendorManifestEntry | undefined {
  // The scheme is added last: without it a key is read as the address it was cut to
  const repository = repositoryAddress(lockRepositoryUrl(repoUrl));
  return Object.entries(manifest.dependencies).find(
    ([key]) => repositoryAddress(lockRepositoryUrl(key)) === repository
  )?.[1];
}

/**
 * The path at which a vendor directory has a repository. It is the one of
 * `getVendorRepositoryRelativePath`, or the old one when the manifest names it: up to 2.0.2 a
 * repository of any depth was at `host/<path>`.
 *
 * @param manifest - Manifest of the vendor directory, `null` when it has none
 * @throws Error when the URL has no usable host and path
 */
export function getVendoredRepositoryPath(
  manifest: VendorManifest | null,
  repoUrl: string
): string {
  const { current, old } = vendorPaths(repoUrl);
  const isOld =
    old !== undefined && manifest !== null && findVendorEntry(manifest, repoUrl)?.path === old;
  return isOld ? old : current;
}

export function isValidVendorManifest(value: unknown): value is VendorManifest {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const record = value as Record<string, unknown>;
  const dependencies = record['dependencies'];
  if (
    record['version'] !== 1 ||
    typeof dependencies !== 'object' ||
    dependencies === null ||
    Array.isArray(dependencies)
  ) {
    return false;
  }
  return Object.values(dependencies as Record<string, unknown>).every((entry) => {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      return false;
    }
    const metadata = entry as Record<string, unknown>;
    return (
      typeof metadata['commit'] === 'string' &&
      typeof metadata['integrity'] === 'string' &&
      typeof metadata['path'] === 'string' &&
      typeof metadata['version'] === 'string'
    );
  });
}

export async function hashVendorRepository(directory: string): Promise<string> {
  const hash = createHash('sha256');
  const repositoryRoot = await realpath(directory);
  const gitMetadataRoot = join(repositoryRoot, VENDOR_GIT_DIR);

  async function visit(currentDirectory: string, prefix: string): Promise<void> {
    const entries = await readdir(currentDirectory, { withFileTypes: true });
    entries.sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0));
    for (const entry of entries) {
      if (prefix === '' && entry.name === VENDOR_GIT_DIR) {
        if (!entry.isDirectory() || entry.isSymbolicLink()) {
          throw new Error(
            `Invalid vendor Git metadata directory: ${join(currentDirectory, entry.name)}`
          );
        }
        continue;
      }
      const entryPath = join(currentDirectory, entry.name);
      const relativePath = posix.join(prefix, entry.name);
      if (entry.isSymbolicLink()) {
        if (!mayLookAt(entryPath, directory)) throw linkOutsideError(entryPath);
        await resolveSafeRepositorySymlink(entryPath, repositoryRoot, gitMetadataRoot);
        // Hash link text so retargeting changes integrity without following external content.
        hash.update(`symlink:${relativePath}\0`);
        hash.update(await readlink(entryPath, { encoding: 'buffer' }));
        hash.update('\0');
      } else if (entry.isDirectory()) {
        hash.update(`directory:${relativePath}\0`);
        await visit(entryPath, relativePath);
      } else if (entry.isFile()) {
        hash.update(`file:${relativePath}\0`);
        hash.update(await readBytesToHash(entryPath));
        hash.update('\0');
      } else {
        throw new Error(`Unsupported vendor repository entry: ${entryPath}`);
      }
    }
  }

  await visit(directory, '');
  return `sha256-${hash.digest('hex')}`;
}

/** A checkout to compare with a commit, and how to run Git in it without its settings. */
interface GitCheckout {
  readonly directory: string;
  readonly gitDir: string;
  readonly commit: string;
  readonly args: readonly string[];
  readonly env: NodeJS.ProcessEnv;
}

/** What a Git call needs to read a checkout, without the config of the user and the network. */
function openCheckout(directory: string, gitDir: string, commit: string): GitCheckout {
  return {
    directory,
    gitDir,
    commit,
    // Absolute, because Git reads them relative to the folder of `-C`
    args: [`--git-dir=${resolve(gitDir)}`, `--work-tree=${resolve(directory)}`],
    env: {
      ...absolutePathEnvironment({ PATH: process.env['PATH'] }),
      GIT_CONFIG_GLOBAL: NULL_DEVICE,
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_COUNT: '2',
      GIT_CONFIG_KEY_0: 'protocol.allow',
      GIT_CONFIG_VALUE_0: 'never',
      // The clone was made with it, and it is not in the config of the clone
      GIT_CONFIG_KEY_1: 'core.longpaths',
      GIT_CONFIG_VALUE_1: 'true',
      GIT_NO_LAZY_FETCH: '1',
      GIT_NO_REPLACE_OBJECTS: '1',
      // The name of a folder can look like a pattern
      GIT_LITERAL_PATHSPECS: '1',
    },
  };
}

interface WorktreeFiles {
  readonly regular: string[];
  /** The text of each symbolic link. */
  readonly symlinks: Map<string, Buffer>;
  /** Real paths of the files which are executable in the commit, but not on disk. */
  readonly lostExecutables: string[];
}

/** The `lostExecutables` of each vendored repository which this process has verified. */
const lostExecutables = new Map<string, ReadonlySet<string>>();

/**
 * Whether the commit of a vendored repository has the executable bit for a file which lacks it
 * on disk. A project that was committed on Windows loses it.
 *
 * @param realFilePath - Real path of a file in a repository which was verified before
 * @internal
 */
export function hasLostExecutableBit(realFilePath: string): boolean {
  return [...lostExecutables.values()].some((files) => files.has(realFilePath));
}

function contentMismatch(commit: string, reason = ''): Error {
  return new Error(`Vendored repository contents do not match commit ${commit}${reason}`);
}

/** Whether a file has the content of a blob, apart from its line endings. */
async function hasOtherLineEndings(filePath: string, objectId?: string): Promise<boolean> {
  // As bytes, one character for each
  const lf = (await readFile(filePath, 'latin1')).replaceAll('\r\n', '\n');
  return [lf, lf.replaceAll('\n', '\r\n')].some(
    (content) => hashGitBlob(Buffer.from(content, 'latin1')) === objectId
  );
}

/**
 * Git commits no empty folder, and without `refs` it does not take the folder for a repository.
 * It is empty when the vendored version is a tag.
 */
async function restoreRefsFolder(gitDir: string): Promise<void> {
  const refs = join(gitDir, 'refs');
  if (existsSync(refs)) return;
  try {
    await mkdir(refs);
  } catch (error) {
    // Another run was faster
    if (existsSync(refs)) return;
    throw new Error(`Cannot create the missing folder ${refs}. Run 'prs vendor sync'.`, {
      cause: error,
    });
  }
}

async function rejectMetadataSymlinks(currentDirectory: string): Promise<void> {
  for (const entry of await readdir(currentDirectory, { withFileTypes: true })) {
    const entryPath = join(currentDirectory, entry.name);
    if (entry.isSymbolicLink()) {
      throw new Error(`Symbolic links are not allowed in vendor Git metadata: ${entryPath}`);
    }
    if (entry.isDirectory()) {
      await rejectMetadataSymlinks(entryPath);
    }
  }
}

/** The Git data must be a folder of its own, without links. */
async function rejectLinkedMetadata(gitDir: string): Promise<void> {
  const gitMetadata = await lstat(gitDir);
  if (!gitMetadata.isDirectory() || gitMetadata.isSymbolicLink()) {
    throw new Error(`Invalid vendor Git metadata directory: ${gitDir}`);
  }
  await rejectMetadataSymlinks(gitDir);
}

async function rejectMetadataPath(
  gitDir: string,
  relativePath: string,
  message: string
): Promise<void> {
  try {
    await lstat(join(gitDir, ...relativePath.split('/')));
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT') {
      return;
    }
    throw error;
  }
  throw new Error(`${message}: ${gitDir}`);
}

/**
 * Reject Git settings which take objects or settings from outside the Git directory.
 *
 * Partial clones (promisor remotes) are rejected for vendored repositories,
 * which must stay self-contained. Registry caches clone with
 * --filter=blob:none --sparse (see issue #455), and `git clone --sparse`
 * enables the worktreeConfig extension, so `allowPartial` relaxes the
 * partial-clone and worktree-config checks. The worktree config file stays
 * inside the Git directory, but its include directives could still pull in
 * external configuration, so those are rejected even with `allowPartial`.
 */
async function rejectExternalGitSources(
  directory: string,
  gitDir: string,
  allowPartial: boolean
): Promise<void> {
  const include = /^[ \t]*\[(?:include|includeif)\b/im;
  const externalGitSourcesError = (): Error =>
    new Error(
      `External or partial Git object sources are not allowed: ${gitDir}. ` +
        (allowPartial
          ? `Delete the checkout directory ${directory} and re-run this command to re-clone it.`
          : `Run 'prs vendor sync' to re-vendor the dependency, then re-run this command.`)
    );
  const configPath = join(gitDir, 'config');
  const localConfig = (
    await readBoundedRegularFile(configPath, MAX_SMALL_FILE_BYTES, 'Vendor Git config')
  ).toString('utf-8');
  if (include.test(localConfig)) {
    throw externalGitSourcesError();
  }
  const usesWorktreeConfig = await readGitBooleanConfig(
    configPath,
    'extensions.worktreeConfig',
    'Git worktree config extension'
  );
  if (!allowPartial) {
    const isPartial =
      /\bpromisor\s*=\s*true\b/i.test(localConfig) || /\bpartialclone/i.test(localConfig);
    if (usesWorktreeConfig || isPartial) {
      throw externalGitSourcesError();
    }
    return;
  }
  if (usesWorktreeConfig) {
    const worktreeConfig = (
      await readOptionalBoundedRegularFile(join(gitDir, 'config.worktree'), 'Git worktree config')
    ).toString('utf-8');
    if (include.test(worktreeConfig)) {
      throw externalGitSourcesError();
    }
  }
}

/** Read one `ls-tree` record, such as `100644 blob <id>\t<path>`. */
function parseTreeRecord(row: string): [path: string, file: TrackedGitFile] {
  const metadataSeparator = row.indexOf('\t');
  const metadata = row.slice(0, metadataSeparator).split(' ');
  const path = row.slice(metadataSeparator + 1);
  const [mode, entryType, objectId, ...extraFields] = metadata;
  if (
    metadataSeparator < 0 ||
    entryType !== 'blob' ||
    extraFields.length > 0 ||
    mode === undefined ||
    objectId === undefined
  ) {
    throw new Error(`Unsupported Git tree entry in vendored repository: ${path}`);
  }
  if (mode !== '100644' && mode !== '100755' && mode !== '120000') {
    throw new Error(`Unsupported Git tree mode in vendored repository: ${path}`);
  }
  return [path, { objectId, executable: mode === '100755', symbolicLink: mode === '120000' }];
}

/**
 * Call `onRecord` with each record which a NUL byte ends.
 *
 * @returns The length of the text after the last NUL byte
 */
async function readRecords(
  stream: AsyncIterable<Buffer>,
  onRecord: (row: Buffer) => void
): Promise<number> {
  let pendingRecord = Buffer.alloc(0);
  for await (const chunk of stream) {
    const output = pendingRecord.length > 0 ? Buffer.concat([pendingRecord, chunk]) : chunk;
    let recordStart = 0;
    let separator = output.indexOf(0, recordStart);
    while (separator >= 0) {
      if (separator > recordStart) {
        onRecord(output.subarray(recordStart, separator));
      }
      recordStart = separator + 1;
      separator = output.indexOf(0, recordStart);
    }
    pendingRecord =
      recordStart < output.length ? Buffer.from(output.subarray(recordStart)) : Buffer.alloc(0);
    if (pendingRecord.length > MAX_GIT_TREE_RECORD_BYTES) {
      throw new Error(`Git ls-tree record exceeds ${MAX_GIT_TREE_RECORD_BYTES} bytes`);
    }
  }
  return pendingRecord.length;
}

/** Read all of the error output, and keep its first bytes. */
async function readErrorOutput(stream: AsyncIterable<Buffer>): Promise<string> {
  const chunks: Buffer[] = [];
  let bytes = 0;
  let isTruncated = false;
  for await (const chunk of stream) {
    const remaining = MAX_GIT_STDERR_BYTES - bytes;
    if (remaining > 0) {
      const captured = chunk.subarray(0, remaining);
      chunks.push(Buffer.from(captured));
      bytes += captured.length;
    }
    if (chunk.length > remaining) {
      isTruncated = true;
    }
  }
  const text = Buffer.concat(chunks, bytes).toString('utf8');
  return (isTruncated ? `${text}\n[stderr truncated]` : text).trim();
}

/** Call `onRecord` with each `ls-tree` record of the commit, or of one folder in it. */
async function readTree(
  checkout: GitCheckout,
  onRecord: (row: Buffer) => void,
  folder?: string
): Promise<void> {
  const treeProcess = spawn(
    getGitCommand(),
    [
      ...checkout.args,
      'ls-tree',
      '-r',
      '-z',
      '--full-tree',
      checkout.commit,
      ...(folder ? ['--', `${folder}/`] : []),
    ],
    {
      env: checkout.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    }
  );
  let processError: Error | null = null;
  const processCompletion = new Promise<GitProcessResult>((resolveProcess) => {
    treeProcess.once('error', (error: Error) => {
      processError = new Error(`Failed to run git ls-tree: ${error.message}`, { cause: error });
      resolveProcess({ code: null, signal: null });
    });
    treeProcess.once('close', (code, signal) => {
      resolveProcess({ code, signal });
    });
  });
  const stderrCompletion = readErrorOutput(treeProcess.stderr as AsyncIterable<Buffer>);

  let unterminated = 0;
  let stdoutError: Error | null = null;
  try {
    unterminated = await readRecords(treeProcess.stdout as AsyncIterable<Buffer>, onRecord);
  } catch (error) {
    stdoutError = error instanceof Error ? error : new Error(String(error), { cause: error });
    treeProcess.kill();
  }

  const [{ code, signal }, details] = await Promise.all([processCompletion, stderrCompletion]);
  const failure = processError ?? stdoutError;
  if (failure) {
    throw failure;
  }
  if (code !== 0) {
    const status = signal ? `signal ${signal}` : `exit code ${code ?? 'unknown'}`;
    throw new Error(`Git ls-tree failed with ${status}${details ? `: ${details}` : ''}`);
  }
  if (unterminated > 0) {
    throw new Error('Git ls-tree output ended with an unterminated record');
  }
}

/** The files of the commit. */
async function readTrackedFiles(checkout: GitCheckout): Promise<Map<string, TrackedGitFile>> {
  const trackedFiles = new Map<string, TrackedGitFile>();
  await readTree(checkout, (row) => {
    trackedFiles.set(...parseTreeRecord(row.toString('utf8')));
  });
  return trackedFiles;
}

/** Collect the files on disk, and check their kinds and modes against the commit. */
async function collectWorktreeFiles(
  { directory, gitDir, commit }: GitCheckout,
  trackedFiles: ReadonlyMap<string, TrackedGitFile>,
  allowedUntrackedFiles: ReadonlySet<string>,
  isVendored: boolean
): Promise<WorktreeFiles> {
  const files: WorktreeFiles = { regular: [], symlinks: new Map(), lostExecutables: [] };
  const [repositoryRoot, gitMetadataRoot] = await Promise.all([
    realpath(directory),
    realpath(gitDir),
  ]);

  async function addSymlink(entryPath: string, relativePath: string): Promise<void> {
    if (!trackedFiles.get(relativePath)?.symbolicLink) {
      throw new Error(`Symbolic links are not allowed for regular files: ${entryPath}`);
    }
    const targetPath = await resolveSafeRepositorySymlink(
      entryPath,
      repositoryRoot,
      gitMetadataRoot
    );
    const targetRelativePath = relative(repositoryRoot, targetPath).split(sep).join('/');
    const trackedTarget = trackedFiles.get(targetRelativePath);
    if (!trackedTarget || trackedTarget.symbolicLink) {
      throw new Error(`Symbolic links must target tracked regular files: ${entryPath}`);
    }
    files.symlinks.set(relativePath, await readlink(entryPath, { encoding: 'buffer' }));
  }

  async function addRegularFile(entryPath: string, relativePath: string): Promise<void> {
    if (allowedUntrackedFiles.has(relativePath)) return;
    const tracked = trackedFiles.get(relativePath);
    if (tracked?.symbolicLink) {
      throw new Error(`Vendored repository symbolic links do not match commit ${commit}`);
    }
    // Windows has no executable bit on disk
    const isExecutable =
      tracked !== undefined &&
      process.platform !== 'win32' &&
      Boolean((await lstat(entryPath)).mode & 0o111);
    if (tracked && isExecutable !== tracked.executable) {
      if (isExecutable || (!isVendored && process.platform !== 'win32')) {
        throw new Error(`Vendored repository executable modes do not match commit ${commit}`);
      }
      files.lostExecutables.push(join(repositoryRoot, ...relativePath.split('/')));
    }
    files.regular.push(relativePath);
  }

  async function visit(currentDirectory: string, prefix: string): Promise<void> {
    for (const entry of await readdir(currentDirectory, { withFileTypes: true })) {
      const entryPath = join(currentDirectory, entry.name);
      if (entryPath === gitDir) continue;
      const relativePath = posix.join(prefix, entry.name);
      if (entry.isSymbolicLink()) {
        await addSymlink(entryPath, relativePath);
      } else if (entry.isDirectory()) {
        await visit(entryPath, relativePath);
      } else if (entry.isFile()) {
        await addRegularFile(entryPath, relativePath);
      } else {
        throw new Error(`Unsupported vendor repository entry: ${entryPath}`);
      }
    }
  }

  await visit(directory, '');
  return files;
}

/**
 * Whether a file is missing which a sparse checkout does not leave out. Git gets the folder as
 * an argument: started in a subfolder, it would list the files of that one only.
 */
async function hasDeletedFiles({ directory, args, env }: GitCheckout): Promise<boolean> {
  const deleted = await execFileAsync(
    getGitCommand(),
    ['-C', directory, ...args, '-c', 'core.fsmonitor=false', 'ls-files', '--deleted', '-z'],
    { env }
  );
  return deleted.stdout !== '';
}

/**
 * Whether a checkout has every file which its commit has in a folder. The files are looked up
 * on disk: the index can say that a file is left out on purpose, and it can be missing.
 *
 * @param folder - Path from the root of the repository, empty for all files
 * @internal
 */
export async function hasFilesOfFolder(directory: string, folder: string): Promise<boolean> {
  const root = Buffer.from(`${directory}/`);
  let isComplete = true;
  await readTree(
    openCheckout(directory, join(directory, '.git'), 'HEAD'),
    (row) => {
      // Files of a submodule are not in the commit
      if (!isComplete || row.toString('latin1', 0, 7) === '160000 ') return;
      // As bytes, because a name does not have to be UTF-8
      const path = Buffer.concat([root, row.subarray(row.indexOf('\t') + 1)]);
      // Synchronous, because a folder can have thousands of files
      isComplete = lstatSync(path, { throwIfNoEntry: false }) !== undefined;
    },
    folder
  );
  return isComplete;
}

/** Compare the contents of the files with the object ids of the commit. */
async function verifyFileContents(
  { directory, commit, args, env }: GitCheckout,
  trackedFiles: ReadonlyMap<string, TrackedGitFile>,
  { regular, symlinks }: WorktreeFiles,
  isVendored: boolean
): Promise<void> {
  const batchSize = 100;
  for (let index = 0; index < regular.length; index += batchSize) {
    const paths = regular.slice(index, index + batchSize);
    const filePaths = paths.map((path) => join(directory, ...path.split('/')));
    const objects = await execFileAsync(
      getGitCommand(),
      [...args, 'hash-object', '--no-filters', '--', ...filePaths],
      { env }
    );
    const objectIds = objects.stdout.trim().split(/\r?\n/);
    if (objectIds.length !== paths.length) throw contentMismatch(commit);
    const changed = paths.find(
      (path, offset) => objectIds[offset] !== trackedFiles.get(path)?.objectId
    );
    if (changed === undefined) continue;
    const isConverted =
      isVendored &&
      (await hasOtherLineEndings(join(directory, changed), trackedFiles.get(changed)?.objectId));
    throw contentMismatch(
      commit,
      isConverted
        ? `: Git has changed the line endings of ${changed}, because of core.autocrlf or a ` +
            `.gitattributes in the vendored repository. Run 'prs vendor sync' to restore them.`
        : ''
    );
  }
  for (const [path, linkTarget] of symlinks) {
    // Git stores symlink target text as a blob, so no object database read is needed.
    if (hashGitBlob(linkTarget) !== trackedFiles.get(path)?.objectId) {
      throw contentMismatch(commit);
    }
  }
}

export async function verifyGitRepositoryCheckout(
  directory: string,
  gitDirectoryName: string,
  expectedCommit: string,
  allowedUntrackedFiles: ReadonlySet<string> = new Set(),
  options: { allowPartial?: boolean; isVendored?: boolean } = {}
): Promise<void> {
  const allowPartial = options.allowPartial === true;
  const isVendored = options.isVendored === true;
  const gitDir = join(directory, gitDirectoryName);
  await rejectLinkedMetadata(gitDir);
  await rejectExternalGitSources(directory, gitDir, allowPartial);
  await rejectMetadataPath(gitDir, 'commondir', 'Git common directories are not allowed');
  await rejectMetadataPath(
    gitDir,
    'objects/info/alternates',
    'Git object alternates are not allowed in vendor metadata'
  );
  await rejectMetadataPath(
    gitDir,
    'objects/info/http-alternates',
    'Git HTTP alternates are not allowed in vendor metadata'
  );
  if (isVendored) await restoreRefsFolder(gitDir);

  const checkout = openCheckout(directory, gitDir, expectedCommit);
  const head = await execFileAsync(getGitCommand(), [...checkout.args, 'rev-parse', 'HEAD'], {
    env: checkout.env,
  });
  if (head.stdout.trim().toLowerCase() !== expectedCommit.toLowerCase()) {
    throw new Error(`Vendored repository commit does not match the lockfile: ${directory}`);
  }

  const trackedFiles = await readTrackedFiles(checkout);
  const files = await collectWorktreeFiles(
    checkout,
    trackedFiles,
    allowedUntrackedFiles,
    isVendored
  );
  if (files.regular.some((path) => !trackedFiles.has(path))) {
    throw contentMismatch(expectedCommit);
  }
  const isIncomplete = allowPartial
    ? await hasDeletedFiles(checkout)
    : files.regular.length + files.symlinks.size !== trackedFiles.size;
  if (isIncomplete) {
    throw contentMismatch(expectedCommit);
  }
  await verifyFileContents(checkout, trackedFiles, files, isVendored);
  if (isVendored) lostExecutables.set(await realpath(directory), new Set(files.lostExecutables));
}

/** The commit which a clone in the cache has checked out, when Git can tell it. */
export async function readCheckedOutCommit(directory: string): Promise<string | undefined> {
  const { args, env } = openCheckout(directory, join(directory, '.git'), '');
  try {
    const head = await execFileAsync(getGitCommand(), [...args, 'rev-parse', 'HEAD'], { env });
    const commit = head.stdout.trim();
    return /^[0-9a-f]{40}$/.test(commit) ? commit : undefined;
  } catch {
    return undefined;
  }
}

export async function verifyVendoredGitRepository(
  directory: string,
  expectedCommit: string
): Promise<void> {
  await verifyGitRepositoryCheckout(directory, VENDOR_GIT_DIR, expectedCommit, undefined, {
    isVendored: true,
  });
}

/** The manifest of a vendor folder, or `null` without one. One call of an editor reads it once. */
export function loadVendorManifest(vendorDir: string): Promise<VendorManifest | null> {
  return makeOnce(`manifest ${vendorDir}`, () => readVendorManifest(vendorDir));
}

function parseVendorManifest(raw: string, path: string): VendorManifest {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new Error(`Invalid vendor manifest: ${path}`, { cause: error });
  }
  if (!isValidVendorManifest(parsed)) throw new Error(`Invalid vendor manifest: ${path}`);
  return parsed;
}

async function readVendorManifest(vendorDir: string): Promise<VendorManifest | null> {
  try {
    const content = await readBoundedRegularFile(
      join(vendorDir, VENDOR_MANIFEST_FILE),
      MAX_VENDOR_MANIFEST_BYTES,
      'Vendor manifest',
      countBoundedBytes
    );
    return parseVendorManifest(content.toString('utf-8'), join(vendorDir, VENDOR_MANIFEST_FILE));
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT') {
      const parentDir = dirname(vendorDir);
      const backupPrefix = `${basename(vendorDir)}.backup-`;
      try {
        const interruptedBackup = (await readdir(parentDir, { withFileTypes: true })).some(
          (entry) => entry.isDirectory() && entry.name.startsWith(backupPrefix)
        );
        if (interruptedBackup) {
          throw new Error(`Vendor update was interrupted. Run "prs vendor check" to recover it.`, {
            cause: error,
          });
        }
      } catch (backupError) {
        if (!(
          typeof backupError === 'object' &&
          backupError !== null &&
          'code' in backupError &&
          backupError.code === 'ENOENT'
        )) {
          throw backupError;
        }
      }
      return null;
    }
    throw error;
  }
}

/** Refuse a link among the folders of a vendored copy, without a look at its target. */
async function rejectLinkOnTheWay(vendorDir: string, path: string, repoUrl: string): Promise<void> {
  let folder = vendorDir;
  for (const name of path.split('/')) {
    folder = join(folder, name);
    const metadata = await lstat(folder).catch(() => undefined);
    if (metadata?.isSymbolicLink()) {
      throw new Error(`Vendored dependency is reached through a link: ${redactRepoUrl(repoUrl)}`);
    }
  }
}

/**
 * The folder of a vendored repository, after all checks.
 *
 * @param options.withoutGit - Do not compare the files with the commit, which needs Git. All
 *   other checks stay, also the one of the hash in the manifest.
 * @param options.onRead - Called before the files of the repository are read. Their check can fail
 */
export async function resolveVendoredRepository(
  vendorDir: string,
  repoUrl: string,
  expectedVersion: string,
  expectedCommit: string | null,
  { withoutGit = false, onRead }: { withoutGit?: boolean; onRead?: () => void } = {}
): Promise<string | null> {
  const manifest = await loadVendorManifest(vendorDir);
  if (!manifest) {
    return null;
  }
  const entry = findVendorEntry(manifest, repoUrl);
  if (!entry) {
    throw new Error(`Vendored dependency is missing from the manifest: ${redactRepoUrl(repoUrl)}`);
  }
  if (entry.version !== expectedVersion || (expectedCommit && entry.commit !== expectedCommit)) {
    throw new Error(
      `Vendored dependency is out of sync with the lockfile: ${redactRepoUrl(repoUrl)}`
    );
  }
  if (entry.path !== getVendoredRepositoryPath(manifest, repoUrl)) {
    throw new Error(
      `Invalid vendor manifest path for ${redactRepoUrl(repoUrl)}. Run \`prs vendor sync\`.`
    );
  }
  const fullPath = join(vendorDir, entry.path);
  if (withoutGit) await rejectLinkOnTheWay(vendorDir, entry.path, repoUrl);
  try {
    const [vendorRealPath, repositoryRealPath, metadata] = await Promise.all([
      realpath(vendorDir),
      realpath(fullPath),
      lstat(fullPath),
    ]);
    if (
      !isInsideCachePath(repositoryRealPath, vendorRealPath) ||
      repositoryRealPath === vendorRealPath
    ) {
      throw new Error(
        `Vendored dependency escapes the vendor directory: ${redactRepoUrl(repoUrl)}`
      );
    }
    if (metadata.isSymbolicLink() || !metadata.isDirectory()) {
      throw new Error(`Vendored dependency is not a directory: ${redactRepoUrl(repoUrl)}`);
    }
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT') {
      throw new Error(`Vendored dependency is missing: ${redactRepoUrl(repoUrl)}`, {
        cause: error,
      });
    }
    throw error;
  }
  if (withoutGit) await rejectLinkedMetadata(join(fullPath, VENDOR_GIT_DIR));
  else await verifyVendoredGitRepository(fullPath, entry.commit);
  onRead?.();
  const integrity = await makeOnce(`hash ${fullPath}`, () => hashVendorRepository(fullPath));
  if (integrity !== entry.integrity) {
    throw new Error(
      `Vendored dependency contents do not match the manifest: ${redactRepoUrl(repoUrl)}`
    );
  }
  return fullPath;
}
