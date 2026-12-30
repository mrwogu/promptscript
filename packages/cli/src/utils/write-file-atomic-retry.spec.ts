import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { writeFileAtomic } from './write-file-atomic.js';

/** The errors of the next renames, how many ran, and whether lstat fails. */
const disk = vi.hoisted(() => ({
  codes: [] as string[],
  renames: 0,
  isUnreadable: false,
}));

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>();
  return {
    ...actual,
    renameSync: (from: string, to: string) => {
      disk.renames += 1;
      const code = disk.codes.shift();
      if (code !== undefined) throw Object.assign(new Error(`${code}: rename`), { code });
      actual.renameSync(from, to);
    },
    lstatSync: (...args: Parameters<typeof actual.lstatSync>) => {
      if (disk.isUnreadable) throw Object.assign(new Error('EPERM: lstat'), { code: 'EPERM' });
      return actual.lstatSync(...args);
    },
  };
});

describe('writeFileAtomic when the rename is refused', () => {
  const platform = process.platform;
  const setPlatform = (value: string): void => {
    Object.defineProperty(process, 'platform', { value, configurable: true });
  };
  let dir: string;
  let file: string;
  let pauses: number[];
  let duringPause: () => void;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'prs-atomic-retry-'));
    file = join(dir, 'a.json');
    writeFileSync(file, 'old');
    Object.assign(disk, { codes: [], renames: 0, isUnreadable: false });
    pauses = [];
    duringPause = () => undefined;
    vi.spyOn(Atomics, 'wait').mockImplementation((...args: unknown[]) => {
      pauses.push(Number(args[3]));
      duringPause();
      return 'timed-out';
    });
    setPlatform('win32');
  });

  afterEach(() => {
    setPlatform(platform);
    vi.restoreAllMocks();
    rmSync(dir, { recursive: true, force: true });
  });

  it.each(['EPERM', 'EACCES', 'EBUSY'])('tries again after %s on Windows', (code) => {
    disk.codes = [code, code];

    expect(writeFileAtomic(file, 'new', 0o644)).toBe(true);

    expect(readFileSync(file, 'utf-8')).toBe('new');
    expect(pauses).toEqual([50, 100]);
    expect(readdirSync(dir)).toEqual(['a.json']);
  });

  it('creates a file which is not there yet after a refused rename', () => {
    unlinkSync(file);
    disk.codes = ['EPERM'];

    expect(writeFileAtomic(file, 'new', 0o644)).toBe(true);

    expect(readFileSync(file, 'utf-8')).toBe('new');
  });

  it('gives the error of the rename after the last try and leaves no temporary file', () => {
    disk.codes = Array.from({ length: 10 }, () => 'EPERM');

    expect(() => writeFileAtomic(file, 'new', 0o644)).toThrow(
      expect.objectContaining({ code: 'EPERM', message: 'EPERM: rename' })
    );

    expect(disk.renames).toBe(6);
    expect(pauses).toEqual([50, 100, 200, 300, 400]);
    expect(readFileSync(file, 'utf-8')).toBe('old');
    expect(readdirSync(dir)).toEqual(['a.json']);
  });

  it.each([
    ['linux', 'EPERM'],
    ['darwin', 'EBUSY'],
    ['win32', 'ENOSPC'],
  ])('does not try again on %s after %s', (system, code) => {
    setPlatform(system);
    disk.codes = [code];

    expect(() => writeFileAtomic(file, 'new', 0o644)).toThrow(expect.objectContaining({ code }));

    expect(disk.renames).toBe(1);
    expect(pauses).toEqual([]);
    expect(readdirSync(dir)).toEqual(['a.json']);
  });

  it('asks the caller again before each try', () => {
    disk.codes = ['EPERM'];
    duringPause = () => writeFileSync(file, 'from another run');

    const isWritten = writeFileAtomic(
      file,
      'new',
      0o644,
      () => readFileSync(file, 'utf-8') === 'old'
    );

    expect(isWritten).toBe(false);
    expect(disk.renames).toBe(1);
    expect(readFileSync(file, 'utf-8')).toBe('from another run');
    expect(readdirSync(dir)).toEqual(['a.json']);
  });

  it('keeps a file which was saved during a pause', () => {
    disk.codes = ['EPERM'];
    duringPause = () => writeFileSync(file, 'saved in an editor');

    expect(() => writeFileAtomic(file, 'new', 0o644)).toThrow('EPERM: rename');

    expect(readFileSync(file, 'utf-8')).toBe('saved in an editor');
    expect(readdirSync(dir)).toEqual(['a.json']);
  });

  it('does not replace a link which came during a pause', () => {
    disk.codes = ['EPERM'];
    const other = join(dir, 'other.json');
    writeFileSync(other, 'old');
    duringPause = () => {
      unlinkSync(file);
      symlinkSync(other, file);
    };

    expect(() => writeFileAtomic(file, 'new', 0o644)).toThrow('EPERM: rename');

    expect(readFileSync(other, 'utf-8')).toBe('old');
    expect(readdirSync(dir).sort()).toEqual(['a.json', 'other.json']);
  });

  it('gives up when it cannot see whether the file changed', () => {
    disk.codes = ['EPERM'];
    disk.isUnreadable = true;

    expect(() => writeFileAtomic(file, 'new', 0o644)).toThrow('EPERM: rename');

    expect(disk.renames).toBe(1);
    expect(readFileSync(file, 'utf-8')).toBe('old');
  });
});
