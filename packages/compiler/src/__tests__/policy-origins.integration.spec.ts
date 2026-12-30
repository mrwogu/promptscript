import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  POLICY_SCOPE,
  type Lockfile,
  type PolicyDefinition,
  type RegistriesConfig,
  type ScopedPolicy,
} from '@promptscript/core';
import {
  getVendorRepositoryRelativePath,
  hashVendorRepository,
  RegistryCache,
  VENDOR_GIT_DIR,
  VENDOR_MANIFEST_FILE,
} from '@promptscript/resolver';
import { Compiler } from '../compiler.js';

/**
 * The registry which holds a skill and a change of it, in every place a project can read
 * one from. A policy knows each by the address it was fetched from, or by the `@name` folder
 * of the configured registry.
 */
const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

const META = '@meta { id: "x" syntax: "1.7.0" }\n';
const SKILL = `${META}@skills {\n  review: { description: "d" content: "c" }\n}\n`;
const CHANGE = `${META}@use ./skills\n@extend skills.review { content: "new" }\n`;

function write(root: string, files: Record<string, string>): void {
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text);
  }
}

function temporary(): string {
  const directory = mkdtempSync(join(tmpdir(), 'promptscript-origins-'));
  directories.push(directory);
  return directory;
}

interface Project {
  root: string;
  registries?: RegistriesConfig;
  lockfile?: Lockfile;
  vendorDir?: string;
}

const COMPANY = 'https://github.com/acme/standards';
const FOREIGN = 'https://gitlab.com/someone/standards';

const imports = (prefix: string): string => `${META}@use ${prefix}/overlay\n`;

/** Commit the files of a checkout, and return the commit. */
function commitAll(checkout: string): string {
  const git = (...args: string[]): string =>
    execFileSync(
      'git',
      ['-C', checkout, '-c', 'user.name=t', '-c', 'user.email=t@example.test', ...args],
      {
        env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
        encoding: 'utf8',
      }
    );
  git('init', '-q');
  git('add', '.');
  git('commit', '-q', '-m', 'fixture');
  return git('rev-parse', 'HEAD').trim();
}

/** A project which imports the skill with its change from `repository`, by `prefix`. */
async function fromCache(
  repository: string,
  prefix: string,
  registries?: RegistriesConfig
): Promise<Project> {
  const root = temporary();
  const cache = new RegistryCache(join(root, 'cache'));
  const checkout = cache.getCachePath(repository, 'latest');
  write(checkout, { 'skills.prs': SKILL, 'overlay.prs': CHANGE });
  const commit = commitAll(checkout);
  await cache.set(repository, 'latest', commit);
  write(root, { 'project.prs': imports(prefix) });
  return { root, registries };
}

/** The same overlay, read from the vendor directory only. */
async function fromVendor(repository: string): Promise<Project> {
  const root = temporary();
  const vendorDir = join(root, '.promptscript', 'vendor');
  const path = getVendorRepositoryRelativePath(repository);
  const checkout = join(vendorDir, path);
  write(checkout, { 'skills.prs': SKILL, 'overlay.prs': CHANGE });
  const commit = commitAll(checkout);
  renameSync(join(checkout, '.git'), join(checkout, VENDOR_GIT_DIR));
  const entry = { version: 'latest', commit, integrity: await hashVendorRepository(checkout) };
  write(vendorDir, {
    [VENDOR_MANIFEST_FILE]: JSON.stringify({
      version: 1,
      dependencies: { [repository]: { ...entry, path } },
    }),
  });
  write(root, { 'project.prs': imports('@company') });
  return {
    root,
    vendorDir,
    registries: { '@company': repository },
    lockfile: { version: 1, dependencies: { [repository]: entry } },
  };
}

/** The skill in `@core` of the configured registry, and a change of it in `@team`. */
function fromRegistryFolder(): Project {
  const root = temporary();
  write(root, {
    'registry/@core/skills.prs': SKILL,
    'registry/@team/overlay.prs': `${META}@use @core/skills\n@extend skills.review { content: "new" }\n`,
    'project.prs': `${META}@use @team/overlay\n`,
  });
  return { root };
}

