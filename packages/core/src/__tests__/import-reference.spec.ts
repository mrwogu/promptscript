import { describe, expect, it } from 'vitest';
import { assertVersionPlace, splitImportVersion } from '../import-reference.js';

describe('splitImportVersion', () => {
  it.each([
    ['@company/base', '@company/base', undefined],
    ['@company/@org/base', '@company/@org/base', undefined],
    ['@company/@org/base@1.2.0', '@company/@org/base', '1.2.0'],
    ['@company/base@feature/x', '@company/base', 'feature/x'],
    ['@company/base@user/x@fix', '@company/base', 'user/x@fix'],
    ['@company/base@dep/@org/x', '@company/base', 'dep/@org/x'],
    ['@a/b/@scope/pkg@1.2.3', '@a/b/@scope/pkg', '1.2.3'],
    ['@company@1.2.0', '@company', '1.2.0'],
    ['@company/base@', '@company/base', ''],
    ['github.com/acme/repo/skills/x@feature/x', 'github.com/acme/repo/skills/x', 'feature/x'],
    ['github.com/acme/repo@feature/x', 'github.com/acme/repo', 'feature/x'],
    ['git@github.com:acme/repo', 'git@github.com:acme/repo', undefined],
    ['git@github.com:acme/repo/x@v1', 'git@github.com:acme/repo/x', 'v1'],
    ['https://user:pw@host.example/o/r', 'https://user:pw@host.example/o/r', undefined],
    ['https://user@host.example/o/r@main', 'https://user@host.example/o/r', 'main'],
  ])('should split %s', (reference, path, version) => {
    expect(splitImportVersion(reference)).toEqual({ path, version });
  });
});

describe('assertVersionPlace', () => {
  it.each([
    '@company/@1.2.0',
    '@company/@v1.2',
    '@company/@1.x',
    '@company/@^1',
    '@company/@~v1.2',
    '@company/@^1.0',
    'github.com/acme/repo/@1.2.0',
    'git@github.com:acme/repo/@v1.0.0-beta.1',
  ])('should refuse %s', (reference) => {
    expect(() => assertVersionPlace(reference)).toThrow('A version cannot follow "/"');
  });

  it.each([
    '@company/@org/base',
    '@company/base@1.2.0',
    '@company/@2',
    '@company/@2024',
    '@company/@v2',
    '@company/@v2024',
    '@company/@v2-legacy',
    '@company/@1.2-notes',
    '@a/@1.2.0/base',
  ])('should accept %s', (reference) => {
    expect(() => assertVersionPlace(reference)).not.toThrow();
  });
});
