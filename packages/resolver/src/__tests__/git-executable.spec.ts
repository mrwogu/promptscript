import { afterEach, describe, expect, it, vi } from 'vitest';
import { ResolveError } from '@promptscript/core';
import { getGitCommand, resolveWindowsGit } from '../git-executable.js';

const originalPlatform = process.platform;

function setPlatform(platform: NodeJS.Platform): void {
  Object.defineProperty(process, 'platform', { value: platform, configurable: true });
}

afterEach(() => {
  setPlatform(originalPlatform);
  vi.unstubAllEnvs();
});

describe('resolveWindowsGit', () => {
  const files = new Set(['C:\\Git\\cmd\\git.exe', 'D:\\tools\\git.com']);
  const exists = (path: string): boolean => files.has(path);

  it('takes the first absolute PATH entry that holds git', () => {
    const path = 'C:\\Windows;"C:\\Git\\cmd";D:\\tools';

    expect(resolveWindowsGit(path, exists)).toBe('C:\\Git\\cmd\\git.exe');
  });

  it('never looks in a relative entry, so the checkout cannot supply git', () => {
    expect(resolveWindowsGit('.;cmd;D:\\tools', exists)).toBe('D:\\tools\\git.com');
    expect(resolveWindowsGit('.;cmd', () => true)).toBeUndefined();
    expect(resolveWindowsGit(undefined, exists)).toBeUndefined();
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
});
