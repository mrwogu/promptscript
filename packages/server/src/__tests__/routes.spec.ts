import { existsSync, readFileSync } from 'node:fs';
import { chmod, mkdtemp, writeFile, mkdir, rm, readFile, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';
import { registerRoutes } from '../routes/files.js';
import { registerHealthRoute } from '../routes/health.js';
import { registerConfigRoute } from '../routes/config.js';

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return { ...actual, mkdir: vi.fn(actual.mkdir) };
});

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

  describe('GET /api/config of a project with other keys', () => {
    it('sends only what the playground reads, also when an alias copies a token', async () => {
      await writeFile(
        join(workspace, 'promptscript.yaml'),
        [
          'targets: [claude]',
          'formatting: { tabWidth: 4 }',
          'x-auth: &a { type: bearer, token: dummytoken }',
          'registry: { auth: *a }',
          'x-token: &t dummytoken',
          'token: *t',
        ].join('\n')
      );

      const res = await app.inject({ method: 'GET', url: '/api/config' });

      expect(res.json().project).toEqual({ targets: ['claude'], formatting: { tabWidth: 4 } });
    });

    it('leaves out a key the playground reads when it holds a credential', async () => {
      await writeFile(
        join(workspace, 'promptscript.yaml'),
        'targets: [{ claude: { token: dummytoken } }]\nformatting: { tabWidth: 4 }'
      );

      const res = await app.inject({ method: 'GET', url: '/api/config' });

      expect(res.json().project).toEqual({ formatting: { tabWidth: 4 } });
    });
  });

  describe('a config file that holds a credential', () => {
    const secret = 'registry: { git: { auth: { token: dummytoken } } }';

    beforeEach(async () => {
      await writeFile(join(workspace, 'promptscript.yaml'), secret);
    });

    it.each([
      '/api/files/promptscript.yaml',
      '/api/files/./promptscript.yaml',
      '/api/files/.promptscript/..%2Fpromptscript.yaml',
      '/api/files/promptscript%252Eyaml',
      '/api/files/PromptScript.yaml',
    ])('is not read through %s', async (url) => {
      const res = await app.inject({ method: 'GET', url });

      expect(res.statusCode).toBe(403);
      expect(res.body).not.toContain('dummytoken');
    });

    it('says what to do', async () => {
      const res = await app.inject({ method: 'GET', url: '/api/files/promptscript.yaml' });

      expect(res.json().error).toContain('tokenEnvVar');
    });

    it.each(['PUT', 'POST', 'DELETE'] as const)('is not changed by %s', async (method) => {
      const res = await app.inject({
        method,
        url: '/api/files/promptscript.yaml',
        ...(method !== 'DELETE' && { payload: { content: 'targets: [claude]' } }),
      });

      expect(res.statusCode).toBe(403);
      expect(res.body).toContain('tokenEnvVar');
      expect(await readFile(join(workspace, 'promptscript.yaml'), 'utf-8')).toBe(secret);
    });

    it.each(['GET', 'PUT', 'DELETE'] as const)('is not reached by %s of a link', async (method) => {
      await symlink('../promptscript.yaml', join(workspace, '.promptscript/link.prs'));

      const res = await app.inject({
        method,
        url: '/api/files/.promptscript/link.prs',
        ...(method === 'PUT' && { payload: { content: 'x' } }),
      });

      expect(res.statusCode).toBe(403);
      expect(res.body).not.toContain('dummytoken');
      expect(existsSync(join(workspace, '.promptscript/link.prs'))).toBe(true);
      expect(await readFile(join(workspace, 'promptscript.yaml'), 'utf-8')).toBe(secret);
    });

    it('is still listed, and the other files are read', async () => {
      const list = await app.inject({ method: 'GET', url: '/api/files' });
      const prs = await app.inject({ method: 'GET', url: '/api/files/.promptscript/team.prs' });

      expect(list.json().files).toHaveLength(2);
      expect(prs.statusCode).toBe(200);
    });

    it('does not lock the other config name, which holds none', async () => {
      await writeFile(join(workspace, 'promptscript.yml'), 'targets: [claude]');

      const clean = await app.inject({ method: 'GET', url: '/api/files/promptscript.yml' });
      const held = await app.inject({ method: 'GET', url: '/api/files/promptscript.yaml' });

      expect(clean.statusCode).toBe(200);
      expect(held.statusCode).toBe(403);
    });
  });

  describe('a config file with a secret in the query of an address', () => {
    const secret = "registries: { a: 'https://h.example/o/r?token=dummytoken' }";

    it.each(['GET', 'PUT', 'POST', 'DELETE'] as const)('answers %s with 403', async (method) => {
      await writeFile(join(workspace, 'promptscript.yaml'), secret);

      const res = await app.inject({
        method,
        url: '/api/files/promptscript.yaml',
        ...((method === 'PUT' || method === 'POST') && {
          payload: { content: 'targets: [claude]' },
        }),
      });

      expect(res.statusCode).toBe(403);
      expect(res.body).not.toContain('dummytoken');
      expect(await readFile(join(workspace, 'promptscript.yaml'), 'utf-8')).toBe(secret);
    });
  });

  describe('a config file without a credential', () => {
    it('is read, written, deleted and created', async () => {
      const url = '/api/files/promptscript.yaml';
      const payload = { content: 'registry: { auth: { tokenEnvVar: TOKEN } }' };

      const read = await app.inject({ method: 'GET', url });
      const written = await app.inject({ method: 'PUT', url, payload });
      const deleted = await app.inject({ method: 'DELETE', url });
      const created = await app.inject({ method: 'POST', url, payload });

      expect([read, written, deleted, created].map((res) => res.statusCode)).toEqual([
        200, 200, 200, 201,
      ]);
    });

    it('answers 404 when it is deleted twice', async () => {
      const url = '/api/files/promptscript.yaml';
      await app.inject({ method: 'DELETE', url });

      const res = await app.inject({ method: 'DELETE', url });

      expect(res.statusCode).toBe(404);
    });

    it('answers 500 when the file cannot be read before a write', async () => {
      await rm(join(workspace, 'promptscript.yaml'));
      await mkdir(join(workspace, 'promptscript.yaml'));

      const res = await app.inject({
        method: 'PUT',
        url: '/api/files/promptscript.yaml',
        payload: { content: 'x' },
      });

      expect(res.statusCode).toBe(500);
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

    it.each([
      ['plain text', { headers: { 'content-type': 'text/plain' }, payload: '{"content":"x"}' }],
      ['no body', {}],
      ['a content which is no text', { payload: { content: 1 } }],
    ])('creates no folder for a request with %s', async (_what, request) => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/files/.promptscript/a/b/new.prs',
        ...request,
      });
      expect(res.statusCode).toBe(400);
      expect(existsSync(join(workspace, '.promptscript/a'))).toBe(false);
    });

    it('creates the folders of a new file', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/files/.promptscript/a/b/new.prs',
        payload: { content: '' },
      });
      expect(res.statusCode).toBe(201);
      expect(existsSync(join(workspace, '.promptscript/a/b/new.prs'))).toBe(true);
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

