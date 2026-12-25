import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { delimiter, resolve } from 'node:path';
import { copyToClipboard } from '../clipboard.js';
import { execFileSync } from 'node:child_process';

vi.mock('node:child_process', () => ({
  execFileSync: vi.fn(),
  // Loaded, but never run, by the resolver package
  execFile: vi.fn(),
  spawn: vi.fn(),
}));

describe('copyToClipboard', () => {
  const originalPlatform = process.platform;

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
    Object.defineProperty(process, 'platform', { value: originalPlatform, configurable: true });
  });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns true on success', () => {
    vi.mocked(execFileSync).mockReturnValue(Buffer.from(''));
    const result = copyToClipboard('hello');
    expect(result).toBe(true);
    expect(execFileSync).toHaveBeenCalled();
  });

  it('returns false when clipboard command fails', () => {
    vi.mocked(execFileSync).mockImplementation(() => {
      throw new Error('command not found');
    });
    const result = copyToClipboard('hello');
    expect(result).toBe(false);
  });

  it('passes text via stdin to the clipboard command', () => {
    vi.mocked(execFileSync).mockReturnValue(Buffer.from(''));
    copyToClipboard('test content');
    expect(execFileSync).toHaveBeenCalledWith(
      expect.any(String),
      expect.any(Array),
      expect.objectContaining({ input: 'test content' })
    );
  });

  it('looks for the command in the absolute PATH entries only', () => {
    const absolute = resolve('/usr/bin');
    vi.stubEnv('PATH', ['.', absolute, ''].join(delimiter));
    vi.mocked(execFileSync).mockReturnValue(Buffer.from(''));

    copyToClipboard('text');

    expect(vi.mocked(execFileSync).mock.calls[0]![2]!.env!['PATH']).toBe(absolute);
  });

  it('names the folder of the command on Windows', async () => {
    Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
    vi.stubEnv('SystemRoot', String.raw`D:\Windows`);
    vi.resetModules();
    const { copyToClipboard: copy } = await import('../clipboard.js');

    copy('text');

    expect(vi.mocked(execFileSync).mock.calls[0]![0]).toBe(
      String.raw`D:\Windows\System32\clip.exe`
    );
  });
});
