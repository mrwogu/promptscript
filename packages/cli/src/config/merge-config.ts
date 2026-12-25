import { POLICY_SCOPE, repositoryAddress } from '@promptscript/core';
import type { PromptScriptConfig, ScopedPolicy, UserConfig } from '@promptscript/core';
import { registryPlace } from './registry-place.js';

/**
 * Whether credentials of the lower layer, set for `from`, may be used for `to`.
 * Credentials without a URL of their own are not tied to a host.
 */
function keepsPlace(from: string | undefined, to: string | undefined): boolean {
  if (from === undefined || to === undefined || from === to) return true;
  const place = registryPlace(from);
  return place !== undefined && place === registryPlace(to);
}

const printed = new Set<string>();

/** A command can load the config more than once. Stderr keeps JSON output clean. */
function warnOnce(message: string): void {
  if (printed.has(message)) return;
  printed.add(message);
  console.warn(message);
}

/** Forget which warnings were printed. */
export function resetRegistryWarnings(): void {
  printed.clear();
}

function placeName(url: string): string {
  return registryPlace(url) ?? 'a URL without a clear host';
}

function warnDroppedAuth(key: string, from: string, to: string): void {
  warnOnce(
    `Warning: registry ${key} set for ${placeName(from)} is not used for ${placeName(to)}. ` +
      `To authenticate there, set ${key} in the same config file as that URL.`
  );
}

type Registry = NonNullable<PromptScriptConfig['registry']>;
type GitConfig = NonNullable<Registry['git']>;

/**
 * Merge the git section. Credentials and the fallback URL of the lower layer
 * belong to its host and are not inherited by another one.
 */
function mergeGit(lower: GitConfig | undefined, upper: GitConfig): GitConfig {
  let base = lower;
  if (base && !keepsPlace(base.url, upper.url)) {
    if (base.auth && !upper.auth) warnDroppedAuth('git.auth', base.url, upper.url);
    base = { ...base };
    delete base.auth;
    delete base.fallbackUrl;
  }
  // Auth is replaced atomically (not field-merged) since partial auth configs are invalid
  const auth = upper.auth ?? base?.auth;
  return { ...base, ...upper, ...(auth ? { auth } : {}) };
}

/**
 * Backends are picked in the order git, url, path. A source that selects url or
 * path drops the target backends picked before it, or the lower priority
 * registry would still win.
 */
function dropEarlierBackends(merged: Registry, source: Registry): void {
  if (source.git || (source.path === undefined && source.url === undefined)) return;
  delete merged.git;
  if (source.url === undefined && merged.url !== undefined) {
    delete merged.url;
    delete merged.auth;
  }
}

/**
 * Deep merge two registry config objects.
 * Source values override target values. Credentials of the target are not
 * inherited when the source moves the registry to another host.
 */
export function deepMergeRegistry(
  target: PromptScriptConfig['registry'],
  source: PromptScriptConfig['registry']
): PromptScriptConfig['registry'] {
  if (!source) return target;
  if (!target) return source;

  const merged = { ...target };
  dropEarlierBackends(merged, source);

  if (merged.auth && !keepsPlace(merged.url, source.url)) {
    if (!source.auth) warnDroppedAuth('auth', merged.url!, source.url!);
    delete merged.auth;
  }

  if (source.path !== undefined) merged.path = source.path;
  if (source.url !== undefined) merged.url = source.url;

  if (source.git) {
    merged.git = mergeGit(merged.git, source.git);
  }

  if (source.cache) {
    merged.cache = { ...merged.cache, ...source.cache };
  }

  if (source.auth) {
    merged.auth = { ...merged.auth, ...source.auth };
  }

  return merged;
}

/**
 * Note a project that reads the user's token variable for another host. It is
 * allowed, so this only tells where the variable is read for.
 */
function noteSharedTokenVariable(
  userGit: NonNullable<UserConfig['registry']>['git'],
  project: PromptScriptConfig['registry']
): void {
  const variable = userGit?.auth?.tokenEnvVar;
  if (!variable) return;
  const uses = [
    { url: project?.git?.url, auth: project?.git?.auth },
    { url: project?.url, auth: project?.auth },
  ];
  for (const { url, auth } of uses) {
    if (auth?.tokenEnvVar !== variable || url === undefined) continue;
    if (keepsPlace(userGit.url, url)) continue;
    warnOnce(
      `Note: this project reads ${variable} for ${placeName(url)}. ` +
        `Your user config reads it for ${placeName(userGit.url)}.`
    );
  }
}

