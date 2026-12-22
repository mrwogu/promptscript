import { existsSync } from 'node:fs';
import { mkdtemp, writeFile, mkdir, rm, readFile, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';
import { registerRoutes } from '../routes/files.js';
import { registerHealthRoute } from '../routes/health.js';
import { registerConfigRoute } from '../routes/config.js';

describe('server routes', () => {
  let app: FastifyInstance;
  let workspace: string;

  beforeEach(async () => {
    workspace = await mkdtemp(join(tmpdir(), 'prs-test-'));
    await mkdir(join(workspace, '.promptscript'), { recursive: true });
    await writeFile(join(workspace, '.promptscript/team.prs'), '@identity Team Lead');
    await writeFile(join(workspace, 'promptscript.yaml'), 'targets: [claude]');

    app = Fastify();
    registerHealthRoute(app);
    registerConfigRoute(app, { mode: 'readwrite', workspace }, workspace);
    registerRoutes(app, workspace, false);
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
    await rm(workspace, { recursive: true, force: true });
  });

  describe('GET /api/health', () => {
    it('returns 200', async () => {
      const res = await app.inject({ method: 'GET', url: '/api/health' });
      expect(res.statusCode).toBe(200);
    });
  });

  describe('GET /api/config', () => {
    it('returns server config with project config', async () => {
      const res = await app.inject({ method: 'GET', url: '/api/config' });
      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.mode).toBe('readwrite');
      expect(body.workspace).toBe(workspace);
      expect(body.project).toEqual({ targets: ['claude'] });
    });
  });

  describe('GET /api/config of a project with registries', () => {
    it('leaves the registry settings out, which may hold credentials', async () => {
      await writeFile(
        join(workspace, 'promptscript.yaml'),
        [
          'targets: [claude]',
          'registry:',
          '  git: { url: "http://bot:pwsecret@host.example/r", auth: { token: dummytoken } }',
          'registries:',
          '  "@x": bot:pwsecret@gitlab/org/r',
        ].join('\n')
      );

      const res = await app.inject({ method: 'GET', url: '/api/config' });

      expect(res.json().project).toEqual({ targets: ['claude'] });
    });
  });

  describe('GET /api/files', () => {
    it('lists .prs and promptscript.yaml files', async () => {
      const res = await app.inject({ method: 'GET', url: '/api/files' });
      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.files).toHaveLength(2);
      const paths = body.files.map((f: { path: string }) => f.path).sort();
      expect(paths).toEqual(['.promptscript/team.prs', 'promptscript.yaml']);
    });
  });

  describe('GET /api/files/*', () => {
    it('reads a file', async () => {
      const res = await app.inject({ method: 'GET', url: '/api/files/.promptscript/team.prs' });
      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.content).toBe('@identity Team Lead');
    });

    it('returns 404 for nonexistent file', async () => {
      const res = await app.inject({ method: 'GET', url: '/api/files/.promptscript/nope.prs' });
      expect(res.statusCode).toBe(404);
    });

    it('reads the project config', async () => {
      const res = await app.inject({ method: 'GET', url: '/api/files/promptscript.yaml' });
      expect(res.statusCode).toBe(200);
      expect(res.json().content).toBe('targets: [claude]');
    });

    it('returns 403 for a workspace file outside the sources', async () => {
      await writeFile(join(workspace, '.env'), 'SECRET=1');
      const res = await app.inject({ method: 'GET', url: '/api/files/.env' });
      expect(res.statusCode).toBe(403);
      expect(res.body).not.toContain('SECRET');
    });

    it('returns 403 for path traversal', async () => {
      // Use encoded slashes (%2F) so the '..' segments reach the handler
      // rather than being normalized away by Fastify's URL routing layer.
      // This mirrors the real-world encoded-slash traversal attack vector.
      const res = await app.inject({
        method: 'GET',
        url: '/api/files/..%2F..%2F..%2Fetc%2Fpasswd',
      });
      expect(res.statusCode).toBe(403);
    });
  });

  describe('symlinks in the source dir', () => {
    it('rejects a .prs symlink to a file outside the sources', async () => {
      await writeFile(join(workspace, '.env'), 'SECRET=1');
      await symlink('../.env', join(workspace, '.promptscript/secret.prs'));

      const read = await app.inject({ method: 'GET', url: '/api/files/.promptscript/secret.prs' });
      const write = await app.inject({
        method: 'PUT',
        url: '/api/files/.promptscript/secret.prs',
        payload: { content: 'overwritten' },
      });

      expect(read.statusCode).toBe(403);
      expect(read.body).not.toContain('SECRET');
      expect(write.statusCode).toBe(403);
      expect(await readFile(join(workspace, '.env'), 'utf-8')).toBe('SECRET=1');
    });

    it('rejects a dangling .prs symlink so a write cannot create its target', async () => {
      await symlink('../.env', join(workspace, '.promptscript/new.prs'));

      const res = await app.inject({
        method: 'PUT',
        url: '/api/files/.promptscript/new.prs',
        payload: { content: 'SECRET=1' },
      });

      expect(res.statusCode).toBe(403);
      expect(existsSync(join(workspace, '.env'))).toBe(false);
    });

    it('allows a symlink to another source file', async () => {
      await symlink('team.prs', join(workspace, '.promptscript/alias.prs'));

      const res = await app.inject({ method: 'GET', url: '/api/files/.promptscript/alias.prs' });

      expect(res.statusCode).toBe(200);
      expect(res.json().content).toBe('@identity Team Lead');
    });
  });

  describe('PUT /api/files/*', () => {
    it('updates a file', async () => {
      const res = await app.inject({
        method: 'PUT',
        url: '/api/files/.promptscript/team.prs',
        payload: { content: '@identity Updated' },
      });
      expect(res.statusCode).toBe(200);

      const read = await app.inject({ method: 'GET', url: '/api/files/.promptscript/team.prs' });
      expect(read.json().content).toBe('@identity Updated');
    });

    it('returns 403 outside the sources', async () => {
      await writeFile(join(workspace, 'notes.md'), 'keep');
      const res = await app.inject({
        method: 'PUT',
        url: '/api/files/notes.md',
        payload: { content: 'overwritten' },
      });
      expect(res.statusCode).toBe(403);
      expect(await readFile(join(workspace, 'notes.md'), 'utf-8')).toBe('keep');
    });
  });

  describe('POST /api/files/*', () => {
    it('creates a new file', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/files/.promptscript/new.prs',
        payload: { content: '@identity New' },
      });
      expect(res.statusCode).toBe(201);
    });

    it('returns 403 outside the source dir', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/files/src/new.prs',
        payload: { content: '@identity New' },
      });
      expect(res.statusCode).toBe(403);
      expect(existsSync(join(workspace, 'src/new.prs'))).toBe(false);
    });

    it('returns 409 if file already exists', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/files/.promptscript/team.prs',
        payload: { content: 'conflict' },
      });
      expect(res.statusCode).toBe(409);
    });
  });

  describe('DELETE /api/files/*', () => {
    it('deletes a file', async () => {
      const res = await app.inject({ method: 'DELETE', url: '/api/files/.promptscript/team.prs' });
      expect(res.statusCode).toBe(200);

      const read = await app.inject({ method: 'GET', url: '/api/files/.promptscript/team.prs' });
      expect(read.statusCode).toBe(404);
    });

    it('returns 403 outside the sources', async () => {
      await writeFile(join(workspace, '.env'), 'SECRET=1');
      const res = await app.inject({ method: 'DELETE', url: '/api/files/.env' });
      expect(res.statusCode).toBe(403);
      expect(existsSync(join(workspace, '.env'))).toBe(true);
    });
  });

  describe('PUT /api/files/* with traversal', () => {
    it('returns 403 for path traversal', async () => {
      const res = await app.inject({
        method: 'PUT',
        url: '/api/files/..%2F..%2Fetc%2Fpasswd',
        payload: { content: 'nope' },
      });
      expect(res.statusCode).toBe(403);
    });
  });

  describe('POST /api/files/* with traversal', () => {
    it('returns 403 for path traversal', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/files/..%2F..%2Fetc%2Fpasswd',
        payload: { content: 'nope' },
      });
      expect(res.statusCode).toBe(403);
    });
  });

  describe('DELETE /api/files/* with traversal', () => {
    it('returns 403 for path traversal', async () => {
      const res = await app.inject({
        method: 'DELETE',
        url: '/api/files/..%2F..%2Fetc%2Fpasswd',
      });
      expect(res.statusCode).toBe(403);
    });
  });

  describe('DELETE /api/files/* nonexistent', () => {
    it('returns 404 for nonexistent file', async () => {
      const res = await app.inject({
        method: 'DELETE',
        url: '/api/files/.promptscript/nonexistent.prs',
      });
      expect(res.statusCode).toBe(404);
    });
  });

  describe('PUT /api/files/* write error', () => {
    it('returns 500 when write fails on valid path', async () => {
      // Try to write to a path that is a directory, causing EISDIR
      await mkdir(join(workspace, '.promptscript/isdir.prs'), { recursive: true });
      const res = await app.inject({
        method: 'PUT',
        url: '/api/files/.promptscript/isdir.prs',
        payload: { content: 'content' },
      });
      expect(res.statusCode).toBe(500);
    });
  });

  describe('POST /api/files/* create error', () => {
    it('returns 500 when create fails on valid path', async () => {
      // Write to a path where the parent is a file, causing ENOTDIR
      const res = await app.inject({
        method: 'POST',
        url: '/api/files/.promptscript/team.prs/child.prs',
        payload: { content: 'content' },
      });
      expect(res.statusCode).toBe(500);
    });
  });

  describe('read-only mode', () => {
    let roApp: FastifyInstance;

    beforeEach(async () => {
      roApp = Fastify();
      registerRoutes(roApp, workspace, true);
      await roApp.ready();
    });

    afterEach(async () => {
      await roApp.close();
    });

    it('rejects PUT', async () => {
      const res = await roApp.inject({
        method: 'PUT',
        url: '/api/files/.promptscript/team.prs',
        payload: { content: 'nope' },
      });
      expect(res.statusCode).toBe(403);
    });

    it('rejects POST', async () => {
      const res = await roApp.inject({
        method: 'POST',
        url: '/api/files/src/new.prs',
        payload: { content: 'nope' },
      });
      expect(res.statusCode).toBe(403);
    });

    it('rejects DELETE', async () => {
      const res = await roApp.inject({
        method: 'DELETE',
        url: '/api/files/.promptscript/team.prs',
      });
      expect(res.statusCode).toBe(403);
    });
  });
});
