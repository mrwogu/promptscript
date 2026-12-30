import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Lockfile, ResolveError } from '@promptscript/core';
import { unknownRepositoryError } from '../known-repositories.js';
import { RegistryCache } from '../registry-cache.js';
import { Resolver, type ResolverOptions } from '../resolver.js';

const ACME = 'https://github.com/acme/standards';
const HOSTED = 'https://example.test/org/hidden';
const META = '@meta { id: "t" syntax: "1.6.0" }';

describe.skipIf(process.platform === 'win32')('a repository the project does not know', () => {
  let root: string;
  let project: string;
  let cacheDir: string;
  let server: Server;
  let requests: string[];
  let lockfile: Lockfile;

  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), 'prs-unknown-repository-'));
    project = join(root, 'project');
    cacheDir = join(root, 'cache');
    lockfile = { version: 1, dependencies: {} };
    requests = [];
    server = createServer((request, response) => {
      requests.push(`http ${request.url}`);
      response.writeHead(404).end();
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const port = (server.address() as AddressInfo).port;
    write(root, {
      gitconfig: `[url "http://127.0.0.1:${port}/"]\n  insteadOf = https://example.test/\n`,
      ssh: `#!/bin/sh\necho "ssh $*" >> "${root}/ssh.log"\nexit 255\n`,
    });
    chmodSync(join(root, 'ssh'), 0o755);
    vi.stubEnv('GIT_CONFIG_GLOBAL', join(root, 'gitconfig'));
    vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1');
    vi.stubEnv('GIT_SSH_COMMAND', join(root, 'ssh'));
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await new Promise((done) => server.close(done));
    rmSync(root, { recursive: true, force: true });
  });

  function write(directory: string, files: Record<string, string>): void {
    for (const [name, content] of Object.entries(files)) {
      mkdirSync(dirname(join(directory, name)), { recursive: true });
      writeFileSync(join(directory, name), content);
    }
  }

  /** Put a committed checkout of the repository into the cache. */
  async function seed(repoUrl: string, files: Record<string, string>): Promise<string> {
    const cache = new RegistryCache(cacheDir);
    const checkout = cache.getCachePath(repoUrl, 'latest');
    write(checkout, files);
    const git = (...args: string[]): string =>
      execFileSync('git', ['-C', checkout, ...args], { encoding: 'utf-8' });
    git('init', '-q');
    git('add', '.');
    git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-qm', 'fixture');
    await cache.set(repoUrl, 'latest', git('rev-parse', 'HEAD').trim());
    return checkout;
  }

  async function resolve(
    source: string,
    options: Partial<ResolverOptions> = {}
  ): Promise<ResolveError[]> {
    write(project, { 'project.prs': `${META}\n${source}\n` });
    const resolver = new Resolver({
      registryPath: join(project, 'registry'),
      localPath: project,
      registries: { '@acme': ACME },
      cacheDir,
      ...options,
    });
    return (await resolver.resolve(join(project, 'project.prs'))).errors;
  }

  const contacted = (): string[] => [
    ...requests,
    ...(existsSync(join(root, 'ssh.log')) ? ['ssh'] : []),
  ];

  const refusals = (errors: ResolveError[]): ResolveError[] =>
    errors.filter((error) => error.message.includes('which the project does not know'));

  const forms: Array<[string, string]> = [
    ['@use', `@use ${'example.test/org/hidden/s'}`],
    ['@inherit', '@inherit example.test/org/hidden/s'],
    ['an inline @use', '@skills {\n  @use example.test/org/hidden/s\n}'],
    [
      'an inline @use of @extend',
      '@skills {\n  r: { description: "d" content: "c" }\n}\n' +
        '@extend skills {\n  @use example.test/org/hidden/s\n}',
    ],
    ['an SSH import', '@use git@internal.example.com:org/hidden/s'],
  ];

  it.each(forms)('should refuse %s of a registry file before any request', async (_, form) => {
    await seed(ACME, { 'base.prs': `${META}\n${form}\n` });

    const errors = await resolve('@use @acme/base');

    const [refusal] = refusals(errors);
    expect(refusal?.message).toContain('base.prs in https://github.com/acme/standards imports');
    expect(refusal?.message).toContain(
      "under `registries` in promptscript.yaml:\n  '@org-hidden': '"
    );
    expect(refusal?.message).toContain('Files further down the chain');
    expect(refusal?.location?.file.endsWith('base.prs')).toBe(true);
    expect(contacted()).toEqual([]);
  });

  it('should request a repository of a project alias', async () => {
    await seed(ACME, { 'base.prs': `${META}\n@use example.test/org/hidden/s\n` });

    const errors = await resolve('@use @acme/base', {
      registries: { '@acme': ACME, '@hidden': HOSTED },
    });

    expect(refusals(errors)).toEqual([]);
    expect(contacted()).not.toEqual([]);
  });

  it('should suggest a free alias for the repository of an SSH import', async () => {
    await seed(ACME, {
      'base.prs': `${META}\n@use git@internal.example.com:org/hidden/s\n`,
    });

    const [refusal] = refusals(
      await resolve('@use @acme/base', { registries: { '@acme': ACME, '@org-hidden': ACME } })
    );

    expect(refusal?.message).toContain("'@org-hidden-2': 'git@internal.example.com:org/hidden'");
  });

  it('should suggest an alias for a name with no latin letter', () => {
    const at = { file: 'base.prs', line: 1, column: 1 };

    const { message } = unknownRepositoryError('https://git.example.invalid/组/库', 'base.prs', at);

    expect(message).toContain("'@repository': 'https://git.example.invalid/");
  });

  it('should refuse a repository of no project file when an entry is missing', async () => {
    await seed(ACME, { 'base.prs': `${META}\n@use example.test/org/hidden/s\n` });
    const projectEntries = ['gone.md', 'gone.prs'].map((name) => join(project, name));

    const errors = await resolve('@use @acme/base', { projectEntries });

    expect(refusals(errors)).toHaveLength(1);
    expect(contacted()).toEqual([]);
  });

  it('should tell which file of a registry folder outside the project imports', async () => {
    await seed(ACME, { 'own.prs': META, 'team.prs': META });
    const registry = join(root, 'registry');
    write(registry, { '@team/base.prs': `${META}\n@use @acme/team\n` });
    const importers: (string | undefined)[] = [];

    const errors = await resolve('@use @acme/own\n@use @team/base', {
      registryPath: registry,
      onRegistryImport: async (_url, _version, from) => {
        importers.push(from);
      },
    });

    expect(errors).toEqual([]);
    expect(importers).toEqual([undefined, join(registry, '@team', 'base.prs')]);
  });

  it.each<[string, string, Partial<ResolverOptions>]>([
    [
      'another entry of the project imports it',
      '@use @acme/base',
      { projectEntries: ['other-entry.prs'] },
    ],
    [
      'a project file imports it after the registry file',
      '@use @acme/base\n@use example.test/org/hidden/own',
      {},
    ],
    ['a local file of the project imports it', '@use @acme/base\n@use ./local', {}],
    [
      'an entry of the project is a skill folder',
      '@use @acme/base\n@use ./local',
      { projectEntries: ['skill.prs'] },
    ],
    [
      'the command lists it',
      '@use @acme/base',
      { knownRepositories: ['git@example.test:org/hidden.git'] },
    ],
    [
      'the fallback of an alias is it',
      '@use @acme/base',
      {
        registries: {
          '@acme': { url: ACME, fallbackUrl: `${HOSTED}.git` },
        },
      },
    ],
  ])('should accept a repository when %s', async (_, source, options) => {
    await seed(ACME, { 'base.prs': `${META}\n@use example.test/org/hidden/s\n` });
    await seed(HOSTED, { 's.prs': META, 'own.prs': META });
    write(project, { 'local.prs': `${META}\n@use example.test/org/hidden/own\n` });

    write(project, { 'skill/SKILL.md': '---\nname: skill\ndescription: d\n---\nText\n' });
    write(project, { 'other-entry.prs': `${META}\n@use example.test/org/hidden/own\n` });
    const entries = options.projectEntries?.map((entry) => join(project, entry));

    const errors = await resolve(source, { ...options, projectEntries: entries });

    expect(errors).toEqual([]);
    expect(contacted()).toEqual([]);
  });

  it('should accept a repository which the lockfile has', async () => {
    await seed(ACME, { 'base.prs': `${META}\n@use example.test/org/hidden/s\n` });
    await seed(HOSTED, { 's.prs': META });
    for (const url of [ACME, HOSTED]) {
      const checkout = new RegistryCache(cacheDir).getCachePath(url, 'latest');
      const commit = execFileSync('git', ['-C', checkout, 'rev-parse', 'HEAD'], {
        encoding: 'utf-8',
      }).trim();
      lockfile.dependencies[url] = { version: 'latest', commit, integrity: 'sha256-test' };
    }

    const errors = await resolve('@use @acme/base', { lockfile });

    expect(errors).toEqual([]);
    expect(contacted()).toEqual([]);
  });

  it('should refuse an unknown repository at the end of a chain', async () => {
    await seed(ACME, { 'base.prs': `${META}\n@use github.com/other/rules/r\n` });
    await seed('https://github.com/other/rules', {
      'r.prs': `${META}\n@use ./deeper\n`,
      'deeper.prs': `${META}\n@use example.test/org/hidden/s\n`,
    });

    const errors = await resolve('@use @acme/base', {
      registries: { '@acme': ACME, '@other': 'https://github.com/other/rules' },
    });

    expect(refusals(errors)[0]?.message).toContain('deeper.prs in https://github.com/other/rules');
    expect(contacted()).toEqual([]);
  });

  it('should accept the own repository of a registry file, by URL and by path', async () => {
    await seed(HOSTED, {
      'base.prs': `${META}\n@use ./near\n@use example.test/org/hidden/far\n`,
      'near.prs': META,
      'far.prs': META,
    });

    const errors = await resolve('@use example.test/org/hidden/base');

    expect(errors).toEqual([]);
    expect(contacted()).toEqual([]);
  });

  it('should refuse the import of a file of a registry folder outside the project', async () => {
    const registry = join(root, 'registry');
    write(registry, { '@team/base.prs': `${META}\n@use example.test/org/hidden/s\n` });

    const errors = await resolve('@use @team/base', { registryPath: registry });

    expect(refusals(errors)[0]?.message).toContain(join(registry, '@team', 'base.prs'));
    expect(contacted()).toEqual([]);
  });

  it('should refuse the import of a file of a folder which a project link leads out to', async () => {
    write(root, { 'shared/@team/base.prs': `${META}\n@use example.test/org/hidden/s\n` });
    mkdirSync(project, { recursive: true });
    symlinkSync(join(root, 'shared'), join(project, 'registry'));

    const errors = await resolve('@use @team/base');

    expect(refusals(errors)[0]?.message).toContain(join('registry', '@team', 'base.prs'));
    expect(contacted()).toEqual([]);
  });

  it('should take the files of a plain folder in the project as project files', async () => {
    await seed(HOSTED, { 's.prs': META });
    write(project, { 'registry/@team/base.prs': `${META}\n@use example.test/org/hidden/s\n` });

    const errors = await resolve('@use @team/base');

    expect(errors).toEqual([]);
  });

  it('should not read a folder which a link in a plain project folder leads out to', async () => {
    write(root, { 'shared/base.prs': `${META}\n@use example.test/org/hidden/s\n` });
    mkdirSync(join(project, 'registry'), { recursive: true });
    symlinkSync(join(root, 'shared'), join(project, 'registry', '@team'));

    const errors = await resolve('@use @team/base');

    expect(errors).not.toEqual([]);
    expect(contacted()).toEqual([]);
  });

  it('should accept a repository which an inline @use of @override imports', async () => {
    await seed(ACME, { 'base.prs': `${META}\n@use example.test/org/hidden/s\n` });
    await seed(HOSTED, {
      's.prs': META,
      'sub.prs': `${META}\n@skills {\n  sub: { description: "d" content: "c" }\n}\n`,
    });

    const errors = await resolve(
      '@use @acme/base\n' +
        '@skills {\n  main: { description: "d" content: "c" }\n}\n' +
        '@override skills.main.description { "other" }\n' +
        '@override skills {\n  more: { description: "d" content: "c" }\n' +
        '  @use example.test/org/hidden/sub\n}'
    );

    expect(errors).toEqual([]);
    expect(contacted()).toEqual([]);
  });
});
