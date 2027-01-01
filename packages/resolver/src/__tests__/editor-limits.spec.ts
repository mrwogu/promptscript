import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readBytesToHash, readSourceBytes, runWithEditorLimits } from '../editor-limits.js';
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

  it('should count a file once when it is read again for a hash', async () => {
    lowerLimits({ totalBytes: 2 * SIZE, fileBytes: SIZE / 2 });
    const [first, second, third] = files as [string, string, string];

    const again = await runWithEditorLimits(async () => {
      await readBytesToHash(first);
      await readBytesToHash(second);
      return readBytesToHash(first);
    });
    const tooMuch = runWithEditorLimits(async () => {
      for (const file of [first, second, third]) await readBytesToHash(file);
    });

    expect(again.length).toBe(SIZE);
    await expect(tooMuch).rejects.toThrow('bytes to read');
  });

  it('should not limit prs', async () => {
    lowerLimits({ totalBytes: 1, fileBytes: 1 });

    const contents = await Promise.all([readSourceBytes(files[0]!), readBytesToHash(files[0]!)]);

    expect(contents.map(({ length }) => length)).toEqual([SIZE, SIZE]);
  });
});
