import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { lstat, readdir, readFile, realpath, stat } from 'node:fs/promises';
import { basename, dirname, isAbsolute, posix, relative, resolve, win32 } from 'node:path';
import type { FormatterOutput } from '@promptscript/compiler';
import {
  classifyOutputResource,
  collectSkillResourcePaths,
  compareCodeUnits,
  hasMarkerHeader,
  isMarkedTomlPath,
  isPlainRulesPath,
  type PromptScriptConfig,
} from '@promptscript/core';
import { CONFIG_FILES } from '../config/loader.js';
import { crlfToLf, isCodexConfigPath, isHookOutputPath } from './managed-output-cleanup.js';
import { withoutInsertedMarker } from './output-plan.js';
import { isBelowLink, isInLinkTarget, isMarkedOutput, type LinkedSkills } from './linked-skills.js';

/** File name of the generated files manifest, written in the output directory. */
export const GENERATED_MANIFEST_FILE = '.promptscript-generated.json';

/** A build or config which writes a file. */
export interface GeneratedFileUser {
  /** Target that generated the file */
  target?: string;
  /** Build profile that generated the file */
  build?: string;
  /**
   * Config file of the project, relative to the output directory. Absent for the
   * `promptscript.yaml` of that directory. Projects can share an output directory.
   */
  project?: string;
}

/** One generated file in the manifest. */
export interface GeneratedManifestEntry extends GeneratedFileUser {
  /** SHA-256 of the file content as written, by any of its users */
  sha256: string;
  /** The other builds and configs which write the file. It stays until none of them does. */
  also?: readonly GeneratedFileUser[];
  /**
   * Set for a skill file in the universal directory. `file` says that it is its
   * own source. `inline` and `copy` say that it was generated from a skill written
   * in a `.prs` file or from another file, so it is not read back.
   */
  origin?: SkillOrigin;
  /** The file source of a generated SKILL.md, when it lies in the output directory */
  source?: string;
  /**
   * The original of this copy is gone, so the folder can be the only one of the user. The
   * record is only for the confirmed cleanup and gives no right to write the file.
   */
  recovered?: true;
  /**
   * The gone original of a `recovered` copy. It only tells which outputs came from it, and
   * never decides what is removed or overwritten here.
   */
  movedFrom?: string;
  /** Its config or build does not exist any more. Found by {@link readRecords}, never written. */
  isGone?: boolean;
}

/** Where the content of a skill file in the universal directory came from. */
export type SkillOrigin = 'file' | 'inline' | 'copy';

/** Which sources supplied the skills in one compile run. */
export interface ReadSources {
  /** Skill files that were read as sources */
  read: readonly string[];
  /** Skills whose content is written in a `.prs` file and no SKILL.md */
  inline: ReadonlySet<string>;
  /** The SKILL.md each skill was read from, by skill name */
  from: ReadonlyMap<string, string>;
}

/** What one compile run knows about the sources of skill files. */
export interface SkillSources extends ReadSources {
  /** Universal skill directories, relative to the output directory */
  directories: readonly string[];
  /** Target-specific skill directories when they replace the defaults. */
  skillBaseDirs?: ReadonlyMap<string, string>;
  /** Absolute paths of the files this run wrote */
  written: ReadonlySet<string>;
}

/** Manifest of the files PromptScript generated in one output directory. */
export interface GeneratedManifest {
  version: 1;
  /** Entries by output path, relative to the output directory */
  files: Record<string, GeneratedManifestEntry>;
  /** Records of files merged with settings of the user, by path. Kept as they are. */
  merged?: Record<string, unknown>;
}

/** What one compile run covers: a build profile and its targets. */
export interface ManifestScope {
  /** Build profile, undefined for the default project compile */
  build?: string;
  /** Compiled targets, undefined when all configured targets are compiled */
  targets?: ReadonlySet<string>;
  /** Project, as in {@link GeneratedManifestEntry.project} */
  project?: string;
  /** Names of all build profiles of the config. Without them no build counts as gone. */
  builds?: readonly string[];
  /** The run plans only a part of its files, so it gives up none of the others. */
  partial?: boolean;
}

/** Why a manifest on disk cannot be used. */
export type ManifestProblem = 'corrupt' | 'newer' | 'unreadable';

/** Whether a run with these output settings keeps the manifest. */
export function keepsGeneratedManifest(
  output: { manifest?: boolean; markers?: string } | undefined
): boolean {
  return output?.manifest !== false || output.markers === 'none';
}

/** The config file whose entries do not name it. */
const DEFAULT_PROJECT = 'promptscript.yaml';

/** The {@link GeneratedManifestEntry.project} of a config file. */
export function manifestProject(outputRoot: string, configFile: string): string | undefined {
  const key = relative(resolve(outputRoot), resolve(configFile)).replaceAll('\\', '/');
  return key === DEFAULT_PROJECT ? undefined : key;
}

/** All builds and configs which write the file of an entry. */
function usersOf({
  target,
  build,
  project,
  also = [],
}: GeneratedManifestEntry): GeneratedFileUser[] {
  return [{ target, build, project }, ...also];
}

function isSameUser(
  a: Omit<GeneratedFileUser, 'target'>,
  b: Omit<GeneratedFileUser, 'target'>
): boolean {
  return a.build === b.build && a.project === b.project;
}

/**
 * The entry with these users. Their order does not depend on who compiled first, so the
 * manifest does not change between two equal runs.
 */
function withUsers(
  { sha256, origin, source, recovered, movedFrom }: GeneratedManifestEntry,
  users: readonly GeneratedFileUser[]
): GeneratedManifestEntry {
  const [first, ...also] = users
    .filter((user, index) => !users.slice(0, index).some((other) => isSameUser(other, user)))
    .sort(
      (a, b) =>
        compareCodeUnits(a.project ?? '', b.project ?? '') ||
        compareCodeUnits(a.build ?? '', b.build ?? '')
    );
  return {
    sha256,
    ...first,
    origin,
    source,
    ...(recovered ? { recovered } : {}),
    ...(movedFrom ? { movedFrom } : {}),
    ...(also.length === 0 ? {} : { also }),
  };
}

/** Whether PromptScript wrote its own skill to this file. */
function isBundledSkill(entry: GeneratedManifestEntry): boolean {
  return usersOf(entry).some(({ target }) => target === 'promptscript');
}

/**
 * Give this project the entries without a name, and those of a config file with a usual
 * name which is gone, when no other config is known in the output directory.
 * Earlier releases did not name the project, so its files would never count as stale.
 */
function withClaimedEntries(
  manifest: GeneratedManifest,
  missing: ReadonlySet<string>,
  project: string | undefined
): GeneratedManifest {
  const own = project ?? DEFAULT_PROJECT;
  const users = Object.values(manifest.files).flatMap(usersOf);
  const named = users.flatMap((user) => user.project ?? []);
  const others = CONFIG_FILES.filter((file) => file !== own);
  if ([...others, ...named].some((file) => file !== own && !missing.has(file))) return manifest;
  const claim = (user: GeneratedFileUser): GeneratedFileUser =>
    others.includes(user.project ?? DEFAULT_PROJECT) ? { ...user, project } : user;
  const files = Object.entries(manifest.files).map(
    ([path, entry]): [string, GeneratedManifestEntry] => [
      path,
      withUsers(entry, usersOf(entry).map(claim)),
    ]
  );
  return { ...manifest, files: Object.fromEntries(files) };
}

/**
 * List a file under the path of this run when only the case of its path changed. On a
 * disk which ignores case both paths are one file, and to remove the old one would
 * remove the new one.
 */
export async function withPlannedCase(
  manifest: GeneratedManifest | undefined,
  plannedPaths: ReadonlySet<string>,
  outputRoot: string,
  scope: ManifestScope
): Promise<GeneratedManifest | undefined> {
  if (!manifest) return manifest;
  const planned = new Map([...plannedPaths].map((path) => [foldCase(path), path]));
  const moved: GeneratedManifest['files'] = {};
  const kept: GeneratedManifest['files'] = {};
  for (const [path, entry] of Object.entries(manifest.files)) {
    const target = planned.get(foldCase(path));
    const isMoved =
      target !== undefined &&
      !plannedPaths.has(path) &&
      isInScope(entry, scope) &&
      (await isSameFile(resolve(outputRoot, path), resolve(outputRoot, target)));
    if (isMoved) moved[target] = entry;
    else kept[path] = entry;
  }
  // An entry which has the new path already is the later one
  return { ...manifest, files: { ...moved, ...kept } };
}

/** The manifest on disk, with the entries of this run under the paths which it plans. */
export async function readRecords(
  outputRoot: string,
  outputs: ReadonlyMap<string, FormatterOutput>,
  scope: ManifestScope
): Promise<GeneratedManifest | undefined> {
  return recordsOf(await readGeneratedManifest(outputRoot), outputRoot, outputs, scope);
}

