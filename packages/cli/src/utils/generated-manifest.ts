import { createHash } from 'node:crypto';
import { lstat, readdir, readFile, realpath } from 'node:fs/promises';
import { dirname, isAbsolute, join, posix, relative, resolve, win32 } from 'node:path';
import type { FormatterOutput } from '@promptscript/compiler';
import {
  collectSkillResourcePaths,
  compareCodeUnits,
  isGeneratedByPromptScript,
} from '@promptscript/core';
import { isHookOutputPath } from './managed-output-cleanup.js';
import { isPromptScriptOwnedOutput } from './output-ownership.js';

/** File name of the generated files manifest, written in the output directory. */
export const GENERATED_MANIFEST_FILE = '.promptscript-generated.json';

/** One generated file in the manifest. */
export interface GeneratedManifestEntry {
  /** SHA-256 of the file content as written */
  sha256: string;
  /** Target that generated the file */
  target?: string;
  /** Build profile that generated the file */
  build?: string;
  /**
   * Set for a skill file in the universal directory. `file` says that it is its
   * own source. `inline` and `copy` say that it was generated from a skill written
   * in a `.prs` file or from another file, so it is not read back.
   */
  origin?: SkillOrigin;
  /** The SKILL.md a `copy` was generated from, when it lies in the output directory */
  source?: string;
  /**
   * Files that a forced overwrite of this skill file left in its directory, with
   * their hashes. While unchanged they do not turn the copy into a source.
   */
  leftover?: Record<string, string>;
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
  /** Skill directory of the universal directory, undefined when it is turned off */
  directory?: string;
  /** Absolute paths of the files this run wrote */
  written: ReadonlySet<string>;
  /** Absolute paths this run wrote over a file it did not own */
  forced?: ReadonlySet<string>;
}

/** Manifest of the files PromptScript generated in one output directory. */
export interface GeneratedManifest {
  version: 1;
  /** Entries by output path, relative to the output directory */
  files: Record<string, GeneratedManifestEntry>;
}

/** What one compile run covers: a build profile and its targets. */
export interface ManifestScope {
  /** Build profile, undefined for the default project compile */
  build?: string;
  /** Compiled targets, undefined when all configured targets are compiled */
  targets?: ReadonlySet<string>;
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
  return output.merge === undefined && !isHookOutputPath(output.path);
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
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || parsed['version'] !== 1 || !isRecord(parsed['files'])) {
      return undefined;
    }
    const files: Record<string, GeneratedManifestEntry> = {};
    for (const [path, value] of Object.entries(parsed['files'])) {
      const entry = isInside(path) ? readEntry(value) : undefined;
      if (entry) files[path] = entry;
    }
    return { version: 1, files };
  } catch {
    return undefined;
  }
}

/** One manifest entry, without the fields that do not have the right type. */
function readEntry(value: unknown): GeneratedManifestEntry | undefined {
  if (!isRecord(value) || typeof value['sha256'] !== 'string') return undefined;
  const source = value['source'];
  const leftover = readLeftover(value['leftover']);
  return {
    sha256: value['sha256'],
    ...(typeof value['target'] === 'string' ? { target: value['target'] } : {}),
    ...(typeof value['build'] === 'string' ? { build: value['build'] } : {}),
    ...(isSkillOrigin(value['origin']) ? { origin: value['origin'] } : {}),
    ...(typeof source === 'string' && isInside(source) ? { source } : {}),
    ...(leftover === undefined ? {} : { leftover }),
  };
}

/**
 * Whether a manifest path stays in the output directory. A manifest is a file in
 * the repository, so a path in it must not make PromptScript read elsewhere.
 */
function isInside(path: string): boolean {
  const normalized = posix.normalize(path.replaceAll('\\', '/'));
  return (
    !posix.isAbsolute(normalized) &&
    !win32.isAbsolute(path) &&
    normalized !== '..' &&
    !normalized.startsWith('../')
  );
}

