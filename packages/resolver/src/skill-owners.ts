import { readdirSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { portableRealpathSync, skillSeals, type SkillSeal, type Value } from '@promptscript/core';
import { CACHE_METADATA_FILE } from './registry-cache.js';
import { hasEntry } from './repository-files.js';
import { VENDOR_GIT_DIR } from './vendor-manifest.js';

function isInside(root: string, path: string): boolean {
  const relation = relative(root, path);
  return relation !== '..' && !relation.startsWith(`..${sep}`) && !isAbsolute(relation);
}

function realPathOf(path: string): string {
  try {
    return portableRealpathSync(path);
  } catch {
    return resolve(path);
  }
}

/** The name as the folder has it, which can be in another case on macOS and Windows. */
function nameOnDisk(folder: string, name: string): string {
  try {
    const names = readdirSync(folder);
    if (names.includes(name) || !hasEntry(join(folder, name))) return name;
    return names.find((other) => other.toLowerCase() === name.toLowerCase()) ?? name;
  } catch {
    return name;
  }
}

/** The path below the root with the names on the disk. Unlike a real path it keeps symlinks. */
function onDiskPath(root: string, path: string): string {
  if (!isInside(root, path)) return path;
  return relative(root, path)
    .split(sep)
    .reduce((folder, name) => join(folder, nameOnDisk(folder, name)), root);
}

/** Whether the file is below a `@` folder of a registry which also has the sources. */
function isInScopeFolder(registryPath: string, localPath: string, path: string): boolean {
  const [scope] = foldersBelow(registryPath, path);
  return scope?.startsWith('@') === true && !isInside(join(registryPath, scope), localPath);
}

/** The first folders of the path below the root, which name a repository. */
function firstFolders(root: string, path: string, count: number): string {
  const folders = relative(root, dirname(path)).split(sep);
  return join(root, ...folders.slice(0, count));
}

/** The project which has the file in its `.promptscript` folder. */
function promptscriptProject(path: string): string | undefined {
  const folders = dirname(path).split(sep);
  const index = folders.lastIndexOf('.promptscript');
  return index < 0 ? undefined : folders.slice(0, index).join(sep) || sep;
}

/** The folders below the root which lead to the file. */
function foldersBelow(root: string, path: string): string[] {
  return isInside(root, path) ? relative(root, dirname(path)).split(sep).filter(Boolean) : [];
}

/** The installed package below the root which has the file. */
function packageOf(root: string, path: string): string | undefined {
  const folders = foldersBelow(root, path);
  const index = folders.lastIndexOf('node_modules');
  if (index < 0) return undefined;
  const depth = folders[index + 1]?.startsWith('@') ? 3 : 2;
  return join(root, ...folders.slice(0, index + depth));
}

/** The folders below the root which have the file and one of the entries, the outermost first. */
function foldersWith(root: string, path: string, ...entries: string[]): string[] {
  const folders = foldersBelow(root, path);
  return folders
    .map((_, index) => join(root, ...folders.slice(0, index + 1)))
    .filter((folder) => entries.some((entry) => hasEntry(join(folder, entry))));
}

/** The nearest folder below the root which has the file and is a Git repository, or a submodule. */
function repositoryOf(root: string, path: string): string | undefined {
  return foldersWith(root, path, '.git').at(-1);
}

/**
 * The vendored repository of the file. Groups can be nested, so only its Git data tells where it
 * starts. A folder which has none inside it cannot split it.
 */
function vendoredRepository(vendorDir: string, path: string): string {
  const [root] = foldersWith(vendorDir, path, VENDOR_GIT_DIR);
  return root ?? firstFolders(vendorDir, path, REPOSITORY_DEPTH);
}

/**
 * The cached repository of the file, with all its versions. A checkout is in the folder of its
 * version, and the folders above it are not of one depth.
 */
function cachedRepository(cacheDir: string, path: string): string {
  const [checkout] = foldersWith(cacheDir, path, '.git', CACHE_METADATA_FILE);
  return checkout === undefined
    ? firstFolders(cacheDir, path, CACHED_REPOSITORY_DEPTH)
    : dirname(checkout);
}

/** Host, owner and repository. */
const REPOSITORY_DEPTH = 3;
/** The folder `checkouts` is above them in the cache. */
const CACHED_REPOSITORY_DEPTH = REPOSITORY_DEPTH + 1;

export interface OwnerRoots {
  readonly projectRoot: string;
  /** The folder with the sources of the project, such as `.promptscript` */
  readonly localPath: string;
  readonly registryPath: string;
  readonly cacheDir: string;
  readonly vendorDir?: string;
  readonly referenceRoots: readonly string[];
}

/** A name for the owner of the file, or undefined for the project itself. */
function ownerOf(path: string, roots: OwnerRoots): string | undefined {
  const { projectRoot, localPath, registryPath, cacheDir, vendorDir, referenceRoots } = roots;
  // A project in the folder of a registry does not belong to that registry
  const holds = (root: string): boolean => isInside(root, path) && !isInside(root, localPath);

  const reference = referenceRoots.find(holds);
  if (reference !== undefined) return reference;
  if (vendorDir && holds(vendorDir)) return vendoredRepository(vendorDir, path);
  if (holds(cacheDir)) return cachedRepository(cacheDir, path);
  if (holds(registryPath) || isInScopeFolder(registryPath, localPath, path)) return registryPath;
  const nested = packageOf(projectRoot, path) ?? repositoryOf(projectRoot, path);
  if (nested !== undefined) return nested;
  const project = promptscriptProject(path);
  // The folder of the sources can be above another project, when it is the project folder
  const isAbove = project !== undefined && project !== localPath && isInside(localPath, project);
  if (isInside(localPath, path) && !isAbove) return undefined;
  if (project !== undefined && project !== projectRoot) return project;
  return isInside(projectRoot, path) ? undefined : sep;
}

/** Tells the files of the project from the files of others. */
export class SkillOwners {
  private readonly real: OwnerRoots;

  constructor(private readonly roots: OwnerRoots) {
    const { vendorDir } = roots;
    this.real = {
      projectRoot: realPathOf(roots.projectRoot),
      localPath: realPathOf(roots.localPath),
      registryPath: realPathOf(roots.registryPath),
      cacheDir: realPathOf(roots.cacheDir),
      ...(vendorDir ? { vendorDir: realPathOf(vendorDir) } : {}),
      referenceRoots: roots.referenceRoots.map(realPathOf),
    };
  }

  /** Whether the file belongs to someone else than the sources of the project. */
  isForeign(file: string): boolean {
    const owner = this.owner(file);
    // The folder with the sources can be a repository of its own
    return owner !== undefined && owner !== this.owner(join(this.roots.localPath, 'project.prs'));
  }

  /** Whether someone else than the owner of the reading file seals with the other file. */
  isSealOfOther(file: string, reader: string): boolean {
    const owner = this.owner(file);
    return owner !== undefined && owner !== this.ownerWhereFound(reader);
  }

  /** The seals of files which do not have the owner of the reading file. */
  sealsOfOthers(skill: Record<string, Value>, reader: string): SkillSeal[] {
    return skillSeals(skill).filter(({ file }) => this.isSealOfOther(file, reader));
  }

  /** The seals of files which are not sources of the project. */
  foreignSeals(skill: Record<string, Value>): SkillSeal[] {
    return skillSeals(skill).filter(({ file }) => this.isForeign(file));
  }

  /** A file of the project as a short path. */
  shown(path: string): string {
    const { projectRoot } = this.roots;
    const isOwn = isInside(projectRoot, path);
    return (isOwn ? relative(projectRoot, path) : path).split(sep).join('/');
  }

  /** The owner of the file which a symlink points to. A package can be such a symlink. */
  private owner(file: string): string | undefined {
    const { projectRoot } = this.roots;
    return (
      packageOf(projectRoot, onDiskPath(projectRoot, file)) ?? ownerOf(realPathOf(file), this.real)
    );
  }

  /** A symlink in the project to a file of someone else is a file of the project. */
  private ownerWhereFound(path: string): string | undefined {
    const written = onDiskPath(this.roots.projectRoot, path);
    const isOwn =
      packageOf(this.roots.projectRoot, written) === undefined &&
      [this.roots, this.real].some((roots) => ownerOf(written, roots) === undefined);
    return isOwn ? undefined : this.owner(path);
  }
}
