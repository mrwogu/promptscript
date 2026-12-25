import { afterEach, describe, expect, it, vi } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { delimiter, resolve } from 'node:path';
import { createPager } from '../pager.js';

vi.mock('node:child_process', () => ({
  spawn: vi.fn(),
  // Loaded, but never run, by the resolver package
  execFile: vi.fn(),
}));

describe('Pager', () => {
  const originalIsTty = process.stdout.isTTY;

  afterEach(() => {
    vi.unstubAllEnvs();
    process.stdout.isTTY = originalIsTty;
  });

  it('looks for the pager in the absolute PATH entries only', async () => {
    const absolute = resolve('/usr/bin');
    vi.stubEnv('PATH', ['.', absolute, ''].join(delimiter));
    vi.stubEnv('PAGER', 'less');
    process.stdout.isTTY = true;
    const write = vi.fn();
    const child = Object.assign(new EventEmitter(), {
      stdin: { write, end: () => child.emit('close') },
    });
    vi.mocked(spawn).mockReturnValue(child as unknown as ChildProcess);
    const pager = createPager();
    pager.write('line');

    await pager.flush();

    expect(write).toHaveBeenCalledWith('line');
    const [command, , options] = vi.mocked(spawn).mock.calls[0]!;
    expect(command).toBe('less');
    expect(options.env!['PATH']).toBe(absolute);
  });
});
