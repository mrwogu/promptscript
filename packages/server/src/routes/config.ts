import type { FastifyInstance } from 'fastify';
import type { ServerConfig } from '../types.js';
import { readProjectConfig } from '../source-dirs.js';
import { holdsCredential } from '../credentials.js';

/** The keys of the project config which the playground reads. */
const PLAYGROUND_KEYS = new Set(['targets', 'formatting']);

/**
 * The config can hold credentials under any key, also through a YAML alias, so only
 * what the playground reads is sent, and only without a credential.
 */
function playgroundSettings(project: object): object {
  return Object.fromEntries(
    Object.entries(project).filter(
      ([key, value]) => PLAYGROUND_KEYS.has(key) && !holdsCredential(value)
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
    return { ...config, project: projectConfig && playgroundSettings(projectConfig) };
  });
}
