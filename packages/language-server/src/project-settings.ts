import type { Lockfile, RegistriesConfig } from '@promptscript/core';
import { isPlainObject, isValidLockfile } from '@promptscript/core';
import { open } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { constants, lstatSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { parse } from 'yaml';
import { isInside, realPathIn, type ProjectPlace } from './project-place.js';

/** The most bytes of a config or a lockfile. */
const MAX_BYTES = 1024 * 1024;

/** Takes the place of each variable, as YAML does not accept `[a, ${B}]`. No config can have it. */
const UNKNOWN = `variable-${randomUUID()}`;

/** What the server has to know about a project to resolve it. */
export interface ProjectSettings {
  /** The entry files, also the ones of the builds. Absolute paths in the workspace */
  readonly entries: readonly string[];
  /** The folder of the registry, or one which does not exist when it is not known here */
  readonly registryPath: string;
  readonly registries: RegistriesConfig;
  readonly skillTargets?: Record<string, string>;
  readonly universalDir: string | false;
  readonly lockfile?: Lockfile;
  /**
   * False when a part of the config is not known here: a base config, a variable of the
   * environment, a registry which `prs` has to fetch or an entry which is left out. An import which is not found can be
   * right then, so it is no finding.
   */
  readonly isComplete: boolean;
}

/** Reads the settings of a project. Throws when the config is broken. */
export type ReadProjectSettings = (place: ProjectPlace) => Promise<ProjectSettings>;

/** Read a file of the workspace, or nothing when there is none. */
async function readText(place: ProjectPlace, path: string): Promise<string | undefined> {
  const real = realPathIn(place.workspace, path);
  if (real === undefined) return undefined;
  // Windows has no O_NONBLOCK, and the other bits stay then
  const handle = await open(real, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    if ((await handle.stat()).isFile()) {
      const chunks: Buffer[] = [];
      // One byte more than the limit, since the file can grow during the read
      const stream = handle.createReadStream({ end: MAX_BYTES, autoClose: false });
      for await (const chunk of stream) chunks.push(chunk as Buffer);
      const content = Buffer.concat(chunks);
      if (content.length <= MAX_BYTES) return content.toString('utf-8');
    }
    throw new Error('The config and the lockfile have to be regular files of at most 1 MB.');
  } finally {
    await handle.close();
  }
}

function parseYaml(text: string, what: string): unknown {
  try {
    return parse(text, { logLevel: 'error', maxAliasCount: 100 }) as unknown;
  } catch {
    // The error of the parser quotes the line, and a token can be on it
    throw new Error(`${what} is no valid YAML.`);
  }
}

/** Collects what the config says, and notes each value which the server cannot know. */
class ConfigReader {
  isComplete = true;

  /** The text of a setting. One with a variable is not known. */
  text(value: unknown): string | undefined {
    if (typeof value !== 'string' || value.trim() === '') return undefined;
    if (!value.includes(UNKNOWN)) return value;
    this.isComplete = false;
    return undefined;
  }

  /** The entries of a map whose values are known. */
  known(value: unknown): Record<string, unknown> {
    if (!isPlainObject(value)) return {};
    return Object.fromEntries(
      Object.entries(value).filter(([key, item]) => {
        const isKnown = !JSON.stringify([key, item]).includes(UNKNOWN);
        this.isComplete &&= isKnown;
        return isKnown;
      })
    );
  }
}

/** The entry files as `prs` counts them: the default one only when something is built from it. */
function entriesOf(config: Record<string, unknown>, reader: ConfigReader): string[] {
  const { input, targets, builds } = config;
  const standard = isPlainObject(input) ? input['entry'] : undefined;
  const profiles = isPlainObject(builds) ? Object.values(builds) : [];
  if ((builds !== undefined && !isPlainObject(builds)) || !profiles.every(isPlainObject)) {
    reader.isComplete = false;
  }
  const builtEntries = profiles
    .filter(isPlainObject)
    .filter(({ enabled }) => enabled !== false)
    .map(({ entry }) => entry ?? standard);
  const hasTargets = Array.isArray(targets) && targets.length > 0;
  const written = [...(hasTargets || builtEntries.length === 0 ? [standard] : []), ...builtEntries];
  // An empty entry is the default one too
  const paths = written
    .map((entry) => (entry ? reader.text(entry) : '.promptscript/project.prs'))
    .filter((path) => path !== undefined);
  // Also one which is no text
  if (paths.length < written.length) reader.isComplete = false;
  return [...new Set(paths)];
}

/**
 * The folder of the default registry. Nothing for a Git registry, which is a copy that `prs`
 * fetches, and for a path with a variable. An HTTP registry has a local folder too.
 */
function registryPathOf(registry: unknown, reader: ConfigReader): string | undefined {
  const { git, url, path } = isPlainObject(registry) ? registry : {};
  if (url) reader.isComplete = false;
  return git ? undefined : reader.text(path ?? './registry');
}

/**
 * The folder of the registry. Nothing when a link on the way leads out of the workspace, and then
 * the link is not followed. A folder which does not exist is fine, most projects have none.
 */
function registryIn({ workspace }: ProjectPlace, path: string): string | undefined {
  let folder = workspace;
  for (const name of relative(workspace, path).split(sep).filter(Boolean)) {
    const next = join(folder, name);
    if (!lstatSync(next, { throwIfNoEntry: false })) return path;
    const real = realPathIn(workspace, next);
    if (real === undefined) return undefined;
    folder = real;
  }
  return folder;
}

/**
 * Read the settings from the config file alone, without variables of the environment and without
 * the config of the user.
 *
 * The loader of the CLI takes its place when it is a package of its own. Until then a config with
 * `extends` is not complete.
 */
export const readProjectSettings: ReadProjectSettings = async (place) => {
  const config = parseYaml(
    ((await readText(place, place.configFile)) ?? '').replace(/\$\{[^}\n]*\}/g, UNKNOWN),
    'The config'
  );
  if (!isPlainObject(config)) throw new Error('The config is empty or no YAML mapping.');
  const reader = new ConfigReader();
  if (config['extends'] !== undefined) reader.isComplete = false;

  const inWorkspace = (path: string): string | undefined => {
    const absolute = resolve(place.root, path);
    return isInside(place.workspace, absolute) ? absolute : undefined;
  };
  const written = entriesOf(config, reader);
  const entries = written.flatMap((entry) => inWorkspace(entry) ?? []);
  if (entries.length < written.length) reader.isComplete = false;
  const path = registryPathOf(config['registry'], reader);
  const folder = path === undefined ? undefined : inWorkspace(path);
  const registryPath = folder && registryIn(place, folder);
  if (registryPath === undefined) reader.isComplete = false;

  const lockText = await readText(place, join(place.root, 'promptscript.lock'));
  const lockfile = lockText === undefined ? undefined : parseYaml(lockText, 'The lockfile');
  if (lockfile !== undefined && !isValidLockfile(lockfile)) {
    throw new Error('The lockfile is not valid.');
  }

  const universalDir = config['universalDir'];
  return {
    entries,
    // The resolver needs a path, so it gets one of a folder which does not exist
    registryPath: registryPath ?? join(place.root, `no-registry-${randomUUID()}`),
    registries: reader.known(config['registries']) as RegistriesConfig,
    skillTargets: reader.known(config['skillTargets']) as Record<string, string>,
    universalDir: universalDir === false ? false : (reader.text(universalDir) ?? '.agents'),
    lockfile,
    isComplete: reader.isComplete,
  };
};
