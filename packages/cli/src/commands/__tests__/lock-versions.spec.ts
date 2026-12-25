import { describe, expect, it, vi } from 'vitest';
import { chooseVersion, NoFittingVersionError, versionSignature } from '../lock-versions.js';

const REPO = 'https://git.example.com/org/repo';

const resolveTo = (version: string): ReturnType<typeof vi.fn<() => Promise<{ version: string }>>> =>
  vi.fn<() => Promise<{ version: string }>>().mockResolvedValue({ version });

describe('versionSignature', () => {
  it('ignores the order, repeats, unversioned requests and the file which asks', () => {
    const first = versionSignature([
      { version: 'v2.0.0' },
      { version: 'v1.0.0', from: 'a.prs' },
      { version: 'latest' },
    ]);

    const second = versionSignature([
      { version: 'v1.0.0', from: 'b.prs' },
      { version: 'v2.0.0' },
      { version: 'v2.0.0' },
    ]);

    expect(first).toBe(second);
  });

  it('differs when the project asks instead of a file', () => {
    const file = versionSignature([{ version: 'v1.0.0', from: 'a.prs' }]);

    expect(versionSignature([{ version: 'v1.0.0' }])).not.toBe(file);
  });
});

describe('chooseVersion', () => {
  it('names the file when its only version has no match', async () => {
    const error = new NoFittingVersionError('no match');
    const resolvePin = vi.fn<() => Promise<{ version: string }>>().mockRejectedValue(error);

    const chosen = chooseVersion(REPO, [{ version: '^9.0.0', from: 'a.prs' }], resolvePin);

    await expect(chosen).rejects.toThrow('no match. a.prs asks for ^9.0.0.');
    await expect(chosen).rejects.toBeInstanceOf(NoFittingVersionError);
  });

  it('asks for latest when no statement names a version', async () => {
    const resolvePin = resolveTo('latest');

    await chooseVersion(REPO, [{ version: 'latest', from: 'a.prs' }], resolvePin);

    expect(resolvePin).toHaveBeenCalledWith(['latest']);
  });

  it('takes the version of the project over that of a file', async () => {
    const resolvePin = resolveTo('stable');

    const chosen = await chooseVersion(
      REPO,
      [{ version: 'stable' }, { version: 'v1.0.0', from: 'a.prs' }],
      resolvePin
    );

    expect(resolvePin).toHaveBeenCalledWith(['stable']);
    expect(chosen.overridden).toEqual([{ version: 'v1.0.0', from: 'a.prs' }]);
  });

  it('does not report a range of a file which the pin meets', async () => {
    const chosen = await chooseVersion(
      REPO,
      [{ version: 'main' }, { version: 'main', from: 'a.prs' }, { version: '^1.0.0', from: 'b' }],
      resolveTo('v1.2.0')
    );

    expect(chosen.overridden).toEqual([{ version: 'main', from: 'a.prs' }]);
  });

  it('falls back to the range of the project when no version meets all ranges', async () => {
    const resolvePin = vi
      .fn<(versions: string[]) => Promise<{ version: string }>>()
      .mockRejectedValueOnce(new NoFittingVersionError('no match'))
      .mockResolvedValue({ version: 'v2.0.0' });

    const chosen = await chooseVersion(
      REPO,
      [{ version: '^2.0.0' }, { version: '^1.0.0', from: 'a.prs' }],
      resolvePin
    );

    expect(resolvePin).toHaveBeenLastCalledWith(['^2.0.0']);
    expect(chosen.overridden).toEqual([{ version: '^1.0.0', from: 'a.prs' }]);
  });

  it('keeps the error of the remote when the files ask for one version', async () => {
    const resolvePin = vi.fn().mockRejectedValue(new Error('unreachable'));

    await expect(
      chooseVersion(REPO, [{ version: 'v1.0.0', from: 'a.prs' }], resolvePin)
    ).rejects.toThrow('unreachable');
  });

  it('does not fall back to the range of the project when the remote fails', async () => {
    const resolvePin = vi.fn().mockRejectedValue(new Error('unreachable'));

    await expect(
      chooseVersion(REPO, [{ version: '^2.0.0' }, { version: '^1.0.0', from: 'a.prs' }], resolvePin)
    ).rejects.toThrow('unreachable');
    expect(resolvePin).toHaveBeenCalledTimes(1);
  });

  it('names the files of the project when their versions do not fit', async () => {
    const resolvePin = vi.fn().mockRejectedValue(new NoFittingVersionError('no match'));

    await expect(
      chooseVersion(
        REPO,
        [
          { version: 'v1.0.0', at: 'a.prs' },
          { version: 'v2.0.0', at: 'b.prs' },
        ],
        resolvePin
      )
    ).rejects.toThrow('a.prs asks for v1.0.0, b.prs asks for v2.0.0');
  });
});
