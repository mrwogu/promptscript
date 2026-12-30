import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import {
  deepMerge,
  ErrorCode,
  interpolateEnvVars as interpolateEnvironmentVariables,
  isPlainObject,
  POLICY_SCOPE,
  PSError,
} from '@promptscript/core';
import type {
  DeclaredRegistry,
  PromptScriptConfig,
  RegistriesConfig,
  ScopedPolicy,
  UserConfig,
} from '@promptscript/core';
import { parseConfigYaml } from './env-yaml.js';
import { loadUserAndSystemConfig } from './user-config.js';
import { loadEnvOverrides } from './env-config.js';
import type { ConfigVariables } from './config-variables.js';
import { deepMergeRegistry, mergeConfigs, warnOnce } from './merge-config.js';
import { assertTrustedHosts } from './trusted-hosts.js';

/**
 * List of config file names to search for.
 */
export const CONFIG_FILES = [
  'promptscript.yaml',
  'promptscript.yml',
  '.promptscriptrc.yaml',
  '.promptscriptrc.yml',
];

/** What loading a project config finds besides the config. */
export interface ConfigTrace {
  /** Which values hold variables of the environment */
  variables: ConfigVariables;
  /** Not printed yet: a URL in them can hold a value until its host is checked */
  warnings: string[];
}

function newTrace(): ConfigTrace {
  return { variables: new Map(), warnings: [] };
}

/**
 * Interpolate environment variables in a string.
 * Supports ${VAR} and ${VAR:-default} syntax.
 * For missing variables without default: warns and returns empty string.
 */
export function interpolateEnvVars(text: string): string {
  return interpolateEnvironmentVariables(text, (name) => process.env[name]);
}

/**
 * Find the config file in the current directory.
 * @param customPath - Optional custom config file path.
 * @returns The path to the config file, or null if not found.
 */
export function findConfigFile(customPath?: string): string | null {
  // If a custom path is provided, use it directly
  if (customPath) {
    return existsSync(customPath) ? customPath : null;
  }

  // Check environment variable
  const envConfig = process.env['PROMPTSCRIPT_CONFIG'];
  if (envConfig && existsSync(envConfig)) {
    return envConfig;
  }

  // Search for default config files
  for (const file of CONFIG_FILES) {
    if (existsSync(file)) {
      return file;
    }
  }
  return null;
}

/**
 * Load the PromptScript configuration.
 * Follows `extends` chains, see {@link loadConfigFile}.
 * @param customPath - Optional custom config file path.
 * @param files - Receives the absolute path of the config file and of every file its
 * `extends` chain reads, the config file first.
 * @param trace - Receives what the caller has to check or print, see {@link ConfigTrace}.
 * @returns The parsed configuration.
 * @throws Error if no config file is found or parsing fails.
 */
export async function loadConfig(
  customPath?: string,
  files: string[] = [],
  trace: ConfigTrace = newTrace()
): Promise<PromptScriptConfig> {
  const configFile = findConfigFile(customPath);

  if (!configFile) {
    if (customPath) {
      throw new Error(`Configuration file not found: ${customPath}`);
    }
    throw new Error('No PromptScript configuration found. Run: prs init');
  }

  return loadConfigFileWith(configFile, readWorkingTreeFile, files, trace);
}

/**
 * Reads the text of a config file, or undefined when there is none. The default reads the
 * working tree; `prs release status --base` reads a Git commit.
 */
export type ConfigFileReader = (path: string) => Promise<string | undefined>;

async function readWorkingTreeFile(path: string): Promise<string | undefined> {
  try {
    return await readFile(path, 'utf-8');
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    // A missing directory on the way (ENOTDIR) means the file is not there either.
    if (code === 'ENOENT' || code === 'ENOTDIR') return undefined;
    throw error;
  }
}

