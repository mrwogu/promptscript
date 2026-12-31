import { resolve } from 'node:path';
import type { BuildProfileConfig, PromptScriptConfig } from '@promptscript/core';
import { parseTargetEntries, type ParsedTarget } from './target-config.js';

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

/**
 * The settings files which another build of the config, or its top-level targets, can write into
 * the folder of this build. Hooks of PromptScript in such a file can be from there.
 *
 * @param output - The folder of `--output`, which every build writes into
 */
export function getSharedSettings(
  config: PromptScriptConfig,
  buildName: string | undefined,
  output?: string
): ReadonlySet<string> {
  const folderOf = (profile?: BuildProfileConfig): string =>
    resolve(output ?? profile?.output ?? config.output?.baseDir ?? '.');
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
 * The targets which an entry file is compiled for, by the top level of the config and by each
 * build with this entry. A file which no build has gets the targets of the top level.
 */
export function getEntryTargets(config: PromptScriptConfig, entry: string): ParsedTarget[] {
  const defaultEntry = config.input?.entry ?? '.promptscript/project.prs';
  const isEntry = (path: string | undefined): boolean =>
    resolve(path ?? defaultEntry) === resolve(entry);
  const lists: unknown[] = isEntry(undefined) ? [config.targets] : [];
  for (const profile of Object.values(getBuildProfiles(config))) {
    if (isEntry(profile.entry)) lists.push(profile.targets ?? config.targets);
  }
  const targets = (lists.length > 0 ? lists : [config.targets]).flatMap(parseTargetEntries);
  return [...new Map(targets.map((target) => [JSON.stringify(target), target])).values()];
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
