import type { FastifyInstance } from 'fastify';
import type { ServerConfig } from '../types.js';
import { readProjectConfig } from '../source-dirs.js';

/**
 * Registry settings hold URLs and tokens, and the playground does not read
 * them, so they are not sent.
 */
function withoutRegistries(project: object): object {
  return Object.fromEntries(
    Object.entries(project).filter(([key]) => key !== 'registry' && key !== 'registries')
  );
}

export function registerConfigRoute(
  app: FastifyInstance,
  config: ServerConfig,
  workspace: string
): void {
  app.get('/api/config', async () => {
    const projectConfig = await readProjectConfig(workspace);
    return { ...config, project: projectConfig && withoutRegistries(projectConfig) };
  });
}