/**
 * Load one config file and its `extends` chain through `read`, with the same merge rules as
 * {@link loadConfig} and without the user, system or environment layers.
 * `files` and `trace` receive what {@link loadConfig} says.
 */
export async function loadConfigFileWith(
  configFile: string,
  read: ConfigFileReader,
  files: string[] = [],
  trace: ConfigTrace = newTrace()
): Promise<PromptScriptConfig> {
  const config: unknown = dropDisabledBuilds(
    await loadConfigFile(configFile, [], read, undefined, files, trace)
  );
  return config as PromptScriptConfig;
}

/**
 * Remove build profiles set to `enabled: false`. Runs once on the merged
 * chain, so a later file can still turn a profile on again.
 */
function dropDisabledBuilds(config: Record<string, unknown>): Record<string, unknown> {
  const builds = config['builds'];
  if (!isPlainObject(builds)) return config;
  const kept = Object.entries(builds).filter(
    ([, profile]) => !(isPlainObject(profile) && profile['enabled'] === false)
  );
  if (kept.length === Object.keys(builds).length) return config;
  return { ...config, builds: Object.fromEntries(kept) };
}

/**
 * Parse one config file and merge it over the file named in its `extends`.
 * The base path is relative to the file that extends it. Objects merge deeply,
 * arrays and scalars from the extending file replace the base ones. The
 * exceptions are `policies`: base policies are kept and the extending file's
 * policies are appended, see {@link mergePolicies}; and the owner lists of
 * `governance`, which are joined, see {@link mergeGovernance}.
 */
async function loadConfigFile(
  configFile: string,
  chain: string[],
  read: ConfigFileReader = readWorkingTreeFile,
  extendedFrom?: string,
  files: string[] = [],
  trace: ConfigTrace = newTrace()
): Promise<Record<string, unknown>> {
  const absolutePath = resolve(configFile);
  if (chain.includes(absolutePath)) {
    throw new Error(`Circular config extends: ${[...chain, absolutePath].join(' -> ')}`);
  }
  files.push(absolutePath);

  const text = await read(configFile);
  if (text === undefined) {
    throw new Error(
      extendedFrom === undefined
        ? `Configuration file not found: ${configFile}`
        : `Extended config not found: ${absolutePath} (from ${extendedFrom})`
    );
  }

  let config: unknown;
  try {
    config = parseConfigYaml(text, undefined, trace.variables);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown parse error';
    throw new Error(`Failed to parse ${configFile}: ${message}`, { cause: error });
  }
  if (!isPlainObject(config)) {
    throw new Error(`Failed to parse ${configFile}: it is empty or not a YAML mapping.`);
  }

  const basePath = config['extends'];
  if (typeof basePath !== 'string') {
    return scopedWhenExtended(config, absolutePath, extendedFrom);
  }

  const own = { ...config };
  delete own['extends'];
  const baseFile = resolve(dirname(absolutePath), basePath);
  const base = await loadConfigFile(
    baseFile,
    [...chain, absolutePath],
    read,
    configFile,
    files,
    trace
  );
  // Keys with their own rules go first, so their errors name the key and both files
  const policies =
    own['policies'] === undefined
      ? undefined
      : mergePolicies(base['policies'], own['policies'], baseFile, absolutePath);
  const governance =
    own['governance'] === undefined
      ? undefined
      : mergeGovernance(base['governance'], own['governance'], baseFile, absolutePath);
  const merged = mergeConfigPair(base, own, baseFile, absolutePath);
  // Registry backends follow the same rules as the other config levels
  if (base['registry'] !== undefined && own['registry'] !== undefined) {
    merged['registry'] = deepMergeRegistry(
      base['registry'] as PromptScriptConfig['registry'],
      own['registry'] as PromptScriptConfig['registry'],
      (message) => trace.warnings.push(message)
    );
  }
  if (policies !== undefined) merged['policies'] = policies;
  if (governance !== undefined) merged['governance'] = governance;
  return scopedWhenExtended(merged, absolutePath, extendedFrom);
}

