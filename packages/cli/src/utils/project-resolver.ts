import { resolve } from 'node:path';
import type { Logger, PromptScriptConfig } from '@promptscript/core';
import { Resolver } from '@promptscript/resolver';
import { loadProjectLockfile, outputRoot, projectResolverOptions } from './project-config.js';
import { resolveRegistryPath } from './registry-resolver.js';
import { trackSkillSources } from './skill-sources.js';

/**
 * The resolver of a project, for a command which reads the resolved entry only.
 *
 * @param config - Effective project config
 * @param projectRoot - Project root directory
 * @param logger - Logger for resolver warnings
 * @param readOnly - Use what is on disk only, without a clone of a registry
 * @returns A resolver which reads the files that `prs compile` reads
 */
export async function createProjectResolver(
  config: PromptScriptConfig,
  projectRoot: string,
  logger?: Logger,
  readOnly = false
): Promise<Resolver> {
  const lockfile = await loadProjectLockfile(projectRoot, config);
  const vendorDir = resolve(projectRoot, '.promptscript/vendor');
  const registry = await resolveRegistryPath(config, { vendorDir, lockfile, readOnly });
  const skills = await trackSkillSources(outputRoot(config, projectRoot), projectRoot);
  return new Resolver({
    ...projectResolverOptions(config, {
      projectRoot,
      registry,
      vendorDir,
      lockfile,
      skillHooks: skills.hooks,
    }),
    readOnly,
    logger,
  });
}