/** Like {@link readRecords}, for a manifest which was read already. */
export async function recordsOf(
  recorded: GeneratedManifest | undefined,
  outputRoot: string,
  outputs: ReadonlyMap<string, FormatterOutput>,
  scope: ManifestScope
): Promise<GeneratedManifest | undefined> {
  if (!recorded) return undefined;
  const missing = await missingConfigs(recorded, outputRoot);
  const claimed = withClaimedEntries(recorded, missing, scope.project);
  const owned = withoutGoneOwners(claimed, missing, outputs, scope);
  const plannedPaths = new Set(outputs.keys());
  const records = await withPlannedCase(owned, plannedPaths, outputRoot, scope);
  return records && withoutGivenUpFiles(records, plannedPaths, scope);
}

/**
 * Take the folder of each unmarked copy whose original is gone out of the generated files.
 * The user can have moved the skill there. The record says `file`, which an earlier release
 * neither overwrites nor removes, and drops the source, so a new file at that path changes
 * nothing.
 */
async function withRecoveredCopies(
  manifest: GeneratedManifest,
  outputRoot: string
): Promise<GeneratedManifest> {
  const copies = Object.entries(manifest.files).filter(
    ([path, { origin }]) =>
      // Also the copy in the folder of a tool, which has no origin
      (origin === 'copy' || origin === undefined) && hasSkillFileName(path)
  );
  const folders = await Promise.all(
    copies.map(async ([path, { source }]) => {
      if (source === undefined || (await isSourceOf(outputRoot, source, path))) return undefined;
      // A marked file is generated, so it goes with its source
      return (await isMarked(resolve(outputRoot, path))) ? undefined : folderOf(path);
    })
  );
  const recovered = folders.filter((folder) => folder !== undefined);
  if (recovered.length === 0) return manifest;
  const files = Object.entries(manifest.files).map(
    ([path, entry]): [string, GeneratedManifestEntry] => {
      if (!recovered.some((folder) => path.startsWith(folder))) return [path, entry];
      return [path, recoveredRecord(entry)];
    }
  );
  return { ...manifest, files: Object.fromEntries(files) };
}

/** The record which keeps a file only for the confirmed cleanup. */
function recoveredRecord({ source, ...rest }: GeneratedManifestEntry): GeneratedManifestEntry {
  return { ...rest, origin: 'file', recovered: true, ...(source ? { movedFrom: source } : {}) };
}

async function isExistingFile(path: string): Promise<boolean> {
  const found = await stat(path).catch(() => undefined);
  return found?.isFile() === true;
}

/**
 * Whether the source of a file is there. A link at the old place can lead back to the file,
 * which is then the only one, so it is not its own source.
 */
async function isSourceOf(outputRoot: string, source: string, path: string): Promise<boolean> {
  const file = resolve(outputRoot, source);
  if (!(await isExistingFile(file))) return false;
  const [from, to] = await Promise.all(
    [file, resolve(outputRoot, path)].map((each) => realpath(each).catch(() => undefined))
  );
  return from !== to;
}

/** The folder of a recovered record: that of its skill, when the SKILL.md is listed. */
function recoveredFolderOf(
  files: Record<string, GeneratedManifestEntry>
): (path: string) => string {
  const skills = Object.entries(files)
    .filter(([path, entry]) => entry.recovered && hasSkillFileName(path))
    .map(([path]) => folderOf(path));
  return (path) => skills.find((folder) => path.startsWith(folder)) ?? folderOf(path);
}

/**
 * The paths which are only for the confirmed cleanup. An output of a folder whose skill this run
 * reads from a recovered copy of the same original stays a generated file.
 */
export async function findRecoveredFiles(
  manifest: GeneratedManifest,
  sources: ReadSources,
  outputRoot: string
): Promise<Set<string>> {
  const { files } = await withRecoveredCopies(manifest, outputRoot);
  const root = await realpath(outputRoot).catch(() => outputRoot);
  const view = { ...manifest, files };
  const copies = Object.entries(files)
    .filter(([path, { movedFrom }]) => {
      if (movedFrom === undefined) return false;
      const chosen = recoveryFromOriginal(path, movedFrom, view, sources, root);
      return chosen !== undefined && chosen !== path;
    })
    .map(([path]) => path);
  // A folder with other content than compile left is the skill of the user
  const folderFor = recoveredFolderOf(files);
  const unedited = await Promise.all(
    copies.map((path) => isUneditedSkill(view, `${folderFor(path)}SKILL.md`, outputRoot))
  );
  const derived = copies.filter((_, index) => unedited[index]).map(folderOf);
  return new Set(
    Object.entries(files)
      .filter(([path, entry]) => entry.recovered && !derived.some((dir) => path.startsWith(dir)))
      .map(([path]) => path)
  );
}

/**
 * A file which this run does not write any more, but another build or config does, is only
 * theirs from now on. The hash stays, it is the one of the content on disk.
 */
function withoutGivenUpFiles(
  manifest: GeneratedManifest,
  plannedPaths: ReadonlySet<string>,
  scope: ManifestScope
): GeneratedManifest {
  if (scope.partial) return manifest;
  const files = Object.entries(manifest.files).map(
    ([path, entry]): [string, GeneratedManifestEntry] => {
      if (plannedPaths.has(normalizePath(path)) || !isInScope(entry, scope)) return [path, entry];
      const others = usersOf(entry).filter((user) => !isUserInScope(user, scope));
      return [path, others.length === 0 ? entry : withUsers(entry, others)];
    }
  );
  return { ...manifest, files: Object.fromEntries(files) };
}

/** The config files with a usual name, and those which the manifest names, which are not there. */
async function missingConfigs(
  manifest: GeneratedManifest,
  outputRoot: string
): Promise<Set<string>> {
  const users = Object.values(manifest.files).flatMap(usersOf);
  const named = users.map((user) => user.project ?? DEFAULT_PROJECT);
  const configs = [...new Set([...CONFIG_FILES, ...named])];
  const present = await Promise.all(configs.map((config) => mayExist(outputRoot, config)));
  return new Set(configs.filter((_, index) => !present[index]));
}

/**
 * Whether a file can be there. Only a name which is in no listing is missing for sure. A
 * name in another case, a broken link and a directory which cannot be read are not.
 */
async function mayExist(root: string, path: string): Promise<boolean> {
  // A path on another drive cannot be relative
  if (isAbsolute(path) || win32.isAbsolute(path)) return true;
  let found = [root];
  try {
    for (const segment of path.split('/')) {
      const next = await Promise.all(found.map((directory) => findNames(directory, segment)));
      found = next.flat();
    }
  } catch {
    return true;
  }
  return found.length > 0;
}

/** The paths of that name in a directory, in any case. */
async function findNames(directory: string, name: string): Promise<string[]> {
  if (name === '..') return [resolve(directory, name)];
  try {
    const names = await readdir(directory);
    return names
      .filter((candidate) => foldCase(candidate) === foldCase(name))
      .map((candidate) => resolve(directory, candidate));
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;
    if (code === 'ENOENT' || code === 'ENOTDIR') return [];
    throw error;
  }
}

/**
 * Nobody compiles a config or build which is gone, so this run takes over the records of the
 * files which it writes. The other ones are marked, see {@link cleanupRecords}. Only the
 * own config is known here, so a build of another one counts as there while its config is.
 */
function withoutGoneOwners(
  manifest: GeneratedManifest,
  missing: ReadonlySet<string>,
  outputs: ReadonlyMap<string, FormatterOutput>,
  { build, project, builds }: ManifestScope
): GeneratedManifest {
  const isGone = (user: GeneratedFileUser): boolean =>
    user.project === project
      ? user.build !== undefined && builds?.includes(user.build) === false
      : missing.has(user.project ?? DEFAULT_PROJECT);
  const files = Object.entries(manifest.files).map(
    ([path, entry]): [string, GeneratedManifestEntry] => {
      const users = usersOf(entry);
      const left = users.filter((user) => !isGone(user));
      if (left.length === users.length) return [path, entry];
      if (left.length > 0) return [path, withUsers(entry, left)];
      if (outputs.has(path)) return [path, withUsers(entry, [{ ...users[0], build, project }])];
      // An entry of an earlier release has no name, it can be from any config
      const isUnknown = entry.project === undefined && project !== undefined;
      return [path, isUnknown ? entry : { ...entry, isGone: true }];
    }
  );
  return { ...manifest, files: Object.fromEntries(files) };
}

function foldCase(path: string): string {
  return path.normalize('NFC').toLowerCase();
}

async function isSameFile(first: string, second: string): Promise<boolean> {
  const [a, b] = await Promise.all(
    [first, second].map((path) => lstat(path, { bigint: true }).catch(() => undefined))
  );
  return a !== undefined && b !== undefined && a.dev === b.dev && a.ino === b.ino;
}

/**
 * Tell a manifest which this release cannot use from a missing one. To write
 * over it would lose its records.
 */
export async function findManifestProblem(
  outputRoot: string
): Promise<ManifestProblem | undefined> {
  const path = resolve(outputRoot, GENERATED_MANIFEST_FILE);
  const stat = await lstat(path).catch(() => undefined);
  // A link is never written over, the writer says so
  if (stat === undefined || stat.isSymbolicLink()) return undefined;
  try {
    return manifestProblem(await readFile(path, 'utf-8'));
  } catch {
    return 'unreadable';
  }
}