/** A config which another extends keeps what it means by a registry name on its policies. */
function scopedWhenExtended(
  config: Record<string, unknown>,
  configFile: string,
  extendedFrom: unknown
): Record<string, unknown> {
  if (extendedFrom !== undefined) scopePolicies(config, configFile);
  return config;
}

/**
 * Keep, on each policy which an extended config declares, what that config means by a
 * registry name. A file which extends it cannot change it. Policies of its own bases
 * already have theirs, and policies of the project use the effective config.
 */
function scopePolicies(config: Record<string, unknown>, configFile: string): void {
  const { policies, registries } = config;
  if (!Array.isArray(policies)) return;
  const registry = declaredRegistry(config['registry'], dirname(configFile));
  for (const policy of policies) {
    if (!isPlainObject(policy)) continue;
    (policy as ScopedPolicy)[POLICY_SCOPE] ??= {
      registries: isPlainObject(registries) ? (registries as RegistriesConfig) : {},
      ...(registry === undefined ? {} : { registry }),
    };
  }
}

/** The registry a config sets. A local path is one of the folder of the config. */
function declaredRegistry(registry: unknown, folder: string): DeclaredRegistry | undefined {
  const { git, path, url } = (registry ?? {}) as NonNullable<PromptScriptConfig['registry']>;
  if (git) {
    const urls = [git.url, git.fallbackUrl].filter((each) => each !== undefined);
    return { urls, path: git.path ?? '' };
  }
  // A URL registry reads the local path too
  if (path === undefined && url === undefined) return undefined;
  return { directory: resolve(folder, path ?? './registry') };
}

/** Merge an extended config pair; a reserved key is reported at the extending file. */
function mergeConfigPair(
  base: Record<string, unknown>,
  own: Record<string, unknown>,
  baseFile: string,
  configFile: string
): Record<string, unknown> {
  try {
    return deepMerge(base, own, { arrayStrategy: 'replace' });
  } catch (error) {
    if (!(error instanceof PSError)) throw error;
    throw new PSError(
      `${error.message} Found while merging ${configFile} over ${baseFile}.`,
      error.code,
      { location: { file: configFile, line: 1, column: 1 }, cause: error }
    );
  }
}

/**
 * Merge the `policies` of an extended config pair. Base policies are a floor:
 * the extending file appends its own and can neither drop nor redefine one.
 * A bare `policies:` key (parsed as null) is accepted only when the base has no policies.
 * @throws PSError when the extending file's `policies` is not a list or reuses a base policy name.
 */
function mergePolicies(base: unknown, own: unknown, baseFile: string, configFile: string): unknown {
  const basePolicies = Array.isArray(base) ? base : [];
  if (own === null && basePolicies.length === 0) {
    return null;
  }
  const location = { file: configFile, line: 1, column: 1 };
  if (!Array.isArray(own)) {
    const value = own === null ? 'null' : `a ${typeof own}`;
    throw new PSError(
      `"policies" in ${configFile} is ${value}, which would drop the policies of ${baseFile}. ` +
        'Base policies cannot be removed: delete the key to keep them or list the policies to add.',
      ErrorCode.INVALID_VALUE,
      { location }
    );
  }
  const baseNames = new Set(basePolicies.map(policyName));
  for (const policy of own) {
    const name = policyName(policy);
    if (name !== undefined && baseNames.has(name)) {
      throw new PSError(
        `Policy "${name}" in ${configFile} is already defined in ${baseFile} or a config it extends. ` +
          'Base policies cannot be redefined: rename it or change it where the base defines it.',
        ErrorCode.INVALID_VALUE,
        { location }
      );
    }
  }
  return [...basePolicies, ...own];
}

function policyName(policy: unknown): string | undefined {
  return isPlainObject(policy) && typeof policy['name'] === 'string' ? policy['name'] : undefined;
}

