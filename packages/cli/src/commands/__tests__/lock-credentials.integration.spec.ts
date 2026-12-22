import { execFileSync, spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Lockfile } from '@promptscript/core';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { compileCommand } from '../compile.js';
import { lockCommand } from '../lock.js';
import { vendorCheckCommand, vendorSyncCommand } from '../vendor.js';
import { validateCommand } from '../validate.js';

const PASSWORD = 'pwsecret';
const WARNING = 'If it is a password or token, change it';

/** Serve the bare repositories under `root` with Git's smart HTTP protocol. */
function serveGit(root: string, request: IncomingMessage, response: ServerResponse): void {
  const url = new URL(request.url ?? '/', 'http://localhost');
  const backend = spawn('git', ['http-backend'], {
    env: {
      ...process.env,
      GIT_PROJECT_ROOT: root,
      GIT_HTTP_EXPORT_ALL: '1',
      PATH_INFO: url.pathname,
      QUERY_STRING: url.search.slice(1),
      REQUEST_METHOD: request.method,
      CONTENT_TYPE: request.headers['content-type'] ?? '',
      HTTP_CONTENT_ENCODING: request.headers['content-encoding'] ?? '',
      GIT_PROTOCOL: String(request.headers['git-protocol'] ?? ''),
    },
  });
  request.pipe(backend.stdin);
  const chunks: Buffer[] = [];
  backend.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
  backend.on('close', () => {
    const output = Buffer.concat(chunks);
    const end = output.indexOf('\r\n\r\n');
    const headers = Object.fromEntries(
      output
        .subarray(0, end)
        .toString()
        .split('\r\n')
        .map((line) => line.split(': ', 2) as [string, string])
    );
    response.writeHead(Number.parseInt(headers['Status'] ?? '200', 10), headers);
    response.end(output.subarray(end + 4));
  });
}