/** Like {@link findManifestProblem}, for a text which was read already. */
export function manifestProblem(raw: string): ManifestProblem | undefined {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return 'corrupt';
    const version = parsed['version'];
    if (typeof version === 'number' && version > 1) return 'newer';
    return version === 1 && isRecord(parsed['files']) ? undefined : 'corrupt';
  } catch {
    return 'corrupt';
  }
}

/** Hash file content the way the manifest stores it. */
export function hashContent(content: string | Buffer): string {
  return createHash('sha256').update(content).digest('hex');
}

/**
 * Whether a planned output goes into the manifest. Hook files can be merged
 * with entries of the user, so the existing hook ownership rules handle them.
 */
export function isManifestTracked(output: FormatterOutput): boolean {
  // config.toml is a hook path, but it is written whole unless the run merged it
  return (
    output.merge === undefined && (!isHookOutputPath(output.path) || isCodexConfigPath(output.path))
  );
}

/**
 * Whether compile keeps an output as a recovered file. In the folder of a recovered skill this
 * is also each file without a record, such as a hook file or one which the user added.
 */
export function isRecoveredOutput(
  output: FormatterOutput,
  recovered: ReadonlySet<string> | undefined,
  records: GeneratedManifest['files'] | undefined
): boolean {
  if (!recovered) return false;
  if (recovered.has(output.path)) return true;
  if (records?.[output.path] !== undefined) return false;
  return [...recovered]
    .filter(hasSkillFileName)
    .some((path) => output.path.startsWith(folderOf(path)));
}

/**
 * Read the manifest of an output directory. A missing or unreadable manifest
 * gives undefined, so a broken file never makes the compile delete anything.
 */
export async function readGeneratedManifest(
  outputRoot: string
): Promise<GeneratedManifest | undefined> {
  let raw: string;
  try {
    raw = await readFile(resolve(outputRoot, GENERATED_MANIFEST_FILE), 'utf-8');
  } catch {
    return undefined;
  }
  return parseGeneratedManifest(raw);
}

/** The manifest in a text, undefined when this release cannot use it. */
export function parseGeneratedManifest(raw: string): GeneratedManifest | undefined {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || parsed['version'] !== 1 || !isRecord(parsed['files'])) {
      return undefined;
    }
    const files: Record<string, GeneratedManifestEntry> = {};
    const skills = listedSkillFolders(Object.keys(parsed['files']));
    for (const [path, value] of Object.entries(parsed['files'])) {
      const isUsable = isInside(path) && !isNeverGenerated(path, skills);
      const entry = isUsable ? readEntry(value) : undefined;
      if (entry) files[path] = entry;
    }
    const merged = parsed['merged'];
    return { version: 1, files, ...(isRecord(merged) ? { merged } : {}) };
  } catch {
    return undefined;
  }
}

/** One manifest entry, without the fields that do not have the right type. */
function readEntry(value: unknown): GeneratedManifestEntry | undefined {
  if (!isRecord(value) || typeof value['sha256'] !== 'string') return undefined;
  const { source, movedFrom } = value;
  const also = Array.isArray(value['also']) ? value['also'].filter(isUser).map(readUser) : [];
  return {
    sha256: value['sha256'],
    ...readUser(value),
    ...(isSkillOrigin(value['origin']) ? { origin: value['origin'] } : {}),
    ...(typeof source === 'string' && isInside(source) ? { source } : {}),
    ...(value['origin'] === 'file' && value['recovered'] === true ? { recovered: true } : {}),
    ...(typeof movedFrom === 'string' && isInside(movedFrom) ? { movedFrom } : {}),
    ...(also.length === 0 ? {} : { also }),
  };
}

/** A wrong field would name another build, so the file would stay for nobody. */
function isUser(value: unknown): value is Record<string, unknown> {
  if (!isRecord(value)) return false;
  return [value['target'], value['build'], value['project']].every(
    (field) => field === undefined || typeof field === 'string'
  );
}

function readUser(value: Record<string, unknown>): GeneratedFileUser {
  return {
    ...(typeof value['target'] === 'string' ? { target: value['target'] } : {}),
    ...(typeof value['build'] === 'string' ? { build: value['build'] } : {}),
    ...(typeof value['project'] === 'string' ? { project: value['project'] } : {}),
  };
}

/**
 * Whether a manifest path stays in the output directory. A manifest is a file in
 * the repository, so a path in it must not make PromptScript read elsewhere.
 */
function isInside(path: string): boolean {
  const normalized = normalizePath(path);
  return (
    !posix.isAbsolute(normalized) &&
    // A root or a drive, also without a separator as in `C:file`.
    win32.parse(path).root === '' &&
    normalized !== '..' &&
    !normalized.startsWith('../')
  );
}

/** The path with slashes and without `./`, however a manifest spells it. */
function normalizePath(path: string): string {
  return posix.normalize(path.replaceAll('\\', '/'));
}

/** The folders of the generated skills, which can hold copies of any file. */
function listedSkillFolders(paths: readonly string[]): string[] {
  return paths
    .map((path) => foldCase(normalizePath(path)))
    .filter((path) => path.endsWith('/skill.md') && !path.startsWith('.promptscript/'))
    .map((path) => `${posix.dirname(path)}/`);
}

/**
 * Whether a path can only be a file of Git or a source. A manifest which lists one,
 * by hand or after a bad merge, must not make compile remove it.
 */
function isNeverGenerated(path: string, skillFolders: readonly string[]): boolean {
  const normalized = foldCase(normalizePath(path));
  if (normalized.split('/').includes('.git')) return true;
  const isSource = normalized.endsWith('.prs') || CONFIG_FILES.includes(posix.basename(normalized));
  return isSource && !skillFolders.some((folder) => normalized.startsWith(folder));
}

/**
 * Render a manifest with sorted paths, so equal content gives equal bytes. Each
 * file has one line, which keeps the changes of two branches apart in Git.
 */
export function renderGeneratedManifest(
  files: Record<string, GeneratedManifestEntry>,
  merged: Record<string, unknown> = {}
): string {
  const entries: Record<string, GeneratedManifestEntry> = {};
  for (const [path, entry] of Object.entries(files)) {
    entries[path] = manifestEntryToRender(entry);
  }
  const sections = [`  "version": 1`, renderSection('files', entries)];
  if (Object.keys(merged).length > 0) sections.push(renderSection('merged', merged));
  return `{\n${sections.join(',\n')}\n}\n`;
}

function manifestEntryToRender({
  sha256,
  target,
  build,
  project,
  origin,
  source,
  recovered,
  movedFrom,
  also,
}: GeneratedManifestEntry): GeneratedManifestEntry {
  return {
    sha256,
    target,
    build,
    project,
    origin,
    source,
    ...(recovered ? { recovered: true } : {}),
    movedFrom,
    also: also?.map(({ target, build, project }) => ({ target, build, project })),
  };
}

/** One top level object of the manifest, a line for each path. */
function renderSection(name: string, values: Record<string, unknown>): string {
  const lines = Object.keys(values)
    .sort(compareCodeUnits)
    .map((path) => `    ${JSON.stringify(path)}: ${JSON.stringify(values[path])}`);
  return lines.length === 0 ? `  "${name}": {}` : `  "${name}": {\n${lines.join(',\n')}\n  }`;
}

/** Whether a manifest entry belongs to the files this run generates. */
export function isInScope(entry: GeneratedManifestEntry, scope: ManifestScope): boolean {
  return usersOf(entry).some((user) => isUserInScope(user, scope));
}

function isUserInScope(user: GeneratedFileUser, scope: ManifestScope): boolean {
  return isSameUser(user, scope) && coversTarget(user, scope);
}

function coversTarget({ target }: GeneratedFileUser, { targets }: ManifestScope): boolean {
  return targets === undefined || (target !== undefined && targets.has(target));
}

/** What the manifest tells the cleanup of managed directories. */
export interface CleanupRecords {
  /** Files of another project, build or target, which stay */
  recordedElsewhere: string[];
  /** Hashes of the other files, by path. They stay when edited. */
  recordedHashes: Record<string, string>;
}

/** The files which no cleanup of a managed directory may remove, with those of the records. */
export function withKeptFiles<T extends { recordedElsewhere?: readonly string[] }>(
  records: T,
  files: readonly string[]
): T {
  return { ...records, recordedElsewhere: [...(records.recordedElsewhere ?? []), ...files] };
}

/**
 * Split the records for the cleanup of managed directories. A project which does not keep
 * the manifest can have an old one, whose hashes say nothing about its own files.
 */