function readLeftover(value: unknown): Record<string, string> | undefined {
  if (!isRecord(value)) return undefined;
  const files = Object.entries(value).filter(
    (file): file is [string, string] => isInside(file[0]) && typeof file[1] === 'string'
  );
  return files.length > 0 ? Object.fromEntries(files) : undefined;
}

/** Render a manifest with sorted paths, so equal content gives equal bytes. */
export function renderGeneratedManifest(files: Record<string, GeneratedManifestEntry>): string {
  const sorted: Record<string, GeneratedManifestEntry> = {};
  for (const path of Object.keys(files).sort(compareCodeUnits)) {
    const entry = files[path]!;
    sorted[path] = {
      sha256: entry.sha256,
      ...(entry.target !== undefined ? { target: entry.target } : {}),
      ...(entry.build !== undefined ? { build: entry.build } : {}),
      ...(entry.origin === undefined ? {} : { origin: entry.origin }),
      ...(entry.source === undefined ? {} : { source: entry.source }),
      ...(entry.leftover === undefined ? {} : { leftover: entry.leftover }),
    };
  }
  return `${JSON.stringify({ version: 1, files: sorted }, null, 2)}\n`;
}

/** Whether a manifest entry belongs to the files this run generates. */
export function isInScope(entry: GeneratedManifestEntry, scope: ManifestScope): boolean {
  if (entry.build !== scope.build) return false;
  if (scope.targets === undefined) return true;
  return entry.target !== undefined && scope.targets.has(entry.target);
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
  return manifest?.files[path]?.sha256 === hashContent(content);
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
}

/**
 * Recognize the skill files that an earlier compile generated. Without a marker
 * such a copy looks like a skill of the user when a target writes into the
 * universal directory, so the manifest decides. A skill directory with an edited
 * or added file stays a source, and so does a file of a manifest that records no
 * origin, except for the bundled skill.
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
  const edited = new Set<string>();
  await Promise.all(
    Object.entries(manifest.files)
      .filter(([, entry]) => entry.origin === 'inline' || entry.origin === 'copy')
      .map(async ([key]) => {
        if (!(await isUntouchedDirectory(manifest, root, dirname(resolve(root, key))))) {
          edited.add(key);
        }
      })
  );
  const unchanged = (path: string, content: string): GeneratedManifestEntry | undefined => {
    const key = manifestKey(root, path);
    return !edited.has(key) && isOwnedByManifest(manifest, key, content)
      ? manifest.files[key]
      : undefined;
  };
  return {
    isGeneratedCopy: (path, content) => {
      const entry = unchanged(path, content);
      return entry?.origin === 'inline' || entry?.target === 'promptscript';
    },
    isCopyOfSource: (path, content) => unchanged(path, content)?.origin === 'copy',
  };
}

/**
 * Copies of a SKILL.md that is gone, while the skill now comes from `.prs` or
 * from another SKILL.md. The directory can hold the moved source, so it is
 * treated as files of the user.
 */
async function findOrphanedCopies(
  manifest: GeneratedManifest,
  sources: ReadSources,
  outputRoot: string
): Promise<Set<string>> {
  const read = new Set(await sourceKeys(sources.read, outputRoot));
  const orphaned = await Promise.all(
    Object.entries(manifest.files)
      .filter(([path, entry]) => entry.origin === 'copy' && !read.has(path))
      .map(async ([path, entry]) => {
        // A marked file is generated, so it goes with its source.
        if (await isMarked(resolve(outputRoot, path))) return undefined;
        const gone =
          entry.source !== undefined &&
          (await hashFileOnDisk(resolve(outputRoot, entry.source))) === undefined;
        return gone || sources.inline.has(posix.basename(posix.dirname(path))) ? path : undefined;
      })
  );
  return new Set(orphaned.filter((path): path is string => path !== undefined));
}