describe('file routes with If-Match', () => {
  const URL = '/api/files/.promptscript/team.prs';
  let app: FastifyInstance;
  let workspace: string;
  let file: string;

  beforeEach(async () => {
    workspace = await mkdtemp(join(tmpdir(), 'prs-test-'));
    await mkdir(join(workspace, '.promptscript'), { recursive: true });
    file = join(workspace, '.promptscript/team.prs');
    await writeFile(file, 'one');
    app = Fastify();
    registerRoutes(app, workspace, false);
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
    await rm(workspace, { recursive: true, force: true });
  });

  const tagOf = async (): Promise<string> =>
    String((await app.inject({ method: 'GET', url: URL })).headers['etag']);

  function change(method: 'PUT' | 'DELETE', match?: string, url = URL) {
    return app.inject({
      method,
      url,
      headers: match === undefined ? {} : { 'if-match': match },
      ...(method === 'PUT' && { payload: { content: 'two' } }),
    });
  }

  const onDisk = (): Promise<string> => readFile(file, 'utf-8');

  it('tags the content, the same for the same bytes', async () => {
    const tag = await tagOf();

    expect(tag).toMatch(/^"[0-9a-f]{64}"$/);
    expect(await tagOf()).toBe(tag);
    await writeFile(file, 'other');
    expect(await tagOf()).not.toBe(tag);
  });

  it('writes over the version which was read, and answers with the new tag', async () => {
    const res = await change('PUT', await tagOf());

    expect(res.statusCode).toBe(200);
    expect(await onDisk()).toBe('two');
    expect(res.headers['etag']).toBe(await tagOf());
  });

  it.each(['PUT', 'DELETE'] as const)('refuses a %s over a changed file', async (method) => {
    const tag = await tagOf();
    await writeFile(file, 'theirs');

    const res = await change(method, tag);

    expect(res.statusCode).toBe(412);
    expect(res.json()).toEqual({ error: 'File changed on the disk' });
    expect(await onDisk()).toBe('theirs');
  });

  it.each(['PUT', 'DELETE'] as const)('refuses a %s of a file which is gone', async (method) => {
    const tag = await tagOf();
    await rm(file);

    const res = await change(method, tag);

    expect(res.statusCode).toBe(412);
    expect(existsSync(file)).toBe(false);
  });

  it('deletes the version which was read', async () => {
    const res = await change('DELETE', await tagOf());

    expect(res.statusCode).toBe(200);
    expect(existsSync(file)).toBe(false);
  });

  it.each(['*', '"other", TAG'])('takes "%s" as a match', async (header) => {
    const res = await change('PUT', header.replace('TAG', await tagOf()));

    expect(res.statusCode).toBe(200);
  });

  it.each(['"a,*,b"', '"a, *"', '"other", *', 'W/TAG', '"a,TAG', 'TAG_OPEN', '"', ''])(
    'does not take `%s` as a match',
    async (header) => {
      const tag = await tagOf();
      await writeFile(file, 'one');

      const res = await change(
        'PUT',
        header.replace('TAG_OPEN', tag.slice(0, -1)).replace('TAG', tag)
      );

      expect(res.statusCode).toBe(412);
      expect(await onDisk()).toBe('one');
    }
  );

  it('finds the tag next to one with a comma', async () => {
    const res = await change('PUT', `"a,b" , W/"c,d",${await tagOf()}`);

    expect(res.statusCode).toBe(200);
  });

  it.each(['PUT', 'DELETE'] as const)('refuses a %s of a missing file with `*`', async (method) => {
    await rm(file);

    const res = await change(method, '*');

    expect(res.statusCode).toBe(412);
    expect(existsSync(file)).toBe(false);
  });

  // Root and Windows read the file in spite of its mode
  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0).each([
    ['PUT', '*', 200],
    ['PUT', ' * ', 200],
    ['PUT', '"any"', 500],
    ['DELETE', '*', 200],
    ['DELETE', '"any"', 500],
  ] as const)(
    'answers a %s of a file which it cannot read, with %s: %i',
    async (method, match, status) => {
      await chmod(file, 0o200);

      const res = await change(method, match);

      expect(res.statusCode).toBe(status);
    }
  );

  it.each(['PUT', 'DELETE'] as const)('does a %s without If-Match as before', async (method) => {
    await writeFile(file, 'theirs');

    const res = await change(method);

    expect(res.statusCode).toBe(200);
  });

  it('gives a new file its tag', async () => {
    const url = '/api/files/.promptscript/new.prs';

    const res = await app.inject({ method: 'POST', url, payload: { content: 'new' } });
    const read = await app.inject({ method: 'GET', url });

    expect(res.headers['etag']).toBe(read.headers['etag']);
  });

  it('does not create a file over one which came in the meantime', async () => {
    const created = join(workspace, '.promptscript/new.prs');
    // Between the look for the file and the write
    vi.mocked(mkdir).mockImplementationOnce(async () => {
      await writeFile(created, 'theirs');
      return undefined;
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/files/.promptscript/new.prs',
      payload: { content: 'new' },
    });

    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: 'File already exists' });
    expect(res.headers['etag']).toBeUndefined();
    expect(await readFile(created, 'utf-8')).toBe('theirs');
  });

  it('answers 500 when a new file cannot be written', async () => {
    // Another program removes the folder again before the write
    vi.mocked(mkdir).mockImplementationOnce(async () => undefined);

    const res = await app.inject({
      method: 'POST',
      url: '/api/files/.promptscript/gone/new.prs',
      payload: { content: 'new' },
    });

    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({ error: 'Create failed' });
    expect(res.headers['etag']).toBeUndefined();
    expect(existsSync(join(workspace, '.promptscript/gone'))).toBe(false);
  });

  it('never shows a new file before it has its text', async () => {
    const url = '/api/files/.promptscript/new.prs';
    const created = join(workspace, '.promptscript/new.prs');
    const seen = new Set<string>();
    let isDone = false;
    // Looks at the file each time the server lets something else run
    const look = (): void => {
      if (existsSync(created)) seen.add(readFileSync(created, 'utf-8'));
      if (!isDone) setImmediate(look);
    };
    look();

    const res = await app.inject({ method: 'POST', url, payload: { content: 'new' } });
    look();
    isDone = true;

    expect(res.statusCode).toBe(201);
    expect([...seen]).toEqual(['new']);
  });

  it.each([
    ['PUT', 'Write failed'],
    ['DELETE', 'Delete failed'],
  ] as const)('answers 500 when a %s cannot compare the file', async (method, error) => {
    await rm(file);
    await mkdir(file);

    const res = await change(method, '"any"');

    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({ error });
    expect(existsSync(file)).toBe(true);
  });

  it.each([
    ['GET', 'Read failed'],
    ['DELETE', 'Delete failed'],
  ] as const)('does not call a file missing when its %s fails', async (method, error) => {
    await rm(file);
    await mkdir(file);

    const res = await app.inject({ method, url: URL });

    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({ error });
  });

  it.each(['GET', 'DELETE'] as const)('answers 404 to a %s of a missing file', async (method) => {
    await rm(file);

    const missing = await app.inject({ method, url: URL });
    await writeFile(file, 'one');
    const below = await app.inject({ method, url: `${URL}/child.prs` });

    for (const res of [missing, below]) {
      expect(res.statusCode).toBe(404);
      expect(res.json()).toEqual({ error: 'File not found' });
    }
  });
});