export function cleanupRecords(
  manifest: GeneratedManifest | undefined,
  scope: ManifestScope,
  keepsManifest = false
): CleanupRecords {
  const records: CleanupRecords = { recordedElsewhere: [], recordedHashes: {} };
  for (const [path, entry] of Object.entries(manifest?.files ?? {})) {
    const isOwn = isInScope(entry, scope);
    if (entry.recovered) {
      records.recordedElsewhere.push(path);
    } else if (!isOwn && !(entry.isGone && coversTarget(entry, scope))) {
      records.recordedElsewhere.push(path);
    } else if (!isOwn || keepsManifest) {
      records.recordedHashes[path] = entry.sha256;
    }
  }
  return records;
}

/**
 * Whether a file on disk is still the one PromptScript wrote, by the manifest.
 *
 * @param manifest - Manifest of the output directory
 * @param path - Output path, relative to the output directory
 * @param content - Current file content
 */
export function isOwnedByManifest(
  manifest: GeneratedManifest | undefined,
  path: string,
  content: string
): boolean {
  const listed = manifest?.files[path]?.sha256;
  return listed !== undefined && (listed === hashContent(content) || isSameText(content, listed));
}

/** Whether the manifest has a file for one of the targets which a run covers. */
export function isRecordedFor(
  scope: ManifestScope,
  manifest: GeneratedManifest | undefined,
  path: string
): boolean {
  const entry = manifest?.files[path];
  return entry !== undefined && usersOf(entry).some((user) => isUserInScope(user, scope));
}

/** Whether the content has that hash once a checkout with CRLF is undone. */
function isSameText(content: string | Buffer, sha256: string): boolean {
  return hashContent(crlfToLf(content)) === sha256;
}

/** The key of a file in the manifest of an output directory. */
function manifestKey(root: string, path: string): string {
  return relative(root, path).replaceAll('\\', '/');
}

/** Tests for the skill files of the universal directory, by the manifest. */
export interface GeneratedSkillCopies {
  /** Never a source: the bundled skill and copies of skills written in `.prs` */
  isGeneratedCopy: (path: string, content: string) => boolean;
  /** Copy of another file: a source only when nothing else has the skill */
  isCopyOfSource: (path: string, content: string) => boolean;
  /** Unedited file copy which is only a source for a skill the project names */
  isUneditedCopy: (path: string, content: string) => boolean;
}

/**
 * Recognize the skill files that an earlier compile generated. Without a marker
 * such a copy looks like a skill of the user when a target writes into the
 * universal directory, so the manifest decides. An edited skill file is a source,
 * and so is a file of a manifest that records no origin, except for the bundled
 * skill. Other files of the directory do not count.
 *
 * @param outputRoot - Output directory that holds the manifest
 * @returns Tests for a skill file, or none without a manifest
 */
export async function findGeneratedSkillCopies(
  outputRoot: string
): Promise<Partial<GeneratedSkillCopies>> {
  const manifest = await readGeneratedManifest(outputRoot);
  if (!manifest) return {};
  // Discovery reports resolved paths, so the root must be resolved too.
  const root = await realpath(outputRoot);
  const unchanged = (path: string, content: string): GeneratedManifestEntry | undefined => {
    const key = manifestKey(root, path);
    return isOwnedByManifest(manifest, key, content) ? manifest.files[key] : undefined;
  };
  const unedited = await findUneditedCopies(manifest, root, true);
  const isUneditedCopy = (path: string, content: string): boolean => {
    const key = manifestKey(root, path);
    return unedited.has(key) && isOwnedByManifest(manifest, key, content);
  };
  return {
    isGeneratedCopy: (path, content) => {
      const entry = unchanged(path, content);
      return entry?.origin === 'inline' || (entry !== undefined && isBundledSkill(entry));
    },
    isCopyOfSource: (path, content) =>
      unchanged(path, content)?.origin === 'copy' || isUneditedCopy(path, content),
    isUneditedCopy,
  };
}

/** Files which the system adds to a folder, so they are no change of the user. */
const SYSTEM_FILES = new Set(['.DS_Store', 'Thumbs.db']);

/** The SKILL.md of each copy whose folder has only the files which compile wrote, unchanged. */
async function findUneditedCopies(
  manifest: GeneratedManifest,
  outputRoot: string,
  includeRecovered = false
): Promise<Set<string>> {
  const copies = Object.entries(manifest.files)
    .filter(
      ([path, entry]) =>
        entry.origin === 'copy' || (includeRecovered && entry.recovered && hasSkillFileName(path))
    )
    .map(([path]) => path);
  const unedited = await Promise.all(
    copies.map((path) => isUneditedSkill(manifest, path, outputRoot))
  );
  return new Set(copies.filter((_, index) => unedited[index]));
}

/**
 * Whether the folder of a skill is as compile left it. With one more, one less or one changed
 * file it can be a source which the user moved there. So can one which cannot be read, and one
 * with a link in its path or in it, because compile writes no links.
 */
async function isUneditedSkill(
  { files }: GeneratedManifest,
  skillFile: string,
  outputRoot: string,
  removed?: string
): Promise<boolean> {
  const folder = folderOf(skillFile);
  const listed = Object.entries(files).filter(
    ([path]) => path.startsWith(folder) && path !== removed
  );
  try {
    if (!(await hasUnchangedFolderNames(skillFile, outputRoot))) return false;
    // The names must be the same too: a disk which ignores case also finds a renamed file
    const own = new Set(await pathsBelow(folder, outputRoot));
    if (own.size !== listed.length || !listed.every(([path]) => own.has(path))) return false;
    const unchanged = await Promise.all(
      listed.map(async ([path, { sha256 }]) => {
        return (await hashFileOnDisk(resolve(outputRoot, path), sha256)) === sha256;
      })
    );
    return unchanged.every(Boolean);
  } catch {
    return false;
  }
}

/** A case-insensitive disk also finds a folder whose name the user changed. */
async function hasUnchangedFolderNames(path: string, outputRoot: string): Promise<boolean> {
  for (const folder of parentFolders(path)) {
    const absolutePath = resolve(outputRoot, folder);
    const stat = await lstat(absolutePath).catch(() => undefined);
    if (!stat?.isDirectory()) return false;
    const siblings = await readdir(dirname(absolutePath)).catch((): string[] => []);
    if (!siblings.includes(basename(absolutePath))) return false;
  }
  return true;
}

/** The path of all that is below a folder, but not of folders and files of the system. */
async function pathsBelow(folder: string, outputRoot: string): Promise<string[]> {
  // No recursive `readdir`: Node 26 enters linked folders there
  const entries = await readdir(resolve(outputRoot, folder), { withFileTypes: true });
  const paths = entries.map((entry) => {
    const path = `${folder}${entry.name}`;
    if (entry.isDirectory()) return pathsBelow(`${path}/`, outputRoot);
    return SYSTEM_FILES.has(entry.name) ? [] : [path];
  });
  return (await Promise.all(paths)).flat();
}

/**
 * Copies of a SKILL.md that is gone, while the skill now comes from `.prs` or
 * from another SKILL.md. The directory can hold the moved source, so it is
 * treated as files of the user.
 */
async function findOrphanedCopies(
  manifest: GeneratedManifest,
  sources: ReadSources,
  outputRoot: string,
  includeNativeSources = false
): Promise<Set<string>> {
  const root = await realpath(outputRoot).catch(() => outputRoot);
  const read = new Set(sources.read.map((path) => manifestKey(root, path)));
  const orphaned = await Promise.all(
    Object.entries(manifest.files)
      .filter(
        ([path, entry]) =>
          (entry.origin === 'copy' || (includeNativeSources && entry.source !== undefined)) &&
          !read.has(path)
      )
      .map(async ([path, entry]) => {
        // A marked file is generated, so it goes with its source.
        if (await isMarked(resolve(outputRoot, path))) return undefined;
        const gone =
          entry.source !== undefined &&
          (await hashFileOnDisk(resolve(outputRoot, entry.source))) === undefined;
        if (gone && entry.origin !== 'copy' && entry.source !== undefined) {
          if (recoveryFromOriginal(path, entry.source, manifest, sources, root)) {
            return undefined;
          }
        }
        const replaced =
          entry.origin === 'copy' && sources.inline.has(posix.basename(posix.dirname(path)));
        return gone || replaced ? path : undefined;
      })
  );
  return new Set(orphaned.filter((path): path is string => path !== undefined));
}

/** The resolver can select a copy of the same original as the source for a native output. */
function recoveryFromOriginal(
  path: string,
  original: string,
  manifest: GeneratedManifest | undefined,
  sources: ReadSources,
  root: string
): string | undefined {
  const chosen = sources.from.get(posix.basename(posix.dirname(path)));
  if (!chosen) return undefined;
  const key = manifestKey(root, chosen);
  const entry = manifest?.files[key];
  const isCopy = entry?.origin === 'copy' && entry.source === original;
  return isCopy || entry?.movedFrom === original ? key : undefined;
}

/**
 * Orphaned copies on disk that no marker proves to be generated, and which can be a moved
 * source. An unedited copy goes with its source when the run generates the skill nowhere.
 */
