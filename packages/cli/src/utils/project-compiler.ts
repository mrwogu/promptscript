import type { Lockfile, Logger, PromptScriptConfig } from '@promptscript/core';
import { Compiler, type CompilerOptions } from '@promptscript/compiler';
import type { ValidatorConfig } from '@promptscript/validator';
import type { ResolvedRegistry } from './registry-resolver.js';
import { projectResolverOptions, type resolveUniversalDir } from './project-config.js';

/** What a command adds to the compiler of the project. */
export interface ProjectCompilerOptions {
  /** Project root directory */
  projectRoot: string;
  /** Registry from `resolveRegistryPath` */
  registry: ResolvedRegistry;
  /** Directory of vendored registries */
  vendorDir: string;
  /** Project lockfile, when there is one */
  lockfile?: Lockfile;
  /** Formatters to run */
  formatters: CompilerOptions['formatters'];
  /** Logger for verbose and debug output */
  logger?: Logger;
  /** Validator settings; defaults to `validation` of the config */
  validator?: ValidatorConfig;
  /** Prettier options for Markdown output */
  prettier?: NonNullable<CompilerOptions['prettier']>;
  /** Content of the bundled language skill */
  skillContent?: string;
  /** How skill files are told apart and reported, see {@link resolveUniversalDir} */
  skillHooks?: NonNullable<Parameters<typeof resolveUniversalDir>[1]>;
  /** Reports the files of skills also without a universal directory */
  fileHooks?: Parameters<typeof projectResolverOptions>[1]['fileHooks'];
}

/**
 * The compiler of a project in read-only mode: resolver paths, the lockfile,
 * registries and skills, then validator, models and custom conventions from the
 * effective config. A command passes only what differs, such as the formatters.
 *
 * @param config - Effective project config
 * @param options - Project root, registry, formatters and the optional extras
 * @returns A compiler that never writes to the vendor directory
 */
export function createProjectCompiler(
  config: PromptScriptConfig,
  options: ProjectCompilerOptions
): Compiler {
  const { projectRoot, registry } = options;
  return new Compiler({
    resolver: {
      ...projectResolverOptions(config, {
        projectRoot,
        registry,
        vendorDir: options.vendorDir,
        lockfile: options.lockfile,
        skillHooks: options.skillHooks,
        fileHooks: options.fileHooks,
      }),
      readOnly: true,
    },
    validator: options.validator ?? config.validation,
    formatters: options.formatters,
    customConventions: config.customConventions,
    prettier: options.prettier,
    models: config.models,
    logger: options.logger,
    skillContent: options.skillContent,
    markers: config.output?.markers,
    verbatimMarkdown: config.formatting?.postFormat === false,
  });
}
