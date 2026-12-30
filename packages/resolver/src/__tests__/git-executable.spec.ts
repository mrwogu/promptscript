import { afterEach, describe, expect, it, vi } from 'vitest';
import { ResolveError } from '@promptscript/core';
import { getGitCommand, resolveWindowsGit, resolveWindowsProgram } from '../git-executable.js';

/** Windows paths that `statSync` reports as files; every other path is missing. */
const installed = vi.hoisted(() => new Set<string>());

vi.mock('node:fs', () => ({
  statSync: (path: string): { isFile: () => boolean } => {
    if (!installed.has(path)) throw new Error('ENOENT');
    return { isFile: () => true };
  },
}));

const originalPlatform = process.platform;

function setPlatform(platform: NodeJS.Platform): void {
  Object.defineProperty(process, 'platform', { value: platform, configurable: true });
}

afterEach(() => {
  setPlatform(originalPlatform);
  vi.unstubAllEnvs();
  installed.clear();
});

describe('resolveWindowsGit', () => {
  const files = new Set(['C:\\Git\\cmd\\git.exe', 'D:\\tools\\git.com']);
  const exists = (path: string): boolean => files.has(path);

  it('takes the first absolute PATH entry that holds git', () => {
    const path = 'C:\\Windows;"C:\\Git\\cmd";D:\\tools';

    expect(resolveWindowsGit(path, exists)).toBe('C:\\Git\\cmd\\git.exe');
  });

  it('skips an entry that depends on the current drive', () => {
    expect(resolveWindowsGit(String.raw`\tools;C:tools`, () => true)).toBeUndefined();
  });

  it('skips a UNC entry without a share', () => {
    expect(resolveWindowsGit(String.raw`\\server;\\server\;//server`, () => true)).toBeUndefined();
  });

  it.each([String.raw`\\server\tools`, 'c:/tools'])(
    'accepts the fully qualified entry %s',
    (entry) => {
      expect(resolveWindowsGit(entry, () => true)).toContain('git.exe');
    }
  );

  it('never looks in a relative entry, so the checkout cannot supply git', () => {
    expect(resolveWindowsGit('.;cmd;D:\\tools', exists)).toBe('D:\\tools\\git.com');
    expect(resolveWindowsGit('.;cmd', () => true)).toBeUndefined();
    expect(resolveWindowsGit(undefined, exists)).toBeUndefined();
  });
});

describe('resolveWindowsProgram', () => {
  const files = new Set([
    'less.exe',
    'bin\\less.exe',
    'C:\\Tools\\less.exe',
    'C:\\Tools\\more.com',
  ]);
  const find = (name: string, path?: string): string | undefined =>
    resolveWindowsProgram(name, path, (file) => files.has(file));

  it.each([
    ['less', 'C:\\Tools\\less.exe'],
    ['less.exe', 'C:\\Tools\\less.exe'],
    ['more', 'C:\\Tools\\more.com'],
    ['less.cmd', undefined],
    ['most', undefined],
  ])('looks for %s in the absolute PATH entries', (name, expected) => {
    expect(find(name, '.;bin;C:\\Tools')).toBe(expected);
  });

  it('finds nothing without an absolute PATH entry', () => {
    expect(find('less', '.;bin;')).toBeUndefined();
    expect(find('less')).toBeUndefined();
  });
});

describe('getGitCommand', () => {
  it('is git from PATH outside Windows', () => {
    setPlatform('linux');

    expect(getGitCommand()).toBe('git');
  });

  it('refuses a Windows PATH with no absolute entry that holds git', () => {
    setPlatform('win32');
    vi.stubEnv('PATH', '.;bin');

    expect(() => getGitCommand()).toThrow(ResolveError);
    expect(() => getGitCommand()).toThrow('git was not found in any absolute PATH entry.');
  });

  it('returns the absolute path on Windows and looks again when PATH changes', () => {
    const first = String.raw`C:\Git\cmd\git.exe`;
    const second = String.raw`D:\Git\cmd\git.exe`;
    installed.add(first).add(second);
    setPlatform('win32');

    vi.stubEnv('PATH', String.raw`C:\empty;C:\Git\cmd`);
    expect(getGitCommand()).toBe(first);
    installed.delete(first);
    expect(getGitCommand()).toBe(first);
    vi.stubEnv('PATH', String.raw`D:\Git\cmd`);
    expect(getGitCommand()).toBe(second);
  });
});
