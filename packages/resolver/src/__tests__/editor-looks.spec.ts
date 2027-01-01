import { execFileSync } from 'node:child_process';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  promises,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEditorResolver } from '../editor-resolver.js';
import { RegistryCache } from '../registry-cache.js';
import type { ResolverOptions } from '../resolver.js';

/** The looks at the disk which went to the folder outside. */
const looks = vi.hoisted(() => ({ outside: '', found: [] as string[] }));

vi.mock('node:fs', async (original) => watched(await original()));
vi.mock('node:fs/promises', async (original) => watched(await original()));

/** The functions of a module of the file system, which write down a look at the folder outside. */
async function watched(module: Record<string, unknown>): Promise<Record<string, unknown>> {
  const fs = await vi.importActual<typeof import('node:fs')>('node:fs');
  const { dirname: parentOf } = await vi.importActual<typeof import('node:path')>('node:path');
  const note = (name: string, path: unknown): void => {
    if (looks.outside === '' || typeof path !== 'string') return;
    // These two do not follow the last name
    const followed = /^(?:lstat|readlink)/.test(name) ? parentOf(path) : path;
    try {
      if (fs.realpathSync(followed).startsWith(looks.outside)) looks.found.push(`${name} ${path}`);
    } catch {
      // Nothing is there
    }
  };
  const watch = (name: string, value: unknown): unknown => {
    if (name === 'promises') return watchAll(value as object);
    if (typeof value !== 'function' || /^[A-Z]/.test(name)) return value;
    const call = (...args: unknown[]): unknown => {
      note(name, args[0]);
      return (value as (...args: unknown[]) => unknown)(...args);
    };
    // `realpathSync` has the function `native`
    return Object.assign(call, watchAll(value));
  };
  const watchAll = (functions: object): Record<string, unknown> =>
    Object.fromEntries(
      Object.entries(functions).map(([name, value]) => [name, watch(name, value)])
    );
  const copy = watchAll(module);
  return { ...copy, default: copy };
}

const META = '@meta { id: "t" syntax: "1.6.0" }';
const ACME = 'https://github.com/acme/standards';
const skill = (extra = ''): string => `---\nname: s\ndescription: d\n${extra}---\nS\n`;

interface Scenario {
  readonly source: string;
  /** Files of the folder which is tested */
  readonly files?: Record<string, string>;
  /** Links of this folder, with the file or folder outside to which they lead */
  readonly links: Record<string, string>;
}

