import { chmod, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isExecutableBitDrift } from '../file-mode.js';

describe.skipIf(process.platform === 'win32')('isExecutableBitDrift', () => {
  let directory: string;
  let script: string;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'promptscript-mode-'));
    script = join(directory, 'run.sh');
    await writeFile(script, 'echo hi\n');
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await rm(directory, { recursive: true, force: true });
  });

  it.each([
    [0o755, 0o644, true],
    [0o644, 0o755, true],
    [0o755, 0o775, false],
    [0o755, 0o700, false],
    [0o755, 0o654, false],
    [0o644, 0o664, false],
    [0o644, 0o600, false],
  ])('compares wanted %o with present %o', async (wanted, present, drift) => {
    await chmod(script, present);

    expect(isExecutableBitDrift(wanted, script)).toBe(drift);
  });

  it('ignores an output without a mode', () => {
    expect(isExecutableBitDrift(undefined, script)).toBe(false);
  });

  it('ignores a missing file and a symbolic link', async () => {
    const link = join(directory, 'link.sh');
    await symlink(script, link);

    expect(isExecutableBitDrift(0o755, join(directory, 'missing.sh'))).toBe(false);
    expect(isExecutableBitDrift(0o755, link)).toBe(false);
  });

  it('ignores the mode on Windows', () => {
    vi.spyOn(process, 'platform', 'get').mockReturnValue('win32');

    expect(isExecutableBitDrift(0o755, script)).toBe(false);
  });
});
