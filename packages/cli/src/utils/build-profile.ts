import { resolve } from 'node:path';
import type { BuildProfileConfig, PromptScriptConfig } from '@promptscript/core';
import { parseTargetEntries } from './target-config.js';

function isBuildProfile(value: unknown): value is BuildProfileConfig {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function getBuildProfiles(config: PromptScriptConfig): Record<string, BuildProfileConfig> {
  const builds: unknown = config.builds;
  if (builds === undefined) {
    return {};
  }
  if (builds === null || typeof builds !== 'object' || Array.isArray(builds)) {
    throw new Error('config.builds must be an object');
  }

  const profiles = Object.create(null) as Record<string, BuildProfileConfig>;
  for (const [name, profile] of Object.entries(builds as Record<string, unknown>)) {
    if (!isBuildProfile(profile)) {
      throw new Error(`Build profile "${name}" must be an object`);
    }
    profiles[name] = profile;
  }
  return profiles;
}

export function getBuildProfile(
  config: PromptScriptConfig,
  buildName: string | undefined
): BuildProfileConfig | undefined {
  if (buildName === undefined) return undefined;

  const builds = getBuildProfiles(config);
  if (!Object.hasOwn(builds, buildName)) {
    const available = Object.keys(builds);
    const suffix =
      available.length > 0 ? ` Available build profiles: ${available.join(', ')}.` : '';
    throw new Error(`Unknown build profile: ${buildName}.${suffix}`);
  }

  return builds[buildName]!;
}

/** The targets which can write a settings file with hooks. */
const SETTINGS_TARGETS: Readonly<Record<string, readonly string[]>> = {
  '.claude/settings.json': ['claude', 'grok'],
  '.factory/settings.json': ['factory'],
};

/** Hook files a target can write, including Factory's choice of hooks file. */
function writtenHookFiles(targets: unknown): string[] {
  let entries: ReturnType<typeof parseTargetEntries>;
  try {
    entries = parseTargetEntries(targets);
  } catch {
    return [
      ...new Set(Object.values(HOOK_FILE_TARGETS).flatMap((filesOf) => [...filesOf()])),
    ];
  }
  const files = new Set<string>();
  for (const { name, config } of entries) {
    for (const file of HOOK_FILE_TARGETS[name]?.(config) ?? []) files.add(file);
  }
  return [...files];
}

const HOOK_FILE_TARGETS: Readonly<
  Record<string, (config?: { hooksFile?: string; version?: string }) => readonly string[]>
> = {
  claude: () => ['.claude/settings.json'],
  grok: (config) =>
    config?.version === undefined
      ? ['.claude/settings.json', '.grok/hooks/promptscript.json']
      : ['.grok/hooks/promptscript.json'],
  factory: (config) =>
    config?.hooksFile === 'settings.json' ? ['.factory/settings.json'] : ['.factory/hooks.json'],
  cursor: () => ['.cursor/hooks.json'],
  codex: () => ['.codex/hooks.json', '.codex/config.toml'],
  github: () => ['.github/hooks/promptscript.json', '.github/hooks/promptscript-vscode.json'],
  gemini: () => ['.gemini/settings.json'],
  windsurf: () => ['.windsurf/hooks.json'],
};

/** The settings files which a target list can write. */
function writtenSettings(targets: unknown): string[] {
  const files = Object.keys(SETTINGS_TARGETS);
  let names: string[];
  try {
    names = parseTargetEntries(targets).map(({ name }) => name);
  } catch {
    // The error belongs to the other build. Without its targets, it can write each file
    return files;
  }
  return files.filter((file) => SETTINGS_TARGETS[file]!.some((name) => names.includes(name)));
}

/** The output folder of one build, resolved against the project root like compile and diff. */
function outputFolder(
  projectRoot: string,
  output: string | undefined,
  profile: BuildProfileConfig | undefined,
  config: PromptScriptConfig
): string {
  return resolve(projectRoot, output ?? profile?.output ?? config.output?.baseDir ?? '.');
}

/**
 * The settings files which another build of the config, or its top-level targets, can write into
 * the folder of this build. Hooks of PromptScript in such a file can be from there.
 *
 * @param output - The folder of `--output`, which every build writes into
 * @param projectRoot - The project root (`--cwd`), which relative output folders resolve against
 */
export function getSharedSettings(
  config: PromptScriptConfig,
  buildName: string | undefined,
  output?: string,
  projectRoot: string = process.cwd()
): ReadonlySet<string> {
  const folderOf = (profile?: BuildProfileConfig): string =>
    outputFolder(projectRoot, output, profile, config);
  const own = folderOf(getBuildProfile(config, buildName));
  const others: BuildProfileConfig[] = Object.entries(getBuildProfiles(config))
    .filter(([name]) => name !== buildName)
    .map(([, profile]) => profile);
  if (buildName !== undefined) others.push({});
  return new Set(
    others
      .filter((profile) => folderOf(profile) === own)
      .flatMap((profile) => writtenSettings(profile.targets ?? config.targets))
  );
}

/**
 * Hook files which another build, or the top-level targets, can write into this
 * build's folder. A named build may take every legacy unscoped hook only when
 * this set does not contain that file.
 *
 * @param output - The folder of `--output`, which every build writes into
 * @param projectRoot - The project root (`--cwd`), which relative output folders resolve against
 */
export function getSharedHookFiles(
  config: PromptScriptConfig,
  buildName: string | undefined,
  output?: string,
  projectRoot: string = process.cwd()
): ReadonlySet<string> {
  const folderOf = (profile?: BuildProfileConfig): string =>
    outputFolder(projectRoot, output, profile, config);
  const own = folderOf(getBuildProfile(config, buildName));
  const others: BuildProfileConfig[] = Object.entries(getBuildProfiles(config))
    .filter(([name]) => name !== buildName)
    .map(([, profile]) => profile);
  if (buildName !== undefined) others.push({});
  return new Set(
    others
      .filter((profile) => folderOf(profile) === own)
      .flatMap((profile) => writtenHookFiles(profile.targets ?? config.targets))
  );
}

/**
 * A named Factory build may take every legacy unscoped hook only when no other
 * writer can write the migration source or the destination.
 */
export function isSoleFactoryHookWriter(
  sharedHookFiles: ReadonlySet<string>,
  buildName: string | undefined
): boolean {
  return (
    buildName !== undefined &&
    !sharedHookFiles.has('.factory/settings.json') &&
    !sharedHookFiles.has('.factory/hooks.json')
  );
}

/** The folders into which the builds and the top-level targets of the config write. */
export function getOutputFolders(config: PromptScriptConfig, projectRoot: string): string[] {
  const outputs = [
    undefined,
    ...Object.values(getBuildProfiles(config)).map(({ output }) => output),
  ];
  return [
    ...new Set(
      outputs.map((output) => resolve(projectRoot, output ?? config.output?.baseDir ?? '.'))
    ),
  ];
}

export function getEffectiveEntryPaths(config: PromptScriptConfig): string[] {
  const configuredDefaultEntry = config.input?.entry;
  const defaultEntry =
    typeof configuredDefaultEntry === 'string' && configuredDefaultEntry.trim().length > 0
      ? configuredDefaultEntry
      : '.promptscript/project.prs';
  const entries = new Set<string>();

  if ((config.targets?.length ?? 0) > 0) {
    entries.add(defaultEntry);
  }

  for (const profile of Object.values(config.builds ?? {})) {
    if (profile && typeof profile === 'object' && !Array.isArray(profile)) {
      if (profile.entry === undefined) {
        entries.add(defaultEntry);
      } else if (typeof profile.entry === 'string' && profile.entry.trim().length > 0) {
        entries.add(profile.entry);
      }
    }
  }

  if (entries.size === 0) {
    entries.add(defaultEntry);
  }

  return [...entries];
}
