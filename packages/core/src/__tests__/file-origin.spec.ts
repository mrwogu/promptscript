import { describe, expect, it } from 'vitest';
import {
  anyTransport,
  sourceUrls,
  type DeclaredRegistry,
  OriginRecord,
  policyAddress,
  repositoryAddress,
} from '../file-origin.js';

describe('repositoryAddress', () => {
  it.each([
    'https://github.com/company/standards',
    'https://github.com/company/standards.git',
    'https://token@GitHub.com:443/company/standards.git/',
    'https://user:p%40ss@github.com/company/standards?access=1#main',
    'ssh://git@github.com:22/company/standards.git',
    'git@github.com:company/standards.git',
    'github.com:company/standards',
    '  git@github.com:/company/standards  ',
  ])('gives %s one spelling', (url) => {
    expect(repositoryAddress(url)).toBe('github.com/company/standards');
  });

  it.each([
    ['https://host.test:8443/o/r', 'host.test:8443/o/r'],
    ['https://host.test', 'host.test'],
    ['https://host.test:22/o/r', 'host.test:22/o/r'],
    ['http://github.com:80/o/r', 'http://github.com/o/r'],
    ['git://github.com:9418/o/r.git', 'git://github.com/o/r'],
    ['ftp://host.test:21/o/r.git', 'ftp://host.test:21/o/r'],
    ['file:///tmp/repo.git', 'file:///tmp/repo'],
    ['/tmp/repo.git', 'file:///tmp/repo'],
    ['github.com/company/standards', 'file://github.com/company/standards'],
    ['./github.com:x/y', 'file://./github.com:x/y'],
    [String.raw`C:\repos\standards`, 'file://C:/repos/standards'],
  ])('keeps what tells %s apart', (url, address) => {
    expect(repositoryAddress(url)).toBe(address);
  });
});

describe('policyAddress', () => {
  it.each([
    ['github.com/company/standards', 'github.com/company/standards'],
    ['github.com/company/standards.git', 'github.com/company/standards'],
    ['git@github.com:company/standards', 'github.com/company/standards'],
    ['http://github.com/company/standards', 'http://github.com/company/standards'],
    ['/tmp/repo', 'file:///tmp/repo'],
    ['../repo', 'file://../repo'],
  ])('reads the entry %s as %s', (entry, address) => {
    expect(policyAddress(entry)).toBe(address);
  });
});

describe('anyTransport', () => {
  it.each(['http://host.test/o/r', 'git://host.test/o/r', 'host.test/o/r'])(
    'reads %s as the address over any transport',
    (address) => {
      expect(anyTransport(address)).toBe('host.test/o/r');
    }
  );

  it('keeps a local path apart', () => {
    expect(anyTransport('file:///tmp/r')).toBe('file:///tmp/r');
  });
});

describe('sourceUrls', () => {
  it('gives every URL which the content may come from', () => {
    expect(sourceUrls({ gitUrl: 'b' }, 'a', undefined, 'c')).toEqual(['a', 'b', 'c']);
    expect(sourceUrls(undefined, 'a')).toEqual(['a']);
  });
});

