import { createEditorResolver, type ResolverOptions } from '@promptscript/resolver';
import { noopLogger } from '@promptscript/core';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { MachineConfig } from './machine-config.js';
import {
  openFileResult,
  type OpenFileResult,
  type PlacedWarning,
  type ProjectKnowledge,
  type ResolvedEntry,
} from './open-file-result.js';
import { isInside, realPathIn, type ProjectPlace } from './project-place.js';
import type { ProjectSettings, ReadProjectSettings } from './project-settings.js';

/** What the worker gets: a project, and the texts which are open in the editor. */
export interface ProjectJob {
  readonly place: ProjectPlace;
  /** The text of each open `.prs` file, by its real path */
  readonly texts: ReadonlyMap<string, string>;
  readonly machine: MachineConfig;
}

/** An error of the resolver as plain data, since the worker cannot send its objects. */
export interface ProjectError {
  readonly code: string;
  readonly message: string;
  readonly file?: string;
  /** Both from 1 */
  readonly line?: number;
  readonly column?: number;
}

export interface ProjectResult {
  /** The files which the entries are made of */
  readonly sources: readonly string[];
  readonly errors: readonly ProjectError[];
  /** The repositories whose files nobody compared with their commit */
  readonly unverified: readonly string[];
  /** See `ProjectSettings.isComplete` */
  readonly isComplete: boolean;
  /** What the project tells about each open file which belongs to it, by its real path */
  readonly files: ReadonlyMap<string, OpenFileResult>;
}

function optionsOf(
  { place: { root }, texts, machine }: ProjectJob,
  settings: ProjectSettings,
  onUnsaved: (path: string) => void
): ResolverOptions {
  const { entries, registryPath, registries, skillTargets, universalDir, lockfile } = settings;
  return {
    registryPath,
    // Else the resolver asks the environment, and the worker has none
    cacheDir: machine.cacheDir,
    registries,
    skillTargets,
    lockfile,
    localPath: join(root, '.promptscript'),
    projectRoot: root,
    vendorDir: join(root, '.promptscript/vendor'),
    projectEntries: entries,
    skills: universalDir === false ? undefined : { universalDir },
    unsavedText: (path) => {
      onUnsaved(path);
      return texts.get(path);
    },
  };
}

/** Whether the editor has the text of the file. It never has the byte order mark. */
function isOnDisk(file: string, text: string): boolean {
  try {
    return readFileSync(file, 'utf-8').replace(/^\uFEFF/, '') === text.replace(/^\uFEFF/, '');
  } catch {
    return false;
  }
}

/**
 * Resolve all entries of a project. It starts no program, uses no network and writes nothing.
 *
 * Each call has a new resolver. A kept one would save some milliseconds, but it could hold an
 * error about a file which exists in the meantime.
 */
export async function resolveProject(
  job: ProjectJob,
  readSettings: ReadProjectSettings
): Promise<ProjectResult> {
  const { place, texts, machine } = job;
  const unsaved = new Set<string>();
  const written = await readSettings(place);
  let warnings: PlacedWarning[] = [];
  const resolver = createEditorResolver({
    ...optionsOf(job, written, (path) => unsaved.add(path)),
    logger: {
      ...noopLogger,
      warnAt: (message, location) => warnings.push({ message, location }),
    },
  });
  const resolved: ResolvedEntry[] = [];
  const sources = new Set<string>();
  const unverified = new Set<string>();
  const errors = new Map<string, ProjectError>();
  // The resolver does not check an entry beside the folder of the project
  const entries = written.entries.flatMap((entry) => realPathIn(place.workspace, entry) ?? []);
  // One which is missing or leads out of the workspace can use each file in another way
  const isComplete = written.isComplete && entries.length === written.entries.length;
  const settings: ProjectSettings = { ...written, isComplete };
  for (const entry of entries) {
    warnings = [];
    const result = await resolver.resolve(entry);
    resolved.push({ result, warnings });
    for (const source of result.sources) sources.add(source);
    // A resolver for an editor always has this list
    for (const repository of result.unverified!) unverified.add(repository);
    for (const { code, message, location } of result.errors) {
      const error = {
        code,
        message,
        file: location?.file,
        line: location?.line,
        column: location?.column,
      };
      // Two entries can share a file
      errors.set(JSON.stringify(error), error);
    }
  }
  // The resolver takes a file of a registry checkout from the disk, so its places are not the ones of a
  // text which was changed
  const open = [...texts].filter(([file]) => sources.has(file));
  const outdated = new Set(
    open.filter(([file, text]) => !unsaved.has(file) && !isOnDisk(file, text)).map(([file]) => file)
  );
  const usesRegistry = [...sources].some((file) => isInside(settings.registryPath, file));
  const knowledge: ProjectKnowledge = {
    outdated,
    place,
    settings,
    cacheDir: machine.cacheDir,
    // An alias of the project wins over the ones of a base config and of the user
    isNameKnown: (name) =>
      !machine.replacesConfig &&
      (Object.hasOwn(settings.registries, name) || (isComplete && !machine.addsRegistries)),
    isSure: isComplete && !machine.replacesConfig && !(machine.addsRegistries && usesRegistry),
  };
  return {
    sources: [...sources],
    errors: [...errors.values()],
    unverified: [...unverified],
    isComplete,
    files: new Map(
      open
        .filter(([file]) => !outdated.has(file))
        .map(([file, text]) => [file, openFileResult(file, text, resolved, knowledge)])
    ),
  };
}
