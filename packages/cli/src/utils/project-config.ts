import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { isAbsolute, resolve } from 'node:path';
import { isValidLockfile, type Lockfile, type PromptScriptConfig } from '@promptscript/core';
import { sourceUrls } from '@promptscript/core';
import type { NativeSkillOptions, ResolverOptions } from '@promptscript/resolver';
import type { ResolvedRegistry } from './registry-resolver.js';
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
    'isGeneratedCopy' | 'isCopyOfSource' | 'onSkillSource' | 'onInlineSkill'
  > = {}
): NativeSkillOptions | undefined {
  if (universalDir === false) return undefined;
  return {
    universalDir: typeof universalDir === 'string' ? universalDir : '.agents',
    ...hooks,
  };
}

/** The directory `prs compile` writes into without `--output` and `--build`. */
export function outputRoot(config: PromptScriptConfig | undefined, projectRoot: string): string {
  return resolve(projectRoot, config?.output?.baseDir ?? '.');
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
    skillTargets: config?.skillTargets,
    skills: resolveUniversalDir(config?.universalDir, context.skillHooks),
  };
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

/** The project root: `--cwd` when given, else the current working directory. */
export function resolveProjectRoot(options: Pick<ProjectPathOptions, 'cwd'>): string {
  return options.cwd ? resolve(options.cwd) : process.cwd();
}

/** An absolute path, resolving a relative one against the project root. */
export function resolveProjectPath(projectRoot: string, path: string): string {
  return isAbsolute(path) ? path : resolve(projectRoot, path);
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