/**
 * Merge the `governance` of an extended config pair. Base admins, role owners and
 * `codeowners.protect` paths are a floor like base policies: the extending file can add
 * to `admins`, add roles, add owners to a role and add protected paths, but cannot
 * remove any. Other governance keys merge like the rest of the config. A bare key
 * (parsed as null) is accepted only when the base has nothing under it.
 * @throws PSError when a value would drop base entries or a map has a `__proto__` key.
 */
function mergeGovernance(
  base: unknown,
  own: unknown,
  baseFile: string,
  configFile: string
): unknown {
  const baseGovernance = isPlainObject(base) ? base : {};
  const baseRoles = isPlainObject(baseGovernance['roles']) ? baseGovernance['roles'] : {};
  const baseCodeowners = isPlainObject(baseGovernance['codeowners'])
    ? baseGovernance['codeowners']
    : {};
  const hasFloor =
    hasEntries(baseGovernance['admins']) ||
    Object.keys(baseRoles).length > 0 ||
    hasEntries(baseCodeowners['protect']);
  if (own === null && !hasFloor) {
    return null;
  }
  const ownGovernance = ownMap(own, 'governance', baseFile, configFile);
  // Maps first: they refuse a "__proto__" key before deepMerge would assign it
  const roles =
    ownGovernance['roles'] === undefined
      ? undefined
      : mergeRoles(baseRoles, ownGovernance['roles'], baseFile, configFile);
  const codeowners =
    ownGovernance['codeowners'] === undefined
      ? undefined
      : mergeCodeowners(baseCodeowners, ownGovernance['codeowners'], baseFile, configFile);
  // Wrapped in its key, so a reserved key is reported under "governance" at the config file
  const merged = mergeConfigPair(
    { governance: baseGovernance },
    { governance: ownGovernance },
    baseFile,
    configFile
  )['governance'] as Record<string, unknown>;
  const admins = unionEntries(
    'governance.admins',
    baseGovernance['admins'],
    ownGovernance['admins'],
    baseFile,
    configFile
  );
  if (admins !== undefined) merged['admins'] = admins;
  if (roles !== undefined) merged['roles'] = roles;
  if (codeowners !== undefined) merged['codeowners'] = codeowners;
  return merged;
}

function hasEntries(value: unknown): boolean {
  return Array.isArray(value) && value.length > 0;
}

function mergeCodeowners(
  baseCodeowners: Record<string, unknown>,
  own: unknown,
  baseFile: string,
  configFile: string
): unknown {
  if (own === null && !hasEntries(baseCodeowners['protect'])) {
    return null;
  }
  const ownCodeowners = ownMap(own, 'governance.codeowners', baseFile, configFile);
  const merged: Record<string, unknown> = { ...baseCodeowners, ...ownCodeowners };
  const protect = unionEntries(
    'governance.codeowners.protect',
    baseCodeowners['protect'],
    ownCodeowners['protect'],
    baseFile,
    configFile
  );
  if (protect !== undefined) merged['protect'] = protect;
  return merged;
}

function mergeRoles(
  baseRoles: Record<string, unknown>,
  own: unknown,
  baseFile: string,
  configFile: string
): unknown {
  if (own === null && Object.keys(baseRoles).length === 0) {
    return null;
  }
  const ownRoles = ownMap(own, 'governance.roles', baseFile, configFile);
  const merged: Record<string, unknown> = { ...baseRoles };
  for (const role of Object.keys(ownRoles)) {
    const baseOwners = Object.hasOwn(baseRoles, role) ? baseRoles[role] : undefined;
    merged[role] = unionEntries(
      `governance.roles.${role}`,
      baseOwners,
      ownRoles[role],
      baseFile,
      configFile
    );
  }
  return merged;
}

