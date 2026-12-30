import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, relative, sep } from 'node:path';
import { portableRealpathSync } from '@promptscript/core';
import { CONFIG_FILES } from '../config/loader.js';

function isInside(folder: string, path: string): boolean {
  const relation = relative(folder, path);
  return relation !== '..' && !relation.startsWith(`..${sep}`) && !isAbsolute(relation);
}

/**
 * Whether a folder of the path is the project or lies in it, however the path names it, as
 * one below `/tmp` does on macOS.
 */
function goesThrough(path: string, project: string): boolean {
  for (let folder = dirname(path); ; folder = dirname(folder)) {
    if (isInside(project, portableRealpathSync(folder))) return true;
    if (folder === dirname(folder)) return false;
  }
}

/**
 * Whether a path goes through the project and, through a link, is really outside of it. A
 * command which rewrites files leaves such a file alone.
 *
 * @param path - Absolute path of an existing file
 * @param projectRoot - Folder of the project
 */
export function linkLeavesProject(path: string, projectRoot: string): boolean {
  const project = portableRealpathSync(projectRoot);
  return goesThrough(path, project) && !isInside(project, portableRealpathSync(path));
}

/** The home folder. In a container it does not have to exist. */
function homeFolder(): string {
  const home = homedir();
  return existsSync(home) ? portableRealpathSync(home) : home;
}

/** The nearest folder, from `start` up to the home folder, which holds one of the names. */
function nearestWith(start: string, names: readonly string[]): string | undefined {
  const home = homeFolder();
  for (let folder = start; folder !== home; folder = dirname(folder)) {
    if (names.some((name) => existsSync(join(folder, name)))) return folder;
    if (folder === dirname(folder)) break;
  }
  return undefined;
}

/**
 * `linkLeavesProject` for the run which starts in the current folder. It can be a folder
 * below the project, so the folder with the config and the Git repository count. The current
 * folder is the project only when there is none of them.
 */
export function linkLeavesCurrentProject(path: string): boolean {
  const cwd = process.cwd();
  const found = [
    nearestWith(cwd, [...CONFIG_FILES, '.promptscript']),
    nearestWith(cwd, ['.git']),
  ].filter((root) => root !== undefined);
  const roots = found.length > 0 ? found : [cwd];
  return roots.some((root) => linkLeavesProject(path, root));
}
