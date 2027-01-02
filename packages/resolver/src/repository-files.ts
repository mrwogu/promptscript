/**
 * Which files of a registry checkout may be read, and where a link of the project may lead.
 * Every reader of a checkout uses these rules, so they can not differ.
 */
import { portableRealpathSync, ResolveError } from '@promptscript/core';
import { existsSync, lstatSync, readdirSync, readlinkSync, realpathSync, statSync } from 'node:fs';
import { readdir, readlink, realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { isGitCacheFile } from './git-cache-manager.js';
import { redactRepoUrl } from './git-url-utils.js';
import { isEditorWork } from './editor-limits.js';
import { CACHE_METADATA_FILE } from './registry-cache.js';

/** A link which leads to a file that may not be read. */
export class LinkRefusedError extends ResolveError {
  constructor(
    path: string,
    message = `Path traversal detected: ${path} links outside the repository.`
  ) {
    super(message);
  }
}

/**
 * Whether there is a file or folder, which can be a link.
 *
 * @param follows - Whether a link counts only when its target is there. An editor does not look.
 */
export function hasEntry(path: string, follows = !isEditorWork()): boolean {
  if (follows) return existsSync(path);
  try {
    return lstatSync(path, { throwIfNoEntry: false }) !== undefined;
  } catch {
    return false;
  }
}

/** Whether an error of the file system says that there is no such file. */
export function isMissingFile(error: unknown): boolean {
  const code = error instanceof Error && 'code' in error ? error.code : undefined;
  return code === 'ENOENT' || code === 'ENOTDIR';
}

/** Folders which hold Git data: of a clone, and of a vendored copy. */
const GIT_FOLDERS: ReadonlySet<string> = new Set(['.git', '.promptscript-git']);

/** Whether a folder name is one of Git data, also in the forms in which some systems open it. */
function isGitFolder(name: string): boolean {
  const [folder = ''] = name.split(':', 1);
  let end = folder.length;
  while (end > 0 && ' .'.includes(folder.charAt(end - 1))) end--;
  const opened = folder.slice(0, end).toLowerCase();
  return GIT_FOLDERS.has(opened) || /^git~\d+$/.test(opened);
}

/** Whether a relative path goes through, or names, a folder or file of Git. */
export function hasGitSegment(path: string): boolean {
  return path.split(/[\\/]/).some(isGitFolder);
}

/**
 * The paths of the files which a cache writes into the root of a checkout. A file with such a
 * name in another folder, or in a vendored copy, is one of the repository.
 */
export function cacheFilesIn(directory: string): string[] {
  if (!hasEntry(resolve(directory, '.git'))) return [];
  return readdirSync(directory)
    .filter((name) => name === CACHE_METADATA_FILE || isGitCacheFile(name))
    .map((name) => resolve(directory, name));
}

/** Whether a real path is a file or folder of the repository at a real root. */
export function isRepositoryTarget(target: string, root: string): boolean {
  const relation = relative(root, target);
  return (
    relation !== '' &&
    relation !== '..' &&
    !relation.startsWith(`..${sep}`) &&
    !isAbsolute(relation) &&
    !hasGitSegment(relation)
  );
}

export function isWithin(folder: string, path: string): boolean {
  const relation = relative(resolve(folder), resolve(path));
  return relation !== '..' && !relation.startsWith(`..${sep}`) && !isAbsolute(relation);
}

/**
 * Rewrite `path` to start at `projectRoot` when it reaches the project through a symbolic
 * link (for example `/tmp` vs `/private/tmp`). Links below `projectRoot` stay as written so
 * that they are still checked.
 */
function isDirectoryPath(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

export function resolveEntryToProjectRoot(projectRoot: string, path: string): string {
  const absolute = isAbsolute(path) ? path : resolve(projectRoot, path);
  if (isWithin(projectRoot, absolute) || isEditorWork()) return absolute;

  const ancestors = [absolute];
  while (dirname(ancestors[0]!) !== ancestors[0]) ancestors.unshift(dirname(ancestors[0]!));
  const root = realOf(projectRoot);
  // Walk from the highest ancestor down so the most of the path stays as written.
  // Only rewrite directory-prefix aliases so file symlinks keep their original extension/format.
  for (const ancestor of ancestors) {
    if (ancestor === absolute && !isDirectoryPath(absolute)) continue;
    const real = realOf(ancestor);
    if (isWithin(root, real)) {
      const prefix = join(projectRoot, relative(root, real));
      const suffix = absolute.slice(ancestor.length).replace(/^[\\/]+/, '');
      if (!suffix) return prefix;
      return prefix.endsWith(sep) ? `${prefix}${suffix}` : `${prefix}${sep}${suffix}`;
    }
  }
  return absolute;
}

/**
 * Whether a path may be read. Paths of the registry folder follow
 * `isRegistryRead`, also when they are in the project too. Only a project
 * which lies inside the registry folder keeps its own files out of these rules.
 * Those and all other files of the project may not be links out of its repository.
 */
export function mayReadPath(path: string, registry: string, projectRoot?: string): boolean {
  if (projectRefusal(path, registry, projectRoot) !== undefined) return false;
  if (!isWithin(registry, path)) return true;
  if (projectRoot && isWithin(registry, projectRoot) && isWithin(projectRoot, path)) return true;
  return isRegistryRead(path, registry, projectRoot);
}

/**
 * The folder which links of project files may not leave: the Git repository which holds
 * the project, or else the project. A repository in the home folder does not count for a
 * project below it, since it would open all files of the user.
 */
function projectBoundary(project: string, follows?: boolean): string {
  return ownRepositoryOf(project, follows) ?? project;
}

/** The Git repository which holds a folder, unless it is the one of the home folder. */
function ownRepositoryOf(folder: string, follows?: boolean): string | undefined {
  const repository = checkoutOf(folder, undefined, follows);
  return repository === realOf(homedir()) ? undefined : repository;
}

/**
 * Where a small file beside a skill leads, when it may be read. A link may lead to a file of the
 * Git repository which holds the skill, or else of the given folder which holds it.
 *
 * @param path - The file, which can be a link
 * @param roots - The project and the registry folder, when they are known
 * @throws LinkRefusedError for a link to another place
 */
export async function readableTarget(path: string, roots: readonly string[]): Promise<string> {
  const folder = dirname(path);
  const refused = new LinkRefusedError(
    path,
    `Link not allowed: ${path} leads outside its repository. Replace the link with a file.`
  );
  if (!mayLookAt(path, folder, ...roots)) throw refused;
  const target = await realpath(path);
  const place = realOf(folder);
  const repository = ownRepositoryOf(place);
  // Without a repository, the project or registry folder which holds the skill is the border
  const holders = repository
    ? [repository]
    : roots.map(realOf).filter((root) => isWithin(root, place));
  if ([place, ...holders].some((root) => isRepositoryTarget(target, root))) return target;
  throw refused;
}

/** The first link on the way from a folder to a path below it, or else the path. */
function linkOf(folder: string, path: string): string {
  let current = folder;
  for (const segment of relative(folder, path).split(sep)) {
    current = join(current, segment);
    if (lstatSync(current, { throwIfNoEntry: false })?.isSymbolicLink()) return current;
  }
  return path;
}

/**
 * Whether the rules of a registry folder cover a path, and not the ones of project files.
 * A folder which the project links to a place out of its repository is a registry only
 * below its `@namespace` folders.
 */
function isOfRegistry(path: string, registry: string, projectRoot: string): boolean {
  if (!isWithin(registry, path) || isWithin(registry, projectRoot)) return false;
  if (!isWithin(projectRoot, registry)) return true;
  const boundary = projectBoundary(realOf(projectRoot));
  return isWithin(boundary, realOf(registry)) || relative(resolve(registry), path).startsWith('@');
}

/** Where a path of the project leads when that is not allowed. */
function refusedPlace(
  path: string,
  { written, project, boundary }: Record<'written' | 'project' | 'boundary', string>
): 'outside' | 'in the Git data of' | undefined {
  // The checks below follow a link, and it can lead to another computer
  if (!mayLookAt(path, written)) return 'outside';
  // The reader reports a missing file, also the one of a link without a target
  if (!existsSync(path)) return undefined;
  const target = realOf(path);
  if (target === join(project, relative(written, path))) return undefined;
  if (target === boundary || isRepositoryTarget(target, boundary)) return undefined;
  return isWithin(boundary, target) ? 'in the Git data of' : 'outside';
}

/**
 * Why a file of the project may not be read, or undefined when it may. Files which the
 * rules of a registry folder cover, and files outside the project, are not checked.
 */
export function projectRefusal(
  path: string,
  registry: string | undefined,
  projectRoot: string | undefined
): string | undefined {
  if (projectRoot === undefined) return undefined;
  const project = realOf(projectRoot);
  const written = [resolve(projectRoot), project].find((folder) => isWithin(folder, path));
  if (written === undefined) return undefined;
  if (registry !== undefined && isOfRegistry(path, registry, projectRoot)) return undefined;

  const boundary = projectBoundary(project);
  const where = refusedPlace(path, { written, project, boundary });
  if (where === undefined) return undefined;
  const place = boundary === project ? 'the project' : 'the Git repository of the project';
  // An editor shows the message without a command of the user, so it does not name the folder
  const target = isEditorWork() ? '' : `in ${dirname(realOf(path))}, `;
  return (
    `Link not allowed: ${linkOf(written, resolve(path))} leads to a file ` +
    `${target}${where} ${place}. Copy the file into the project, or put it in a registry folder ` +
    '(registry.path).'
  );
}

/** More links in a row than any system follows. */
const MAX_LINKS = 40;

/** Where a path leads, also when it does not exist or goes through a link without a target. */
function targetOf(path: string, links = 0): string {
  // Throws for links which lead back to themselves
  if (links === MAX_LINKS) return realpathSync(path);
  if (existsSync(path) || path === dirname(path)) return realOf(path);
  const place = join(targetOf(dirname(path), links), basename(path));
  if (!lstatSync(place, { throwIfNoEntry: false })?.isSymbolicLink()) return place;
  const link = readlinkSync(place);
  // Not normalized, since a folder before a `..` can be a link too
  return targetOf(isAbsolute(link) ? link : `${dirname(place)}${sep}${link}`, links + 1);
}

/** A real folder, and the names which lead on from it, the next one at the end. */
interface Way {
  folder: string;
  names: string[];
}

/** The names in a relative path, the first one at the end. */
function namesIn(path: string): string[] {
  return path.split(sep === '/' ? '/' : /[\\/]/).reverse();
}

/** Whether a path starts with a folder. Windows ignores the case and knows both slashes. */
function startsLike(path: string, folder: string): boolean {
  const start = path.slice(0, folder.length);
  if (sep === '/') return start === folder;
  return start.replaceAll('/', sep).toLowerCase() === folder.toLowerCase();
}

/** The way to an absolute path from the first of the written folders which holds it. */
function wayTo(
  path: string,
  folders: readonly { written: string; real: string }[]
): Way | undefined {
  for (const { written, real } of folders) {
    // With one separator at the end, also for the root of a disk
    const start = join(written, sep);
    // Not normalized, since a folder before a `..` can be a link too
    if (startsLike(`${path}${sep}`, start)) {
      return { folder: real, names: namesIn(path.slice(start.length)) };
    }
  }
  return undefined;
}

/**
 * Whether the way to a file of the project stays in its Git repository, or in the project when
 * there is none, and out of the Git data. Each link is read and not followed, so nothing outside
 * is looked at, for example a network share. An absolute link has to be written with the real
 * path of the repository or with the given one of the project.
 *
 * @internal Used by the language server, which opens no file of a project.
 */
export function isReachedInRepository(path: string, projectRoot: string): boolean {
  return endOfWay(path, projectRoot) === 'reached';
}

type WayEnd = 'reached' | 'missing' | 'outside';

/** Where the way to a file ends, see `isReachedInRepository`. A missing file can be inside. */
function endOfWay(path: string, projectRoot: string): WayEnd {
  const real = realOf(projectRoot);
  const boundary = projectBoundary(real, false);
  return endOfWayIn(boundary, path, [
    { written: resolve(projectRoot), real },
    { written: boundary, real: boundary },
  ]);
}

/**
 * Where the way to a path ends, when it may not leave a folder.
 *
 * @param boundary - The real path of the folder
 * @param folders - Folders from which the way can start, with their written and their real path
 */
function endOfWayIn(
  boundary: string,
  path: string,
  folders: readonly { written: string; real: string }[]
): WayEnd {
  const way = wayTo(resolve(path), folders);
  if (!way) return 'outside';

  let links = 0;
  for (let name = way.names.pop(); name !== undefined; name = way.names.pop()) {
    const next = join(way.folder, name);
    if (['', '.', '..'].includes(name)) {
      way.folder = next;
      continue;
    }
    if (!isWithin(boundary, next) || hasGitSegment(name)) return 'outside';
    const stat = lstatSync(next, { throwIfNoEntry: false });
    if (!stat) return endAtMissing(way.names);
    if (!stat.isSymbolicLink()) {
      way.folder = next;
      continue;
    }
    const step = links++ < MAX_LINKS && wayOfLink(next, folders);
    if (!step) return 'outside';
    way.folder = step.folder;
    way.names.push(...step.names);
  }
  // The last name can be a `..`
  return isWithin(boundary, way.folder) ? 'reached' : 'outside';
}

/** A `..` after a missing name can lead anywhere once the name appears. */
function endAtMissing(names: readonly string[]): 'missing' | 'outside' {
  return names.includes('..') ? 'outside' : 'missing';
}

/** The way which the text of a link names. */
function wayOfLink(link: string, folders: Parameters<typeof wayTo>[1]): Way | undefined {
  const target = readlinkSync(link);
  if (isAbsolute(target)) return wayTo(target, folders);
  return { folder: dirname(link), names: namesIn(target) };
}

/**
 * Stop before a write which a link of the project takes out of its Git repository, or out of
 * the project when there is none. A path which is written as outside is left to the caller.
 *
 * @param path - The file or folder to write, it does not have to exist
 * @param projectRoot - Folder of the project
 * @throws LinkRefusedError which names the link and its target
 * @internal Used by the CLI before it writes project files.
 */
export function assertWriteStaysInProject(path: string, projectRoot: string): void {
  const project = realOf(projectRoot);
  const boundary = projectBoundary(project);
  const mayHold = (target: string): boolean =>
    target === boundary || isRepositoryTarget(target, boundary);
  if (mayHold(targetOf(resolve(path)))) return;

  // The link is where the way of the path leaves the project
  let link = resolve(path);
  while (!mayHold(targetOf(dirname(link)))) {
    if (link === dirname(link)) return;
    link = dirname(link);
  }
  if (!lstatSync(link, { throwIfNoEntry: false })?.isSymbolicLink()) return;
  const target = targetOf(link);
  const place = boundary === project ? 'the project' : 'the Git repository of the project';
  const where = isWithin(boundary, target) ? 'in the Git data of' : 'outside';
  throw new LinkRefusedError(
    link,
    `Link not allowed: ${link} leads to ${target}, ${where} ${place}. Nothing was written there. ` +
      'Replace the link with a file or folder of the project and run the command again.'
  );
}

/** `isReachedInRepository`, also for a file or folder of the project which does not exist. */
export function isPlaceInProject(path: string, projectRoot: string): boolean {
  return endOfWay(path, projectRoot) !== 'outside';
}

/**
 * Whether a path may be looked at: for an editor only one which does not lead out of the
 * repository of one of the folders. Ask this before each `stat`, `realpath` or read, since those follow a
 * link and it can lead to another computer. `prs` may look at every path.
 */
export function mayLookAt(path: string, ...folders: readonly string[]): boolean {
  return !isEditorWork() || folders.some((folder) => isPlaceInProject(path, folder));
}

/**
 * Whether an editor may read a registry folder: one in the Git repository of the project or in
 * the project, or one in a folder where PromptScript keeps its copies. A link on the way is read
 * and not followed, and a path which is written as another place is not looked at.
 *
 * @param copies - The folders of the copies
 */
export function isEditorRegistry(
  registry: string,
  projectRoot: string,
  copies: readonly string[]
): boolean {
  const isIn = (boundary: string, ...written: readonly string[]): boolean => {
    const folders = [boundary, ...written].map((folder) => ({ written: folder, real: boundary }));
    return endOfWayIn(boundary, resolve(registry), folders) !== 'outside';
  };
  if (isPlaceInProject(registry, projectRoot)) return true;
  // The folder of the repository, as the path of the project has it
  const project = realOf(projectRoot);
  const boundary = projectBoundary(project, false);
  const repository = resolve(projectRoot, relative(project, boundary));
  if (realOf(repository) === boundary && isIn(boundary, repository)) return true;
  return copies.some((folder) => isIn(realOf(folder), resolve(folder)));
}

/**
 * Whether a path leads out of the registry and of the project, for an editor. Such a link is not
 * followed, also not to look whether it has a target, since it can lead to another computer.
 */
export function isClosedToEditor(path: string, registry: string, projectRoot?: string): boolean {
  const folders = [registry, projectRoot].filter((folder) => folder !== undefined);
  return !mayLookAt(path, ...folders);
}

/**
 * The path with its links followed and in the letters of the disk, or as given when there is
 * nothing to follow.
 */
export function realOf(path: string): string {
  try {
    return portableRealpathSync(path);
  } catch {
    return resolve(path);
  }
}

/** The path with its links followed and its names written as on the disk. */
function onDiskOf(path: string): string {
  try {
    return realpathSync.native(path);
  } catch {
    return resolve(path);
  }
}

/**
 * The Git checkout which holds a folder, if there is one. The search starts where
 * the folder really is. For a folder inside the project, the repository of the
 * project itself does not count.
 */
function checkoutOf(
  folder: string,
  projectRoot: string | undefined,
  follows?: boolean
): string | undefined {
  const start = realOf(folder);
  const project = projectRoot === undefined ? undefined : realOf(projectRoot);
  const stop = project !== undefined && isWithin(project, start) ? project : undefined;
  for (let current = start; current !== stop; current = dirname(current)) {
    if ([...GIT_FOLDERS].some((name) => hasEntry(join(current, name), follows))) return current;
    if (current === dirname(current)) break;
  }
  return undefined;
}

/**
 * Whether a registry folder lies inside the project and is no Git checkout. A link in the
 * project which leads to a folder outside of it is an outside folder. Its files
 * follow the rules of project files: their relative imports may reach the whole project.
 */
function isPlainProjectFolder(registry: string, projectRoot: string): boolean {
  return (
    !isWithin(registry, projectRoot) &&
    isWithin(projectRoot, registry) &&
    (!existsSync(registry) || isWithin(onDiskOf(projectRoot), onDiskOf(registry))) &&
    checkoutOf(registry, projectRoot) === undefined
  );
}

/**
 * The folder which an import of a registry file may not leave, when the file is one and
 * has such a bound. A registry folder is bounded by itself. A plain folder inside the
 * project has no bound here, since the loader keeps every relative import in the project.
 */
export function registryBoundOf(
  file: string,
  registry: string,
  projectRoot: string
): string | undefined {
  if (!isWithin(registry, file)) return undefined;
  if (isWithin(registry, projectRoot) && isWithin(projectRoot, file)) return undefined;
  return isPlainProjectFolder(registry, projectRoot) ? undefined : resolve(registry);
}

/**
 * Whether a target is a file of the project which a registry folder of the checkout may not
 * read. A checkout inside the project has no such files.
 */
function isProjectFile(
  target: string,
  registry: string,
  checkout: string,
  projectRoot: string
): boolean {
  const project = realOf(projectRoot);
  const folder = realOf(registry);
  const file = realOf(target);
  return (
    !isWithin(folder, project) &&
    !isWithin(project, checkout) &&
    isWithin(project, file) &&
    !isWithin(folder, file)
  );
}

/** Refuse a path with the reason of the system when a folder on the way may not be opened. */
export function assertPathIsOpen(path: string): void {
  try {
    lstatSync(path);
  } catch (error) {
    const code = error instanceof Error && 'code' in error ? error.code : undefined;
    if (code === 'EACCES' || code === 'EPERM') throw error;
  }
}

/** Whether nothing is at a path, also when a file is in the place of one of its folders. */
function isMissingPath(path: string): boolean {
  try {
    return !lstatSync(path, { throwIfNoEntry: false }) && !existsSync(path);
  } catch (error) {
    return isMissingFile(error);
  }
}

/**
 * Whether a path of a registry folder may be read. A path which does not exist
 * may, so the reader reports it as missing. A link without a target may not.
 * A link may lead to a file of the checkout, but not to one of a project beside the folder.
 * In a folder that is no checkout it may lead
 * to a file of the folder, and to one of the project when the folder lies inside it.
 */
export function isRegistryRead(path: string, registry: string, projectRoot?: string): boolean {
  if (hasGitSegment(relative(registry, path))) return false;
  if (isClosedToEditor(path, registry, projectRoot)) return false;
  if (isMissingPath(path)) return true;
  try {
    const target = portableRealpathSync(path);
    const checkout = checkoutOf(registry, projectRoot);
    if (checkout === undefined) {
      const roots = [portableRealpathSync(registry)];
      if (projectRoot !== undefined && isPlainProjectFolder(registry, projectRoot)) {
        roots.push(portableRealpathSync(projectRoot));
      }
      const root = roots.find((candidate) => isWithin(candidate, target));
      return root !== undefined && !hasGitSegment(relative(root, target));
    }
    if (projectRoot !== undefined && isProjectFile(path, registry, checkout, projectRoot)) {
      return false;
    }
    const root = portableRealpathSync(checkout);
    return target === root || isRepositoryTarget(target, root);
  } catch {
    return false;
  }
}

/**
 * Whether a link without a target can lead out of the clone once the target appears.
 * Only a `..` at the start of its text is followed here: the folder of the link is a real
 * one, while a `..` after a name starts where a link of that name leads. The names after
 * the start can be links, which are checked as links of the clone.
 */
function canLeadOutside(folder: string, link: string, root: string): boolean {
  if (isAbsolute(link)) return true;
  const parts = link.split(/[\\/]/).filter((part) => part !== '' && part !== '.');
  let start = folder;
  let up = 0;
  for (; parts[up] === '..'; up++) {
    if (start === root) return true;
    start = dirname(start);
  }
  const rest = parts.slice(up);
  return rest.includes('..') || !isRepositoryTarget(join(start, ...rest), root);
}

/** Whether a link of a checkout leads only to files which may be read. */
async function staysInside(folder: string, name: string, root: string): Promise<boolean> {
  const path = join(folder, name);
  const target = await realpath(path).catch(() => undefined);
  // The target can appear after this check, for example the clone of another registry
  if (target === undefined) return !canLeadOutside(folder, await readlink(path), root);
  return target === root || isRepositoryTarget(target, root);
}

/**
 * Refuse a checkout which holds a link to a file that may not be read. For readers
 * which take the whole checkout as a plain folder, so no read of theirs is checked.
 */
export async function assertLinksStayInRepository(
  repository: string,
  registry?: string
): Promise<void> {
  const root = await realpath(repository);
  const folders = [root];
  const of = registry === undefined ? '' : ` Registry: ${redactRepoUrl(registry)}`;
  for (let folder = folders.pop(); folder !== undefined; folder = folders.pop()) {
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      const path = join(folder, entry.name);
      if (entry.isDirectory()) {
        // Only the Git data of the clone: other folders with such a name are in the commit
        if (folder !== root || entry.name !== '.git') folders.push(path);
      } else if (entry.isSymbolicLink() && !(await staysInside(folder, entry.name, root))) {
        const file = relative(root, path);
        throw new LinkRefusedError(
          file,
          `Path traversal detected: ${file} links outside the repository.${of}`
        );
      }
    }
  }
}