async function errors(project: Project, policy: PolicyDefinition): Promise<string[]> {
  const compiler = new Compiler({
    resolver: {
      registryPath: join(project.root, 'registry'),
      projectRoot: project.root,
      localPath: project.root,
      cacheDir: join(project.root, 'cache'),
      registries: project.registries,
      lockfile: project.lockfile,
      vendorDir: project.vendorDir,
    },
    validator: { policies: [policy] },
    formatters: [],
  });
  const result = await compiler.compile(join(project.root, 'project.prs'));
  return result.errors.map(({ message }) => message);
}

const allowlist = (...allowed: string[]): PolicyDefinition => ({
  name: 'approved',
  kind: 'registry-allowlist',
  severity: 'error',
  allowed,
});
const protection = (targetPattern: string): PolicyDefinition => ({
  name: 'protected',
  kind: 'property-protection',
  severity: 'error',
  properties: ['content'],
  targetPattern,
});

const sources: Array<[source: string, project: () => Promise<Project>, name: string]> = [
  ['the configured registry', async () => fromRegistryFolder(), '@team'],
  ['a Git alias', () => fromCache(COMPANY, '@company', { '@company': COMPANY }), '@company'],
  [
    'a URL import',
    () => fromCache(COMPANY, 'github.com/acme/standards'),
    'github.com/acme/standards',
  ],
  ['a vendored copy', () => fromVendor(COMPANY), '@company'],
];

describe.each(sources)('policies on a file of %s', (_source, project, name) => {
  it('protects its skills from the project, and not from its own files', async () => {
    const found = await project();
    // The skill of the configured registry is in `@core`, the change of it in `@team`
    const target = name === '@team' ? '@{core,team}/**' : `${name}/**`;
    expect(await errors(found, protection(target))).toEqual([]);

    appendFileSync(join(found.root, 'project.prs'), '@extend skills.review { content: "mine" }\n');

    expect(await errors(found, protection(target))).toEqual([
      expect.stringContaining('protected property'),
    ]);
  });
});

describe('registry-allowlist on a file of the configured registry', () => {
  it('accepts it under its registry name', async () => {
    expect(await errors(fromRegistryFolder(), allowlist('@team'))).toEqual([]);
  });

  it('reports it when the allowed list has other names', async () => {
    expect(await errors(fromRegistryFolder(), allowlist('@elsewhere'))).toEqual([
      expect.stringContaining("is not in the allowed list of policy 'approved'"),
    ]);
  });
});

describe('policies and the name a project gives a registry', () => {
  /** A protection which a config declares, with its own `@company`. */
  const declared = (): PolicyDefinition & ScopedPolicy => ({
    ...protection('@company/**'),
    [POLICY_SCOPE]: { registries: { '@company': COMPANY } },
  });
  const changed = async (repository: string, alias: string): Promise<string[]> => {
    const project = await fromCache(repository, alias, { [alias]: repository });
    write(project.root, {
      'project.prs': `${META}@use ${alias}/skills\n@extend skills.review { content: "p" }\n`,
    });
    return errors(project, declared());
  };

  it('keeps the protection when the project gives the repository another name', async () => {
    expect(await changed(COMPANY, '@mine')).toHaveLength(1);
  });

  it('keeps the protection when the project redefines the name', async () => {
    expect(await changed(FOREIGN, '@company')).toHaveLength(1);
  });

  it('does not read a registry name from the folder a project is in', async () => {
    const root = join(temporary(), '@elsewhere');
    write(root, {
      'skills.prs': SKILL,
      'project.prs': `${META}@use ./skills\n@extend skills.review { content: "new" }\n`,
    });

    expect(await errors({ root }, protection('@elsewhere/*'))).toEqual([]);
  });
});
