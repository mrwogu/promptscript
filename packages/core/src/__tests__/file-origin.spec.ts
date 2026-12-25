import { describe, expect, it } from 'vitest';
import {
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

describe('OriginRecord', () => {
  const record = new OriginRecord({
    projectRoot: '/srv/@acme/project',
    registryDirectory: '/srv/@acme/project/registry/',
    fetchedDirectories: ['/home/u/cache', '/srv/@acme/project/.promptscript/vendor'],
  });
  record.addRepository('/home/u/cache/repo/v1', ['https://github.com/o/r.git']);

  it.each([
    ['/srv/@acme/project/.promptscript/a.prs', { kind: 'local', path: '.promptscript/a.prs' }],
    ['/srv/@acme/shared/a.prs', { kind: 'local', path: '../shared/a.prs' }],
    ['/srv/@acme/project/registry/@core/a.prs', { kind: 'registry', path: '@core/a.prs' }],
    ['/srv/@acme/project/registry/a.prs', { kind: 'local', path: 'registry/a.prs' }],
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

  it('reads no registry without one', () => {
    expect(new OriginRecord().reads({ directory: '/p' })).toBe(false);
  });

  it('reads the paths of a virtual registry', () => {
    const virtual = new OriginRecord({ registryDirectory: '' });

    expect(virtual.of('@core/a.prs')).toEqual({ kind: 'registry', path: '@core/a.prs' });
    expect(virtual.of('project.prs')).toEqual({ kind: 'local', path: 'project.prs' });
    expect(virtual.registries).toEqual({});
  });
});