/** Base entries first, then the extending file's new ones. */
function unionEntries(
  key: string,
  base: unknown,
  own: unknown,
  baseFile: string,
  configFile: string
): unknown {
  if (own === undefined) {
    return base;
  }
  const baseOwners = Array.isArray(base) ? base : [];
  if (own === null && baseOwners.length === 0) {
    return null;
  }
  if (!Array.isArray(own)) {
    throw droppedEntries(key, own, baseFile, configFile);
  }
  return [...new Set([...baseOwners, ...own])];
}

function ownMap(
  value: unknown,
  key: string,
  baseFile: string,
  configFile: string
): Record<string, unknown> {
  if (!isPlainObject(value)) {
    throw droppedEntries(key, value, baseFile, configFile);
  }
  if (Object.hasOwn(value, '__proto__')) {
    throw new PSError(
      `"${key}" in ${configFile} has a "__proto__" key. Remove it: the name is reserved.`,
      ErrorCode.INVALID_VALUE,
      { location: { file: configFile, line: 1, column: 1 } }
    );
  }
  return value;
}

function droppedEntries(
  key: string,
  value: unknown,
  baseFile: string,
  configFile: string
): PSError {
  return new PSError(
    `"${key}" in ${configFile} is ${describeValue(value)}, which would drop entries set in ${baseFile} or a config it extends. ` +
      'Base admins, role owners and protected paths cannot be removed: delete the key to keep them or list the entries to add.',
    ErrorCode.INVALID_VALUE,
    { location: { file: configFile, line: 1, column: 1 } }
  );
}

function describeValue(value: unknown): string {
  if (value === null) return 'null';
  return Array.isArray(value) ? 'a list' : `a ${typeof value}`;
}

/**
 * Load the effective configuration by merging all config sources.
 * Priority (highest to lowest): CLI flags > env vars > project config > user config > system config.
 *
 * @param customPath - Optional custom project config file path.
 * @param cliFlags - Optional CLI flag overrides.
 * @param files - Receives the project config file and its `extends` chain, see {@link loadConfig}.
 * @returns The merged configuration.
 * @throws PSError when the project sends a value of the environment to a host that is not
 * trusted, see {@link assertTrustedHosts}.
 */
export async function loadEffectiveConfig(
  customPath?: string,
  cliFlags?: Partial<PromptScriptConfig>,
  files: string[] = []
): Promise<PromptScriptConfig> {
  const trace = newTrace();
  const { merged, projectConfig, ...sources } = await loadLayers(
    customPath,
    cliFlags,
    files,
    trace
  );
  // Loading the project config puts its file first, or throws when there is none
  assertTrustedHosts(merged, projectConfig, trace.variables, sources, files[0]!);
  trace.warnings.forEach(warnOnce);
  return merged;
}

/**
 * As {@link loadEffectiveConfig}, for a command that never asks a registry. The hosts are
 * not checked, so the result must not be used to connect to one.
 */
export async function loadLocalConfig(
  customPath?: string,
  files: string[] = []
): Promise<PromptScriptConfig> {
  return (await loadLayers(customPath, undefined, files, newTrace())).merged;
}

interface ConfigLayers {
  merged: PromptScriptConfig;
  projectConfig: PromptScriptConfig;
  userConfig: UserConfig;
  envOverrides: Partial<PromptScriptConfig>;
  cliFlags?: Partial<PromptScriptConfig>;
}

async function loadLayers(
  customPath: string | undefined,
  cliFlags: Partial<PromptScriptConfig> | undefined,
  files: string[],
  trace: ConfigTrace
): Promise<ConfigLayers> {
  const userConfig = await loadUserAndSystemConfig();
  const projectConfig = await loadConfig(customPath, files, trace);
  const envOverrides = loadEnvOverrides();
  const merged = mergeConfigs(userConfig, projectConfig, envOverrides, cliFlags, (message) =>
    trace.warnings.push(message)
  );
  return { merged, projectConfig, userConfig, envOverrides, cliFlags };
}
