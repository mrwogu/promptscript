import { describe, expect, it } from 'vitest';
import {
  OriginRecord,
  POLICY_SCOPE,
  type FileOrigin,
  type PolicyDefinition,
  type PolicyScope,
  type ScopedPolicy,
} from '@promptscript/core';
import { isFromRegistry, originLabel, patternNames, policyOrigins } from '../registry-match.js';

const fetched = (path: string, ...addresses: string[]): FileOrigin => ({
  kind: 'repository',
  repository: { addresses, path },
});

const company = 'github.com/company/standards';
const scope: PolicyScope = {
  registries: {
    '@company': { url: `https://${company}.git`, fallbackUrl: 'https://mirror.test/standards' },
    '@nested': { url: 'https://github.com/company/monorepo', root: '/packages/prs/' },
  },
};

describe('isFromRegistry', () => {
  it.each([
    ['@company', [company], true],
    ['@company', ['mirror.test/standards'], true],
    ['@company', [company, 'mirror.test/standards'], true],
    ['@company', ['github.com/other/standards'], false],
    ['@company', [company, 'github.com/other/standards'], false],
    ['@unknown', [company], false],
    [company, [company], true],
    ['git@github.com:company/standards.git', [company], true],
    ['https://user:secret@GitHub.com/company/standards.git?ref=1', [company], true],
    [company, [company, 'mirror.test/standards'], true],
    [company, [company, 'github.com/other/standards'], false],
    ['github.com/company', [company], false],
  ])('reads %s for a file from %s as %s', (entry, addresses, expected) => {
    expect(isFromRegistry(fetched('a.prs', ...addresses), entry, scope)).toBe(expected);
  });

  it('accepts some address where a policy looks for what it protects', () => {
    const origin = fetched('a.prs', company, 'github.com/other/standards');

    expect(isFromRegistry(origin, '@company', scope, 'some')).toBe(true);
  });

  it('never accepts a local file', () => {
    expect(isFromRegistry({ kind: 'local', path: '@company/a.prs' }, '@company', scope)).toBe(
      false
    );
  });

  it.each([
    ['@core', {}, true],
    ['@team', {}, false],
    ['@core', { registryRepointed: true }, false],
    [company, {}, false],
  ])('reads %s for a folder of the configured registry with %o as %s', (entry, extra, expected) => {
    const origin: FileOrigin = { kind: 'registry', path: '@core/a.prs' };

    expect(isFromRegistry(origin, entry, { registries: {}, ...extra })).toBe(expected);
  });

  it('gives a name which the config defines as an alias to the alias only', () => {
    const origin: FileOrigin = { kind: 'registry', path: '@company/a.prs' };

    expect(isFromRegistry(origin, '@company', scope)).toBe(false);
  });
});

describe('patternNames', () => {
  it('names a file of a repository by its address and by each alias which covers it', () => {
    const origin = fetched('packages/prs/core/lint.prs', 'github.com/company/monorepo');

    expect(patternNames(origin, scope, 'every')).toEqual([
      'github.com/company/monorepo/packages/prs/core/lint.prs',
      '@nested/core/lint.prs',
    ]);
  });

  it('keeps the path of a file outside the root of an alias', () => {
    const origin = fetched('docs/lint.prs', 'github.com/company/monorepo');

    expect(patternNames(origin, scope, 'every')).toContain('@nested/docs/lint.prs');
  });

  it('names a file of a Git registry by its folder and its address', () => {
    const origin: FileOrigin = {
      kind: 'registry',
      path: '@core/a.prs',
      repository: { addresses: ['github.com/o/r'], path: 'registry/@core/a.prs' },
    };

    expect(patternNames(origin, scope, 'every')).toEqual([
      '@core/a.prs',
      'github.com/o/r/registry/@core/a.prs',
    ]);
  });

  it.each([
    ['skills/a.prs', ['skills/a.prs']],
    ['@core/a.prs', []],
  ])('names the local file %s as %o', (path, names) => {
    expect(patternNames({ kind: 'local', path }, scope, 'some')).toEqual(names);
  });
});

describe('originLabel', () => {
  it.each<[FileOrigin, string]>([
    [fetched('a.prs', company, 'mirror.test/standards'), `${company}, mirror.test/standards`],
    [{ kind: 'registry', path: '@core/a.prs' }, '@core'],
    [{ kind: 'local', path: 'a.prs' }, 'a.prs'],
  ])('labels %o', (origin, label) => {
    expect(originLabel(origin)).toBe(label);
  });
});

describe('policyOrigins', () => {
  const policy: PolicyDefinition = {
    name: 'approved',
    kind: 'registry-allowlist',
    severity: 'error',
    allowed: ['@company'],
  };
  const record = new OriginRecord({ registries: scope.registries });

  it('takes the aliases of the effective config for a policy of the project', () => {
    expect(policyOrigins(policy, record).scope.registries).toBe(scope.registries);
  });

  it('takes the scope which the declaring config set on the policy', () => {
    const declared = { registries: {} };
    const scoped: PolicyDefinition & ScopedPolicy = { ...policy, [POLICY_SCOPE]: declared };

    expect(policyOrigins(scoped, record).scope).toBe(declared);
  });
});