describe.skipIf(process.platform === 'win32')('registry passwords and the lockfile', () => {
  const originalCwd = process.cwd();
  const originalHome = process.env['HOME'];
  let served: string;
  let server: Server;
  let host: string;
  let project: string;
  let output: string[];

  const registryUrl = (userInfo: string): string => `http://${userInfo}${host}/org/repo.git`;
  const configure = (url: string): Promise<void> =>
    writeFile(
      'promptscript.yaml',
      [
        'id: t',
        "syntax: '1.0.0'",
        'includePromptScriptSkill: false',
        'registries:',
        `  '@x': '${url}'`,
        'targets:',
        '  - claude',
        '',
      ].join('\n')
    );
  const read = (file: string): Promise<string> => readFile(join(project, file), 'utf-8');
  const succeeds = async (command: () => Promise<unknown>): Promise<string> => {
    output = [];
    process.exitCode = undefined;
    await command();
    const printed = output.join('\n');
    expect(process.exitCode ?? 0, printed).toBe(0);
    return printed;
  };
  const lock = (): Promise<string> => succeeds(() => lockCommand({}));
  const compile = (): Promise<string> => succeeds(() => compileCommand({ force: true }));
  /** The lockfile as earlier versions wrote it: the password in the key. */
  const writeOldLock = async (): Promise<void> => {
    const text = await read('promptscript.lock');
    const old = text.replaceAll(registryUrl(''), registryUrl(`bot:${PASSWORD}@`));
    expect(old).toContain(PASSWORD);
    await writeFile('promptscript.lock', old);
  };

  beforeAll(async () => {
    served = await mkdtemp(join(tmpdir(), 'prs-lock-served-'));
    const git = (...args: string[]): void => {
      execFileSync('git', args, { cwd: served, stdio: 'pipe' });
    };
    git('init', '--initial-branch=main', 'work');
    await mkdir(join(served, 'work', 'std'));
    await writeFile(
      join(served, 'work', 'std', 'sec.prs'),
      '@meta { id: "sec" syntax: "1.0.0" }\n@standards { security: ["Use TLS"] }\n'
    );
    await mkdir(join(served, 'work', 'skills', 'references'), { recursive: true });
    await writeFile(
      join(served, 'work', 'skills', 'a.prs'),
      '@meta { id: "a" syntax: "1.0.0" }\n' +
        '@skills { a: { description: "d" content: "c" references: ["references/r.md"] } }\n'
    );
    await writeFile(join(served, 'work', 'skills', 'references', 'r.md'), 'reference\n');
    git('-C', 'work', 'add', '.');
    const commit = (message: string): void =>
      git(
        '-C',
        'work',
        '-c',
        'user.name=t',
        '-c',
        'user.email=t@t.invalid',
        'commit',
        '-m',
        message
      );
    commit('a');
    git('-C', 'work', 'tag', '1.0.0');
    await writeFile(join(served, 'work', 'second.txt'), 'second\n');
    git('-C', 'work', 'add', '.');
    commit('b');
    git('-C', 'work', 'tag', '2.0.0');
    git('clone', '--bare', 'work', 'org/repo.git');
    server = createServer((request, response) => {
      if (request.url?.startsWith('/private/')) {
        response.writeHead(401, { 'www-authenticate': 'Basic realm="git"' });
        response.end();
        return;
      }
      serveGit(served, request, response);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    host = `127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    server.close();
    await rm(served, { recursive: true, force: true });
  });

  beforeEach(async () => {
    project = await mkdtemp(join(tmpdir(), 'prs-lock-project-'));
    process.env['HOME'] = join(project, 'home');
    process.chdir(project);
    await mkdir('.promptscript');
    await writeFile(
      '.promptscript/project.prs',
      '@meta { id: "p" syntax: "1.0.0" }\n@inherit @x/std/sec\n'
    );
    await configure(registryUrl(`bot:${PASSWORD}@`));
    output = [];
    const capture = (...values: unknown[]): void => {
      output.push(values.map(String).join(' '));
    };
    vi.spyOn(console, 'log').mockImplementation(capture);
    vi.spyOn(console, 'warn').mockImplementation(capture);
    vi.spyOn(console, 'error').mockImplementation(capture);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    process.chdir(originalCwd);
    process.env['HOME'] = originalHome;
    process.exitCode = undefined;
    await rm(project, { recursive: true, force: true });
  });

  it('keeps the password out of the lockfile and the vendor manifest', async () => {
    await lock();

    const lockfile = await read('promptscript.lock');
    expect(lockfile).toContain(registryUrl(''));
    expect(lockfile).not.toMatch(/pwsecret|bot/);
    expect(await compile()).not.toContain(WARNING);
    expect(await read('CLAUDE.md')).toContain('Use TLS');

    await succeeds(() => vendorSyncCommand({}));
    const manifest = await read('.promptscript/vendor/.vendor-manifest.json');
    expect(manifest).toContain(registryUrl(''));
    expect(manifest).not.toMatch(/pwsecret|bot:/);
    await succeeds(() => vendorCheckCommand({}));
    await rm(join(project, 'home'), { recursive: true, force: true });
    await compile();
  });

  it('works with a lockfile that holds the password, warns, and cleans it on lock', async () => {
    await lock();
    await writeOldLock();

    expect(await compile()).toContain(WARNING);
    await succeeds(() => compileCommand({ check: true }));
    await succeeds(() => validateCommand({ strict: true }));

    expect(await lock()).toContain(WARNING);
    expect(await read('promptscript.lock')).not.toContain(PASSWORD);
    expect(await compile()).not.toContain(WARNING);
  });

  it('keeps the password of a fallback URL out of the lockfile', async () => {
    const closed = `http://${host}/private/repo.git`;
    const fallback = registryUrl(`bot:${PASSWORD}@`);
    await writeFile(
      'promptscript.yaml',
      [
        'id: t',
        "syntax: '1.0.0'",
        'includePromptScriptSkill: false',
        'registries:',
        "  '@x':",
        `    url: '${closed}'`,
        `    fallbackUrl: '${fallback}'`,
        'targets:',
        '  - claude',
        '',
      ].join('\n')
    );

    await lock();

    const lockfile = await read('promptscript.lock');
    expect(lockfile).toContain(`gitUrl: ${registryUrl('')}`);
    expect(lockfile).not.toContain(PASSWORD);
    await compile();
  });

  it('warns about a vendor manifest that holds the password, until the next sync', async () => {
    await lock();
    await succeeds(() => vendorSyncCommand({}));
    const manifest = '.promptscript/vendor/.vendor-manifest.json';
    const text = await read(manifest);
    await writeFile(manifest, text.replaceAll(registryUrl(''), registryUrl(`bot:${PASSWORD}@`)));

    expect(await succeeds(() => vendorCheckCommand({}))).toContain(WARNING);
    await compile();
    await succeeds(() => vendorSyncCommand({}));
    expect(await read(manifest)).not.toContain(PASSWORD);
    expect(await succeeds(() => vendorCheckCommand({}))).not.toContain(WARNING);
  });

  const configureTwo = (): Promise<void> =>
    writeFile(
      'promptscript.yaml',
      [
        'id: t',
        "syntax: '1.0.0'",
        'includePromptScriptSkill: false',
        'registries:',
        `  '@x': '${registryUrl('good:PW1@')}'`,
        `  '@y': '${registryUrl('good:PW2@')}'`,
        'targets:',
        '  - claude',
        '',
      ].join('\n')
    );
  const imports = (first: string, second: string): Promise<void> =>
    writeFile(
      '.promptscript/project.prs',
      `@meta { id: "p" syntax: "1.0.0" }\n@use @x/std/sec@${first} as one\n` +
        `@use @y/std/sec@${second} as two\n`
    );

  it('does not pick one of two versions when two registries differ in credentials', async () => {
    await configureTwo();
    await imports('1.0.0', '2.0.0');
    process.exitCode = undefined;

    await lockCommand({});

    expect(process.exitCode).toBe(1);
    expect(output.join('\n')).toMatch(/1\.0\.0, 2\.0\.0/);
    expect(output.join('\n')).not.toMatch(/PW1|PW2/);
  });

  it('verifies the references of a skill imported through the second registry', async () => {
    await configureTwo();
    await writeFile(
      '.promptscript/project.prs',
      '@meta { id: "p" syntax: "1.0.0" }\n@use @x/std/sec as one\n@use @y/skills/a\n'
    );
    await lock();
    const lockfile = parseYaml(await read('promptscript.lock')) as Lockfile;
    const [key, reference] = Object.entries(lockfile.references ?? {})[0]!;
    await compile();

    lockfile.references = { [key]: { ...reference, hash: `sha256-${'0'.repeat(64)}` } };
    await writeFile('promptscript.lock', stringifyYaml(lockfile));
    output = [];
    process.exitCode = undefined;
    await compileCommand({ force: true });

    expect(process.exitCode, output.join('\n')).toBe(1);
  });

  it('asks for prs lock when an old lockfile has two different pins of one repository', async () => {
    await configureTwo();
    await imports('1.0.0', '1.0.0');
    await lock();
    const stored = await read('promptscript.lock');
    const parsed = JSON.parse(JSON.stringify(parseYaml(stored))) as Lockfile;
    const pin = parsed.dependencies[registryUrl('')]!;
    await writeFile(
      'promptscript.lock',
      stringifyYaml({
        version: 1,
        dependencies: {
          [registryUrl('good:PW1@')]: pin,
          [registryUrl('good:PW2@')]: { ...pin, version: '2.0.0', commit: 'b'.repeat(40) },
        },
      })
    );
    output = [];
    process.exitCode = undefined;

    await compileCommand({ force: true });

    expect(process.exitCode).toBe(1);
    expect(output.join('\n')).toContain('two entries');
    expect(output.join('\n')).toContain('prs lock');
    expect(await lock()).toContain('two entries');
    await compile();
  });

  it('does not print a token written without a scheme', async () => {
    await configure(`tok3nvalue@${host}/org/repo`);
    await writeFile(
      '.promptscript/project.prs',
      '@meta { id: "p" syntax: "1.0.0" }\n@use @x/std/sec@1.0.0 as one\n' +
        '@use @x/std/sec@2.0.0 as two\n'
    );
    process.exitCode = undefined;

    await lockCommand({});

    expect(process.exitCode).toBe(1);
    expect(output.join('\n')).not.toContain('tok3nvalue');
  });

  it.each([
    ['removed', ''],
    ['changed', 'bot:other@'],
  ])('still finds the pin when the password is %s in the config', async (_name, userInfo) => {
    await lock();
    await writeOldLock();
    await configure(registryUrl(userInfo));

    expect(await compile()).toContain(WARNING);
    await lock();
    expect(await read('promptscript.lock')).not.toMatch(/pwsecret|other/);
    await compile();
  });
});
