import type { FastifyInstance, FastifyReply } from 'fastify';
import { readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { readFile, stat, mkdir, lstat, realpath } from 'node:fs/promises';
import { dirname } from 'node:path';
import fg from 'fast-glob';
import { resolveSafePath, PathTraversalError } from '../path-guard.js';
import { isConfigFile, isSourceFile, resolveFileGlobs } from '../source-dirs.js';
import { configTextHoldsCredential, CREDENTIAL_ERROR } from '../credentials.js';
import { fileTag, matchesDisk } from '../file-version.js';

const MAX_BODY_SIZE = 1_048_576; // 1MB

/** The answer to an `If-Match` which the file on the disk does not satisfy. */
const CHANGED = { error: 'File changed on the disk' };
const EXISTS = { error: 'File already exists' };
const NO_CONTENT = { error: 'The body must be JSON with the text of the file in "content"' };
const MISSING = { error: 'File not found' };

function hasCode(err: unknown, ...codes: string[]): boolean {
  return err instanceof Error && 'code' in err && codes.includes(String(err.code));
}

/** Whether the error says that there is no such file. Any other error must not come out as a 404. */
function isMissing(err: unknown): boolean {
  // ENOTDIR is a path below a file
  return hasCode(err, 'ENOENT', 'ENOTDIR');
}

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
// Synchronous, so that no other request comes between this check and the change.
function holdsCredentialOnDisk(source: SourcePath): boolean {
  if (!source.isConfig) return false;
  try {
    return configTextHoldsCredential(readFileSync(source.path, 'utf-8'));
  } catch (err) {
    if (hasCode(err, 'ENOENT')) return false;
    throw err;
  }
}

/** What a file route answers when it fails. */
interface Failure {
  error: string;
  /** The answer for a file which is not there, when that is no failure of the server. */
  missing?: { error: string };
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

  // Resolves the path of a file route and answers what every one of them refuses.
  const withSource = async (
    reply: FastifyReply,
    filePath: string,
    failure: Failure,
    handle: (source: SourcePath) => Promise<unknown>
  ): Promise<unknown> => {
    try {
      const source = await resolveSourcePath(workspace, filePath);
      if (!source) return reply.status(403).send({ error: 'Forbidden' });
      return await handle(source);
    } catch (err) {
      if (err instanceof PathTraversalError) {
        return reply.status(403).send({ error: 'Forbidden' });
      }
      if (failure.missing && isMissing(err)) return reply.status(404).send(failure.missing);
      return reply.status(500).send({ error: failure.error });
    }
  };

  const withWritableSource: typeof withSource = async (reply, filePath, failure, handle) => {
    if (readOnly) return reply.status(403).send({ error: 'Read-only mode' });
    return withSource(reply, filePath, failure, async (source) => {
      if (holdsCredentialOnDisk(source)) {
        return reply.status(403).send({ error: CREDENTIAL_ERROR });
      }
      return handle(source);
    });
  };

  // Read file
  app.get<{ Params: { '*': string } }>('/api/files/*', async (request, reply) => {
    const filePath = request.params['*'];
    const failure = { error: 'Read failed', missing: MISSING };
    return withSource(reply, filePath, failure, async (source) => {
      const bytes = await readFile(source.path);
      const content = bytes.toString('utf-8');
      // The bytes that are checked are the bytes that are sent.
      if (source.isConfig && configTextHoldsCredential(content)) {
        return reply.status(403).send({ error: CREDENTIAL_ERROR });
      }
      reply.header('ETag', fileTag(bytes));
      return { path: filePath, content };
    });
  });

  // Write file
  app.put<{ Params: { '*': string }; Body: { content: string } }>(
    '/api/files/*',
    { bodyLimit: MAX_BODY_SIZE },
    async (request, reply) => {
      const filePath = request.params['*'];
      const failure = { error: 'Write failed' };
      return withWritableSource(reply, filePath, failure, async (source) => {
        // Nothing may be awaited between the comparison and the write
        if (!matchesDisk(source.path, request.headers['if-match'])) {
          return reply.status(412).send(CHANGED);
        }
        writeFileSync(source.path, request.body.content, 'utf-8');
        reply.header('ETag', fileTag(request.body.content));
        return { path: filePath, status: 'updated' };
      });
    }
  );

  // Create file
  app.post<{ Params: { '*': string }; Body: { content: string } }>(
    '/api/files/*',
    { bodyLimit: MAX_BODY_SIZE },
    async (request, reply) => {
      const filePath = request.params['*'];
      const failure = { error: 'Create failed' };
      return withWritableSource(reply, filePath, failure, async (source) => {
        try {
          await stat(source.path);
          return reply.status(409).send(EXISTS);
        } catch {
          // File doesn't exist — good
        }
        // A request without JSON must not leave the folders behind
        if (typeof request.body?.content !== 'string') {
          return reply.status(400).send(NO_CONTENT);
        }
        await mkdir(dirname(source.path), { recursive: true });
        try {
          // Synchronous, or another request could find the file before it has its text
          writeFileSync(source.path, request.body.content, { encoding: 'utf-8', flag: 'wx' });
        } catch (err) {
          // Another request or program was faster
          if (hasCode(err, 'EEXIST')) return reply.status(409).send(EXISTS);
          throw err;
        }
        reply.header('ETag', fileTag(request.body.content));
        return reply.status(201).send({ path: filePath, status: 'created' });
      });
    }
  );

  // Delete file
  app.delete<{ Params: { '*': string } }>('/api/files/*', async (request, reply) => {
    const filePath = request.params['*'];
    const failure = { error: 'Delete failed', missing: MISSING };
    return withWritableSource(reply, filePath, failure, async (source) => {
      // Nothing may be awaited between the comparison and the delete
      if (!matchesDisk(source.path, request.headers['if-match'])) {
        return reply.status(412).send(CHANGED);
      }
      unlinkSync(source.path);
      return { path: filePath, status: 'deleted' };
    });
  });
}