/**
 * Convert UserConfig registry settings to PromptScriptConfig registry format.
 */
function userConfigToProjectRegistry(
  userRegistry: NonNullable<UserConfig['registry']>
): PromptScriptConfig['registry'] {
  const registry: PromptScriptConfig['registry'] = {};

  if (userRegistry.git) {
    registry.git = {
      url: userRegistry.git.url,
      ...(userRegistry.git.fallbackUrl ? { fallbackUrl: userRegistry.git.fallbackUrl } : {}),
      ...(userRegistry.git.ref ? { ref: userRegistry.git.ref } : {}),
      ...(userRegistry.git.path ? { path: userRegistry.git.path } : {}),
      ...(userRegistry.git.timeout !== undefined ? { timeout: userRegistry.git.timeout } : {}),
      ...(userRegistry.git.auth ? { auth: userRegistry.git.auth } : {}),
    };
  }

  if (userRegistry.url) {
    registry.url = userRegistry.url;
  }

  if (userRegistry.cache) {
    registry.cache = { ...userRegistry.cache };
  }

  return registry;
}

/**
 * Merge configuration from multiple sources.
 * Priority (highest to lowest): CLI flags > env vars > project config > user config.
 */
export function mergeConfigs(
  userConfig: UserConfig,
  projectConfig: PromptScriptConfig,
  envOverrides: Partial<PromptScriptConfig>,
  cliFlags?: Partial<PromptScriptConfig>
): PromptScriptConfig {
  // Start with project config as the base
  const merged: PromptScriptConfig = { ...projectConfig };

  const telemetryValues = [
    userConfig.telemetry,
    projectConfig.telemetry,
    envOverrides.telemetry,
    cliFlags?.telemetry,
  ];
  if (telemetryValues.includes(false)) {
    merged.telemetry = false;
  } else {
    const explicitTelemetry = telemetryValues.find(
      (value): value is boolean => value !== undefined
    );
    if (explicitTelemetry !== undefined) {
      merged.telemetry = explicitTelemetry;
    }
  }

  noteSharedTokenVariable(userConfig.registry?.git, projectConfig.registry);

  // Apply user config registry as base (lowest priority for registry)
  if (userConfig.registry) {
    const userRegistry = userConfigToProjectRegistry(userConfig.registry);
    merged.registry = deepMergeRegistry(userRegistry, merged.registry);
  }

  // Registry aliases: project aliases win over user aliases
  if (userConfig.registries) {
    merged.registries = { ...userConfig.registries, ...projectConfig.registries };
  }

  // Apply env overrides (higher priority than project config)
  if (envOverrides.registry) {
    merged.registry = deepMergeRegistry(merged.registry, envOverrides.registry);
  }

  // Apply CLI flags (highest priority)
  if (cliFlags?.registry) {
    merged.registry = deepMergeRegistry(merged.registry, cliFlags.registry);
  }

  markRepointedRegistry(merged);

  // Merge targets from CLI flags if provided
  if (cliFlags?.targets) {
    merged.targets = cliFlags.targets;
  }

  return merged;
}

/** The place a `registry` setting reads files from, or undefined when it names none. */
function registrySource(registry: PromptScriptConfig['registry']): string | undefined {
  if (registry?.git) {
    return `git ${repositoryAddress(registry.git.url)} ${registry.git.path ?? ''}`;
  }
  return registry?.path ?? registry?.url;
}

/**
 * A registry name of a policy means the folder of the registry which its declaring config
 * sets. Mark the policies for which the project reads another one.
 */
function markRepointedRegistry(config: PromptScriptConfig): void {
  const effective = registrySource(config.registry) ?? './registry';
  for (const policy of config.policies ?? []) {
    const scope = (policy as ScopedPolicy)[POLICY_SCOPE];
    if (!scope) continue;
    const declared = registrySource(scope.registry as PromptScriptConfig['registry']);
    scope.registryRepointed = declared !== undefined && declared !== effective;
  }
}
