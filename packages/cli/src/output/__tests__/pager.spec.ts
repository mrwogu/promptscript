import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { statSync } from 'node:fs';
import { delimiter, resolve } from 'node:path';
import { createPager } from '../pager.js';

vi.mock('node:child_process', () => ({
  spawn: vi.fn(),
  // Loaded, but never run, by the resolver package
  execFile: vi.fn(),
}));

vi.mock('node:fs', async (importOriginal) => {
  const original = await importOriginal<typeof import('node:fs')>();
  return { ...original, statSync: vi.fn(original.statSync) };
});

/** The PATH of an environment. Windows can name the variable `Path`. */
const pathOf = (env: NodeJS.ProcessEnv | undefined): string | undefined =>
  Object.entries(env ?? {}).find(([name]) => name.toUpperCase() === 'PATH')?.[1];

describe('Pager', () => {
  const originalIsTty = process.stdout.isTTY;
  const originalPlatform = process.platform;
  const write = vi.fn();

  const flush = async (): Promise<void> => {
    const pager = createPager();
    pager.write('line');
    await pager.flush();
  };

  beforeEach(() => {
    vi.mocked(spawn).mockReset();
    write.mockReset();
    process.stdout.isTTY = true;
    const child = Object.assign(new EventEmitter(), {
      stdin: { write, end: () => child.emit('close') },
    });
    vi.mocked(spawn).mockReturnValue(child as unknown as ChildProcess);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    process.stdout.isTTY = originalIsTty;
    Object.defineProperty(process, 'platform', { value: originalPlatform, configurable: true });
  });

  it.skipIf(process.platform === 'win32')(
    'looks for the pager in the absolute PATH entries only',
    async () => {
      const absolute = resolve('/usr/bin');
      vi.stubEnv('PATH', ['.', absolute, ''].join(delimiter));
      vi.stubEnv('PAGER', 'less');

      await flush();

      expect(write).toHaveBeenCalledWith('line');
      const [command, , options] = vi.mocked(spawn).mock.calls[0]!;
      expect(command).toBe('less');
      expect(pathOf(options.env)).toBe(absolute);
    }
  );

  describe('on Windows', () => {
    const useFiles = (...files: string[]): void => {
      vi.mocked(statSync).mockImplementation(((path: string) => ({
        isFile: () => files.includes(path),
      })) as unknown as typeof statSync);
    };

    beforeEach(() => {
      Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
      vi.stubEnv('PATH', String.raw`.;;\tools;C:\Tools`);
    });

    it.each([
      [undefined, String.raw`C:\Tools\less.exe`, ['-R']],
      ['less -F', String.raw`C:\Tools\less.exe`, ['-F', '-R']],
      ['more.com', String.raw`C:\Tools\more.com`, []],
      [String.raw`D:\own\less.exe -F`, String.raw`D:\own\less.exe`, ['-F']],
    ])('starts the pager %s by its path', async (pager, program, args) => {
      vi.stubEnv('PAGER', pager);
      useFiles(String.raw`C:\Tools\less.exe`, String.raw`C:\Tools\more.com`);

      await flush();

      expect(spawn).toHaveBeenCalledWith(program, args, expect.any(Object));
    });

    it('prints directly when only the working folder could have the pager', async () => {
      vi.stubEnv('PAGER', 'less');
      useFiles('less.exe', String.raw`\tools\less.exe`);
      const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);

      await flush();

      expect(spawn).not.toHaveBeenCalled();
      expect(log).toHaveBeenCalledWith('line');
    });
  });
});
