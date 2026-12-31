import { portableRealpathSync } from '@promptscript/core';
import { isReachedInRepository } from '@promptscript/resolver';
import { lstatSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, sep } from 'node:path';

/** The names which `prs` looks for, in its order. */
const CONFIG_FILES = [
  'promptscript.yaml',
  'promptscript.yml',
  '.promptscriptrc.yaml',
  '.promptscriptrc.yml',
];

/** Where a project is. All paths are real ones, as the resolver compares them. */
export interface ProjectPlace {
  /** The folder with the config */
  readonly root: string;
  readonly configFile: string;
  /** The folder of the workspace around it. Nothing out of it is read */
  readonly workspace: string;
}

/** Whether a file or folder is this folder or below it. Both paths have to be absolute. */
export function isInside(folder: string, path: string): boolean {
  const rest = relative(folder, path);
  return rest !== '..' && !rest.startsWith(`..${sep}`) && !isAbsolute(rest);
}

/**
 * The real path of a file of the workspace. Nothing when it does not exist, or when a link on the
 * way leads out of the workspace folder. Such a link is not followed.
 */
export function realPathIn(workspace: string, path: string): string | undefined {
  if (!isInside(workspace, path) || !isReachedInRepository(path, workspace)) return undefined;
  try {
    const real = portableRealpathSync(path);
    // The Git repository around the folder can be larger than the workspace
    return isInside(portableRealpathSync(workspace), real) ? real : undefined;
  } catch {
    return undefined;
  }
}

/** The config of a folder: its real path, `refused` for one which may not be read. */
function configIn(workspace: string, folder: string): string | 'refused' | undefined {
  const path = CONFIG_FILES.map((name) => join(folder, name)).find((file) =>
    lstatSync(file, { throwIfNoEntry: false })
  );
  if (path === undefined) return undefined;
  const real = realPathIn(workspace, path);
  return real !== undefined && statSync(real).isFile() ? real : 'refused';
}

/**
 * The folder of the workspace to which a file belongs, as the client names it. The widest one,
 * since the project can be above a folder which is opened too.
 */
export function workspaceOf(file: string, workspaces: readonly string[]): string | undefined {
  const [workspace] = workspaces
    .filter((folder) => isInside(folder, file))
    .sort((left, right) => left.length - right.length);
  return workspace;
}

/**
 * The project of a file: the nearest folder above it with a config. The search ends at the folder
 * of the workspace, so a config in the home folder never counts.
 *
 * @param file - Absolute path
 * @param workspaces - The folders of the workspace
 */
export function projectPlaceOf(
  file: string,
  workspaces: readonly string[]
): ProjectPlace | undefined {
  const workspace = workspaceOf(file, workspaces);
  if (workspace === undefined) return undefined;

  // A folder on the way can be a link too
  if (realPathIn(workspace, dirname(file)) === undefined) return undefined;
  for (let folder = dirname(file); isInside(workspace, folder); folder = dirname(folder)) {
    const configFile = configIn(workspace, folder);
    // `prs` takes this config, so one further up is not the right one
    if (configFile === 'refused') return undefined;
    if (configFile) {
      const root = portableRealpathSync(folder);
      return { root, configFile, workspace: portableRealpathSync(workspace) };
    }
    if (folder === dirname(folder)) break;
  }
  return undefined;
}
