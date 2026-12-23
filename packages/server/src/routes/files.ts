import type { FastifyInstance } from 'fastify';
import { readFile, writeFile, unlink, stat, mkdir, lstat, realpath } from 'node:fs/promises';
import { dirname } from 'node:path';
import fg from 'fast-glob';
import { resolveSafePath, PathTraversalError } from '../path-guard.js';
import { isConfigFile, isSourceFile, resolveFileGlobs } from '../source-dirs.js';
import { configTextHoldsCredential, CREDENTIAL_ERROR } from '../credentials.js';

const MAX_BODY_SIZE = 1_048_576; // 1MB

interface SourcePath {
  path: string;
  /** Whether the path, or the file a link points at, is a project config. */
  isConfig: boolean;
}

// The file routes reach only what the listing shows, so the allowed origin
// cannot read or write other workspace files such as .env. A symlink must also
// point at a source file, and a dangling one is rejected, because a write
// through it would create its target.
async function resolveSourcePath(workspace: string, filePath: string): Promise<SourcePath | null> {
  const resolved = await resolveSafePath(workspace, filePath);
  if (!(await isSourceFile(workspace, resolved))) return null;
  const isConfig = isConfigFile(workspace, resolved);
  const target = await realpath(resolved).catch(() => null);
  if (target) {
    const realWorkspace = await realpath(workspace);
    if (!(await isSourceFile(realWorkspace, target))) return null;
    return { path: resolved, isConfig: isConfig || isConfigFile(realWorkspace, target) };
  }
  const isLink = await lstat(resolved).then(
    (stats) => stats.isSymbolicLink(),
    () => false
  );
  return isLink ? null : { path: resolved, isConfig };
}

// A client cannot read such a file, so it must not overwrite or delete it either.
async function holdsCredentialOnDisk(source: SourcePath): Promise<boolean> {
  if (!source.isConfig) return false;
  try {
    return configTextHoldsCredential(await readFile(source.path, 'utf-8'));
  } catch (err) {
    if (err instanceof Error && 'code' in err && err.code === 'ENOENT') return false;
    throw err;
  }
}

export function registerRoutes(app: FastifyInstance, workspace: string, readOnly: boolean): void {
  // List files (rate limiting is applied globally via @fastify/rate-limit in server.ts)
  app.get('/api/files', async () => {
    // lgtm[js/missing-rate-limiting]
    const globs = await resolveFileGlobs(workspace);
    const entries = await fg(globs, {
      cwd: workspace,
      stats: true,
    });

    const files = entries.map((entry) => ({
      path: entry.path,
      size: entry.stats?.size ?? 0,
      modified: entry.stats?.mtime?.toISOString() ?? new Date().toISOString(),
    }));

    return { files };
  });

  // Read file
  app.get<{ Params: { '*': string } }>('/api/files/*', async (request, reply) => {
    const filePath = request.params['*'];
    try {
      const source = await resolveSourcePath(workspace, filePath);
      if (!source) return reply.status(403).send({ error: 'Forbidden' });
      const content = await readFile(source.path, 'utf-8');
      // The bytes that are checked are the bytes that are sent.
      if (source.isConfig && configTextHoldsCredential(content)) {
        return reply.status(403).send({ error: CREDENTIAL_ERROR });
      }
      return { path: filePath, content };
    } catch (err) {
      if (err instanceof PathTraversalError) {
        return reply.status(403).send({ error: 'Forbidden' });
      }
      return reply.status(404).send({ error: 'File not found' });
    }
  });

  // Write file
  app.put<{ Params: { '*': string }; Body: { content: string } }>(
    '/api/files/*',
    { bodyLimit: MAX_BODY_SIZE },
    async (request, reply) => {
      if (readOnly) return reply.status(403).send({ error: 'Read-only mode' });
      const filePath = request.params['*'];
      try {
        const source = await resolveSourcePath(workspace, filePath);
        if (!source) return reply.status(403).send({ error: 'Forbidden' });
        if (await holdsCredentialOnDisk(source)) {
          return reply.status(403).send({ error: CREDENTIAL_ERROR });
        }
        await writeFile(source.path, request.body.content, 'utf-8');
        return { path: filePath, status: 'updated' };
      } catch (err) {
        if (err instanceof PathTraversalError) {
          return reply.status(403).send({ error: 'Forbidden' });
        }
        return reply.status(500).send({ error: 'Write failed' });
      }
    }
  );

  // Create file
  app.post<{ Params: { '*': string }; Body: { content: string } }>(
    '/api/files/*',
    { bodyLimit: MAX_BODY_SIZE },
    async (request, reply) => {
      if (readOnly) return reply.status(403).send({ error: 'Read-only mode' });
      const filePath = request.params['*'];
      try {
        const source = await resolveSourcePath(workspace, filePath);
        if (!source) return reply.status(403).send({ error: 'Forbidden' });
        if (await holdsCredentialOnDisk(source)) {
          return reply.status(403).send({ error: CREDENTIAL_ERROR });
        }
        try {
          await stat(source.path);
          return reply.status(409).send({ error: 'File already exists' });
        } catch {
          // File doesn't exist — good
        }
        await mkdir(dirname(source.path), { recursive: true });
        await writeFile(source.path, request.body.content, 'utf-8');
        return reply.status(201).send({ path: filePath, status: 'created' });
      } catch (err) {
        if (err instanceof PathTraversalError) {
          return reply.status(403).send({ error: 'Forbidden' });
        }
        return reply.status(500).send({ error: 'Create failed' });
      }
    }
  );

  // Delete file
  app.delete<{ Params: { '*': string } }>('/api/files/*', async (request, reply) => {
    if (readOnly) return reply.status(403).send({ error: 'Read-only mode' });
    const filePath = request.params['*'];
    try {
      const source = await resolveSourcePath(workspace, filePath);
      if (!source) return reply.status(403).send({ error: 'Forbidden' });
      if (await holdsCredentialOnDisk(source)) {
        return reply.status(403).send({ error: CREDENTIAL_ERROR });
      }
      await unlink(source.path);
      return { path: filePath, status: 'deleted' };
    } catch (err) {
      if (err instanceof PathTraversalError) {
        return reply.status(403).send({ error: 'Forbidden' });
      }
      return reply.status(404).send({ error: 'File not found' });
    }
  });
}
