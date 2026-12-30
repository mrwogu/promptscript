import {
  writeFile,
  readFile,
  readdir,
  mkdtemp,
  rm,
  rename,
  chmod,
  lstat,
  stat,
  cp,
  mkdir,
  realpath,
} from 'node:fs/promises';
import { resolve, join, basename, dirname, relative, isAbsolute, sep } from 'node:path';
import { existsSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import type { Ora } from 'ora';
import { stringify as stringifyYaml } from 'yaml';
import { parseYaml } from '../utils/yaml.js';
import { maskLongFences } from '@promptscript/parser';
import type { SkillsAddOptions, SkillsRemoveOptions, SkillsUpdateOptions } from '../types.js';
import { loadConfig, findConfigFile, loadEffectiveConfig } from '../config/loader.js';
import { hideLogin } from '../utils/login-in-path.js';
import { createSpinner, ConsoleOutput } from '../output/console.js';
import type { Lockfile, LockfileDependency } from '@promptscript/core';
import {
  LOCKFILE_VERSION,
  assertVersionPlace,
  isValidLockfile,
  splitImportVersion,
} from '@promptscript/core';
import { LOCKFILE_PATH, resolveRemoteDependency } from './lock.js';
import { acquireProjectLock, type ProjectLock } from '../utils/project-lock.js';
import { collectRemoteImports, type RemoteImport } from './lock-scanner.js';
import { openLockfile, restoreGitUrls } from '../utils/lock-credentials.js';
import {
  PENDING_INTEGRITY,
  refreshManagedSkillOwnerIntegrity,
} from '../utils/skill-lock-integrity.js';
import {
  assertWriteStaysInProject,
  validateSkillFrontmatter,
  formatSkillValidationIssues,
  hashContent,
  isRealPathInside,
  hasUnsafePathParts,
  shownRefusedUrl,
  createGitRegistry,
  repositoryKey,
  lockRepositoryUrl,
  findLockedDependency,
  type LockConflictHandler,
  type SkillValidationIssue,
  redactRepoUrl,
  stripUrlCredentials,
  redactUrl,
  stripLockfileCredentials,
} from '@promptscript/resolver';
import { readImports, type ImportSpan } from '../utils/use-imports.js';
import { resolveProjectPath } from '../utils/project-config.js';

/**
 * Pattern to match remote source strings.
 * Accepts `github.com/owner/repo` or `github.com/owner/repo/path/to/SKILL.md`.
 * Rejects local paths starting with `./` or `../`.
 */
const REMOTE_SOURCE_PATTERN = /^[a-zA-Z0-9][\w.-]*\.[a-zA-Z]{2,}\/.+/;

/**
 * Directory where `prs skills add --copy` installs local skills, matching the
 * resolver's local auto-discovery path.
 */
const MANAGED_SKILLS_DIR = join('.promptscript', 'skills');

/**
 * Valid `@use` relative path, mirroring the parser's RelativePath token.
 * Paths containing spaces, `@`, or other characters outside this set cannot
 * be referenced in a `.prs` file at all.
 */
const USE_PATH_PATTERN = /^\.{1,2}\/[a-zA-Z0-9_/.-]+$/;

/**
 * Expand a leading `~` to the user's home directory.
 */
export function expandHomePath(input: string): string {
  if (input === '~') return homedir();
  if (input.startsWith('~/') || input.startsWith('~\\')) {
    return join(homedir(), input.slice(2));
  }
  return input;
}

/**
 * Decide whether a skill source refers to a local path rather than a remote
 * repository. Explicit local prefixes win, a remote-looking pattern wins over
 * a coincidentally same-named local directory, and anything else that exists
 * on disk is treated as local so bare relative paths work.
 */
export function isLocalSkillSource(source: string): boolean {
  const trimmed = source.trim();
  if (trimmed.length === 0) return false;
  if (trimmed.startsWith('~')) {
    return trimmed === '~' || trimmed.slice(1, 2) === '/' || trimmed.slice(1, 2) === '\\';
  }
  if (trimmed.startsWith('/') || trimmed.startsWith('\\')) return true;
  if (/^[a-zA-Z]:[\\/]/.test(trimmed)) return true;
  if (trimmed.startsWith('./') || trimmed.startsWith('.\\')) return true;
  if (trimmed.startsWith('../') || trimmed.startsWith('..\\')) return true;
  if (REMOTE_SOURCE_PATTERN.test(trimmed)) return false;
  return existsSync(resolve(process.cwd(), expandHomePath(trimmed)));
}

/**
 * Compute the `@use` path for a skill directory, relative to the directory
 * holding the entry `.prs` file. Always starts with `./` or `../` so the
 * parser classifies it as a relative path and the resolver resolves it
 * against the entry file (not the project root).
 */
export function toUsePath(entryDir: string, skillDir: string): string {
  const rel = relative(entryDir, skillDir).split(sep).join('/');
  return rel.startsWith('..') ? rel : `./${rel}`;
}

interface ParsedSkillSource {
  path: string;
  version: string;
}

function parseSkillSource(source: string): ParsedSkillSource {
  assertVersionPlace(source);
  const { path, version } = splitImportVersion(source);
  if (version === '') {
    throw new Error('Invalid source: Version after @ cannot be empty.');
  }
  return { path, version: version ?? 'latest' };
}

function toDependencyPin(dependency: LockfileDependency): LockfileDependency {
  return {
    version: dependency.version,
    commit: dependency.commit,
    integrity: dependency.integrity,
  };
}

function resolveSkillDependency(
  repoUrl: string,
  requestedVersions: string[],
  existing: LockfileDependency | undefined,
  forceUpdate: boolean,
  gitUrl: string | undefined,
  timeout: number | undefined = undefined
): Promise<LockfileDependency> {
  return gitUrl
    ? resolveRemoteDependency(
        repoUrl,
        requestedVersions,
        existing,
        forceUpdate,
        gitUrl,
        undefined,
        {
          timeout,
        }
      )
    : resolveRemoteDependency(
        repoUrl,
        requestedVersions,
        existing,
        forceUpdate,
        undefined,
        undefined,
        { timeout }
      );
}

function isSkillMetadataEntry(key: string, dependency: LockfileDependency): boolean {
  return dependency.source === 'md' && !key.includes('://');
}

function findSkillOwnerEntry(
  lockfile: Lockfile,
  repoUrl: string,
  onConflict: LockConflictHandler
): [string, LockfileDependency] | undefined {
  const owners = Object.entries(lockfile.dependencies).filter(
    ([, dependency]) => dependency.skills !== undefined
  );
  return findLockedDependency(Object.fromEntries(owners), repoUrl, { onConflict });
}

/**
 * The entries of the repository that a skill is pinned with. When other ways to
 * write the URL have different pins, none of them is taken: each keeps its own,
 * and only what asks for this very URL has to fit the skill.
 */
function findSkillRepository(
  lockfile: Lockfile,
  repoUrl: string
): {
  ownerEntry: [string, LockfileDependency] | undefined;
  existingRepoEntry: [string, LockfileDependency] | undefined;
  sharesPin: (url: string) => boolean;
} {
  // The lookups find nothing then, instead of stopping the command
  const onConflict = (): void => undefined;
  const pins = Object.entries(lockfile.dependencies)
    .filter(([key]) => repositoryKey(key) === repositoryKey(repoUrl))
    .map(([, { version, commit }]) => `${version} ${commit}`);
  const nameOf = new Set(pins).size > 1 ? lockRepositoryUrl : repositoryKey;
  return {
    ownerEntry: findSkillOwnerEntry(lockfile, repoUrl, onConflict),
    existingRepoEntry: findLockedDependency(lockfile.dependencies, repoUrl, { onConflict }),
    sharesPin: (url) => nameOf(url) === nameOf(repoUrl),
  };
}

async function collectProjectRemoteImports(entryFile?: string): Promise<RemoteImport[]> {
  const configFile = findConfigFile();
  // The effective config is loaded first: it refuses a host that is not trusted
  if (configFile) await loadEffectiveConfig();
  const config = configFile ? await loadConfig() : undefined;
  const projectRoot = process.cwd();
  const entryFiles = new Set<string>();
  if (entryFile) {
    entryFiles.add(resolveProjectPath(projectRoot, entryFile));
  }
  if (config) {
    if (config.input?.entry) {
      entryFiles.add(resolveProjectPath(projectRoot, config.input.entry));
    }
    for (const build of Object.values(config.builds ?? {})) {
      if (build.entry) {
        entryFiles.add(resolveProjectPath(projectRoot, build.entry));
      }
    }
    const defaultEntry = resolve(projectRoot, '.promptscript/project.prs');
    if (!config.input?.entry && (existsSync(defaultEntry) || entryFiles.size === 0)) {
      entryFiles.add(defaultEntry);
    }
  } else if (!entryFile) {
    const defaultEntry = resolve(projectRoot, '.promptscript/project.prs');
    if (existsSync(defaultEntry)) {
      entryFiles.add(defaultEntry);
    } else {
      const promptscriptDir = resolve(projectRoot, '.promptscript');
      if (existsSync(promptscriptDir)) {
        const entries = await readdir(promptscriptDir);
        const prsFiles = entries.filter((entry) => entry.endsWith('.prs'));
        if (prsFiles.length === 1) {
          entryFiles.add(resolve(promptscriptDir, prsFiles[0]!));
        }
      }
    }
  }

  const imports: RemoteImport[] = [];
  for (const projectEntry of entryFiles) {
    imports.push(
      ...(await collectRemoteImports(projectEntry, {
        localPath: resolve(projectRoot, '.promptscript'),
        registries: config?.registries,
        strict: true,
        deduplicate: false,
        includeLocations: true,
      }))
    );
  }

  return imports.filter(
    (remoteImport, index) =>
      imports.findIndex(
        (candidate) =>
          candidate.repoUrl === remoteImport.repoUrl &&
          candidate.path === remoteImport.path &&
          candidate.version === remoteImport.version &&
          candidate.rawSource === remoteImport.rawSource &&
          candidate.sourceFile === remoteImport.sourceFile &&
          candidate.sourceLine === remoteImport.sourceLine
      ) === index
  );
}

/**
 * Normalize a user-provided skill source so the internal representation is
 * canonical (no scheme, no `.git` suffix, no SSH form, no trailing slash).
 *
 * Accepts:
 *   - `https://github.com/owner/repo/path`
 *   - `http://github.com/owner/repo/path`
 *   - `git@github.com:owner/repo.git`
 *   - `github.com/owner/repo/path`
 *
 * Returns the trimmed value when nothing matches, so downstream validation
 * still produces a deterministic error.
 */
export function normalizeSkillSource(input: string): string {
  let source = input.trim();
  if (source.length === 0) return source;

  // SSH form: git@host:owner/repo[.git]
  const sshMatch = source.match(/^git@([^:]+):(.+)$/);
  if (sshMatch) {
    source = `${sshMatch[1]}/${sshMatch[2]}`;
  } else {
    source = source.replace(/^https?:\/\//i, '');
  }

  source = source.replace(/\.git(?=\/|@|$)/i, '');
  while (source.endsWith('/')) {
    source = source.slice(0, -1);
  }
  return source;
}

function extractSshCloneUrl(input: string): string | undefined {
  const match = input.trim().match(/^git@([^:]+):([^/]+)\/([^/@]+)/);
  if (!match) {
    return undefined;
  }
  const repo = match[3]!.replace(/\.git$/i, '');
  return `git@${match[1]}:${match[2]}/${repo}.git`;
}

/**
 * Extract the sub-path inside the repo from a normalized source.
 * `github.com/owner/repo/foo/bar/SKILL.md` -> `foo/bar/SKILL.md`
 * `github.com/owner/repo` -> ''
 */
function extractSubPath(source: string): string {
  const parts = parseSkillSource(source)
    .path.replace(/^https?:\/\//, '')
    .split('/');
  return parts.length > 3 ? parts.slice(3).join('/') : '';
}

function extractSkillFilePath(source: string): string {
  const subPath = extractSubPath(source);
  if (!subPath) return 'SKILL.md';
  return subPath.toLowerCase().endsWith('.md') ? subPath : `${subPath}/SKILL.md`;
}

function getRemoteSkillDiagnosticPath(source: string): string {
  const sourcePath = parseSkillSource(source).path.replace(/^https?:\/\//i, '');
  return sourcePath.toLowerCase().endsWith('.md') ? sourcePath : `${sourcePath}/SKILL.md`;
}

/**
 * Derive the on-disk skill folder name from a source path. Skills are written
 * to `<format-dir>/skills/<name>/SKILL.md` where `<name>` is the basename of
 * the SKILL.md's parent directory (matching the Agent Skills spec - the
 * frontmatter `name` MUST match this directory).
 *
 */
function deriveSkillFolderName(source: string): string {
  const subPath = extractSubPath(source);
  if (!subPath) return basename(parseSkillSource(source).path);
  if (!subPath.toLowerCase().endsWith('.md')) return basename(subPath);
  const parent = dirname(subPath);
  if (parent === '.' || parent === '') return basename(parseSkillSource(source).path);
  return basename(parent);
}

/**
 * Collect skill folder names already in use by other md-sourced entries in
 * the lockfile. Used to detect collisions (two skills resolving to the same
 * `<format>/skills/<name>/` directory).
 */
function collectExistingSkillNames(lockfile: Lockfile, exclude?: string): Set<string> {
  const names = new Set<string>();
  for (const [key, dep] of Object.entries(lockfile.dependencies)) {
    if (!isSkillMetadataEntry(key, dep)) continue;
    if (exclude && key === exclude) continue;
    const name = deriveSkillFolderName(key);
    if (name) names.add(name);
  }
  return names;
}

/**
 * Result of fetching and validating a remote SKILL.md.
 */
interface FetchedSkill {
  /** Raw file content as read from the cloned repo */
  content: string;
  /** SRI integrity hash (`sha256-<hex>`) of the content */
  integrity: string;
  /** Frontmatter validation issues (errors + warnings) */
  issues: SkillValidationIssue[];
  /** True when no errors were reported */
  valid: boolean;
}

/**
 * Fetch a single SKILL.md from a remote source by performing a shallow clone
 * into an OS tmp directory, then validate its frontmatter and compute the
 * content integrity hash. Always cleans up the temp clone, even on error.
 *
 * Repository-root imports validate `<repo>/SKILL.md`.
 */
async function fetchAndValidateRemoteSkill(
  source: string,
  options: {
    commit: string;
    existingNames: ReadonlySet<string>;
    gitUrl?: string;
    validateFrontmatter: boolean;
    version: string;
  }
): Promise<FetchedSkill> {
  const skillFilePath = extractSkillFilePath(source);

  const repoUrl = options.gitUrl ?? extractRepoUrl(source);
  const tmp = await mkdtemp(join(tmpdir(), 'prs-skill-validate-'));
  const repoName = basename(parseSkillSource(source).path.split('/')[2]!);
  const cloneDir = !skillFilePath.includes('/') ? join(tmp, repoName) : tmp;
  try {
    const gitRegistry = createGitRegistry({
      url: repoUrl,
    });
    const cloneRef =
      options.version === 'latest' || /^[0-9a-f]{40}$/i.test(options.version)
        ? undefined
        : options.version;
    // Partial sparse clone limited to the skill's own directory - avoids
    // pulling the whole repository for one skill in a monorepo (see issue
    // #455). Directory sources use the sub-path itself as the cone; explicit
    // .md sources use the file's parent directory.
    const subPath = extractSubPath(source);
    const isMdSource = subPath.toLowerCase().endsWith('.md');
    const coneCandidate = isMdSource ? subPath.slice(0, subPath.lastIndexOf('/')) : subPath;
    const sparseCone = coneCandidate.length > 0 ? coneCandidate : undefined;
    await gitRegistry.cloneAtTag(repoUrl, cloneRef, cloneDir, undefined, sparseCone);
    await gitRegistry.checkoutCommit(cloneDir, options.commit);

    if (!subPath.toLowerCase().endsWith('.md') && existsSync(join(cloneDir, `${subPath}.prs`))) {
      return {
        content: '',
        integrity: '',
        valid: false,
        issues: [
          {
            severity: 'error',
            code: 'SK000',
            message: `Path '${subPath}' resolves to PromptScript source '${subPath}.prs', not a SKILL.md directory.`,
          },
        ],
      };
    }

    const filePath = join(cloneDir, skillFilePath);
    const refused = (message: string): FetchedSkill => ({
      content: '',
      integrity: '',
      valid: false,
      issues: [{ severity: 'error', code: 'SK000', message }],
    });
    const missing = `File '${skillFilePath}' does not exist in ${redactRepoUrl(repoUrl)} at ${options.version}.`;
    // A link of the clone must not lead the read to a file which is not of the repository.
    if (!(await isRealPathInside(filePath, cloneDir))) {
      return refused(
        existsSync(filePath)
          ? `File '${skillFilePath}' is not a file of ${redactRepoUrl(repoUrl)}.`
          : missing
      );
    }
    let content: string;
    try {
      content = await readFile(filePath, 'utf-8');
    } catch {
      return refused(missing);
    }
    const integrity = hashContent(Buffer.from(content, 'utf-8'));
    if (!options.validateFrontmatter) {
      return { content, integrity, valid: true, issues: [] };
    }
    const result = validateSkillFrontmatter(content, {
      filePath,
      existingNames: options.existingNames,
    });
    const diagnosticPath = getRemoteSkillDiagnosticPath(source);
    const remoteSkillDir = dirname(diagnosticPath);
    // Issues without a location (e.g. SK051 for a missing reference) embed the
    // tmp clone path in the message text, so rewrite it to the remote path.
    // On Windows the message may use either separator, so match both.
    const cloneSkillDir = dirname(filePath);
    const issues = result.issues.map((issue) => {
      const message = issue.message
        .replaceAll(cloneSkillDir, remoteSkillDir)
        .replaceAll(cloneSkillDir.replaceAll('\\', '/'), remoteSkillDir);
      if (issue.location) {
        return { ...issue, message, location: { ...issue.location, file: diagnosticPath } };
      }
      return { ...issue, message };
    });
    return { content, integrity, valid: result.valid, issues };
  } finally {
    await rm(tmp, { recursive: true, force: true }).catch(() => {
      // best-effort cleanup
    });
  }
}

/**
 * Print validation issues to the console, grouped by severity.
 */
function printValidationIssues(issues: readonly SkillValidationIssue[]): void {
  if (issues.length === 0) return;
  ConsoleOutput.newline();
  const formatted = formatSkillValidationIssues(issues);
  for (const line of formatted.split('\n')) {
    if (line.includes('✗')) {
      ConsoleOutput.error(line);
    } else {
      ConsoleOutput.warn(line);
    }
  }
}

/**
 * Directives that appear in the header section of a `.prs` file.
 * The `@use` insertion point is calculated as the line after the last
 * occurrence of any of these directives.
 */
const HEADER_DIRECTIVES = ['@use ', '@inherit ', '@meta '];
const SKILLS_ADD_LOCK_PATH = '.promptscript-skills-add.lock';

function getErrorCode(error: unknown): string | undefined {
  if (error instanceof Error && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    return typeof code === 'string' ? code : undefined;
  }
  return undefined;
}

async function acquireSkillsAddLock(): Promise<ProjectLock> {
  return acquireProjectLock(
    resolve(SKILLS_ADD_LOCK_PATH),
    'Another "prs skills add" is already running for this project. Try again after it finishes.'
  );
}

/**
 * Extract the base repository URL from a skill source path.
 * Takes the first 3 path segments (host/owner/repo) and prefixes with https://.
 *
 * Examples:
 *   `github.com/owner/repo/skills/name` → `https://github.com/owner/repo`
 *   `github.com/owner/repo/path/to/skill` → `https://github.com/owner/repo`
 */
function extractRepoUrl(source: string): string {
  const { path } = parseSkillSource(source);
  if (hasUnsafePathParts(stripUrlCredentials(path))) {
    throw new Error(
      `Invalid source: "${refusedSource(source)}". Path traversal segments are not allowed.`
    );
  }
  const parts = path.replace(/^https?:\/\//, '').split('/');
  if (parts.length >= 3) {
    return `https://${parts[0]}/${parts[1]}/${parts[2]}`;
  }
  return `https://${source}`;
}

/** A caught value for the terminal, without URL credentials. */
function errorText(error: unknown): string {
  return redactUrl(error instanceof Error ? error.message : String(error));
}

/** A `@use` line for the terminal, its import path without URL credentials. */
function redactLine(line: string): string {
  return line.split(' ').map(redactRepoUrl).join(' ');
}

/**
 * A refused source for a message. Only `host/path`, with a version or without, is sure to
 * hold no user part. A number after `:` with an `@` behind it may be a user part instead of a
 * port, and so may all before an `@` in a URL with a scheme.
 */
function refusedSource(source: string): string {
  // A name which starts with `@` has nothing before it.
  if (/^@[^@:?#]*$/.test(source)) return source;
  const host = /^(?:https?:\/\/)?([^/@:?#\\]+)(?::\d+)?\/[^?#]*$/i.exec(source)?.[1];
  const address =
    /^(?:https?:\/\/)?[^/@:]*:\d[^@]*@/i.test(source) ||
    (/^https?:\/\//i.test(source) && /@[^@]*\//.test(source));
  const userPart =
    /(?<!\/)@[^@]*\//.test(source) || /\/@(?:localhost(?![^/:])|\[|[^/@]*(?:\.|:\d))/i.test(source);
  return host?.includes('.') && !address && !userPart
    ? redactRepoUrl(source)
    : shownRefusedUrl(source);
}

/**
 * Validate that a source string is a remote reference (not a local path).
 * Returns an error message string on failure, or `undefined` on success.
 */
function validateRemoteSource(source: string): string | undefined {
  if (source.startsWith('./') || source.startsWith('../')) {
    return 'Local paths are not supported. Use a remote source (e.g., github.com/owner/repo/path/SKILL.md)';
  }
  const shown = refusedSource(source);
  if (!REMOTE_SOURCE_PATTERN.test(source)) {
    return `Invalid source: "${shown}". Expected a remote path (e.g., github.com/owner/repo/path/SKILL.md)`;
  }
  const sourcePath = parseSkillSource(source).path;
  if (sourcePath.split('/').length < 4) {
    return `Invalid source: "${shown}". Include the path to a skill file or directory inside the repository.`;
  }
  const pathSegments = sourcePath.replace(/\\/g, '/').split('/').slice(1);
  const unsafe = hasUnsafePathParts(stripUrlCredentials(sourcePath));
  if (unsafe || pathSegments.some((segment) => segment === '.' || segment === '..')) {
    return `Invalid source: "${shown}". Path traversal segments are not allowed.`;
  }

  // Reject GitHub-style web URLs that include a tree/<ref> or blob/<ref>
  // segment immediately after host/owner/repo. These come from copying
  // a URL out of a browser and they are not valid repository paths.
  const parts = shown.split('/');
  if (parts.length > 4 && (parts[3] === 'tree' || parts[3] === 'blob')) {
    const kind = parts[3];
    const ref = parts[4] ?? '<ref>';
    const stripped = [...parts.slice(0, 3), ...parts.slice(5)].join('/').replace(/\/$/, '');
    const example = stripped.length > 0 ? stripped : parts.slice(0, 3).join('/');
    return `Invalid source: "${shown}". Drop the "${kind}/${ref}" segment copied from the GitHub web UI (use "${example}" instead).`;
  }

  return undefined;
}

/**
 * Resolve the target `.prs` file to modify.
 *
 * Priority:
 * 1. `--file` flag
 * 2. `input.entry` from config
 * 3. Single `.prs` file in `.promptscript/`
 */
async function resolveEntryFile(fileFlag?: string): Promise<string> {
  // 1. Explicit flag
  if (fileFlag) {
    const resolved = resolveProjectPath(process.cwd(), fileFlag);
    if (!existsSync(resolved)) {
      throw new Error(`File not found: ${resolved}`);
    }
    return resolved;
  }

  // 2. Config entry
  const configFile = findConfigFile();
  if (configFile) {
    const config = await loadConfig();
    if (config.input?.entry) {
      const entryPath = resolveProjectPath(process.cwd(), config.input.entry);
      if (existsSync(entryPath)) {
        return entryPath;
      }
    }
  }

  // 3. Scan .promptscript/ for a single .prs file
  const promptscriptDir = resolve('.promptscript');
  if (existsSync(promptscriptDir)) {
    const entries = await readdir(promptscriptDir);
    const prsFiles = entries.filter((f) => f.endsWith('.prs'));
    if (prsFiles.length === 1) {
      return resolve(promptscriptDir, prsFiles[0]!);
    }
    if (prsFiles.length > 1) {
      // Check for project.prs as default
      if (prsFiles.includes('project.prs')) {
        return resolve(promptscriptDir, 'project.prs');
      }
      throw new Error(
        `Multiple .prs files found in .promptscript/. Use --file to specify which one.`
      );
    }
  }

  throw new Error('No .prs file found. Use --file to specify the target file, or run: prs init');
}

/**
 * Find the insertion point for a new `@use` directive.
 * Returns the line index (0-based) where the new line should be inserted.
 * An import of several lines that starts above that line is not split.
 *
 * Strategy: Find the last line that starts with a header directive
 * (`@use`, `@inherit`, `@meta {`, or the closing `}` of a `@meta` block),
 * and insert after it.
 */
function findInsertionPoint(entryLines: string[]): number {
  // Pairs of backslashes are blanked, so that only a lone one escapes a quote.
  const code = maskLongFences(entryLines.join('\n')).replaceAll('\\\\', '  ');
  const lines = code.split('\n');
  let lastDirectiveLine = -1;
  let metaBraceDepth = 0;
  let inString = false;
  let inTripleString = false;

  const braceDelta = (line: string): number => {
    let depth = 0;
    for (let index = 0; index < line.length; index++) {
      if (!inString && line.slice(index, index + 3) === '"""') {
        inTripleString = !inTripleString;
        index += 2;
        continue;
      }
      if (inTripleString) {
        continue;
      }
      if (line[index] === '"' && line[index - 1] !== '\\') {
        inString = !inString;
        continue;
      }
      if (!inString) {
        if (line[index] === '#' || line.slice(index, index + 2) === '//') {
          break;
        }
        if (line[index] === '{') depth++;
        if (line[index] === '}') depth--;
      }
    }
    return depth;
  };

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i]!.trim();
    if (trimmed === '' || trimmed.startsWith('#') || trimmed.startsWith('//')) {
      continue;
    }

    if (/^@meta(?:\s|\{|$)/.test(trimmed)) {
      lastDirectiveLine = i;
      metaBraceDepth = braceDelta(trimmed);
      continue;
    }

    if (metaBraceDepth > 0) {
      metaBraceDepth += braceDelta(trimmed);
      lastDirectiveLine = i;
      continue;
    }

    if (HEADER_DIRECTIVES.some((directive) => trimmed.startsWith(directive))) {
      lastDirectiveLine = i;
      continue;
    }

    break;
  }

  // Insert after the last directive line.
  // If no directives found, insert at line 0.
  return lastDirectiveLine + 1;
}

/**
 * Add an import line after the header of the entry file, with the line ends of
 * the file. A block that opens where the header ends moves to its own line.
 */
function insertImport(lines: string[], newLine: string): void {
  // A byte order mark stays first, also when the import goes above the first line.
  const bom = lines[0]!.startsWith('\uFEFF') ? '\uFEFF' : '';
  lines[0] = lines[0]!.slice(bom.length);
  spliceImport(lines, newLine);
  lines[0] = bom + lines[0];
}

function spliceImport(lines: string[], newLine: string): void {
  const content = lines.join('\n');
  const { uses, header } = readImports(content, 'entry.prs');
  const eol = content.includes('\r\n') ? '\r' : '';
  if (!header) {
    // A file that does not parse is read line by line.
    const index = header === undefined ? afterImports(content, findInsertionPoint(lines), uses) : 0;
    insertLine(lines, index, newLine, eol);
    return;
  }

  const last = lineOf(content, header);
  const line = lines[last]!;
  const column = header - content.lastIndexOf('\n', header - 1) - 1;
  const rest = line.slice(column).trimStart();
  if (rest === '' || rest.startsWith('#')) {
    insertLine(lines, last + 1, newLine, eol);
    return;
  }
  lines.splice(last, 1, line.slice(0, column).trimEnd() + eol, newLine + eol, rest);
}

function insertLine(lines: string[], index: number, newLine: string, eol: string): void {
  // The last line has no line end of its own until another one follows it.
  if (eol && index === lines.length) lines[index - 1] += eol;
  lines.splice(index, 0, index < lines.length ? newLine + eol : newLine);
}

/** Move a line index that falls inside an import after its last line. */
function afterImports(content: string, lineIndex: number, spans: readonly ImportSpan[]): number {
  let index = lineIndex;
  for (const span of spans) {
    if (lineOf(content, span.start) < index) {
      index = Math.max(index, lineOf(content, span.end) + 1);
    }
  }
  return index;
}

/** Index of the line that holds `offset`. */
function lineOf(content: string, offset: number): number {
  return content.slice(0, offset).split('\n').length - 1;
}

/**
 * Cut an import out of the entry file, with its whole lines when nothing but a
 * comment shares them.
 */
function removeImport(content: string, { start, end }: ImportSpan): string {
  const lineStart = content.lastIndexOf('\n', start - 1) + 1;
  const newline = content.indexOf('\n', end);
  const rest = content.slice(end, newline < 0 ? content.length : newline).trim();
  const alone = content.slice(lineStart, start).trim() === '' && /^(#|$)/.test(rest);
  if (!alone) return content.slice(0, start) + content.slice(end);
  const lines = content.split('\n');
  const first = lineOf(content, start);
  lines.splice(first, lineOf(content, end) - first + 1);
  const kept = lines.join('\n');
  // The first line may have held the byte order mark.
  return content.startsWith('\uFEFF') && first === 0 ? `\uFEFF${kept}` : kept;
}

/**
 * Load the lockfile from disk.
 */
async function readLockfileContent(): Promise<string> {
  return readFile(LOCKFILE_PATH, 'utf-8');
}

async function loadLockfile(
  rawContent?: string,
  onConflict?: LockConflictHandler
): Promise<Lockfile> {
  const defaultLockfile: Lockfile = { version: LOCKFILE_VERSION, dependencies: {} };
  if (rawContent === undefined && !existsSync(LOCKFILE_PATH)) {
    return defaultLockfile;
  }
  let parsed: unknown;
  try {
    const raw = rawContent ?? (await readLockfileContent());
    parsed = parseYaml(raw, { maxAliasCount: 100 });
  } catch (error) {
    throw new Error(
      `Cannot read ${LOCKFILE_PATH}: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error }
    );
  }
  if (!isValidLockfile(parsed)) {
    throw new Error(`Invalid ${LOCKFILE_PATH}. Run "prs lock" to regenerate it.`);
  }
  const lockfile = openLockfile(parsed, undefined, onConflict);
  // A fallback URL is a clone URL, so it needs the credentials of the config.
  if (Object.values(lockfile.dependencies).some((dependency) => dependency.gitUrl)) {
    // With the user config, which can name the fallback URL too
    const config = findConfigFile() ? await loadEffectiveConfig() : undefined;
    if (config) restoreGitUrls(lockfile, config);
  }
  return lockfile;
}

/** Stop before an entry file is changed through a link out of the project. */
function assertEntryStaysInProject(entryFile: string, fileFlag?: string): void {
  // A file named with --file is the choice of the user
  if (!fileFlag) assertWriteStaysInProject(entryFile, process.cwd());
}

/** The lockfile as it goes to disk, without URL credentials. */
function lockfileText(lockfile: Lockfile): string {
  return stringifyYaml(stripLockfileCredentials(lockfile));
}

/**
 * Save the lockfile to disk.
 */
async function saveLockfile(lockfile: Lockfile): Promise<void> {
  await writeFile(LOCKFILE_PATH, lockfileText(lockfile), 'utf-8');
}

async function writeFileAtomically(filePath: string, content: string): Promise<void> {
  let originalMode: number | undefined;
  try {
    const details = await lstat(filePath);
    if (details.isSymbolicLink()) {
      throw new Error(
        `Refusing to replace symlink "${filePath}" during atomic write. Remove the symlink first or update its target directly.`
      );
    }
    originalMode = details.mode & 0o7777;
  } catch (error) {
    if (getErrorCode(error) !== 'ENOENT') {
      throw error;
    }
  }

  const temporaryDirectory = await mkdtemp(join(dirname(filePath), `.${basename(filePath)}-`));
  const temporaryFile = join(temporaryDirectory, basename(filePath));
  try {
    await writeFile(temporaryFile, content, 'utf-8');
    if (originalMode !== undefined) {
      await chmod(temporaryFile, originalMode);
    }
    await rename(temporaryFile, filePath);
  } finally {
    await rm(temporaryDirectory, { recursive: true, force: true }).catch(() => {
      // Best-effort cleanup must not hide the write error.
    });
  }
}

interface SkillsAddRollbackState {
  entryFile: string;
  originalEntryContent: string;
  updatedEntryContent: string;
  originalLockfileContent: string | undefined;
  updatedLockfileContent: string;
  entryWriteCompleted: boolean;
  lockfileWriteCompleted: boolean;
}

function isMissingFileError(error: unknown): boolean {
  return (
    error instanceof Error && 'code' in error && (error as { code?: unknown }).code === 'ENOENT'
  );
}

async function readLockfileForRollback(): Promise<string | undefined> {
  if (!existsSync(LOCKFILE_PATH)) {
    return undefined;
  }
  try {
    return await readLockfileContent();
  } catch (error) {
    if (isMissingFileError(error)) {
      return undefined;
    }
    throw error;
  }
}

async function assertFileUnchanged(
  filePath: string,
  originalContent: string | undefined
): Promise<void> {
  const currentContent =
    filePath === LOCKFILE_PATH
      ? await readLockfileForRollback()
      : await readFile(filePath, 'utf-8');
  if (currentContent !== originalContent) {
    throw new Error(
      `Cannot update ${filePath}: it changed during skills add; leaving current contents untouched`
    );
  }
}

async function rollbackFile(
  filePath: string,
  originalContent: string | undefined,
  updatedContent: string,
  writeCompleted: boolean
): Promise<Error | undefined> {
  if (!writeCompleted) {
    return undefined;
  }

  try {
    const currentContent =
      filePath === LOCKFILE_PATH
        ? await readLockfileForRollback()
        : await readFile(filePath, 'utf-8');
    if (currentContent === originalContent) {
      return undefined;
    }
    if (currentContent !== updatedContent) {
      throw new Error(
        `Cannot roll back ${filePath}: it changed during skills add; leaving current contents untouched`
      );
    }
    if (originalContent === undefined) {
      await rm(filePath, { force: true });
    } else {
      await writeFileAtomically(filePath, originalContent);
    }
    return undefined;
  } catch (error) {
    return error instanceof Error ? error : new Error(String(error));
  }
}

async function rollbackSkillsAdd(state: SkillsAddRollbackState): Promise<Error | undefined> {
  const rollbackErrors: Error[] = [];

  const entryRollbackError = await rollbackFile(
    state.entryFile,
    state.originalEntryContent,
    state.updatedEntryContent,
    state.entryWriteCompleted
  );
  if (entryRollbackError) {
    rollbackErrors.push(entryRollbackError);
  }

  const lockfileRollbackError = await rollbackFile(
    LOCKFILE_PATH,
    state.originalLockfileContent,
    state.updatedLockfileContent,
    state.lockfileWriteCompleted
  );
  if (lockfileRollbackError) {
    rollbackErrors.push(lockfileRollbackError);
  }

  if (rollbackErrors.length === 0) {
    return undefined;
  }

  return new Error(rollbackErrors.map((error) => error.message).join('; '));
}

/**
 * Result of a local-skill pipeline step: a value on success, or a
 * user-facing failure message plus an optional hint printed below it.
 */
type LocalSkillStep<T> = { ok: true; value: T } | { ok: false; message: string; hint?: string };

/** Report a failed pipeline step and set the error exit code. */
function failLocalSkillStep(spinner: Ora, step: { message: string; hint?: string }): void {
  spinner.fail(step.message);
  if (step.hint) {
    ConsoleOutput.error(step.hint);
  }
  process.exitCode = 1;
}

/**
 * Skill names installed under `.promptscript/skills/`, excluding the
 * directory being added (re-referencing the same directory is not a
 * collision).
 */
async function scanManagedSkillNames(managedRoot: string, skillDir: string): Promise<string[]> {
  if (!existsSync(managedRoot)) return [];
  const entries = await readdir(managedRoot, { withFileTypes: true });
  const names: string[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if (resolve(managedRoot, entry.name) === resolve(skillDir)) continue;
    names.push(entry.name);
  }
  return names;
}

/**
 * Skill names referenced by local `@use` lines in the entry file, excluding
 * paths that resolve to the directory being added.
 */
function collectLocalUseNames(
  usePaths: readonly string[],
  skillDir: string,
  entryDir: string
): string[] {
  const names: string[] = [];
  for (const usePath of usePaths) {
    if (!(usePath.startsWith('./') || usePath.startsWith('../'))) continue;
    const absUsePath = resolve(entryDir, usePath);
    const dir = usePath.endsWith('.md') ? dirname(absUsePath) : absUsePath;
    if (dir === resolve(skillDir)) continue;
    names.push(basename(dir));
  }
  return names;
}

/**
 * Collect names that already occupy a skill slot in this project:
 * lockfile markdown-sourced skills, directories under `.promptscript/skills/`,
 * and local `@use` references in the entry file.
 */
async function collectLocalExistingNames(
  lockfile: Lockfile,
  usePaths: readonly string[],
  skillDir: string,
  entryDir: string
): Promise<Set<string>> {
  const names = new Set(collectExistingSkillNames(lockfile));
  const managedRoot = resolve(process.cwd(), MANAGED_SKILLS_DIR);
  for (const name of await scanManagedSkillNames(managedRoot, skillDir)) {
    names.add(name);
  }
  for (const name of collectLocalUseNames(usePaths, skillDir, entryDir)) {
    names.add(name);
  }
  return names;
}

/** A classified local skill source: where the SKILL.md and its directory live. */
interface LocalSkillSourcePaths {
  skillMdPath: string;
  skillDir: string;
}

/**
 * Classify a local source path as a skill directory (or a SKILL.md file
 * inside one). Symlinked directories are rejected for in-place references
 * because the resolver skips them at compile time; `--copy` dereferences
 * them, so the link target is classified instead.
 */
async function classifyLocalSkillSource(
  expanded: string,
  copyRequested: boolean
): Promise<LocalSkillStep<LocalSkillSourcePaths>> {
  const absSource = resolve(process.cwd(), expanded);
  if (!existsSync(absSource)) {
    return { ok: false, message: `Path not found: ${expanded}` };
  }
  const lstatDetails = await lstat(absSource);
  if (lstatDetails.isSymbolicLink() && !copyRequested) {
    return {
      ok: false,
      message: 'Symbolic-linked skill directories are not supported',
      hint: 'The resolver skips symlinked directories at compile time. Use --copy to install the skill files.',
    };
  }
  // With --copy the link is dereferenced, so classify the link target.
  const details = lstatDetails.isSymbolicLink() ? await stat(absSource) : lstatDetails;
  if (details.isFile()) {
    if (!absSource.toLowerCase().endsWith('.md')) {
      return {
        ok: false,
        message: `Not a SKILL.md: ${expanded}`,
        hint: 'A local file source must be a SKILL.md, or the directory holding it.',
      };
    }
    return { ok: true, value: { skillMdPath: absSource, skillDir: dirname(absSource) } };
  }
  if (details.isDirectory()) {
    const skillMdPath = join(absSource, 'SKILL.md');
    if (!existsSync(skillMdPath)) {
      return {
        ok: false,
        message: `No SKILL.md found in: ${expanded}`,
        hint: 'A skill directory must contain a SKILL.md file.',
      };
    }
    return { ok: true, value: { skillMdPath, skillDir: absSource } };
  }
  return { ok: false, message: `Unsupported file type: ${expanded}` };
}

/** The planned `@use` path for a local skill and where a copy would land. */
interface LocalSkillUsePlan {
  usePath: string;
  managedDir: string;
  willCopy: boolean;
}

/**
 * Plan the `@use` path for a local skill. With `--copy` the skill is
 * installed into `.promptscript/skills/<name>`; otherwise it is referenced
 * where it lies, which requires it to stay inside the project root and to
 * produce a path the parser can express.
 */
function planLocalUsePath(
  skillDir: string,
  entryDir: string,
  copyRequested: boolean
): LocalSkillStep<LocalSkillUsePlan> {
  const skillName = basename(skillDir);
  const managedDir = resolve(process.cwd(), MANAGED_SKILLS_DIR, skillName);
  const sourceIsManaged = resolve(skillDir) === resolve(managedDir);
  const willCopy = copyRequested && !sourceIsManaged;

  if (willCopy) {
    return { ok: true, value: { usePath: toUsePath(entryDir, managedDir), managedDir, willCopy } };
  }
  // In-place references must stay inside the project root: the resolver's
  // loader rejects relative imports that escape it (path traversal guard).
  const relToRoot = relative(process.cwd(), skillDir);
  if (relToRoot.startsWith('..') || isAbsolute(relToRoot)) {
    return {
      ok: false,
      message: 'Skill is outside the project root',
      hint: `"${skillDir}" cannot be referenced in place because it lies outside the project root. Use --copy to install it into ${MANAGED_SKILLS_DIR}/.`,
    };
  }
  const usePath = toUsePath(entryDir, skillDir);
  if (!USE_PATH_PATTERN.test(usePath)) {
    return {
      ok: false,
      message: `Cannot reference this path in a .prs file: ${usePath}`,
      hint: '@use paths allow only letters, digits, underscores, hyphens, dots and slashes. Use --copy to install the skill under .promptscript/skills/, or rename the folder.',
    };
  }
  return { ok: true, value: { usePath, managedDir, willCopy } };
}

/**
 * Validate the local SKILL.md and report the outcome. Mirrors the remote
 * flow: errors (or warnings under --strict) fail the add, plain warnings are
 * printed and the add continues.
 */
function validateLocalSkillFrontmatter(
  options: SkillsAddOptions,
  skillMdPath: string,
  skillContent: string,
  existingNames: ReadonlySet<string>,
  usePath: string,
  spinner: Ora
): 'pass' | 'fail' {
  if (options.skipValidation) return 'pass';
  const result = validateSkillFrontmatter(skillContent, { filePath: skillMdPath, existingNames });
  const hasWarnings = result.issues.some((issue) => issue.severity === 'warning');
  if (!result.valid || (options.strict && hasWarnings)) {
    spinner.fail('SKILL.md failed validation');
    ConsoleOutput.error(usePath);
    printValidationIssues(result.issues);
    return 'fail';
  }
  if (hasWarnings) {
    spinner.warn('SKILL.md has validation warnings');
    printValidationIssues(result.issues);
    spinner.start('Adding skill...');
  }
  return 'pass';
}

/** The write plan for a local skill add. */
interface LocalSkillCommitPlan {
  entryFile: string;
  originalEntryContent: string;
  updatedEntryContent: string;
  willCopy: boolean;
  skillDir: string;
  managedDir: string;
}

/** Copy a skill folder with the content of its links, but without Git data. */
async function copySkillDir(source: string, target: string): Promise<void> {
  await cp(source, target, {
    recursive: true,
    dereference: true,
    filter: async (path) => {
      const [root, real] = await Promise.all([realpath(source), realpath(path)]);
      // Both, since a folder of Git data can itself be a link to another name
      return ![relative(root, real), relative(source, path)].some((below) =>
        below.split(sep).some(isGitDataName)
      );
    },
  });
}

function isGitDataName(name: string): boolean {
  return ['.git', '.promptscript-git'].includes(name.toLowerCase());
}

/**
 * Write a local skill add as one user-visible transaction: install the copy
 * (moving any replaced directory aside first), then write the entry file. On
 * any failure the partial copy is removed, a replaced directory is restored
 * from its backup, and the entry file is left untouched. The backup is
 * deleted only after every write succeeded.
 */
async function commitLocalSkillAdd(plan: LocalSkillCommitPlan, spinner: Ora): Promise<void> {
  spinner.text = plan.willCopy ? 'Copying skill...' : 'Adding skill...';
  let replacedBackupDir: string | undefined;
  let copyStarted = false;
  try {
    if (plan.willCopy) {
      await mkdir(dirname(plan.managedDir), { recursive: true });
      if (existsSync(plan.managedDir)) {
        // Reaching here means --force was given (the non-force refusal ran earlier).
        replacedBackupDir = `${plan.managedDir}.replaced-${process.pid}-${Date.now()}`;
        await rename(plan.managedDir, replacedBackupDir);
      }
      copyStarted = true;
      await copySkillDir(plan.skillDir, plan.managedDir);
    }
    await assertFileUnchanged(plan.entryFile, plan.originalEntryContent);
    await writeFileAtomically(plan.entryFile, plan.updatedEntryContent);
  } catch (error) {
    if (copyStarted) {
      await rm(plan.managedDir, { recursive: true, force: true }).catch(() => {
        // Best-effort cleanup must not hide the original error.
      });
    }
    if (replacedBackupDir) {
      await rename(replacedBackupDir, plan.managedDir).catch(() => {
        // Best-effort restore must not hide the original error.
      });
    }
    throw error;
  }
  if (replacedBackupDir) {
    await rm(replacedBackupDir, { recursive: true, force: true }).catch(() => {
      // Best-effort cleanup of the replaced skill directory.
    });
  }
}

/**
 * Check the skill name against already-installed names. Returns a refusal
 * message when the name is taken and `--force` was not given; with `--force`
 * the name is dropped from the validator's collision set instead.
 */
function checkSkillNameCollision(
  skillName: string,
  willCopy: boolean,
  force: boolean,
  existingNames: Set<string>
): string | undefined {
  if (existingNames.has(skillName) && willCopy && !force) {
    return `Skill "${skillName}" already exists in this project`;
  }
  if (force) {
    existingNames.delete(skillName);
  }
  return undefined;
}

/** Everything the later stages of a local skill add need. */
interface LocalSkillContext {
  skillMdPath: string;
  skillDir: string;
  skillName: string;
  entryFile: string;
  entryDir: string;
  originalEntryContent: string;
  usePath: string;
  managedDir: string;
  willCopy: boolean;
}

/**
 * Resolve and validate everything about a local skill add that can fail
 * before any write: the source path, the entry file, and the planned
 * `@use` path.
 */
async function prepareLocalSkillAdd(
  expanded: string,
  options: SkillsAddOptions
): Promise<LocalSkillStep<LocalSkillContext>> {
  const parsed = parseSkillSource(expanded);
  if (parsed.version !== 'latest') {
    return {
      ok: false,
      message: 'Versioned local paths are not supported',
      hint: 'Local skills are referenced in place, so there is no version to pin.',
    };
  }

  const classified = await classifyLocalSkillSource(expanded, options.copy === true);
  if (!classified.ok) {
    return classified;
  }
  const { skillDir, skillMdPath } = classified.value;

  const entryFile = await resolveEntryFile(options.file);
  const originalEntryContent = await readFile(entryFile, 'utf-8');

  const plan = planLocalUsePath(skillDir, dirname(entryFile), options.copy === true);
  if (!plan.ok) {
    return plan;
  }

  return {
    ok: true,
    value: {
      skillMdPath,
      skillDir,
      skillName: basename(skillDir),
      entryFile,
      entryDir: dirname(entryFile),
      originalEntryContent,
      usePath: plan.value.usePath,
      managedDir: plan.value.managedDir,
      willCopy: plan.value.willCopy,
    },
  };
}

/** Print the dry-run preview for a local skill add. */
function printLocalSkillDryRun(ctx: LocalSkillContext, newLine: string, spinner: Ora): void {
  spinner.succeed('Dry run — no files modified');
  ConsoleOutput.newline();
  ConsoleOutput.dryRun(`Would add to ${ctx.entryFile}:`);
  ConsoleOutput.dryRun(`  ${newLine}`);
  if (ctx.willCopy) {
    ConsoleOutput.dryRun(`Would copy ${ctx.skillDir} → ${ctx.managedDir}`);
  }
  ConsoleOutput.dryRun('No lockfile entry (local skills are not pinned)');
}

/** Print the success summary for a local skill add. */
function reportLocalSkillAdded(ctx: LocalSkillContext, newLine: string, spinner: Ora): void {
  spinner.succeed('Skill added');
  ConsoleOutput.newline();
  ConsoleOutput.success(`${newLine}  →  ${ctx.entryFile}`);
  if (ctx.willCopy) {
    ConsoleOutput.muted(`Copied into ${MANAGED_SKILLS_DIR}/${ctx.skillName}`);
  }
  ConsoleOutput.muted('Local skill - not recorded in the lockfile');
}

/** Report an aborted local skill add and set the error exit code. */
function reportLocalSkillError(error: unknown, spinner: Ora): void {
  spinner.fail('Failed to add skill');
  ConsoleOutput.error(errorText(error));
  process.exitCode = 1;
}

/**
 * Add a skill from a local directory (or a SKILL.md file inside one).
 *
 * Validates the SKILL.md frontmatter with the same rules as the remote flow,
 * then inserts a `@use <relative-path>` directive into the entry `.prs` file.
 * With `--copy` the directory is installed into `.promptscript/skills/<name>`
 * instead of being referenced where it lies. Local skills are not recorded in
 * `promptscript.lock`: there is no commit to pin and compile only requires
 * lock entries for remote imports.
 */
async function addLocalSkill(
  rawSource: string,
  options: SkillsAddOptions,
  spinner: Ora
): Promise<void> {
  let transactionLock: ProjectLock | undefined;

  try {
    if (!options.dryRun) {
      transactionLock = await acquireSkillsAddLock();
    }

    spinner.text = 'Resolving skill source...';
    const prepared = await prepareLocalSkillAdd(expandHomePath(rawSource.trim()), options);
    if (!prepared.ok) {
      failLocalSkillStep(spinner, prepared);
      return;
    }
    const ctx = prepared.value;

    const lines = ctx.originalEntryContent.split('\n');
    const { uses } = readImports(ctx.originalEntryContent, ctx.entryFile);
    const usePaths = uses.map((use) => use.path);
    const alreadyImported = usePaths.includes(ctx.usePath);
    if (alreadyImported) {
      spinner.warn(`Skill already imported: ${ctx.usePath}`);
      return;
    }

    const lockfile = await loadLockfile();
    const existingNames = await collectLocalExistingNames(
      lockfile,
      usePaths,
      ctx.skillDir,
      ctx.entryDir
    );
    const refusal = checkSkillNameCollision(
      ctx.skillName,
      ctx.willCopy,
      options.force === true,
      existingNames
    );
    if (refusal) {
      spinner.fail(refusal);
      ConsoleOutput.error('Use --force to replace it.');
      process.exitCode = 1;
      return;
    }

    spinner.text = options.skipValidation ? 'Reading SKILL.md...' : 'Validating SKILL.md...';
    const skillContent = await readFile(ctx.skillMdPath, 'utf-8');
    const validationOutcome = validateLocalSkillFrontmatter(
      options,
      ctx.skillMdPath,
      skillContent,
      existingNames,
      ctx.usePath,
      spinner
    );
    if (validationOutcome === 'fail') {
      process.exitCode = 1;
      return;
    }

    const newLine = `@use ${ctx.usePath}`;
    insertImport(lines, newLine);

    if (options.dryRun) {
      printLocalSkillDryRun(ctx, newLine, spinner);
      return;
    }

    assertEntryStaysInProject(ctx.entryFile, options.file);
    if (ctx.willCopy) {
      // --force replaces a skill folder which is a link, so only the folder around it counts
      const target = existsSync(ctx.managedDir) ? dirname(ctx.managedDir) : ctx.managedDir;
      assertWriteStaysInProject(target, process.cwd());
    }

    await commitLocalSkillAdd(
      {
        entryFile: ctx.entryFile,
        originalEntryContent: ctx.originalEntryContent,
        updatedEntryContent: lines.join('\n'),
        willCopy: ctx.willCopy,
        skillDir: ctx.skillDir,
        managedDir: ctx.managedDir,
      },
      spinner
    );

    reportLocalSkillAdded(ctx, newLine, spinner);
  } catch (error) {
    reportLocalSkillError(error, spinner);
  } finally {
    if (transactionLock) {
      await transactionLock.release();
    }
  }
}

/**
 * Add a skill to the project.
 *
 * Remote sources (the default): validates the remote path, resolves the
 * version, inserts `@use <source>`, and records the pin in
 * `promptscript.lock`.
 *
 * Local sources (paths starting with `./`, `../`, `~`, or an absolute path,
 * plus bare names that exist on disk): delegates to `addLocalSkill`, which
 * validates the on-disk SKILL.md and references it in place or copies it
 * into `.promptscript/skills/` with `--copy`.
 */
export async function skillsAddCommand(
  rawSource: string,
  options: SkillsAddOptions
): Promise<void> {
  const spinner = createSpinner('Adding skill...').start();
  let rollbackState: SkillsAddRollbackState | undefined;
  let transactionLock: ProjectLock | undefined;

  try {
    // Reject plain HTTP early (security): git over plaintext exposes the
    // repo to MITM. Always require HTTPS or SSH.
    if (/^http:\/\//i.test(rawSource.trim())) {
      spinner.fail('Plain HTTP sources are not allowed (security)');
      ConsoleOutput.error(
        'Use https:// or git@host:owner/repo. Cleartext git transport is rejected to prevent man-in-the-middle attacks.'
      );
      process.exitCode = 1;
      return;
    }

    // Local paths have their own flow: no clone, no lockfile entry.
    if (isLocalSkillSource(rawSource)) {
      await addLocalSkill(rawSource, options, spinner);
      return;
    }

    // Normalize the user-provided source before validating so we treat
    // `https://github.com/foo/bar`, `git@github.com:foo/bar.git`, and
    // `github.com/foo/bar` as the same logical identifier.
    const sshCloneUrl = extractSshCloneUrl(rawSource);
    const source = normalizeSkillSource(rawSource);

    // Validate source
    const sourceError = validateRemoteSource(source);
    if (sourceError) {
      spinner.fail(sourceError);
      process.exitCode = 1;
      return;
    }

    if (!options.dryRun) {
      transactionLock = await acquireSkillsAddLock();
    }

    // Resolve target file
    spinner.text = 'Resolving entry file...';
    const entryFile = await resolveEntryFile(options.file);
    if (!options.dryRun) assertEntryStaysInProject(entryFile, options.file);

    // Read the file
    const content = await readFile(entryFile, 'utf-8');
    const lines = content.split('\n');

    // Check if the skill is already imported
    const alreadyImported = readImports(content, entryFile).uses.some((use) => use.path === source);

    if (alreadyImported) {
      spinner.warn(`Skill already imported: ${redactRepoUrl(source)}`);
      return;
    }

    // Load lockfile early — we need it for collision detection AND to write
    // the new entry below.
    let originalLockfileContent: string | undefined;
    try {
      originalLockfileContent = await readLockfileForRollback();
    } catch (error) {
      throw new Error(
        `Cannot read ${LOCKFILE_PATH}: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error }
      );
    }
    const lockfile = await loadLockfile(originalLockfileContent);
    const parsedSource = parseSkillSource(source);
    const repoUrl = extractRepoUrl(source);
    const { ownerEntry, existingRepoEntry, sharesPin } = findSkillRepository(lockfile, repoUrl);
    const gitUrl = sshCloneUrl ?? ownerEntry?.[1].gitUrl ?? existingRepoEntry?.[1].gitUrl;
    const requestedVersions = [parsedSource.version];
    const repoSkills: string[] = [];
    for (const [key, dependency] of Object.entries(lockfile.dependencies)) {
      if (
        isSkillMetadataEntry(key, dependency) &&
        key !== source &&
        sharesPin(extractRepoUrl(key))
      ) {
        repoSkills.push(key);
        requestedVersions.push(parseSkillSource(key).version);
      }
    }
    const projectImports = await collectProjectRemoteImports(entryFile);
    for (const remoteImport of projectImports) {
      if (sharesPin(remoteImport.repoUrl)) {
        requestedVersions.push(remoteImport.version || 'latest');
      }
    }

    spinner.text = 'Resolving remote version...';
    const resolvedDependency = await resolveSkillDependency(
      repoUrl,
      requestedVersions,
      ownerEntry?.[1] ?? existingRepoEntry?.[1],
      false,
      gitUrl
    );
    const resolvedPin = toDependencyPin(resolvedDependency);

    spinner.text = options.skipValidation
      ? 'Fetching SKILL.md...'
      : 'Validating SKILL.md frontmatter...';
    const fetchedSkills = new Map<string, FetchedSkill>();
    for (const skillSource of [...repoSkills, source]) {
      let fetched: FetchedSkill;
      try {
        fetched = await fetchAndValidateRemoteSkill(skillSource, {
          commit: resolvedPin.commit,
          existingNames: collectExistingSkillNames(lockfile, skillSource),
          ...(gitUrl ? { gitUrl } : {}),
          validateFrontmatter: !options.skipValidation,
          version: resolvedPin.version,
        });
      } catch (err) {
        throw new Error(
          `Could not fetch SKILL.md for ${skillSource}: ${
            err instanceof Error ? err.message : String(err)
          }`,
          { cause: err }
        );
      }

      const hasErrors = !fetched.valid;
      const hasWarnings = fetched.issues.some((issue) => issue.severity === 'warning');
      if (hasErrors || (options.strict && hasWarnings)) {
        spinner.fail('SKILL.md failed validation');
        ConsoleOutput.error(redactRepoUrl(skillSource));
        printValidationIssues(fetched.issues);
        process.exitCode = 1;
        return;
      }
      if (hasWarnings) {
        spinner.warn(
          skillSource === source
            ? 'SKILL.md has validation warnings'
            : `${redactRepoUrl(skillSource)}: SKILL.md has validation warnings`
        );
        printValidationIssues(fetched.issues);
        spinner.start('Adding skill...');
      }
      fetchedSkills.set(skillSource, fetched);
    }
    const fetched = fetchedSkills.get(source)!;

    // Find insertion point and insert
    const newLine = `@use ${source}`;
    insertImport(lines, newLine);
    const updatedContent = lines.join('\n');

    // Build lock entry
    const lockEntry: LockfileDependency = {
      ...resolvedPin,
      integrity: fetched.integrity,
      source: 'md',
    };
    const fetchedAt = new Date().toISOString();
    for (const skillSource of repoSkills) {
      lockfile.dependencies[skillSource] = {
        ...resolvedPin,
        integrity: fetchedSkills.get(skillSource)!.integrity,
        source: 'md',
        fetchedAt,
      };
    }
    lockfile.dependencies[source] = { ...lockEntry, fetchedAt };
    if (ownerEntry && ownerEntry[0] !== repoUrl) {
      delete lockfile.dependencies[ownerEntry[0]];
    }
    lockfile.dependencies[repoUrl] = {
      ...resolvedPin,
      source: 'md',
      skills: [...repoSkills, source],
      ...(gitUrl ? { gitUrl } : {}),
    };
    refreshManagedSkillOwnerIntegrity(lockfile.dependencies);

    if (options.dryRun) {
      spinner.succeed('Dry run — no files modified');
      ConsoleOutput.newline();
      ConsoleOutput.dryRun(`Would add to ${entryFile}:`);
      ConsoleOutput.dryRun(`  ${redactLine(newLine)}`);
      ConsoleOutput.dryRun(`Would update ${LOCKFILE_PATH}`);
      return;
    }

    const updatedLockfileContent = lockfileText(lockfile);
    rollbackState = {
      entryFile,
      originalEntryContent: content,
      updatedEntryContent: updatedContent,
      originalLockfileContent,
      updatedLockfileContent,
      entryWriteCompleted: false,
      lockfileWriteCompleted: false,
    };

    // Write both files as one transaction from the user's perspective.
    await assertFileUnchanged(entryFile, content);
    await writeFileAtomically(entryFile, updatedContent);
    rollbackState.entryWriteCompleted = true;
    await assertFileUnchanged(LOCKFILE_PATH, originalLockfileContent);
    await writeFileAtomically(LOCKFILE_PATH, updatedLockfileContent);
    rollbackState.lockfileWriteCompleted = true;

    spinner.succeed('Skill added');
    ConsoleOutput.newline();
    ConsoleOutput.success(`${redactLine(newLine)}  →  ${entryFile}`);
    ConsoleOutput.muted(`Lockfile updated: ${LOCKFILE_PATH}`);
  } catch (error) {
    let reportedError = error instanceof Error ? error : new Error(String(error));
    if (rollbackState) {
      const rollbackError = await rollbackSkillsAdd(rollbackState);
      if (rollbackError) {
        reportedError = new Error(
          `${reportedError.message}; failed to roll back project files: ${rollbackError.message}`,
          { cause: reportedError }
        );
      }
    }
    spinner.fail('Failed to add skill');
    ConsoleOutput.error(redactUrl(reportedError.message));
    process.exitCode = 1;
  } finally {
    if (transactionLock) {
      await transactionLock.release();
    }
  }
}

/**
 * Remove a skill from the project.
 *
 * 1. Finds and removes the `@use` line matching the skill name
 * 2. Removes the corresponding lock entry
 */
export async function skillsRemoveCommand(
  name: string,
  options: SkillsRemoveOptions
): Promise<void> {
  const spinner = createSpinner('Removing skill...').start();

  try {
    // Resolve target file
    const entryFile = await resolveEntryFile();

    // Read the file
    const content = await readFile(entryFile, 'utf-8');
    const imports = readImports(content, entryFile);
    if (!imports.valid) {
      throw new Error(`Cannot remove a skill from invalid PromptScript: ${entryFile}`);
    }
    const matches = imports.uses
      .filter((use) => use.topLevel)
      .map((use) => ({ ...use, path: normalizeSkillSource(use.path) }))
      .filter((candidate) => candidate.path.includes(name));
    const exactMatches = matches.filter((candidate) => candidate.path === name);
    const uniquePartialMatches = [
      ...new Map(matches.map((candidate) => [candidate.path, candidate])).values(),
    ];
    const candidates = exactMatches.length > 0 ? [exactMatches[0]!] : uniquePartialMatches;

    if (candidates.length === 0) {
      spinner.fail(`Skill not found: ${hideLogin(name, name)}`);
      ConsoleOutput.muted('Use "prs skills list" to see available skills');
      process.exitCode = 1;
      return;
    }
    if (candidates.length > 1) {
      spinner.fail(`Multiple skills matched: ${hideLogin(name, name)}`);
      for (const candidate of candidates) {
        ConsoleOutput.muted(redactRepoUrl(candidate.path));
      }
      process.exitCode = 1;
      return;
    }

    const candidate = candidates[0]!;
    const removedLine = content.slice(candidate.start, candidate.end).trim();
    const removedPath = candidate.path;
    const lockfile = await loadLockfile();
    const projectImports = await collectProjectRemoteImports(entryFile);
    let lockfileChanged = false;
    let removedRepoUrl: string | undefined;
    let remainingRepoSkills: string[] | undefined;
    let hasOtherRepoImports = false;
    let hasSameImportRemaining = false;
    let ownerEntry: [string, LockfileDependency] | undefined;
    if (REMOTE_SOURCE_PATTERN.test(removedPath)) {
      removedRepoUrl = extractRepoUrl(removedPath);
      let ignoredRemovedOccurrence = false;
      for (const remoteImport of projectImports) {
        if (repositoryKey(remoteImport.repoUrl) !== repositoryKey(removedRepoUrl)) {
          continue;
        }
        const matchesRemovedImport =
          remoteImport.rawSource !== undefined &&
          normalizeSkillSource(remoteImport.rawSource) === removedPath;
        if (matchesRemovedImport && !ignoredRemovedOccurrence) {
          ignoredRemovedOccurrence = true;
          continue;
        }
        if (matchesRemovedImport) {
          hasSameImportRemaining = true;
        }
        hasOtherRepoImports = true;
      }
      // Owners with different pins stay as they are
      ownerEntry = findSkillOwnerEntry(lockfile, removedRepoUrl, () => undefined);
      const repoDependency = ownerEntry?.[1];
      remainingRepoSkills = hasSameImportRemaining
        ? repoDependency?.skills
        : repoDependency?.skills?.filter((skill) => skill !== removedPath);
      if (
        repoDependency &&
        (!hasOtherRepoImports ||
          (repoDependency.skills !== undefined &&
            remainingRepoSkills?.length !== repoDependency.skills.length))
      ) {
        lockfileChanged = true;
      }
    }
    if (removedPath in lockfile.dependencies && !hasSameImportRemaining) {
      lockfileChanged = true;
    }

    if (options.dryRun) {
      spinner.succeed('Dry run — no files modified');
      ConsoleOutput.newline();
      ConsoleOutput.dryRun(`Would remove from ${entryFile}:`);
      ConsoleOutput.dryRun(`  ${redactLine(removedLine)}`);
      if (lockfileChanged) {
        ConsoleOutput.dryRun(`Would update ${LOCKFILE_PATH}`);
      }
      return;
    }

    assertEntryStaysInProject(entryFile);
    if (lockfileChanged) assertWriteStaysInProject(LOCKFILE_PATH, process.cwd());
    await writeFile(entryFile, removeImport(content, candidate), 'utf-8');

    // Update lockfile - remove the matching entry
    if (removedPath in lockfile.dependencies && !hasSameImportRemaining) {
      delete lockfile.dependencies[removedPath];
    }
    if (removedRepoUrl) {
      const repoDependency = ownerEntry?.[1];
      if (repoDependency) {
        if (!hasOtherRepoImports) {
          delete lockfile.dependencies[ownerEntry![0]];
        } else if (remainingRepoSkills?.length) {
          repoDependency.skills = remainingRepoSkills;
        } else {
          delete repoDependency.skills;
          delete repoDependency.source;
          repoDependency.integrity = PENDING_INTEGRITY;
        }
      }
    }
    refreshManagedSkillOwnerIntegrity(lockfile.dependencies);
    if (lockfileChanged) {
      await saveLockfile(lockfile);
    }

    spinner.succeed('Skill removed');
    ConsoleOutput.newline();
    ConsoleOutput.success(`Removed: ${redactLine(removedLine)}`);
    if (lockfileChanged) {
      ConsoleOutput.muted(`Lockfile updated: ${LOCKFILE_PATH}`);
    }
  } catch (error) {
    spinner.fail('Failed to remove skill');
    ConsoleOutput.error(errorText(error));
    process.exitCode = 1;
  }
}

/**
 * List skills imported in the current project.
 *
 * Reads the entry `.prs` file and shows all `@use` directives.
 */
export async function skillsListCommand(): Promise<void> {
  const spinner = createSpinner('Loading skills...').start();

  try {
    const entryFile = await resolveEntryFile();
    const content = await readFile(entryFile, 'utf-8');
    const skills = readImports(content, entryFile).uses.map((use) => use.path);

    spinner.succeed(`Found ${skills.length} skill(s)`);

    if (skills.length === 0) {
      ConsoleOutput.muted('No skills imported. Use "prs skills add <source>" to add one.');
      return;
    }

    ConsoleOutput.newline();
    for (const skill of skills) {
      ConsoleOutput.info(redactRepoUrl(skill));
    }
  } catch (error) {
    spinner.fail('Failed to list skills');
    ConsoleOutput.error(errorText(error));
    process.exitCode = 1;
  }
}

/**
 * Update lock entries for markdown-sourced skills.
 *
 * Refreshes the lock pins for all dependencies with `source: 'md'`.
 * When a name argument is given, only matching entries are updated.
 */
export async function skillsUpdateCommand(
  name: string | undefined,
  options: SkillsUpdateOptions
): Promise<void> {
  const spinner = createSpinner('Updating skills...').start();

  try {
    // Two pins of one repository, as an earlier version could write them, are
    // what this command resolves again
    const lockfile = await loadLockfile(undefined, (message) =>
      ConsoleOutput.warn(`${message} Pinning it again.`)
    );

    // Filter to md-sourced entries
    const mdEntries = Object.entries(lockfile.dependencies).filter(([key, dep]) =>
      isSkillMetadataEntry(key, dep)
    );

    if (mdEntries.length === 0) {
      spinner.warn('No markdown-sourced skills found in lockfile');
      ConsoleOutput.muted('Use "prs skills add <source>" to add a skill first');
      return;
    }

    const partialMatches = name ? mdEntries.filter(([key]) => key.includes(name)) : mdEntries;
    const exactMatches = name ? partialMatches.filter(([key]) => key === name) : [];
    const toUpdate = exactMatches.length > 0 ? exactMatches : partialMatches;

    if (name && toUpdate.length === 0) {
      spinner.fail(`No skill matched: ${hideLogin(name, name)}`);
      ConsoleOutput.muted('Available: ' + mdEntries.map(([key]) => redactRepoUrl(key)).join(', '));
      process.exitCode = 1;
      return;
    }
    if (name && toUpdate.length > 1) {
      spinner.fail(`Multiple skills matched: ${hideLogin(name, name)}`);
      for (const [key] of toUpdate) {
        ConsoleOutput.muted(redactRepoUrl(key));
      }
      process.exitCode = 1;
      return;
    }

    if (!options.dryRun) assertWriteStaysInProject(LOCKFILE_PATH, process.cwd());
    const fetchedAt = new Date().toISOString();
    const updated: string[] = [];
    const skipped: Array<{ key: string; reason: string }> = [];
    const repoUrls = new Set(toUpdate.map(([key]) => extractRepoUrl(key)));
    const projectImports = await collectProjectRemoteImports();

    for (const repoUrl of repoUrls) {
      const repoEntries = mdEntries.filter(([key]) => extractRepoUrl(key) === repoUrl);
      try {
        const { ownerEntry, existingRepoEntry, sharesPin } = findSkillRepository(lockfile, repoUrl);
        const gitUrl = ownerEntry?.[1].gitUrl ?? existingRepoEntry?.[1].gitUrl;
        const requestedVersions = repoEntries.map(([key]) => parseSkillSource(key).version);
        for (const remoteImport of projectImports) {
          if (sharesPin(remoteImport.repoUrl)) {
            requestedVersions.push(remoteImport.version || 'latest');
          }
        }
        const resolvedDependency = await resolveSkillDependency(
          repoUrl,
          requestedVersions,
          ownerEntry?.[1] ?? existingRepoEntry?.[1],
          true,
          gitUrl
        );
        const resolvedPin = toDependencyPin(resolvedDependency);
        const stagedEntries: Array<[string, LockfileDependency]> = [];

        for (const [key] of repoEntries) {
          const fetched = await fetchAndValidateRemoteSkill(key, {
            commit: resolvedPin.commit,
            existingNames: collectExistingSkillNames(lockfile, key),
            ...(gitUrl ? { gitUrl } : {}),
            validateFrontmatter: !options.skipValidation,
            version: resolvedPin.version,
          });
          const hasErrors = !fetched.valid;
          const hasWarnings = fetched.issues.some((issue) => issue.severity === 'warning');
          if (hasErrors || (options.strict && hasWarnings)) {
            printValidationIssues(fetched.issues);
            throw new Error(`${redactRepoUrl(key)}: SKILL.md failed validation after update`);
          }
          if (hasWarnings) {
            ConsoleOutput.warn(`${redactRepoUrl(key)}: validation warnings`);
            printValidationIssues(fetched.issues);
          }

          stagedEntries.push([
            key,
            {
              ...resolvedPin,
              integrity: fetched.integrity,
              source: 'md',
              fetchedAt,
            },
          ]);
        }

        for (const [key, dependency] of stagedEntries) {
          lockfile.dependencies[key] = dependency;
          updated.push(key);
        }
        if (ownerEntry && ownerEntry[0] !== repoUrl) {
          delete lockfile.dependencies[ownerEntry[0]];
        }
        lockfile.dependencies[repoUrl] = {
          ...resolvedPin,
          source: 'md',
          skills: repoEntries.map(([key]) => key),
          ...(gitUrl ? { gitUrl } : {}),
        };
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        for (const [key] of repoEntries) {
          skipped.push({ key, reason });
        }
      }
    }
    refreshManagedSkillOwnerIntegrity(lockfile.dependencies);

    if (options.dryRun) {
      spinner.succeed('Dry run — lockfile not written');
      ConsoleOutput.newline();
      for (const key of updated) {
        ConsoleOutput.dryRun(`Would update: ${redactRepoUrl(key)}`);
      }
      for (const { key, reason } of skipped) {
        ConsoleOutput.warn(`Would skip ${redactRepoUrl(key)}: ${redactUrl(reason)}`);
      }
      if (skipped.length > 0) {
        process.exitCode = 1;
      }
      return;
    }

    if (updated.length > 0) {
      await saveLockfile(lockfile);
    }

    if (updated.length > 0) {
      spinner.succeed(`Updated ${updated.length} skill(s)`);
      ConsoleOutput.newline();
      for (const key of updated) {
        ConsoleOutput.success(redactRepoUrl(key));
      }
    } else {
      spinner.warn('No skills were updated');
    }

    for (const { key, reason } of skipped) {
      ConsoleOutput.warn(`Skipped ${redactRepoUrl(key)}: ${redactUrl(reason)}`);
    }
    if (skipped.length > 0) {
      process.exitCode = 1;
    }
  } catch (error) {
    spinner.fail('Failed to update skills');
    ConsoleOutput.error(errorText(error));
    process.exitCode = 1;
  }
}
