import type { DeepReadonly, PathReference } from '@promptscript/core';
import { FileLoader, isReachedInRepository } from '@promptscript/resolver';
import { statSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The path of a local file. Nothing for an unsaved text, another scheme or a network share. */
export function filePathOf(uri: string): string | undefined {
  try {
    const url = new URL(uri);
    return url.protocol === 'file:' && url.host === '' ? fileURLToPath(url) : undefined;
  } catch {
    return undefined;
  }
}

function isInside(folder: string, file: string): boolean {
  const path = relative(folder, file);
  return path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path);
}

/** The innermost workspace folder of a file. A file outside of all has only its own folder. */
export function projectRootOf(file: string, folders: readonly string[]): string {
  const [root = dirname(file)] = folders
    .filter((folder) => isInside(folder, file))
    .sort((left, right) => right.length - left.length);
  return root;
}

/**
 * The file of a relative import, with the checks of the resolver. Nothing when it does not
 * exist, or when the path or a link leads out of the project. The reason is not said, because
 * it would tell about files out of the project.
 */
export function localImportTarget(
  path: DeepReadonly<PathReference>,
  fromFile: string,
  folders: readonly string[]
): string | undefined {
  if (!path.isRelative) return undefined;
  const projectRoot = projectRootOf(fromFile, folders);
  const loader = new FileLoader({
    // No registry is known here. Nothing can be below a file, so no path counts as a part of one
    registryPath: join(fromFile, 'registry'),
    projectRoot,
  });
  try {
    const target = loader.resolveRef(path as PathReference, fromFile);
    // Before all other checks, because they follow the links
    if (!isReachedInRepository(target, projectRoot)) return undefined;
    return loader.mayRead(target) && statSync(target).isFile() ? target : undefined;
  } catch {
    return undefined;
  }
}
