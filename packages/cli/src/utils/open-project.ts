import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Logger } from '@promptscript/core';
import type { Resolver } from '@promptscript/resolver';
import { CONFIG_FILES, loadEffectiveConfig } from '../config/loader.js';
import { resolveProjectPath } from './project-config.js';
import { createProjectResolver } from './project-resolver.js';

interface OpenProjectOptions {
  readonly cwd?: string;
  readonly config?: string;
}

interface OpenedProject {
  readonly resolver: Resolver;
  readonly entryPath: string;
}

/**
 * Find the config of a project and make its resolver, for a command which has
 * `--cwd` and `--config` and reads the resolved entry only.
 */
export async function openProject(
  projectRoot: string,
  options: OpenProjectOptions,
  logger: Logger
): Promise<OpenedProject> {
  const configPath = findConfig(projectRoot, options);
  if (options.cwd && !configPath) {
    throw new Error(`No PromptScript configuration found in ${projectRoot}. Run: prs init`);
  }

  const config = await loadEffectiveConfig(configPath);
  return {
    resolver: await createProjectResolver(config, projectRoot, logger),
    entryPath: resolveProjectPath(projectRoot, config.input?.entry ?? '.promptscript/project.prs'),
  };
}

/** The config of `--config`, or the one in the folder of `--cwd`. */
function findConfig(projectRoot: string, options: OpenProjectOptions): string | undefined {
  if (options.config) return resolveProjectPath(projectRoot, options.config);
  if (!options.cwd) return undefined;
  return CONFIG_FILES.map((file) => resolve(projectRoot, file)).find((file) => existsSync(file));
}