async function findUnmarkedOrphans(
  manifest: GeneratedManifest,
  sources: ReadSources,
  outputRoot: string,
  plannedPaths: ReadonlySet<string>
): Promise<string[]> {
  const skillName = (path: string): string => posix.basename(posix.dirname(path));
  const generated = new Set([...plannedPaths].filter(hasSkillFileName).map(skillName));
  const unedited = await findUneditedCopies(manifest, outputRoot);
  const orphaned = await Promise.all(
    [...(await findOrphanedCopies(manifest, sources, outputRoot))]
      .filter((path) => generated.has(skillName(path)) || !unedited.has(path))
      .map(async (path) => ((await isUnmarked(resolve(outputRoot, path))) ? path : undefined))
  );
  return orphaned.filter((path): path is string => path !== undefined);
}

/**
 * Directories of orphaned copies with files that stay on disk and leave the
 * manifest in this run, so this run is the only one that can name them.
 */
async function findLeftOrphanFiles(
  manifest: GeneratedManifest,
  sources: ReadSources,
  outputRoot: string,
  plannedPaths: ReadonlySet<string>,
  scope: ManifestScope
): Promise<string[]> {
  const skills = await findUnmarkedOrphans(manifest, sources, outputRoot, plannedPaths);
  const directories = skills.map((path) => `${posix.dirname(path)}/`);
  const left = await Promise.all(
    Object.entries(manifest.files)
      .filter(([path, entry]) => !plannedPaths.has(path) && isInScope(entry, scope))
      .filter(([path]) => directories.some((directory) => path.startsWith(directory)))
      // Presence only: a file that cannot be read is left too.
      .map(async ([path]) => ((await isFileOnDisk(resolve(outputRoot, path))) ? path : undefined))
  );
  const found = directories.filter((directory) => left.some((path) => path?.startsWith(directory)));
  found.sort(compareCodeUnits);
  return found.map((directory) => directory.slice(0, -1));
}

/**
 * The manifest to judge overwrites with. A skill that was its own source, or an
 * orphaned copy, was not read in this run and is replaced by another source of
 * the same name. Its files can be files of the user, so the manifest does not
 * claim them.
 *
 * @param manifest - Manifest of the output directory
 * @param sources - Skill sources of this run
 * @param outputRoot - Output directory
 */
export async function withoutReplacedSources(
  manifest: GeneratedManifest,
  sources: ReadSources,
  outputRoot: string
): Promise<GeneratedManifest> {
  const read = new Set(await sourceKeys(sources.read, outputRoot));
  const orphaned = await findOrphanedCopies(manifest, sources, outputRoot, true);
  const recovered = await findRecoveredFiles(manifest, sources, outputRoot);
  const replaced = Object.entries(manifest.files)
    .filter(
      ([path, entry]) =>
        recovered.has(path) ||
        (entry.origin === 'file' && !entry.recovered && !read.has(path)) ||
        orphaned.has(path)
    )
    .map(([path]) => `${posix.dirname(path)}/`);
  const files = Object.entries(manifest.files).filter(
    ([path]) => !replaced.some((directory) => path.startsWith(directory))
  );
  return { version: 1, files: Object.fromEntries(files) };
}

/** Each path with the hash that the manifest records for it. */
export function withRecordedHashes(
  manifest: GeneratedManifest | undefined,
  paths: readonly string[]
): Array<{ path: string; sha256: string }> {
  return paths.map((path) => ({ path, sha256: manifest?.files[path]?.sha256 ?? '' }));
}

/**
 * The manifest directories of universal skills, for {@link SkillSources}. The
 * default one always counts: a manifest can list files of a user there from
 * before the setting was changed or turned off.
 *
 * @param universalDir - The `universalDir` setting of the config
 */
export function universalSkillsKeys(universalDir: string | boolean | undefined): string[] {
  const directories = typeof universalDir === 'string' ? [universalDir, '.agents'] : ['.agents'];
  return directories.map(
    (directory) => `${posix.join(directory.replaceAll('\\', '/'), 'skills')}/`
  );
}

/**
 * Skill files whose current content on disk belongs to PromptScript: marked,
 * listed unchanged in the manifest, or already equal to the planned content.
 */
async function findOwnedSkillFiles(
  skillFiles: ReadonlySet<string>,
  outputs: Map<string, FormatterOutput>,
  outputRoot: string,
  isOwnFile: (path: string, content: string) => boolean
): Promise<Set<string>> {
  const owned = await Promise.all(
    [...skillFiles].map(async (skillFile) => {
      const path = resolve(outputRoot, skillFile);
      const content = await readFile(path, 'utf-8').catch(() => undefined);
      if (content === undefined) return undefined;
      const isOwned = content === outputs.get(skillFile)?.content || isOwnFile(skillFile, content);
      return isOwned ? skillFile : undefined;
    })
  );
  return new Set(owned.filter((file): file is string => file !== undefined));
}

/** Output settings which add text to a file: the marker mode and the configured header. */
export type AddedText = Pick<NonNullable<PromptScriptConfig['output']>, 'markers' | 'header'>;

/**
 * The ways in which an earlier release wrote a TOML file, from the new text. Those releases
 * did not escape a backslash in a multi-line string, and OpenHands had one `command` list.
 */
function earlierTomlRenderings(path: string, body: string): string[] {
  if (path === '.openhands/mcp_config.toml') {
    const joined = body.replaceAll(
      /^command = ("[^\n]*")(?:\nargs = \[([^\n]*)\])?$/gm,
      (_line, command: string, args?: string) =>
        `command = [${[command, args].filter(Boolean).join(', ')}]`
    );
    return [body, joined];
  }
  const unescaped = body.replaceAll(/"""[\s\S]*?"""/g, (text) => text.replaceAll('\\\\', '\\'));
  return [body, unescaped];
}

/**
 * Earlier releases wrote these files without a marker. Nothing is lost when the file
 * holds what such a release wrote for the same source, without the marker and the
 * configured header, which those releases added to marked files only.
 */