/** Orphaned copies on disk that no marker proves to be generated. */
async function findUnmarkedOrphans(
  manifest: GeneratedManifest,
  sources: ReadSources,
  outputRoot: string
): Promise<string[]> {
  const orphaned = await Promise.all(
    [...(await findOrphanedCopies(manifest, sources, outputRoot))].map(async (path) =>
      (await isUnmarked(resolve(outputRoot, path))) ? path : undefined
    )
  );
  return orphaned.filter((path): path is string => path !== undefined);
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
  const orphaned = await findOrphanedCopies(manifest, sources, outputRoot);
  const replaced = Object.entries(manifest.files)
    .filter(([path, entry]) => (entry.origin === 'file' && !read.has(path)) || orphaned.has(path))
    .map(([path]) => `${posix.dirname(path)}/`);
  const files = Object.entries(manifest.files).filter(
    ([path]) => !replaced.some((directory) => path.startsWith(directory))
  );
  return { version: 1, files: Object.fromEntries(files) };
}

/** Whether every file in a directory is one the manifest lists unchanged. */
async function isUntouchedDirectory(
  manifest: GeneratedManifest,
  root: string,
  directory: string
): Promise<boolean> {
  const entries = await readdir(directory, { recursive: true, withFileTypes: true }).catch(
    () => []
  );
  const untouched = await Promise.all(
    entries
      // Dot files come from the OS or an editor and are never skill resources.
      .filter((entry) => !entry.isDirectory() && !entry.name.startsWith('.'))
      .map(async (entry) => {
        const path = join(entry.parentPath, entry.name);
        const key = manifestKey(root, path);
        const known =
          manifest.files[key]?.sha256 ??
          Object.values(manifest.files).find((file) => file.leftover?.[key])?.leftover?.[key];
        return known !== undefined && known === (await hashFileOnDisk(path));
      })
  );
  return untouched.every(Boolean);
}

/**
 * The manifest directory of universal skills, for {@link SkillSources}.
 *
 * @param universalDir - Universal directory as configured
 */
export function universalSkillsKey(universalDir: string): string {
  return `${posix.join(universalDir.replaceAll('\\', '/'), 'skills')}/`;
}

/**
 * Skill files whose current content on disk belongs to PromptScript: marked,
 * listed unchanged in the manifest, or already equal to the planned content.
 */
async function findOwnedSkillFiles(
  skillFiles: ReadonlySet<string>,
  outputs: Map<string, FormatterOutput>,
  outputRoot: string,
  manifest: GeneratedManifest | undefined,
  markedOnly: boolean
): Promise<Set<string>> {
  const owned = await Promise.all(
    [...skillFiles].map(async (skillFile) => {
      const path = resolve(outputRoot, skillFile);
      const content = await readFile(path, 'utf-8').catch(() => undefined);
      if (content === undefined) return undefined;
      const isOwned =
        isPromptScriptOwnedOutput(skillFile, content) ||
        (!markedOnly &&
          (content === outputs.get(skillFile)?.content ||
            isOwnedByManifest(manifest, skillFile, content)));
      return isOwned ? skillFile : undefined;
    })
  );
  return new Set(owned.filter((file): file is string => file !== undefined));
}

/**
 * The rule that says whether compile may overwrite an existing file. `compile`
 * and `diff` share it. A file belongs to PromptScript when it has a marker, the
 * manifest lists it unchanged, or it is a resource of an owned skill. Resource
 * files carry no marker, so without a manifest entry the skill file next to them
 * decides. A project that keeps a manifest needs proof for each resource.
 *
 * @param outputs - Planned outputs by path
 * @param outputRoot - Output directory
 * @param manifest - Generated files manifest of the previous run
 * @param keepsManifest - Whether this project writes the manifest. A listed
 * resource is then owned only while unchanged, and an unlisted one only next to
 * a marked skill file
 */
