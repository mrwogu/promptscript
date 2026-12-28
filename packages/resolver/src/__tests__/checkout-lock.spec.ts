import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, mkdtemp, open, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { hostname, tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  assertCheckoutLock,
  CheckoutLockedError,
  CheckoutTakenOverError,
  hasLostCheckout,
  waitForCheckout,
  withCheckoutLock,
} from '../checkout-lock.js';
import { folderKey, LOCK_PREFIX } from '../checkout-swap.js';

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return {
    ...actual,
    readFile: vi.fn(actual.readFile),
    open: vi.fn(actual.open),
    rm: vi.fn(actual.rm),
  };
});

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>();
  return { ...actual, readFileSync: vi.fn(actual.readFileSync) };
});

const TIMEOUT = 60_000;

/** The id of a process which has ended. */
const deadPid = (): number => spawnSync(process.execPath, ['-e', '']).pid;

describe('the lock of a checkout', { timeout: 30_000 }, () => {
  let parent: string;
  let checkout: string;
  let file: string;

  beforeEach(async () => {
    parent = await mkdtemp(join(tmpdir(), 'prs-lock-'));
    checkout = join(parent, 'v1');
    file = join(parent, `${LOCK_PREFIX}${folderKey(checkout)}`);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    // Back to the real functions, which restoring does not do for them
    vi.mocked(open).mockReset();
    vi.mocked(readFile).mockReset();
    await rm(parent, { recursive: true, force: true });
  });

  const leaveLock = (pid: number, host = hostname()): Promise<void> =>
    writeFile(file, JSON.stringify({ id: 'other', pid, host }));

  /** Runs which count how many of them change the checkout at the same time. */
  async function countTogether(runs: number, timeout: number): Promise<number> {
    let now = 0;
    let most = 0;
    await Promise.all(
      Array.from({ length: runs }, () =>
        withCheckoutLock(checkout, timeout, async () => {
          most = Math.max(most, ++now);
          await delay(20);
          now--;
        })
      )
    );
    return most;
  }

  it('lets one run change it at a time', async () => {
    expect(await countTogether(5, TIMEOUT)).toBe(1);
    expect(await readdir(parent)).toEqual([]);
  });

  it('goes away after an error, and passes it on', async () => {
    await expect(
      withCheckoutLock(checkout, TIMEOUT, () => Promise.reject(new Error('failed')))
    ).rejects.toThrow('failed');

    expect(await readdir(parent)).toEqual([]);
  });

  it('fails when its file cannot be read', async () => {
    await mkdir(file);
    const change = vi.fn();

    await expect(withCheckoutLock(checkout, TIMEOUT, change)).rejects.toThrow();

    expect(change).not.toHaveBeenCalled();
  });

  it('fails when its file cannot be written', async () => {
    const full = Object.assign(new Error('no space left'), { code: 'ENOSPC' });
    // The file is there already when the write fails
    vi.mocked(open).mockImplementationOnce(async (path, flags) => {
      const handle = await open(path, flags);
      vi.spyOn(handle, 'writeFile').mockRejectedValue(full);
      return handle;
    });
    const change = vi.fn();

    await expect(withCheckoutLock(checkout, TIMEOUT, change)).rejects.toThrow('no space left');

    expect(change).not.toHaveBeenCalled();
    expect(await readdir(parent)).toEqual([]);
  });

  it('does not hold back a change of another checkout', async () => {
    const answer = await withCheckoutLock(checkout, TIMEOUT, () =>
      withCheckoutLock(join(parent, 'v2'), TIMEOUT, async () => 'both')
    );

    expect(answer).toBe('both');
  });

  it('is taken over by one run only when its process is gone', async () => {
    await leaveLock(deadPid());

    expect(await countTogether(6, TIMEOUT)).toBe(1);
    expect(await readdir(parent)).toEqual([]);
  });

  it('is taken over when another program has got the id of its process', async () => {
    await leaveLock(process.ppid);

    expect(await countTogether(1, 3500)).toBe(1);
  });

  it('is waited for as long as its run shows that it goes on', async () => {
    const seen: string[] = [];
    const first = withCheckoutLock(checkout, TIMEOUT, async () => {
      await delay(5500);
      seen.push('first');
    });
    await vi.waitFor(() => expect(existsSync(file)).toBe(true));

    await withCheckoutLock(checkout, 3500, async () => {
      seen.push('second');
    });
    await first;

    expect(seen).toEqual(['first', 'second']);
  });

  it.each([
    ['of another computer', () => leaveLock(1, 'another-host')],
    ['which was not written', () => writeFile(file, '')],
    ['with other content', () => writeFile(file, '{}')],
  ])('is taken over when it stays silent: one %s', async (_name, leave) => {
    await leave();
    const startedAt = Date.now();

    expect(await countTogether(3, 4000)).toBe(1);

    expect(Date.now() - startedAt).toBeGreaterThan(3500);
    expect(await readdir(parent)).toEqual([]);
  });

  it.each(['claimer', ''])(
    'is taken over after a run which was killed at it (%j)',
    async (text) => {
      await leaveLock(deadPid());
      const { mtimeNs } = await stat(file, { bigint: true });
      const state = `${mtimeNs} ${await readFile(file, 'utf-8')}`;
      const key = createHash('sha256').update(state).digest('hex').slice(0, 8);
      await writeFile(`${file}-${key}`, text);

      expect(await countTogether(3, TIMEOUT)).toBe(1);

      expect(await readdir(parent)).toEqual([]);
    }
  );

  it('is named in the error when its run goes on without an end', async () => {
    let end = (): void => undefined;
    const hanging = withCheckoutLock(
      checkout,
      TIMEOUT,
      () => new Promise<void>((resolve) => (end = resolve))
    );
    await vi.waitFor(() => expect(existsSync(file)).toBe(true));
    const change = vi.fn();

    for (const wait of [
      () => withCheckoutLock(checkout, 100, change),
      () => waitForCheckout(checkout, 100),
    ]) {
      const error: unknown = await wait().catch((e: unknown) => e);
      expect(error).toBeInstanceOf(CheckoutLockedError);
      expect(String(error)).toContain(file);
      expect(String(error)).toContain(`process ${process.pid} on ${hostname()}`);
    }
    expect(change).not.toHaveBeenCalled();

    // A long timeout does not matter any more for the same run
    const startedAt = Date.now();
    await expect(withCheckoutLock(checkout, TIMEOUT, change)).rejects.toThrow(CheckoutLockedError);
    expect(Date.now() - startedAt).toBeLessThan(2500);
    end();
    await hanging;
    expect(await readdir(parent)).toEqual([]);
  });

  it.each([
    ['read', readFile, 'EPERM'],
    ['read', readFile, 'EBUSY'],
    ['made', open, 'EPERM'],
    ['removed', rm, 'EBUSY'],
  ])('is tried again when it cannot be %s for a moment', async (_name, refused, code) => {
    await leaveLock(deadPid());
    const error = Object.assign(new Error(code), { code });
    vi.mocked<(...args: never[]) => Promise<unknown>>(refused).mockRejectedValueOnce(error);

    expect(await countTogether(2, TIMEOUT)).toBe(1);
    expect(await readdir(parent)).toEqual([]);
  });

  it('leaves a lock which replaced the dead one after the claim', async () => {
    await leaveLock(deadPid());
    const { open: realOpen, writeFile: realWrite } =
      await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
    const other = JSON.stringify({ id: 'other', pid: process.pid, host: hostname() });
    let replaced = false;
    vi.mocked(open).mockImplementation(async (path, ...rest) => {
      const handle = await realOpen(path, ...rest);
      if (!replaced && String(path).startsWith(`${file}-`)) {
        await realWrite(file, other);
        replaced = true;
      }
      return handle;
    });
    const change = vi.fn(async () => undefined);
    const waiting = withCheckoutLock(checkout, TIMEOUT, change);
    while (!replaced) await delay(100);
    await delay(700);
    expect(await readFile(file, 'utf-8').catch(() => 'gone')).toBe(other);
    expect(change).not.toHaveBeenCalled();
    await rm(file);
    await waiting;
    vi.mocked(open).mockReset();
  });

  it('is given up soon when it is dead and stays refused', async () => {
    await leaveLock(deadPid());
    const { open: realOpen, readFile: realReadFile } =
      await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
    let refusals = 0;
    let isClaimed = false;
    vi.mocked(open).mockImplementation((path, ...rest) => {
      isClaimed ||= String(path).startsWith(`${file}-`);
      return realOpen(path, ...rest);
    });
    vi.mocked(readFile).mockImplementation(((path: string, options: 'utf-8') => {
      if (!isClaimed || path !== file) return realReadFile(path, options);
      refusals++;
      return Promise.reject(Object.assign(new Error('EPERM'), { code: 'EPERM' }));
    }) as typeof readFile);

    const change = vi.fn();
    await expect(withCheckoutLock(checkout, TIMEOUT, change)).rejects.toThrow('EPERM');

    expect(refusals).toBe(11);
    expect(change).not.toHaveBeenCalled();
    expect(await readdir(parent)).toEqual([basename(file)]);
  });

  it('leaves the lock of another run when its own cannot be created', async () => {
    await leaveLock(process.pid);
    vi.mocked(open).mockRejectedValueOnce(Object.assign(new Error('too many'), { code: 'EMFILE' }));

    await expect(withCheckoutLock(checkout, TIMEOUT, vi.fn())).rejects.toThrow('too many');

    expect(existsSync(file)).toBe(true);
  });

  it.each([
    ['has taken it over', () => leaveLock(1)],
    ['has removed it', () => rm(file)],
  ])('is lost when another run %s', async (_name, takeOver) => {
    await withCheckoutLock(checkout, TIMEOUT, async () => {
      expect(hasLostCheckout(checkout)).toBe(false);
      expect(() => assertCheckoutLock(checkout)).not.toThrow();

      await takeOver();

      expect(hasLostCheckout(checkout)).toBe(true);
      expect(() => assertCheckoutLock(checkout)).toThrow('was stopped for too long');
    });
  });

  it.each([
    ['has taken it over', () => leaveLock(1)],
    ['has removed it', () => rm(file)],
  ])('explains the error of a change when another run %s', async (_name, takeOver) => {
    const cause = new Error('spawn git ENOENT');

    const error: unknown = await withCheckoutLock(checkout, TIMEOUT, async () => {
      await takeOver();
      throw cause;
    }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(CheckoutTakenOverError);
    expect(String(error)).toContain('was stopped for too long');
    expect((error as Error).cause).toBe(cause);
  });

  it('is reported as lost only once when the change has noticed it', async () => {
    const error: unknown = await withCheckoutLock(checkout, TIMEOUT, async () => {
      await leaveLock(1);
      assertCheckoutLock(checkout);
    }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(CheckoutTakenOverError);
    expect((error as Error).cause).toBeUndefined();
  });

  it('is not removed by a run which has lost it', async () => {
    await withCheckoutLock(checkout, TIMEOUT, () => leaveLock(1));

    expect(await readFile(file, 'utf-8')).toContain('other');
  });

  it('is not removed when it cannot be read', async () => {
    await withCheckoutLock(checkout, TIMEOUT, async () => {
      vi.mocked(readFileSync).mockImplementationOnce(() => {
        throw Object.assign(new Error('EACCES'), { code: 'EACCES' });
      });
    });

    expect(existsSync(file)).toBe(true);
  });

  it('is waited for by a reader, until it is gone or dead', async () => {
    await waitForCheckout(checkout, TIMEOUT);
    let isDone = false;
    const change = withCheckoutLock(checkout, TIMEOUT, async () => {
      await delay(300);
      isDone = true;
    });
    await vi.waitFor(() => expect(existsSync(file)).toBe(true));

    await waitForCheckout(checkout, TIMEOUT);
    expect(isDone).toBe(true);
    await change;

    await leaveLock(deadPid());
    await waitForCheckout(checkout, TIMEOUT);
    expect(existsSync(file)).toBe(true);

    // The same dead lock costs the wait only once
    const startedAt = Date.now();
    await waitForCheckout(checkout, TIMEOUT);
    expect(Date.now() - startedAt).toBeLessThan(1000);
  });

  it('goes away when a signal ends the process', async () => {
    const kill = vi.spyOn(process, 'kill').mockReturnValue(true);
    const others = process.listeners('SIGHUP');
    process.removeAllListeners('SIGHUP');

    const change = withCheckoutLock(checkout, TIMEOUT, async () => {
      process.emit('SIGHUP', 'SIGHUP');
      expect(existsSync(file)).toBe(false);
      throw new Error('aborted');
    });

    await expect(change).rejects.toThrow('aborted');

    expect(kill).toHaveBeenCalledWith(process.pid, 'SIGHUP');
    expect(process.listenerCount('SIGHUP')).toBe(0);
    for (const other of others) process.on('SIGHUP', other);
  });
});
