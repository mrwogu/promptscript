import { realpathSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { skillSeals, type SkillSeal, type Value } from '@promptscript/core';

function isInside(root: string, path: string): boolean {
  const relation = relative(root, path);
  return relation !== '..' && !relation.startsWith(`..${sep}`) && !isAbsolute(relation);
}

function realPathOf(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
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

/** Host, owner and repository. */
const REPOSITORY_DEPTH = 3;
/** The folder `registries` is above them in the cache. */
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
  if (vendorDir && holds(vendorDir)) return firstFolders(vendorDir, path, REPOSITORY_DEPTH);
  if (holds(cacheDir)) return firstFolders(cacheDir, path, CACHED_REPOSITORY_DEPTH);
  if (holds(registryPath)) return registryPath;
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

  /** Whether the file belongs to someone else than the project. */
  isForeign(file: string): boolean {
    return this.owner(file) !== undefined;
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

  /** A file of the project as a short path. */
  shown(path: string): string {
    const { projectRoot } = this.roots;
    const isOwn = isInside(projectRoot, path);
    return (isOwn ? relative(projectRoot, path) : path).split(sep).join('/');
  }

  /** The owner of the file which a symlink points to. */
  private owner(file: string): string | undefined {
    return ownerOf(realPathOf(file), this.real);
  }

  /** A symlink in the project to a file of someone else is a file of the project. */
  private ownerWhereFound(path: string): string | undefined {
    const isOwn = [this.roots, this.real].some((roots) => ownerOf(path, roots) === undefined);
    return isOwn ? undefined : this.owner(path);
  }
}