describe('OriginRecord', () => {
  const record = new OriginRecord({
    projectRoot: '/srv/@acme/project',
    registryDirectory: '/srv/@acme/project/registry/',
    fetchedDirectories: ['/home/u/cache', '/srv/@acme/project/.promptscript/vendor'],
  });
  record.addRepository('/home/u/cache/repo/v1', ['https://github.com/o/r.git']);

  it.each([
    ['/srv/@acme/project/.promptscript/a.prs', { kind: 'local', path: '.promptscript/a.prs' }],
    ['/srv/@acme/project/registry/@core/a.prs', { kind: 'registry', path: '@core/a.prs' }],
    [
      '/home/u/cache/repo/v1/skills/a.prs',
      {
        kind: 'repository',
        repository: { addresses: ['github.com/o/r'], path: 'skills/a.prs' },
      },
    ],
  ])('knows where %s comes from', (file, origin) => {
    expect(record.of(file)).toEqual(origin);
  });

  it.each(['/home/u/cache/other/a.prs', '/srv/@acme/project/.promptscript/vendor/repo/a.prs'])(
    'does not know a fetched file of no recorded repository: %s',
    (file) => {
      expect(record.of(file)).toBeUndefined();
    }
  );

  const PROJECT_ROOT = '/w/project';
  const checkout = '/home/u/.promptscript/.cache/git/abc';
  const sources = new OriginRecord({
    projectRoot: PROJECT_ROOT,
    registryDirectory: `${checkout}/registry`,
    registryRepository: { directory: checkout, urls: ['https://host.test/o/r'] },
    fetchedDirectories: ['/home/u/cache', `${PROJECT_ROOT}/.promptscript/vendor`],
  });
  sources.addRepository('/home/u/cache/fetched', ['https://host.test/o/f']);
  sources.addRepository(`${PROJECT_ROOT}/.promptscript/vendor/kept`, ['https://host.test/o/v']);
  const folder = new OriginRecord({ projectRoot: PROJECT_ROOT, registryDirectory: '/w/shared' });
  const inside = new OriginRecord({
    projectRoot: PROJECT_ROOT,
    registryDirectory: `${PROJECT_ROOT}/registry`,
  });
  const whole = new OriginRecord({ projectRoot: PROJECT_ROOT, registryDirectory: PROJECT_ROOT });

  /**
   * Every file is local to the project, of a registry, of a repository with all its
   * addresses, or unknown. Local only below the project and outside every other folder.
   */
  it.each<[source: string, record: OriginRecord, file: string, kind: string]>([
    ['a file of the project', sources, `${PROJECT_ROOT}/a.prs`, 'local'],
    ['a project folder named as a registry', sources, `${PROJECT_ROOT}/@core/a.prs`, 'local'],
    ['a file beside the project', sources, '/w/other/a.prs', 'unknown'],
    ['a skill of the user', sources, '/home/u/.promptscript/skills/a/SKILL.md', 'unknown'],
    ['a path which climbs out', sources, `${PROJECT_ROOT}/../other/a.prs`, 'unknown'],
    ['a Git registry, in a name folder', sources, `${checkout}/registry/@core/a.prs`, 'registry'],
    ['a Git registry, beside them', sources, `${checkout}/registry/a.prs`, 'repository'],
    ['a Git registry, outside its folder', sources, `${checkout}/a.prs`, 'repository'],
    ['a fetched repository', sources, '/home/u/cache/fetched/a.prs', 'repository'],
    ['a fetched folder of no repository', sources, '/home/u/cache/other/a.prs', 'unknown'],
    [
      'a vendored repository',
      sources,
      `${PROJECT_ROOT}/.promptscript/vendor/kept/a.prs`,
      'repository',
    ],
    ['another vendored folder', sources, `${PROJECT_ROOT}/.promptscript/vendor/x/a.prs`, 'unknown'],
    ['a registry folder, in a name folder', folder, '/w/shared/@core/a.prs', 'registry'],
    ['a registry folder, beside them', folder, '/w/shared/a.prs', 'unknown'],
    ['a registry folder in the project', inside, `${PROJECT_ROOT}/registry/a.prs`, 'unknown'],
    ['the project beside its registry', inside, `${PROJECT_ROOT}/a.prs`, 'local'],
    ['a project which is its registry', whole, `${PROJECT_ROOT}/a.prs`, 'local'],
    ['a name folder of such a project', whole, `${PROJECT_ROOT}/@core/a.prs`, 'registry'],
  ])('reads %s', (_source, record, file, kind) => {
    const origin = record.of(file);

    expect(origin?.kind ?? 'unknown').toBe(kind);
    if (origin?.kind === 'repository') expect(origin.repository.addresses).not.toEqual([]);
  });

  it('joins every address which one checkout may come from', () => {
    const joined = new OriginRecord();
    joined.addRepository('/c', ['https://github.com/o/r']);
    joined.addRepository('/c/', ['git@github.com:o/r.git', 'https://mirror.test/o/r']);

    expect(joined.of('/c/a.prs')).toEqual({
      kind: 'repository',
      repository: { addresses: ['github.com/o/r', 'mirror.test/o/r'], path: 'a.prs' },
    });
  });

  it('knows a file of a Git registry by its place in the repository too', () => {
    const git = new OriginRecord({
      registryDirectory: '/g/checkout/registry',
      registryRepository: { directory: '/g/checkout', urls: ['https://github.com/o/r'] },
    });

    expect(git.of('/g/checkout/registry/@core/a.prs')).toEqual({
      kind: 'registry',
      path: '@core/a.prs',
      repository: { addresses: ['github.com/o/r'], path: 'registry/@core/a.prs' },
    });
  });

  it.each<[DeclaredRegistry, boolean]>([
    [{ directory: '/p/registry/' }, true],
    [{ directory: '/shared/registry' }, false],
    [{ urls: ['https://github.com/o/r'], path: '' }, false],
  ])('tells whether it reads the folder %o', (declared, expected) => {
    const local = new OriginRecord({ registryDirectory: '/p/registry' });

    expect(local.reads(declared)).toBe(expected);
  });

  it.each<[DeclaredRegistry, boolean]>([
    [{ urls: ['github.com/o/r', 'https://mirror.test/o/r'], path: '/registry/' }, true],
    [{ urls: ['github.com/o/r'], path: 'registry' }, false],
    [{ urls: ['github.com/o/r', 'https://mirror.test/o/r'], path: '' }, false],
    [{ directory: '/g/checkout/registry' }, false],
  ])('tells whether it reads the repository %o', (declared, expected) => {
    const git = new OriginRecord({
      registryDirectory: '/g/checkout/registry',
      registryRepository: {
        directory: '/g/checkout',
        urls: ['https://github.com/o/r', 'https://mirror.test/o/r'],
      },
    });

    expect(git.reads(declared)).toBe(expected);
  });

  it('reads a repository which is the registry as a whole', () => {
    const git = new OriginRecord({
      registryDirectory: '/g/checkout',
      registryRepository: { directory: '/g/checkout/', urls: ['https://github.com/o/r'] },
    });

    expect(git.reads({ urls: ['github.com/o/r'], path: '' })).toBe(true);
    expect(git.reads({ urls: ['github.com/o/r'], path: 'registry' })).toBe(false);
  });

  it('takes a name folder as the project when there is no registry', () => {
    const alone = new OriginRecord({ projectRoot: '/p' });

    expect(alone.of('/p/@core/a.prs')).toEqual({ kind: 'local', path: '@core/a.prs' });
    expect(alone.of('/q/@core/a.prs')).toBeUndefined();
  });

  it('knows the files of a project at the root of the disk', () => {
    const root = new OriginRecord({ projectRoot: '/' });

    expect(root.of('/skills/a.prs')).toEqual({ kind: 'local', path: 'skills/a.prs' });
  });

  it('reads no registry without one', () => {
    expect(new OriginRecord().reads({ directory: '/p' })).toBe(false);
  });

  it('reads the paths of a virtual registry', () => {
    const virtual = new OriginRecord({ registryDirectory: '' });

    expect(virtual.of('@core/a.prs')).toEqual({ kind: 'registry', path: '@core/a.prs' });
    expect(virtual.of('project.prs')).toEqual({ kind: 'local', path: 'project.prs' });
    expect(virtual.registries).toEqual({});
  });

  it.each(['/etc/a.prs', 'C:/other/a.prs'])('does not take %s for a virtual file', (file) => {
    expect(new OriginRecord({ registryDirectory: '' }).of(file)).toBeUndefined();
  });
});
