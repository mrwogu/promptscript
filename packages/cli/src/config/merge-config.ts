import type { PromptScriptConfig, UserConfig } from '@promptscript/core';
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

/** Tell the user that credentials were dropped. Stderr keeps JSON output clean. */
function warnDroppedAuth(key: string, from: string, to: string): void {
  const name = (url: string): string => registryPlace(url) ?? 'a URL without a clear host';
  console.warn(
    `Warning: registry ${key} set for ${name(from)} is not used for ${name(to)}. ` +
      `To authenticate there, set ${key} in the same config file as that URL.`
  );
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

  // Backends are picked in the order git, url, path. A source that selects
  // url or path drops the target backends picked before it, or the lower
  // priority registry would still win
  if (!source.git && (source.path !== undefined || source.url !== undefined)) {
    delete merged.git;
    if (source.url === undefined && merged.url !== undefined) {
      delete merged.url;
      delete merged.auth;
    }
  }

  if (merged.auth && !keepsPlace(merged.url, source.url)) {
    if (!source.auth) warnDroppedAuth('auth', merged.url!, source.url!);
    delete merged.auth;
  }

  if (source.path !== undefined) merged.path = source.path;
  if (source.url !== undefined) merged.url = source.url;

  if (source.git) {
    let base = merged.git;
    if (base?.auth && !keepsPlace(base.url, source.git.url)) {
      if (!source.git.auth) warnDroppedAuth('git.auth', base.url, source.git.url);
      base = { ...base };
      delete base.auth;
    }
    // Auth is replaced atomically (not field-merged) since partial auth configs are invalid
    const mergedAuth = source.git.auth ?? base?.auth;
    merged.git = {
      ...base,
      ...source.git,
      ...(mergedAuth ? { auth: mergedAuth } : {}),
    };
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

  // Merge targets from CLI flags if provided
  if (cliFlags?.targets) {
    merged.targets = cliFlags.targets;
  }

  return merged;
}