function isFromEarlierRelease(
  planned: FormatterOutput | undefined,
  existing: string,
  added: AddedText
): boolean {
  if (!planned || !(isPlainRulesPath(planned.path) || isMarkedTomlPath(planned.path))) return false;
  const current = existing.replaceAll('\r\n', '\n');
  if (added.markers === 'none') return planned.content === current;
  // A TOML string may quote a marker, so only the line which compile added goes
  if (isMarkedTomlPath(planned.path)) {
    const body = planned.content.replace(/^# promptscript-generated: [^\n]*\n/, '');
    return earlierTomlRenderings(planned.path, body).includes(current);
  }
  return (withoutInsertedMarker(planned.content, added.header) ?? planned.content) === current;
}

/**
 * The rule that says whether compile may overwrite an existing file. `compile`
 * and `diff` share it. A file belongs to PromptScript when it has a marker or the
 * manifest lists it unchanged. Resource files carry no marker: a run that keeps
 * the manifest needs them listed, also when the manifest is new or lost. Without
 * a manifest the skill file next to them decides, but not where a link leads: there
 * the folder can have files of the user.
 * A manifest left over from earlier settings is not kept up to date, so it
 * never makes the rule stricter.
 *
 * @param outputs - Planned outputs by path
 * @param outputRoot - Output directory
 * @param manifest - Generated files manifest of the previous run
 * @param keepsManifest - Whether this run writes the manifest
 * @param added - Settings which added text to the planned content
 * @param linked - Skill folders which are links
 */
export async function createOwnershipCheck(
  outputs: Map<string, FormatterOutput>,
  outputRoot: string,
  manifest: GeneratedManifest | undefined,
  keepsManifest = false,
  added: AddedText = {},
  linked?: LinkedSkills
): Promise<(path: string, content: string) => boolean> {
  const isOwnFile = (path: string, content: string): boolean =>
    isMarkedOutput(path, content, linked) ||
    isOwnedByManifest(manifest, path, content) ||
    isFromEarlierRelease(outputs.get(path), content, added);
  if (keepsManifest) return isOwnFile;
  const skillResources = collectSkillResourcePaths(outputs.keys());
  const ownedSkillFiles = await findOwnedSkillFiles(
    new Set(skillResources.values()),
    outputs,
    outputRoot,
    isOwnFile
  );
  return (path, content) => {
    if (isOwnFile(path, content)) return true;
    if (isInLinkTarget(path, linked)) return false;
    const skillFile = skillResources.get(path);
    return skillFile !== undefined && ownedSkillFiles.has(skillFile);
  };
}

/** Stale files of a previous run, split by whether they were edited since. */
export interface StaleManifestFiles {
  /** Unchanged since generated: safe to remove */
  unchanged: string[];
  /** Edited by hand since generated, or in a skill with such a file: kept and reported */
  edited: string[];
  /** Folders of the skills in `edited` which are kept whole, with a slash at the end */
  skillFolders?: string[];
  /** Records of a skill.md in `skillFolders` which is gone or used in another case: they stay */
  goneSkillFiles?: string[];
  /** Files of skill copies kept because the file they were generated from is gone */
  orphaned?: string[];
  /** Unmarked stale copies that could be the only remaining files of a moved skill */
  ambiguous?: { folders: string[]; files: string[] };
  /** All records below a folder which is kept as a changed skill, also of missing files */
  changed?: string[];
}

/**
 * Find files listed in the previous manifest, in the scope of this run, that
 * this run no longer generates and that still exist.
 *
 * @param manifest - Previous manifest
 * @param plannedPaths - Output paths of this run
 * @param outputRoot - Absolute output directory
 * @param scope - Build and targets of this run
 * @param sources - Skill sources of this run
 */
export async function findStaleManifestFiles(
  manifest: GeneratedManifest | undefined,
  plannedPaths: ReadonlySet<string>,
  outputRoot: string,
  scope: ManifestScope,
  sources?: SkillSources
): Promise<StaleManifestFiles> {
  const stale: StaleManifestFiles = { unchanged: [], edited: [] };
  if (!manifest) return stale;
  const own = await ownSkillDirectories(manifest, outputRoot, sources, plannedPaths);
  // `B.yaml` and `b.yaml` can be one file
  const ownFolded = own.map(foldCase);
  const config = scope.project === undefined ? undefined : foldCase(scope.project);
  const isSource = (path: string): boolean =>
    path === config || ownFolded.some((directory) => path.startsWith(directory));
  const candidates = Object.entries(manifest.files)
    .filter(([path, entry]) => !plannedPaths.has(normalizePath(path)) && isInScope(entry, scope))
    .filter(([path]) => !isSource(foldCase(normalizePath(path))))
    .sort(([a], [b]) => compareCodeUnits(a, b));
  // A CRLF checkout is not an edit, the cleanup removes it
  const hashes = await Promise.all(
    candidates.map(([path, entry]) => hashFileOnDisk(resolve(outputRoot, path), entry.sha256))
  );
  const found = candidates.filter((_, index) => hashes[index] !== undefined);
  const edited = candidates
    .filter(([, entry], index) => hashes[index] !== undefined && hashes[index] !== entry.sha256)
    .map(([path]) => path);
  const paths = candidates.map(([path]) => path);
  const changed = await changedSkillFolders(edited, paths, plannedPaths, manifest, outputRoot);
  const used = await usedInOtherCase(paths, plannedPaths, manifest, outputRoot);
  for (const [path] of found) {
    if (used.has(path)) continue;
    const keep = edited.includes(path) || changed.some((directory) => path.startsWith(directory));
    (keep ? stale.edited : stale.unchanged).push(path);
  }
  const skillFolders = changed.filter((folder) =>
    stale.edited.some((path) => path.startsWith(folder))
  );
  if (skillFolders.length > 0) stale.skillFolders = skillFolders;
  // Without this record the next run does not know that the folder is one of a skill
  const gone = paths.filter(
    (path, index) =>
      (hashes[index] === undefined || used.has(path)) &&
      hasSkillFileName(path) &&
      skillFolders.includes(folderOf(path))
  );
  if (gone.length > 0) stale.goneSkillFiles = gone;
  const orphaned = sources
    ? await findLeftOrphanFiles(manifest, sources, outputRoot, plannedPaths, scope)
    : [];
  if (orphaned.length > 0) stale.orphaned = orphaned;
  if (sources) await protectAmbiguousSkillCopies(stale, manifest, outputRoot);
  return stale;
}

/** Keep a stale unmarked skill until the user confirms what the manifest cannot tell us. */
async function protectAmbiguousSkillCopies(
  stale: StaleManifestFiles,
  manifest: GeneratedManifest,
  outputRoot: string
): Promise<void> {
  const candidates = stale.unchanged.filter(hasSkillFileName);

  const stalePaths = new Set(stale.unchanged.map(foldCase));
  const ambiguous = await Promise.all(
    candidates.map(async (path) => {
      const entry = manifest.files[path];
      if (entry?.origin === 'inline') return false;
      // A skill in another target can have the same name and an entirely different source.
      const source = entry?.source;
      const hasSource =
        source &&
        !stalePaths.has(foldCase(source)) &&
        (await isFileOnDisk(resolve(outputRoot, source))) &&
        (await isSourceOf(outputRoot, source, path));
      return !hasSource && !(await isMarked(resolve(outputRoot, path)));
    })
  );
  // Each file of a recovered folder needs the answer, also when its SKILL.md is gone
  const { files } = await withRecoveredCopies(manifest, outputRoot);
  const folderFor = recoveredFolderOf(files);
  const recovered = stale.unchanged.filter((path) => files[path]?.recovered).map(folderFor);
  const found = [
    ...new Set([...recovered, ...candidates.filter((_, index) => ambiguous[index]).map(folderOf)]),
  ];
  const folders = await keepChangedSkills(stale, found, manifest, outputRoot);
  if (folders.length === 0) return;
  const inFolder = (path: string): boolean => folders.some((folder) => path.startsWith(folder));
  stale.ambiguous = { folders, files: stale.unchanged.filter(inFolder) };
  stale.unchanged = stale.unchanged.filter((path) => !inFolder(path));
}

/**
 * A folder with one more, one less or one changed file is the skill of the user, so neither a
 * yes nor --force removes a part of it. When only its SKILL.md is gone, the unchanged
 * resources go after the question.
 *
 * @returns The folders which are as compile left them
 */
async function keepChangedSkills(
  stale: StaleManifestFiles,
  folders: readonly string[],
  manifest: GeneratedManifest,
  outputRoot: string
): Promise<string[]> {
  const listed = Object.keys(manifest.files).filter(hasSkillFileName);
  const untouched = await Promise.all(
    folders.map((folder) => {
      const skillFile = listed.find((path) => folderOf(path) === folder) ?? `${folder}SKILL.md`;
      return isUntouched(manifest, skillFile, outputRoot);
    })
  );
  const changed = folders.filter((_, index) => !untouched[index]);
  const isChanged = (path: string): boolean => changed.some((folder) => path.startsWith(folder));
  if (changed.length > 0) {
    stale.edited.push(...stale.unchanged.filter(isChanged));
    stale.unchanged = stale.unchanged.filter((path) => !isChanged(path));
    stale.skillFolders = [...new Set([...(stale.skillFolders ?? []), ...changed])];
    stale.changed = Object.keys(manifest.files).filter(isChanged);
  }
  return folders.filter((_, index) => untouched[index]);
}

export function ambiguousSkillRemovalWarning(folders: readonly string[]): string {
  return (
    `Kept unmarked skill copies that may be the only remaining files: ${folders.join(', ')}. ` +
    'Run prs compile --force to remove them.'
  );
}

/**
 * The stale paths whose file is there under a used path in another case. Another build can
 * have written the new name, and on a disk which ignores case both names are one file.
 */
async function usedInOtherCase(
  stale: readonly string[],
  plannedPaths: ReadonlySet<string>,
  manifest: GeneratedManifest,
  outputRoot: string
): Promise<Set<string>> {
  const old = new Set(stale);
  const inUse = [...plannedPaths, ...Object.keys(manifest.files).filter((path) => !old.has(path))];
  const byName = new Map(inUse.map((path) => [foldCase(path), path]));
  const isUsed = await Promise.all(
    stale.map(async (path) => {
      const other = byName.get(foldCase(path));
      return (
        other !== undefined &&
        (await isSameFile(resolve(outputRoot, path), resolve(outputRoot, other)))
      );
    })
  );
  return new Set(stale.filter((_, index) => isUsed[index]));
}

/**
 * Folders of skills which are not generated any more and which hold more than the generated
 * files. The user can have moved the whole skill there, so its other files are kept too. A
 * skill file with a marker is generated.
 */
async function changedSkillFolders(
  edited: readonly string[],
  stale: readonly string[],
  plannedPaths: ReadonlySet<string>,
  manifest: GeneratedManifest,
  outputRoot: string
): Promise<string[]> {
  // Found on the disk: the record of a skill.md which became SKILL.md is gone after one run
  const found = new Set(stale.flatMap(parentFolders));
  const generated = new Set([...plannedPaths].filter(hasSkillFileName).map(folderOf));
  const folders = [...found].filter((folder) => !generated.has(folder));
  const changed = await Promise.all(
    folders.map(async (folder) => {
      const names = await readdir(resolve(outputRoot, folder)).catch((): string[] => []);
      const skillFiles = names
        .map((name) => folder + name)
        .filter((path) => isSkillFile(path, manifest));
      const marked = await Promise.all(
        skillFiles.map((path) => isMarked(resolve(outputRoot, path)))
      );
      if (marked.every(Boolean)) return [];
      // A moved SKILL.md is next to or in place of a skill.md of gemini
      const isOther = skillFiles.some((path) => manifest.files[path] === undefined);
      const renamed = !(await hasUnchangedFolderNames(`${folder}SKILL.md`, outputRoot));
      return isOther || renamed || edited.some((path) => path.startsWith(folder)) ? [folder] : [];
    })
  );
  return changed.flat();
}

const folderOf = (path: string): string => `${posix.dirname(path)}/`;

/** The folders above a path, without the output directory itself. */
function parentFolders(path: string): string[] {
  const names = path.split('/').slice(0, -1);
  return names.map((_, index) => `${names.slice(0, index + 1).join('/')}/`);
}

/** Gemini can have a skill.md, a second file next to SKILL.md on a case-sensitive disk. */
function hasSkillFileName(path: string): boolean {
  return posix.basename(path).toLowerCase() === 'skill.md';
}

/**
 * Whether it is the file of a skill. A command or an agent can have that name too, and an
 * own SKILL.md can lie in a folder above. With another `skillBaseDir` only a record tells.
 */
function isSkillFile(path: string, { files }: GeneratedManifest): boolean {
  if (/(^|\/)skills\/[^/]+\/skill\.md$/i.test(path)) return true;
  if (!path.endsWith('/SKILL.md')) return false;
  return [path, `${folderOf(path)}skill.md`].some((listed) => files[listed] !== undefined);
}

/**
 * Directories of skills that are their own source, and of each skill which this run
 * has read. Their files stay when no target writes them any more, because they are
 * files of the user. A skill file without a marker and without a recorded origin
 * counts as one.
 */
async function ownSkillDirectories(
  manifest: GeneratedManifest,
  outputRoot: string,
  sources: SkillSources | undefined,
  plannedPaths: ReadonlySet<string>
): Promise<string[]> {
  const files = Object.entries(manifest.files).filter(
    ([path, entry]) => entry.origin === 'file' && (!entry.recovered || hasSkillFileName(path))
  );
  const userSources = await Promise.all(
    files.map(async ([path, { recovered }]) => {
      // A recovered folder which the user has not changed can be removed after the question
      if (sources && recovered && (await isUntouched(manifest, path, outputRoot))) {
        return undefined;
      }
      return path;
    })
  );
  const listed = userSources.filter((path): path is string => path !== undefined);
  if (sources) {
    const orphans = await findUnmarkedOrphans(manifest, sources, outputRoot, plannedPaths);
    const read = await sourceKeys(sources.read, outputRoot);
    const unknown = await Promise.all(
      Object.entries(manifest.files)
        .filter(([, entry]) => entry.origin === undefined && !isBundledSkill(entry))
        .map(async ([path]) => ((await isUnmarked(resolve(outputRoot, path))) ? path : undefined))
    );
    listed.push(
      ...orphans,
      ...read,
      ...unknown
        .filter((path): path is string => path !== undefined)
        .filter((path) => isUniversalSkillFile(path, sources))
    );
  }
  return listed.map((path) => `${posix.dirname(path)}/`);
}

/** Whether the user has changed nothing in a recovered folder, but can have removed SKILL.md. */
async function isUntouched(
  manifest: GeneratedManifest,
  skillFile: string,
  outputRoot: string
): Promise<boolean> {
  const isThere = await isFileOnDisk(resolve(outputRoot, skillFile));
  return isUneditedSkill(manifest, skillFile, outputRoot, isThere ? undefined : skillFile);
}

/** Whether a manifest path is a SKILL.md in a universal skills directory. */
function isUniversalSkillFile(path: string, { directories }: SkillSources): boolean {
  return path.endsWith('/SKILL.md') && directories.some((directory) => path.startsWith(directory));
}

async function isFileOnDisk(path: string): Promise<boolean> {
  const stat = await lstat(path).catch(() => undefined);
  return stat?.isFile() === true;
}

/** Whether a file exists and carries no generation marker. */
async function isUnmarked(path: string): Promise<boolean> {
  const content = await readFile(path, 'utf-8').catch(() => undefined);
  return content !== undefined && !hasMarkerHeader(content);
}

/** Whether a file exists and carries a generation marker. */
async function isMarked(path: string): Promise<boolean> {
  const content = await readFile(path, 'utf-8').catch(() => undefined);
  return content !== undefined && hasMarkerHeader(content);
}

/** Manifest keys of the skill files that were read as sources. */
async function sourceKeys(read: readonly string[], outputRoot: string): Promise<string[]> {
  if (read.length === 0) return [];
  const root = await realpath(outputRoot).catch(() => outputRoot);
  return read.map((path) => manifestKey(root, path));
}

/** What a run knows about the skill files it handled. */
export interface SkillRunFacts {
  /** Paths where a file on disk replaced the injected skill. */
  readonly displacedSkills?: ReadonlySet<string>;
  /** Skill sources of the run. */
  readonly sources?: SkillSources;
  /** All planned outputs of the run, also those which it did not write */
  readonly outputs?: ReadonlyMap<string, unknown>;
  /**
   * Absolute paths the run wrote. With it, a skill file that the run did not
   * write and that was not listed before stays out.
   */
  readonly written?: ReadonlySet<string>;
  /**
   * Absolute paths of the files which held the planned content when the run was done with
   * them. A later change is an edit, so they are not hashed from the disk.
   */
  readonly settled?: ReadonlySet<string>;
  /** Absolute paths of the skill files that had a marker before this run */
  readonly markedBefore?: ReadonlySet<string>;
  /** Absolute paths of the files that keep their own line endings in this run */
  readonly ownLineEndings?: ReadonlySet<string>;
  /** Copies which stay, as the manifest cannot tell that they are not the only files of a skill */
  readonly keptCopies?: ReadonlySet<string>;
  /** Absolute paths of the files which the run kept with other content than planned */
  readonly keptFiles?: ReadonlySet<string>;
}

/**
 * Build the next manifest: entries of other builds and targets stay, entries
 * of this run are the files it generated, hashed as the run left them, and
 * stale files that were edited stay listed until someone deletes them.
 *
 * @param previous - Previous manifest
 * @param generated - Generated outputs of this run that exist on disk
 * @param outputRoot - Absolute output directory
 * @param scope - Build and targets of this run
 * @param keptStale - Stale paths that were kept because they were edited
 * @param facts - What is known about the skills of this run
 */
export async function buildGeneratedManifest(
  previous: GeneratedManifest | undefined,
  generated: readonly FormatterOutput[],
  outputRoot: string,
  scope: ManifestScope,
  keptStale: readonly string[],
  facts: SkillRunFacts = {}
): Promise<Record<string, GeneratedManifestEntry>> {
  const { displacedSkills, sources, written, settled, markedBefore, ownLineEndings } = facts;
  const files: Record<string, GeneratedManifestEntry> = {};
  const kept = new Set(keptStale);
  for (const [path, entry] of Object.entries(previous?.files ?? {})) {
    const others = usersOf(entry).filter((user) => !isUserInScope(user, scope));
    // Nobody else drops the entry of a gone owner when its file is removed
    if (entry.isGone && !(await isFileOnDisk(resolve(outputRoot, path)))) continue;
    if (kept.has(path)) files[path] = entry;
    else if (others.length > 0) files[path] = withUsers(entry, others);
  }
  const tracked = generated.filter(
    (output) => isManifestTracked(output) && output.path !== GENERATED_MANIFEST_FILE
  );
  const hashes = await Promise.all(
    tracked.map(async (output) => {
      const file = resolve(outputRoot, output.path);
      const last = previous?.files[output.path]?.sha256;
      if (settled?.has(file) && (await isFileOnDisk(file))) return hashText(output.content, last);
      return hashFileOnDisk(file, last);
    })
  );
  const skillFiles = tracked.map(({ path }) => path).filter(hasSkillFileName);
  const marked = new Set<string>();
  await Promise.all(
    skillFiles.map(async (path) => {
      if (await isMarked(resolve(outputRoot, path))) marked.add(path);
    })
  );
  const originOf = await skillOriginRule(previous, sources, outputRoot, marked);
  // Discovery reports resolved paths.
  const root = sources ? await realpath(outputRoot).catch(() => outputRoot) : outputRoot;
  const skillResources = collectSkillResourcePaths(generated.map((output) => output.path));
  // A skill directory can be removed as a whole, so a file that only happens to equal
  // the output is not claimed there: it must be written or listed before. When the
  // manifest has no record of the skill, a marker that its skill file had before this
  // run shows that PromptScript generated the files beside it. A file with other line
  // endings that was not listed stays unlisted, so a later run does not rewrite it.
  const isForeign = ({ path }: FormatterOutput): boolean => {
    const file = resolve(outputRoot, path);
    if (previous?.files[path] !== undefined || written?.has(file)) return false;
    // A config.toml which the user wrote can equal the output, listing it would remove it later
    if (isCodexConfigPath(path) && written !== undefined) return true;
    if (ownLineEndings?.has(file)) return true;
    const skillFile = skillResources.get(path) ?? (path.endsWith('/SKILL.md') ? path : undefined);
    if (skillFile === undefined || written === undefined) return false;
    if (previous?.files[skillFile] !== undefined) return true;
    return markedBefore?.has(resolve(outputRoot, skillFile)) !== true;
  };
  tracked.forEach((output, index) => {
    const sha256 = hashes[index];
    if (sha256 === undefined || isForeign(output)) return;
    // The bundled skill of the last run can be found on disk as a skill of a target, which
    // then replaces the injected one in the plan. While its bytes are the same it stays
    // the bundled one, so the manifest is stable.
    const last = previous?.files[output.path];
    const users = last ? usersOf(last) : [];
    const bundled =
      displacedSkills?.has(output.path) === true &&
      users.find((user) => isSameUser(user, scope))?.target === 'promptscript' &&
      last?.sha256 === sha256;
    const user = {
      target: bundled ? 'promptscript' : output.target,
      build: scope.build,
      project: scope.project,
    };
    const origin = originOf(output, sha256, last);
    let fileSource: string | undefined;
    if (sources && origin === 'copy') {
      fileSource = copySource(sources, output.path, root, last).source;
    } else if (
      sources &&
      origin === undefined &&
      !marked.has(output.path) &&
      isNativeSkillFile(output, sources)
    ) {
      const written = sources.written.has(resolve(outputRoot, output.path));
      fileSource = nativeSource(sources, output.path, root, { written, sha256, last });
    }
    const entry = withUsers(
      {
        sha256,
        origin,
        ...(fileSource === undefined ? {} : { source: fileSource }),
      },
      [user, ...users]
    );
    // While the content is the same, only the first user says where it came from, or each run
    // would change it
    files[output.path] =
      last?.sha256 === sha256 && !isSameUser(entry, scope)
        ? withUsers(last, [user, ...users])
        : entry;
  });
  const planned = new Set(tracked.map(({ path }) => path));
  await holdRecoveredRecords(files, previous, outputRoot, planned, facts);
  await recordKeptCopies(files, planned, outputRoot, facts.keptCopies);
  return files;
}

/**
 * An earlier release removes a kept copy as stale, unless its record says that it is a file. A
 * copy whose source is there stays as it is, as this run or the next one can write it again.
 */
async function recordKeptCopies(
  files: Record<string, GeneratedManifestEntry>,
  planned: ReadonlySet<string>,
  outputRoot: string,
  keptCopies: ReadonlySet<string> = new Set()
): Promise<void> {
  const paths = [...keptCopies].filter((path) => files[path] && !planned.has(path));
  const folders = await Promise.all(
    paths.filter(hasSkillFileName).map(async (path) => {
      const source = files[path]?.source;
      const hasSource = source && (await isSourceOf(outputRoot, source, path));
      return hasSource ? undefined : folderOf(path);
    })
  );
  for (const path of paths) {
    if (folders.some((folder) => folder !== undefined && path.startsWith(folder))) {
      files[path] = recoveredRecord(files[path]!);
    }
  }
}

/**
 * Keep each record of a recovered folder for the confirmed cleanup, also in an installed skill.
 * A file which the user removed stays listed, so the folder counts as changed. Below a link the
 * files belong to another place, so there the records go.
 * Where this run has generated the SKILL.md, the skill has a source again: the files of an
 * earlier recovery which the run does not plan lose their record, so nothing removes them.
 * A folder in which the run kept a file stays recovered as a whole.
 */
async function holdRecoveredRecords(
  files: Record<string, GeneratedManifestEntry>,
  previous: GeneratedManifest | undefined,
  outputRoot: string,
  generated: ReadonlySet<string>,
  { outputs, keptFiles }: SkillRunFacts
): Promise<void> {
  if (!previous) return;
  const { files: records } = await withRecoveredCopies(previous, outputRoot);
  const written = [...generated].filter(hasSkillFileName).map(folderOf);
  const folderFor = recoveredFolderOf(records);
  const skills = Object.entries(records)
    .filter(([path, entry]) => entry.recovered && hasSkillFileName(path))
    .map(([path]) => folderOf(path));
  // A skill can be in the folder of another one, so each folder above a file counts
  const foldersOf = (path: string): string[] => [
    folderFor(path),
    ...skills.filter((folder) => path.startsWith(folder)),
  ];
  const held = new Set(
    [...(outputs?.keys() ?? [])]
      .filter((path) => keptFiles?.has(resolve(outputRoot, path)))
      .flatMap(foldersOf)
  );
  const isHeld = (path: string): boolean => foldersOf(path).some((folder) => held.has(folder));
  await Promise.all(
    Object.entries(records)
      .filter(([path, entry]) => entry.recovered && (!generated.has(path) || isHeld(path)))
      .map(async ([path, entry]) => {
        // A planned file which the run kept is still the file of the user
        const kept = isHeld(path);
        if (!kept && !outputs?.has(path) && written.some((folder) => path.startsWith(folder))) {
          if (previous.files[path]?.recovered) delete files[path];
        } else if (
          !isBelowLink(outputRoot, path) &&
          // A kept file shows that the folder is there, also when only its letter case differs
          (kept || (await isKeptFolder(folderFor(path), outputRoot)))
        ) {
          // The hash is the one of this run, which can have written the file after a yes. A
          // build which generates the file now stays one of its users.
          const now = files[path];
          files[path] = now
            ? withUsers({ ...entry, sha256: now.sha256 }, [...usersOf(now), ...usersOf(entry)])
            : entry;
        }
      })
  );
}

/** Whether the folder of a record is still there and is not a link now. */
async function isKeptFolder(folder: string, outputRoot: string): Promise<boolean> {
  return (
    existsSync(resolve(outputRoot, folder)) &&
    (await hasUnchangedFolderNames(`${folder}SKILL.md`, outputRoot))
  );
}

/** The source of the skill file of a tool: that of this run, or none. */
function nativeSource(
  sources: SkillSources,
  path: string,
  root: string,
  { written, sha256, last }: { written: boolean; sha256: string; last?: GeneratedManifestEntry }
): string | undefined {
  let source: string | undefined;
  if (written) {
    source = copySource(sources, path, root, undefined).source;
  } else if (last?.sha256 === sha256 && last.source !== undefined) {
    // The file is what this run generates, so the place it is read from now is its source
    source = copySource(sources, path, root, last).source;
  }
  return source === path ? undefined : source;
}

/** The source field of a copy: the file of this run, or the one recorded before. */
function copySource(
  sources: SkillSources,
  path: string,
  root: string,
  last: GeneratedManifestEntry | undefined
): { source?: string } {
  const file = sources.from.get(posix.basename(posix.dirname(path)));
  if (file === undefined) return last?.source === undefined ? {} : { source: last.source };
  const source = manifestKey(root, file);
  return source.startsWith('../') || isAbsolute(source) ? {} : { source };
}

/**
 * The origin of each file this run lists. Only PromptScript writing a file that
 * it did not read, or an unchanged file whose source is elsewhere, makes it a
 * copy, so a skill of the user is never taken for one. Only a skill known to be
 * written in `.prs` is `inline`, the copy that goes with its source.
 */
async function skillOriginRule(
  previous: GeneratedManifest | undefined,
  sources: SkillSources | undefined,
  outputRoot: string,
  marked: ReadonlySet<string>
): Promise<
  (
    output: FormatterOutput,
    sha256: string,
    last?: GeneratedManifestEntry
  ) => SkillOrigin | undefined
> {
  if (!sources) return () => undefined;
  const read = new Set(await sourceKeys(sources.read, outputRoot));
  const orphaned = previous
    ? await findOrphanedCopies(previous, sources, outputRoot)
    : new Set<string>();
  return (output, sha256, last) => {
    const { path, target } = output;
    const written = sources.written.has(resolve(outputRoot, path));
    const inline = sources.inline.has(posix.basename(posix.dirname(path)));
    if (!isUniversalSkillFile(path, sources)) {
      const recordedInline = last?.origin === 'inline' && last.sha256 === sha256;
      return inline &&
        !marked.has(path) &&
        (written || recordedInline) &&
        isNativeSkillFile(output, sources)
        ? 'inline'
        : undefined;
    }
    if (read.has(path)) return 'file';
    const theirs = last?.sha256 !== sha256 || last.origin === 'file' || orphaned.has(path);
    // A marked file is generated, whoever wrote it last.
    if (!written && theirs && !marked.has(path)) return 'file';
    return inline || target === 'promptscript' ? 'inline' : 'copy';
  };
}

/** Whether the artifact is the entry file in a target's skill directory. */
function isNativeSkillFile({ path, target }: FormatterOutput, sources: SkillSources): boolean {
  return (
    target !== undefined &&
    hasSkillFileName(path) &&
    classifyOutputResource(target, path, sources.skillBaseDirs?.get(target)) === 'skills'
  );
}

/**
 * Hash of a regular file, or undefined when there is none. A file that differs
 * from the expected hash only by CRLF line endings gives the expected hash.
 */
async function hashFileOnDisk(path: string, expected?: string): Promise<string | undefined> {
  const stat = await lstat(path).catch(() => undefined);
  if (!stat?.isFile()) return undefined;
  return hashText(await readFile(path), expected);
}

/**
 * Hash of the content with LF line endings, so that it holds in a checkout where Git changed
 * them. A record of the bytes as they are, which an earlier release wrote, stays.
 */
function hashText(content: string | Buffer, expected?: string): string {
  const exact = hashContent(content);
  return exact === expected ? exact : hashContent(crlfToLf(content));
}

function isSkillOrigin(value: unknown): value is SkillOrigin {
  return value === 'file' || value === 'inline' || value === 'copy';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
