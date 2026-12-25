import { describe, expect, it } from 'vitest';
import { OriginRecord, repositoryAddress } from '../file-origin.js';

describe('repositoryAddress', () => {
  it.each([
    'https://github.com/company/standards',
    'https://github.com/company/standards.git',
    'https://token@GitHub.com:443/company/standards.git/',
    'https://user:p%40ss@github.com/company/standards?access=1#main',
    'ssh://git@github.com:22/company/standards.git',
    'git@github.com:company/standards.git',
    'github.com:company/standards',
    'github.com/company/standards',
    '  github.com/company/standards  ',
  ])('gives %s one spelling', (url) => {
    expect(repositoryAddress(url)).toBe('github.com/company/standards');
  });

  it.each([
    ['https://host.test:8443/o/r', 'host.test:8443/o/r'],
    ['file:///tmp/repo.git', '/tmp/repo'],
    ['https://host.test', 'host.test'],
  ])('keeps what tells %s apart', (url, address) => {
    expect(repositoryAddress(url)).toBe(address);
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
      registryRepository: { directory: '/g/checkout', url: 'https://github.com/o/r' },
    });

    expect(git.of('/g/checkout/registry/@core/a.prs')).toEqual({
      kind: 'registry',
      path: '@core/a.prs',
      repository: { addresses: ['github.com/o/r'], path: 'registry/@core/a.prs' },
    });
  });

  it('reads the paths of a virtual registry', () => {
    const virtual = new OriginRecord({ registryDirectory: '' });

    expect(virtual.of('@core/a.prs')).toEqual({ kind: 'registry', path: '@core/a.prs' });
    expect(virtual.of('project.prs')).toEqual({ kind: 'local', path: 'project.prs' });
    expect(virtual.registries).toEqual({});
  });
});