export async function createOwnershipCheck(
  outputs: Map<string, FormatterOutput>,
  outputRoot: string,
  manifest: GeneratedManifest | undefined,
  keepsManifest = false
): Promise<(path: string, content: string) => boolean> {
  const isOwnFile = (path: string, content: string): boolean =>
    isPromptScriptOwnedOutput(path, content) || isOwnedByManifest(manifest, path, content);
  const skillResources = collectSkillResourcePaths(outputs.keys());
  const ownedSkillFiles = await findOwnedSkillFiles(
    new Set(skillResources.values()),
    outputs,
    outputRoot,
    manifest,
    keepsManifest
  );
  return (path, content) => {
    if (isOwnFile(path, content)) return true;
    if (keepsManifest && manifest?.files[path] !== undefined) return false;
    const skillFile = skillResources.get(path);
    return skillFile !== undefined && ownedSkillFiles.has(skillFile);
  };
}

/** Stale files of a previous run, split by whether they were edited since. */
export interface StaleManifestFiles {
  /** Unchanged since generated: safe to remove */
  unchanged: string[];
  /** Edited by hand since generated: kept and reported */
  edited: string[];
  /** Skill files kept because the file they were generated from is gone */
  orphaned?: string[];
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
  const own = await ownSkillDirectories(manifest, outputRoot, sources);
  const candidates = Object.entries(manifest.files)
    .filter(([path, entry]) => !plannedPaths.has(path) && isInScope(entry, scope))
    .filter(([path]) => !own.some((directory) => path.startsWith(directory)))
    .sort(([a], [b]) => compareCodeUnits(a, b));
  const hashes = await Promise.all(
    candidates.map(([path]) => hashFileOnDisk(resolve(outputRoot, path)))
  );
  candidates.forEach(([path, entry], index) => {
    const hash = hashes[index];
    if (hash === undefined) return;
    if (hash === entry.sha256) stale.unchanged.push(path);
    else stale.edited.push(path);
  });
  const orphaned = sources
    ? (await findUnmarkedOrphans(manifest, sources, outputRoot)).filter(
        (path) => !plannedPaths.has(path) && isInScope(manifest.files[path]!, scope)
      )
    : [];
  if (orphaned.length > 0) stale.orphaned = orphaned.sort(compareCodeUnits);
  return stale;
}

/**
 * Directories of skills that are their own source. Their files stay when no
 * target writes them any more, because they are files of the user. A skill file
 * without a marker and without a recorded origin counts as one.
 */
async function ownSkillDirectories(
  manifest: GeneratedManifest,
  outputRoot: string,
  sources: SkillSources | undefined
): Promise<string[]> {
  const listed = Object.entries(manifest.files)
    .filter(([, entry]) => entry.origin === 'file')
    .map(([path]) => path);
  if (sources) {
    listed.push(...(await findUnmarkedOrphans(manifest, sources, outputRoot)));
    const read = await sourceKeys(sources.read, outputRoot);
    const unknown = await Promise.all(
      Object.entries(manifest.files)
        .filter(([, entry]) => entry.origin === undefined && entry.target !== 'promptscript')
        .map(async ([path]) => ((await isUnmarked(resolve(outputRoot, path))) ? path : undefined))
    );
    listed.push(
      ...[...read, ...unknown.filter((path): path is string => path !== undefined)].filter(
        (path) =>
          sources.directory !== undefined &&
          path.startsWith(sources.directory) &&
          path.endsWith('/SKILL.md')
      )
    );
  }
  return listed.map((path) => `${posix.dirname(path)}/`);
}

/** Whether a file exists and carries no generation marker. */
async function isUnmarked(path: string): Promise<boolean> {
  const content = await readFile(path, 'utf-8').catch(() => undefined);
  return content !== undefined && !isGeneratedByPromptScript(content);
}

/** Whether a file exists and carries a generation marker. */
async function isMarked(path: string): Promise<boolean> {
  const content = await readFile(path, 'utf-8').catch(() => undefined);
  return content !== undefined && isGeneratedByPromptScript(content);
}

/**
 * Remove the marker from planned skill files that are their own source. A marker
 * would make the file of the user look generated, so later edits would be
 * ignored and the file could be removed.
 *
 * @param outputs - Planned outputs by path, changed in place
 * @param read - Skill files that were read as sources
 * @param outputRoot - Output directory
 */