// Windows makes links only with an extra right
describe.skipIf(process.platform === 'win32')('the looks of an editor at the disk', () => {
  let root: string;
  let project: string;

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'prs-editor-looks-')));
    project = join(root, 'project');
    looks.found = [];
    write(join(root, 'outside'), {
      'SKILL.md': skill(),
      'a.prs': META,
      'f.md': 'f',
      'deep/SKILL.md': skill(),
      '.git/HEAD': 'x',
    });
    write(project, { 'project.prs': META });
  });
  afterEach(() => {
    looks.outside = '';
    rmSync(root, { recursive: true, force: true });
  });

  function write(folder: string, files: Record<string, string>): void {
    for (const [name, content] of Object.entries(files)) {
      mkdirSync(dirname(join(folder, name)), { recursive: true });
      writeFileSync(join(folder, name), content);
    }
  }

  function prepare(folder: string, { source, files = {}, links }: Scenario): void {
    write(folder, files);
    for (const [name, target] of Object.entries(links)) {
      mkdirSync(dirname(join(folder, name)), { recursive: true });
      symlinkSync(join(root, 'outside', target), join(folder, name));
    }
    write(project, { 'project.prs': `${META}\n${source}\n` });
  }

  async function looksOf(options: Partial<ResolverOptions> = {}): Promise<string[]> {
    const resolver = createEditorResolver({
      registryPath: join(project, 'registry'),
      localPath: project,
      projectRoot: project,
      registries: { '@acme': ACME },
      cacheDir: join(root, 'cache'),
      skills: { universalDir: '.agents' },
      ...options,
    });
    looks.outside = join(root, 'outside');
    await resolver.resolve(join(project, 'project.prs'));
    looks.outside = '';
    return [...new Set(looks.found)];
  }

  it('should be noticed when they follow a link out', async () => {
    const link = join(project, 'link');
    symlinkSync(join(root, 'outside'), link);
    looks.outside = join(root, 'outside');

    lstatSync(link);
    expect(looks.found).toEqual([]);

    existsSync(link);
    realpathSync(link);
    realpathSync.native(link);
    await promises.stat(link);
    await access(link);
    lstatSync(join(link, 'f.md'));
    const names = looks.found.map((look) => look.split(' ')[0]);
    expect(names).toEqual(['existsSync', 'realpathSync', 'native', 'stat', 'access', 'lstatSync']);
  });

  const IMPORTED: Record<string, Omit<Scenario, 'source'> & { used: string }> = {
    'a folder': { used: 'way', links: { way: '' } },
    'a file below a linked folder': { used: 'way/a', links: { way: '' } },
    'a file': { used: 'a', links: { 'a.prs': 'a.prs' } },
    'a file beside an imported folder': {
      used: 'x/b',
      files: { 'x/b.prs': META },
      links: { 'x.prs': 'a.prs' },
    },
    'a SKILL.md in the folder itself': { used: 'one', links: { 'one/SKILL.md': 'SKILL.md' } },
    'a SKILL.md below the folder': { used: 'many', links: { 'many/s/SKILL.md': 'SKILL.md' } },
    'a skill with the name of its folder': { used: 'many', links: { 'many/s/s.md': 'SKILL.md' } },
    'a folder of references': {
      used: 'many',
      files: { 'many/s/SKILL.md': skill('references: [refs/f.md]\n') },
      links: { 'many/s/refs': '' },
    },
    'a folder of scripts': {
      used: 'many',
      files: { 'many/s/SKILL.md': skill('scripts: [bin/f.md]\n') },
      links: { 'many/s/bin': '' },
    },
    'a skill ignore file': {
      used: 'many',
      files: { 'many/s/SKILL.md': skill() },
      links: { 'many/s/.skillignore': 'f.md' },
    },
    'context, commands and agents': {
      used: 'native',
      files: { 'native/x.txt': 'x' },
      links: { 'native/CLAUDE.md': 'f.md', 'native/commands': '', 'native/agents': '' },
    },
    'Git data': {
      used: 'many',
      files: { 'many/s/SKILL.md': skill() },
      links: { 'many/s/.promptscript-git': '.git', 'many/.git': '.git' },
    },
  };

  it.each(Object.entries(IMPORTED))(
    'should not follow a link of an imported copy: %s',
    async (_name, { used, ...scenario }) => {
      const cache = new RegistryCache(join(root, 'cache'));
      const copy = cache.getCachePath(ACME, 'latest');
      write(copy, { 'keep.txt': 'x' });
      execFileSync('git', ['-C', copy, 'init', '-q']);
      await cache.set(ACME, 'latest', 'unknown');
      prepare(copy, { ...scenario, source: `@use @acme/${used}` });

      expect(await looksOf()).toEqual([]);
    }
  );

  it.each(Object.entries(IMPORTED))(
    'should not follow a link of an imported folder of the project: %s',
    async (_name, { used, ...scenario }) => {
      prepare(project, { ...scenario, source: `@use ./${used}` });

      expect(await looksOf()).toEqual([]);
    }
  );

  const OWN: Record<string, Scenario> = {
    'the folders of the project': {
      source: '@skills { s: {} }',
      links: { skills: '', commands: '', agents: '', shared: '', '.agents': '' },
    },
    'a skill folder': { source: '@skills { s: {} }', links: { 'skills/s': '' } },
    'a SKILL.md': { source: '@skills { s: {} }', links: { 'skills/s/SKILL.md': 'SKILL.md' } },
    'a universal skill': {
      source: '@skills { s: {} }',
      links: { '.agents/skills/s/SKILL.md': 'SKILL.md' },
    },
    'the shared folder': {
      source: '@skills { s: { description: "d" content: "x" } }',
      links: { shared: '' },
    },
    'references of a source file': {
      source: '@skills { s: { description: "d" content: "x" references: ["refs/f.md"] } }',
      links: { refs: '' },
    },
    'references which an override writes': {
      source:
        '@skills { s: { description: "d" content: "x" references: ["f.md"] } }\n' +
        '@override skills.s { description: "e" content: "y" references: ["refs/f.md"] }',
      files: { 'f.md': 'f' },
      links: { refs: '' },
    },
    'a skill of the registry': {
      source: '@skills { s: {} }',
      links: { 'registry/@skills/s': '' },
    },
    'a SKILL.md of the registry': {
      source: '@skills { s: {} }',
      links: { 'registry/@skills/s/SKILL.md': 'SKILL.md' },
    },
    'Git data': {
      source: '@skills { s: {} }',
      files: { 'skills/s/SKILL.md': skill() },
      links: { '.promptscript-git': '.git', 'skills/s/.git': '.git' },
    },
  };

  it.each(Object.entries(OWN))(
    'should not follow a link of the project: %s',
    async (_name, scenario) => {
      prepare(project, scenario);

      expect(await looksOf()).toEqual([]);
    }
  );

  it.each([
    ['in the repository above the project', 'project', 'project/way', 'project/way'],
    ['below such a link', 'project', 'project/way', 'project/way/deep'],
    ['of a copy', 'cache', 'cache/way', 'cache/way/deep'],
    ['which is not needed', 'project', 'project/way', 'outside/deep'],
    ['beside the project', 'project', 'way', 'way'],
  ])('should not follow a link to a registry folder: %s', async (_name, folder, link, registry) => {
    write(join(root, folder), { '.git/HEAD': 'x', 'sub/project.prs': META });
    symlinkSync(join(root, 'outside'), join(root, link));
    const projectRoot = join(root, 'project/sub');
    const registryPath = join(root, registry);

    expect(await looksOf({ registryPath, projectRoot, localPath: projectRoot })).toEqual([]);
  });

  it.each([
    ['a skill', '@skills { s: {} }', '@skills/s', ''],
    ['a SKILL.md', '@skills { s: {} }', '@skills/s/SKILL.md', 'SKILL.md'],
    ['a file', '@use @core/a', '@core/a.prs', 'a.prs'],
    ['a folder', '@use @core/way/a', '@core/way', ''],
  ])('should not follow a link of a registry: %s', async (_name, source, name, target) => {
    const registryPath = join(root, 'registry');
    prepare(registryPath, { source, files: { 'keep.txt': 'x' }, links: { [name]: target } });
    const registryRepository = { directory: registryPath, urls: [ACME] };

    expect(await looksOf({ registryPath, registryRepository })).toEqual([]);
  });
});
