import type { FastifyInstance } from 'fastify';
import type { ServerConfig } from '../types.js';
import { readProjectConfig } from '../source-dirs.js';
import { holdsCredential } from '../credentials.js';

/**
 * Registry settings hold URLs and tokens, and the playground does not read
 * them, so they are not sent. Neither is another key that holds a credential.
 */
function withoutCredentials(project: object): object {
  return Object.fromEntries(
    Object.entries(project).filter(
      ([key, value]) =>
        key !== 'registry' && key !== 'registries' && !holdsCredential({ [key]: value })
    )
  );
}

export function registerConfigRoute(
  app: FastifyInstance,
  config: ServerConfig,
  workspace: string
): void {
  app.get('/api/config', async () => {
    const projectConfig = await readProjectConfig(workspace);
    return { ...config, project: projectConfig && withoutCredentials(projectConfig) };
  });
}