export async function unmarkSkillSources(
  outputs: Map<string, FormatterOutput>,
  read: readonly string[],
  outputRoot: string
): Promise<void> {
  const keys = new Set(await sourceKeys(read, outputRoot));
  for (const [path, output] of outputs) {
    if (!keys.has(path)) continue;
    const content = output.content.replace(/^---\n# promptscript-generated:[^\n]*\n/, '---\n');
    outputs.set(path, { ...output, content });
  }
}

/** Manifest keys of the skill files that were read as sources. */
async function sourceKeys(read: readonly string[], outputRoot: string): Promise<string[]> {
  if (read.length === 0) return [];
  const root = await realpath(outputRoot).catch(() => outputRoot);
  return read.map((path) => manifestKey(root, path));
}

/**
 * Build the next manifest: entries of other builds and targets stay, entries
 * of this run are the files it generated, hashed as they are on disk now, and
 * stale files that were edited stay listed until someone deletes them.
 *
 * @param previous - Previous manifest
 * @param generated - Generated outputs of this run that exist on disk
 * @param outputRoot - Absolute output directory
 * @param scope - Build and targets of this run
 * @param keptStale - Stale paths that were kept because they were edited
 * @param displacedSkills - Paths where a file on disk replaced the injected skill
 * @param sources - Skill sources of this run
 * @param written - Absolute paths this run wrote. With it, a skill file that the
 * run did not write and that was not listed before stays out
 */
export async function buildGeneratedManifest(
  previous: GeneratedManifest | undefined,
  generated: readonly FormatterOutput[],
  outputRoot: string,
  scope: ManifestScope,
  keptStale: readonly string[],
  displacedSkills: ReadonlySet<string> = new Set(),
  sources?: SkillSources,
  written?: ReadonlySet<string>
): Promise<Record<string, GeneratedManifestEntry>> {
  const files: Record<string, GeneratedManifestEntry> = {};
  const kept = new Set(keptStale);
  for (const [path, entry] of Object.entries(previous?.files ?? {})) {
    if (!isInScope(entry, scope) || kept.has(path)) files[path] = entry;
  }
  const tracked = generated.filter(
    (output) => isManifestTracked(output) && output.path !== GENERATED_MANIFEST_FILE
  );
  const hashes = await Promise.all(
    tracked.map((output) => hashFileOnDisk(resolve(outputRoot, output.path)))
  );
  const originOf = await skillOriginRule(previous, sources, outputRoot);
  const forcedKeys = new Set(
    [...(sources?.forced ?? [])].map((path) => manifestKey(resolve(outputRoot), path))
  );
  // Discovery reports resolved paths.
  const root = sources ? await realpath(outputRoot).catch(() => outputRoot) : outputRoot;
  const skillResources = collectSkillResourcePaths(generated.map((output) => output.path));
  // A skill directory can be removed as a whole, so a file that only happens to equal
  // the output is not claimed there.
  const isUnclaimed = (path: string): boolean =>
    written !== undefined &&
    !written.has(resolve(outputRoot, path)) &&
    previous?.files[path] === undefined;
  const planned = new Set(generated.map((output) => output.path));
  const isForeign = ({ path }: FormatterOutput): boolean => {
    const skillFile = skillResources.get(path) ?? (path.endsWith('/SKILL.md') ? path : undefined);
    if (skillFile === undefined) return false;
    // The run wrote the skill file, so its planned resources are generated too.
    if (path !== skillFile && written?.has(resolve(outputRoot, skillFile))) return false;
    return isUnclaimed(path) || (planned.has(skillFile) && isUnclaimed(skillFile));
  };
  tracked.forEach((output, index) => {
    const sha256 = hashes[index];
    if (sha256 === undefined || isForeign(output)) return;
    // The bundled skill of the last run can be found on disk as a skill of a target, which
    // then replaces the injected one in the plan. While its bytes are the same it stays
    // the bundled one, so the manifest is stable.
    const last = previous?.files[output.path];
    const bundled =
      displacedSkills.has(output.path) && last?.target === 'promptscript' && last.sha256 === sha256;
    const target = bundled ? last.target : output.target;
    const origin = originOf(output, sha256, last);
    files[output.path] = {
      sha256,
      ...(target === undefined ? {} : { target }),
      ...(scope.build !== undefined ? { build: scope.build } : {}),
      ...(origin === undefined ? {} : { origin }),
      ...(origin === 'copy' ? copySource(sources!, output.path, root, last) : {}),
    };
  });
  await keepFilledDirectories(files, previous, root, forcedKeys);
  return files;
}

/**
 * A copy in a directory with a file the manifest does not list is read as a
 * source, so record it as one and the next run changes nothing. A forced
 * overwrite replaced the skill, so what it left there is recorded as left over
 * and the copy stays one.
 */
async function keepFilledDirectories(
  files: Record<string, GeneratedManifestEntry>,
  previous: GeneratedManifest | undefined,
  root: string,
  forced: ReadonlySet<string>
): Promise<void> {
  const manifest: GeneratedManifest = { version: 1, files };
  const copies = Object.entries(files).filter(
    ([, entry]) => entry.origin === 'inline' || entry.origin === 'copy'
  );
  for (const [path, entry] of copies) {
    const directory = dirname(resolve(root, path));
    const leftover = forced.has(path)
      ? await unlistedFiles(files, root, directory)
      : previous?.files[path]?.leftover;
    if (leftover) entry.leftover = leftover;
    if (await isUntouchedDirectory(manifest, root, directory)) continue;
    const { sha256, target, build } = entry;
    files[path] = {
      sha256,
      ...(target === undefined ? {} : { target }),
      ...(build === undefined ? {} : { build }),
      origin: 'file',
    };
  }
}

/** Files of a directory that the manifest does not list, with their hashes. */
async function unlistedFiles(
  files: Record<string, GeneratedManifestEntry>,
  root: string,
  directory: string
): Promise<Record<string, string> | undefined> {
  const entries = await readdir(directory, { recursive: true, withFileTypes: true }).catch(
    () => []
  );
  const found = await Promise.all(
    entries
      .filter((entry) => !entry.isDirectory() && !entry.name.startsWith('.'))
      .map(async (entry) => {
        const path = join(entry.parentPath, entry.name);
        const key = manifestKey(root, path);
        const hash = files[key] === undefined ? await hashFileOnDisk(path) : undefined;
        return hash === undefined ? undefined : ([key, hash] as const);
      })
  );
  const unlisted = found
    .filter((file) => file !== undefined)
    .sort(([a], [b]) => compareCodeUnits(a, b));
  return unlisted.length > 0 ? Object.fromEntries(unlisted) : undefined;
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
  outputRoot: string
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
  return ({ path, target }, sha256, last) => {
    const { directory } = sources;
    if (directory === undefined || !path.startsWith(directory) || !path.endsWith('/SKILL.md')) {
      return undefined;
    }
    if (read.has(path)) return 'file';
    const written = sources.written.has(resolve(outputRoot, path));
    const theirs = last?.sha256 !== sha256 || last.origin === 'file' || orphaned.has(path);
    if (!written && theirs) return 'file';
    const inline = sources.inline.has(posix.basename(posix.dirname(path)));
    return inline || target === 'promptscript' ? 'inline' : 'copy';
  };
}

/** Hash of a regular file, or undefined when there is none. */
async function hashFileOnDisk(path: string): Promise<string | undefined> {
  const stat = await lstat(path).catch(() => undefined);
  if (!stat?.isFile()) return undefined;
  return hashContent(await readFile(path));
}

function isSkillOrigin(value: unknown): value is SkillOrigin {
  return value === 'file' || value === 'inline' || value === 'copy';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
