import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Lockfile } from '@promptscript/core';
import { parse as parseYaml } from 'yaml';
import { compileCommand } from '../compile.js';
import { lockCommand } from '../lock.js';
import { serveGit } from './git-http-backend.js';

describe.skipIf(process.platform === 'win32')('registry paths of prs lock', () => {
  const originalCwd = process.cwd();
  const originalHome = process.env['HOME'];
  let served: string;
  let server: Server;
  let url: string;
  let project: string;
  let output: string[];
  let authorization: string[];

  const configure = (...lines: string[]): Promise<void> =>
    writeFile(
      'promptscript.yaml',
      [
        'id: t',
        "syntax: '1.0.0'",
        'includePromptScriptSkill: false',
        ...lines,
        'targets:',
        '  - claude',
        '',
      ].join('\n')
    );
  const imports = (...lines: string[]): Promise<void> =>
    writeFile(
      '.promptscript/project.prs',
      ['@meta { id: "p" syntax: "1.0.0" }', ...lines, ''].join('\n')
    );
  const succeeds = async (command: () => Promise<unknown>): Promise<void> => {
    output = [];
    process.exitCode = undefined;
    await command();
    expect(process.exitCode ?? 0, output.join('\n')).toBe(0);
  };
  const lock = (): Promise<void> => succeeds(() => lockCommand({}));
  const compile = (): Promise<void> => succeeds(() => compileCommand({ force: true }));
  const lockfile = async (): Promise<Lockfile> =>
    parseYaml(await readFile('promptscript.lock', 'utf-8')) as Lockfile;

  beforeAll(async () => {
    served = await mkdtemp(join(tmpdir(), 'prs-paths-served-'));
    const git = (...args: string[]): void => {
      execFileSync('git', args, { cwd: served, stdio: 'pipe' });
    };
    const file = async (path: string, content: string): Promise<void> => {
      await mkdir(dirname(join(served, 'work', path)), { recursive: true });
      await writeFile(join(served, 'work', path), content);
    };
    git('init', '--initial-branch=main', 'work');
    await file('std/sec.prs', '@meta { id: "sec" syntax: "1.0.0" }\n');
    git('-C', 'work', 'add', '.');
    git('-C', 'work', '-c', 'user.name=t', '-c', 'user.email=t@t.invalid', 'commit', '-m', 'a');
    git('clone', '--bare', 'work', 'org/repo.git');
    server = createServer((request, response) => {
      if (request.headers.authorization) authorization.push(request.headers.authorization);
      serveGit(served, request, response);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/org/repo.git`;
  });

  afterAll(async () => {
    server.close();
    await rm(served, { recursive: true, force: true });
  });

  beforeEach(async () => {
    project = await mkdtemp(join(tmpdir(), 'prs-paths-project-'));
    process.env['HOME'] = join(project, 'home');
    process.chdir(project);
    await mkdir('.promptscript');
    await configure('registries:', `  '@x': '${url}'`);
    output = [];
    authorization = [];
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

  it('asks an http registry over http and keeps its URL as the lock key', async () => {
    await imports('@inherit @x/std/sec');

    await lock();

    expect(Object.keys((await lockfile()).dependencies)).toEqual([url]);
    await compile();
  });

  it('sends no token to an http registry', async () => {
    await configure(
      'registry:',
      '  git:',
      `    url: '${url}'`,
      '    auth:',
      '      type: token',
      '      token: dummy-token'
    );
    await imports();

    await lock();

    expect(Object.keys((await lockfile()).dependencies)).toEqual([url]);
    expect(authorization).toEqual([]);
  });
});
