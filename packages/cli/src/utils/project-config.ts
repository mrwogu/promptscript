import { existsSync, realpathSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import {
  isValidLockfile,
  portableRealpathSync,
  sourceUrls,
  type Lockfile,
  type PromptScriptConfig,
} from '@promptscript/core';
import type { NativeSkillOptions, ResolverOptions } from '@promptscript/resolver';
import type { ResolvedRegistry } from './registry-resolver.js';
import { getEffectiveEntryPaths } from './build-profile.js';
import { openLockfile } from './lock-credentials.js';
import { parseYaml } from './yaml.js';
import { CONFIG_FILES } from '../config/loader.js';

/**
 * Resolve universalDir config to NativeSkillOptions.
 * Default (undefined/true) is '.agents', false disables it, a string is a custom path.
 */
export function resolveUniversalDir(
  universalDir: string | boolean | undefined,
  hooks: Pick<
    NativeSkillOptions,
    'isGeneratedCopy' | 'isCopyOfSource' | 'isUneditedCopy' | 'onSkillSource' | 'onInlineSkill'
  > = {}
): NativeSkillOptions | undefined {
  if (universalDir === false) {
    const { onSkillSource, onInlineSkill } = hooks;
    // Local and inline skills still supply provenance when universal discovery is off.
    return onSkillSource || onInlineSkill ? { onSkillSource, onInlineSkill } : undefined;
  }
  return {
    universalDir: typeof universalDir === 'string' ? universalDir : '.agents',
    ...hooks,
  };
}

/** The directory `prs compile` writes into without `--output` and `--build`. */
export function outputRoot(config: PromptScriptConfig | undefined, projectRoot: string): string {
  return resolveProjectPath(projectRoot, config?.output?.baseDir ?? '.');
}

/** What a command knows about the project it resolves. */
export interface ProjectResolverContext {
  /** Project root directory */
  projectRoot: string;
  /** Registry from `resolveRegistryPath`, or the `--registry` directory */
  registry: Pick<ResolvedRegistry, 'path' | 'repositoryUrl' | 'repositoryPath'>;
  /** Directory of vendored registries */
  vendorDir: string;
  /** Project lockfile, when there is one */
  lockfile?: Lockfile;
  /** How skill files are told apart and reported, see {@link resolveUniversalDir} */
  skillHooks?: NonNullable<Parameters<typeof resolveUniversalDir>[1]>;
}

/**
 * The resolver options of a project. Every command that resolves the project as
 * `prs compile` does takes them from here, so that they read the same files.
 *
 * @param config - Effective project config, undefined for a project without one
 * @param context - Project root, registry and the optional extras
 * @returns Options for a resolver or the `resolver` field of a compiler
 */
export function projectResolverOptions(
  config: PromptScriptConfig | undefined,
  context: ProjectResolverContext
): ResolverOptions {
  const { projectRoot, registry } = context;
  return {
    registryPath: resolveProjectPath(projectRoot, registry.path),
    localPath: resolve(projectRoot, '.promptscript'),
    projectRoot,
    vendorDir: context.vendorDir,
    referenceRoots: registryReferenceRoots(registry),
    registryRepository: registryRepository(registry, config, context.lockfile),
    lockfile: context.lockfile,
    registries: config?.registries,
    knownRepositories: defaultRegistryUrls(config),
    projectEntries: [
      config?.input?.entry ?? '.promptscript/project.prs',
      ...(config ? getEffectiveEntryPaths(config) : []),
    ].map((entry) => resolve(projectRoot, entry)),
    skillTargets: config?.skillTargets,
    skills: resolveUniversalDir(config?.universalDir, context.skillHooks),
  };
}

/** The URLs of the default Git registry, which registry files may import. */
export function defaultRegistryUrls(config: PromptScriptConfig | undefined): string[] {
  const git = config?.registry?.git;
  return [git?.url, git?.fallbackUrl].filter((url): url is string => url !== undefined);
}

/**
 * The repository a Git registry is a checkout of, with every URL it may come from: the
 * configured one, the ones of the lockfile and the fallback.
 */
function registryRepository(
  registry: { repositoryUrl?: string; repositoryPath?: string },
  config: PromptScriptConfig | undefined,
  lockfile: Lockfile | undefined
): ResolverOptions['registryRepository'] {
  const { repositoryUrl, repositoryPath } = registry;
  if (!repositoryUrl || !repositoryPath) return undefined;
  const git = config?.registry?.git;
  const entry = lockfile?.dependencies[repositoryUrl];
  const urls = sourceUrls(entry, git?.url ?? repositoryUrl, repositoryUrl, git?.fallbackUrl);
  return { directory: repositoryPath, urls };
}

/** Reference roots of a Git registry checkout, keyed by its repository URL. */
export function registryReferenceRoots(registry: {
  repositoryUrl?: string;
  repositoryPath?: string;
}): Record<string, string[]> | undefined {
  const { repositoryUrl, repositoryPath } = registry;
  return repositoryUrl && repositoryPath ? { [repositoryUrl]: [repositoryPath] } : undefined;
}

/** The project lockfile, or undefined when the project has none. */
export async function loadProjectLockfile(
  projectRoot: string,
  config?: PromptScriptConfig
): Promise<Lockfile | undefined> {
  const lockfilePath = resolve(projectRoot, 'promptscript.lock');
  if (!existsSync(lockfilePath)) {
    return undefined;
  }
  const parsed: unknown = parseYaml(await readFile(lockfilePath, 'utf-8'), { maxAliasCount: 100 });
  if (!isValidLockfile(parsed)) {
    throw new Error(`Invalid lockfile: ${lockfilePath}`);
  }
  return openLockfile(parsed, config);
}

/** The `--cwd` and `-c, --config` options a project command accepts. */
export interface ProjectPathOptions {
  /** Path to a custom config file */
  config?: string;
  /** Working directory (project root) */
  cwd?: string;
}

/** The path with its links followed, or as given when there is nothing to follow. */
function realPathOf(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
}

function nativeRealPathOf(path: string): string {
  try {
    return portableRealpathSync(path);
  } catch {
    return path;
  }
}

function isWithin(root: string, path: string): boolean {
  const rest = relative(root, path);
  return rest !== '..' && !rest.startsWith(`..${sep}`) && !isAbsolute(rest);
}

/**
 * The project root: `--cwd` when given, else the current working directory. It is a real
 * path, as `process.cwd()` is, because readers and writers compare real paths with it.
 */
export function resolveProjectRoot(options: Pick<ProjectPathOptions, 'cwd'>): string {
  return options.cwd ? realPathOf(resolve(options.cwd)) : process.cwd();
}

/**
 * An absolute, normalized path, resolving a relative one against the project root. `..` is
 * applied to the spelling, as `resolve` does, before any link is followed. A path which
 * reaches the project through a link is rewritten to start at the root. Links below the
 * root stay as written, so that they are still checked.
 */
export function resolveProjectPath(projectRoot: string, path: string): string {
  const absolute = resolve(projectRoot, path);
  if (isWithin(projectRoot, absolute)) return absolute;

  const ancestors = [absolute];
  while (dirname(ancestors[0]!) !== ancestors[0]) ancestors.unshift(dirname(ancestors[0]!));
  // The native call also gives the case of the names on disk, so both sides use it
  const root = nativeRealPathOf(projectRoot);
  // The highest one first, which leaves the most of the path as written
  for (const ancestor of ancestors) {
    const real = nativeRealPathOf(ancestor);
    if (isWithin(root, real)) {
      return join(projectRoot, relative(root, real), relative(ancestor, absolute));
    }
  }
  return absolute;
}

/**
 * Find a config file in the given directory by checking all known config file names.
 */
export function findConfigInDir(dir: string): string | undefined {
  for (const file of CONFIG_FILES) {
    const fullPath = resolve(dir, file);
    if (existsSync(fullPath)) {
      return fullPath;
    }
  }
  return undefined;
}

/**
 * The config file a project command loads.
 *
 * `--config` wins. Under `--cwd`, `PROMPTSCRIPT_CONFIG` is honored relative to the
 * project root and a project without a config file is an error. Without `--cwd` the
 * result is undefined and the loader searches the current directory itself.
 */
export function resolveProjectConfigPath(
  projectRoot: string,
  options: ProjectPathOptions
): string | undefined {
  if (options.config) {
    return resolveProjectPath(projectRoot, options.config);
  }

  const environmentConfig = process.env['PROMPTSCRIPT_CONFIG'];
  if (options.cwd && environmentConfig) {
    return resolveProjectPath(projectRoot, environmentConfig);
  }

  const configPath = options.cwd ? findConfigInDir(projectRoot) : undefined;
  if (options.cwd && !configPath) {
    throw new Error(`No PromptScript configuration found in ${projectRoot}. Run: prs init`);
  }
  return configPath;
}
