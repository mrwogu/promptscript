import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  countReusedFile,
  makeOnce,
  readBytesToHash,
  readSourceBytes,
  runWithEditorLimits,
} from '../editor-limits.js';
import { lowerLimits } from './lower-limits.js';

describe('the limits for the bytes of an editor', () => {
  const SIZE = 1000;
  let folder: string;
  let files: string[];

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'prs-editor-limits-'));
    files = Array.from({ length: 6 }, (_, index) => join(folder, `f${index}`));
    for (const file of files) writeFileSync(file, 'x'.repeat(SIZE));
  });
  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(folder, { recursive: true, force: true });
  });

  it('should stop files which are read at the same time before their read', async () => {
    lowerLimits({ totalBytes: 3 * SIZE });
    const alloc = vi.spyOn(Buffer, 'alloc');

    const run = runWithEditorLimits(() => Promise.all(files.map((file) => readSourceBytes(file))));
    await expect(run).rejects.toThrow('more than 3000 bytes to read');
    // The other reads go on after the first error
    await vi.waitFor(() => expect(alloc).toHaveBeenCalledTimes(3));

    expect(alloc.mock.calls.map(([size]) => size)).toEqual([SIZE, SIZE, SIZE]);
  });

  it('should have a limit of its own for the files which are only hashed', async () => {
    lowerLimits({ totalBytes: SIZE, fileBytes: SIZE / 2, hashedBytes: 2 * SIZE });
    const hash = (count: number): Promise<void> =>
      runWithEditorLimits(async () => {
        for (const file of files.slice(0, count)) await readBytesToHash(file);
      });

    await expect(hash(2)).resolves.toBeUndefined();
    await expect(hash(3)).rejects.toThrow('more than 2000 bytes in vendored copies');
  });

  it('should make a thing once in a call, and each time for prs', async () => {
    const hash = vi.fn(async () => 'sha256-x');
    const twice = (): Promise<string[]> =>
      Promise.all([makeOnce(folder, hash), makeOnce(folder, hash)]);

    await runWithEditorLimits(twice);
    await runWithEditorLimits(twice);
    expect(hash).toHaveBeenCalledTimes(2);

    await twice();
    expect(hash).toHaveBeenCalledTimes(4);
  });

  it('should not limit prs', async () => {
    lowerLimits({ totalBytes: 1, fileBytes: 1, hashedBytes: 1, files: 1, uses: 1 });
    countReusedFile(0, { files: 5, levels: 0 });

    const contents = await Promise.all([readSourceBytes(files[0]!), readBytesToHash(files[0]!)]);

    expect(contents.map(({ length }) => length)).toEqual([SIZE, SIZE]);
  });
});
