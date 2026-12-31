import { createEditorResolver, type ResolverOptions } from '@promptscript/resolver';
import { join } from 'node:path';
import { realPathIn, type ProjectPlace } from './project-place.js';
import type { ProjectSettings, ReadProjectSettings } from './project-settings.js';

/** What the worker gets: a project, and the texts which are open in the editor. */
export interface ProjectJob {
  readonly place: ProjectPlace;
  /** The text of each open `.prs` file, by its real path */
  readonly texts: ReadonlyMap<string, string>;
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
}

function optionsOf(
  { root }: ProjectPlace,
  settings: ProjectSettings,
  texts: ProjectJob['texts']
): ResolverOptions {
  const { entries, registryPath, registries, skillTargets, universalDir, lockfile } = settings;
  return {
    registryPath,
    registries,
    skillTargets,
    lockfile,
    localPath: join(root, '.promptscript'),
    projectRoot: root,
    vendorDir: join(root, '.promptscript/vendor'),
    projectEntries: entries,
    skills: universalDir === false ? undefined : { universalDir },
    unsavedText: (path) => texts.get(path),
  };
}

/**
 * Resolve all entries of a project. It starts no program, uses no network and writes nothing.
 *
 * Each call has a new resolver. A kept one would save some milliseconds, but it could hold an
 * error about a file which exists in the meantime.
 */
export async function resolveProject(
  { place, texts }: ProjectJob,
  readSettings: ReadProjectSettings
): Promise<ProjectResult> {
  const settings = await readSettings(place);
  const resolver = createEditorResolver(optionsOf(place, settings, texts));
  const sources = new Set<string>();
  const unverified = new Set<string>();
  const errors = new Map<string, ProjectError>();
  for (const written of settings.entries) {
    // The resolver does not check an entry beside the folder of the project
    const entry = realPathIn(place.workspace, written);
    if (entry === undefined) continue;
    const result = await resolver.resolve(entry);
    for (const source of result.sources) sources.add(source);
    for (const repository of result.unverified ?? []) unverified.add(repository);
    for (const { code, message, location } of result.errors) {
      const { file, line, column } = location ?? {};
      const error = { code, message, file, line, column };
      // Two entries can share a file
      errors.set(JSON.stringify(error), error);
    }
  }
  return {
    sources: [...sources],
    errors: [...errors.values()],
    unverified: [...unverified],
    isComplete: settings.isComplete,
  };
}
