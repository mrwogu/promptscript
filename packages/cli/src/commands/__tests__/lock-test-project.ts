/** A served Git repository and a temporary project for the lockfile integration specs. */
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { expect, vi } from 'vitest';
import type { Lockfile } from '@promptscript/core';
import { parse as parseYaml } from 'yaml';
import { compileCommand } from '../compile.js';
import { lockCommand } from '../lock.js';
import { serveGit } from './git-http-backend.js';

const originalCwd = process.cwd();
const originalHome = process.env['HOME'];
let output: string[] = [];

/** A runner has no Git user, so the specs name one. */
Object.assign(process.env, {
  GIT_AUTHOR_NAME: 't',
  GIT_AUTHOR_EMAIL: 't@t.invalid',
  GIT_COMMITTER_NAME: 't',
  GIT_COMMITTER_EMAIL: 't@t.invalid',
});

export const gitIn =
  (cwd: string) =>
  (...args: string[]): string =>
    execFileSync('git', args, { cwd, stdio: 'pipe' }).toString().trim();

/** Commit what is in `work` under `served` and return the commit. */
export function commitWork(served: string, message: string, tag?: string): string {
  const git = gitIn(join(served, 'work'));
  git('add', '.');
  git(
    '-c',
    'user.name=t',
    '-c',
    'user.email=t@t.invalid',
    '-c',
    'commit.gpgSign=false',
    'commit',
    '-m',
    message
  );
  if (tag) git('tag', tag);
  return git('rev-parse', 'HEAD');
}

/** A directory with the work tree `work` and the bare repository `org/repo.git`. */
export async function createRepository(prefix: string): Promise<string> {
  const served = await mkdtemp(join(tmpdir(), prefix));
  const git = gitIn(served);
  git('init', '--quiet', '--initial-branch=main', 'work');
  git('init', '--quiet', '--bare', '--initial-branch=main', 'org/repo.git');
  // Served with and without ".git", as hosting services do
  await symlink('repo.git', join(served, 'org/repo'));
  return served;
}

/** Commit the files to the repository, push them and return the commit. */
export async function publish(
  served: string,
  files: Record<string, string>,
  tag?: string
): Promise<string> {
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(served, 'work', path)), { recursive: true });
    await writeFile(join(served, 'work', path), content);
  }
  const commit = commitWork(served, 'c', tag);
  gitIn(join(served, 'work'))('push', '--quiet', '--tags', join(served, 'org/repo.git'), 'main');
  return commit;
}

/** Commit the files and push them to `org/<name>.git` under `served`. */
export async function publishNamed(
  served: string,
  name: string,
  files: Record<string, string>,
  tag?: string
): Promise<void> {
  const work = join(served, name);
  const bare = join(served, `org/${name}.git`);
  try {
    gitIn(served)('init', '--quiet', '--initial-branch=main', name);
    gitIn(served)('init', '--quiet', '--bare', '--initial-branch=main', `org/${name}.git`);
  } catch {
    // The repository is there already
  }
  for (const [path, content] of Object.entries(files)) {
    await mkdir(join(work, path, '..'), { recursive: true });
    await writeFile(join(work, path), content);
  }
  gitIn(work)('add', '.');
  gitIn(work)(
    '-c',
    'user.name=t',
    '-c',
    'user.email=t@t.invalid',
    '-c',
    'commit.gpgSign=false',
    'commit',
    '--quiet',
    '-m',
    'c'
  );
  if (tag) gitIn(work)('tag', tag);
  gitIn(work)('push', '--quiet', '--tags', bare, 'main');
}

/** Serve the repositories under `served` on a local port. */
export async function listen(
  served: string,
  handler: RequestListener = (request, response) => serveGit(served, request, response)
): Promise<{ server: Server; host: string }> {
  const server = createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, host: `127.0.0.1:${(server.address() as AddressInfo).port}` };
}

/** Make a new project the working directory and its `home` the home directory. */
export async function enterProject(prefix: string): Promise<string> {
  const project = await mkdtemp(join(tmpdir(), prefix));
  process.env['HOME'] = join(project, 'home');
  process.chdir(project);
  await mkdir('.promptscript');
  await mkdir('home');
  output = [];
  const capture = (...values: unknown[]): void => {
    output.push(values.map(String).join(' '));
  };
  vi.spyOn(console, 'log').mockImplementation(capture);
  vi.spyOn(console, 'warn').mockImplementation(capture);
  vi.spyOn(console, 'error').mockImplementation(capture);
  return project;
}

export async function leaveProject(project: string): Promise<void> {
  vi.restoreAllMocks();
  process.chdir(originalCwd);
  process.env['HOME'] = originalHome;
  process.exitCode = undefined;
  await rm(project, { recursive: true, force: true });
}

/** Git takes the local server for every one of the URL prefixes. */
export const redirectToHost = (host: string, prefixes: string[]): Promise<void> =>
  writeFile(
    'home/.gitconfig',
    [`[url "http://${host}/"]`, ...prefixes.map((prefix) => `  insteadOf = ${prefix}`), ''].join(
      '\n'
    )
  );

/** Write a config with these top level lines. */
export const writeConfig = (...lines: string[]): Promise<void> =>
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

/** Write a config with these lines under `registries`. */
export const configure = (...aliases: string[]): Promise<void> =>
  writeConfig('registries:', ...aliases);

export const writeEntry = (body: string): Promise<void> =>
  writeFile('.promptscript/project.prs', `@meta { id: "p" syntax: "1.0.0" }\n${body}\n`);

/** Everything printed since the last `clearOutput`. */
export const printed = (): string => output.join('\n');

export function clearOutput(): void {
  output = [];
  process.exitCode = undefined;
}

export async function succeeds(command: () => Promise<unknown>): Promise<string> {
  clearOutput();
  await command();
  expect(process.exitCode ?? 0, printed()).toBe(0);
  return printed();
}

export const lock = (update?: boolean): Promise<string> =>
  succeeds(() => lockCommand(update ? { update } : {}));

export const compile = (): Promise<string> => succeeds(() => compileCommand({ force: true }));

export const readLockfile = async (): Promise<Lockfile> =>
  parseYaml(await readFile('promptscript.lock', 'utf-8')) as Lockfile;
