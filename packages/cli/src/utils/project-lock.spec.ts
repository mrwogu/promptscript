import { afterEach, describe, expect, it, vi } from 'vitest';
import { existsSync } from 'node:fs';
import { mkdtemp, readdir, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

type Operation = 'open' | 'readFile' | 'rm' | 'rename';

const hooks = vi.hoisted(() => ({
  after: undefined as undefined | ((operation: string, path: string) => Promise<void>),
  rmError: undefined as undefined | Error,
  breakOpenError: undefined as undefined | Error,
}));
const openHook = vi.hoisted(() => ({ failOnce: undefined as undefined | Error }));

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  const done = async <T>(operation: Operation, path: unknown, result: Promise<T>): Promise<T> => {
    const value = await result;
    await hooks.after?.(operation, String(path));
    return value;
  };
  return {
    ...actual,
    open: async (...args: Parameters<typeof actual.open>) => {
      const failure = openHook.failOnce;
      openHook.failOnce = undefined;
      if (failure) throw failure;
      if (hooks.breakOpenError && String(args[0]).endsWith('.break')) throw hooks.breakOpenError;
      return done('open', args[0], actual.open(...args));
    },
    readFile: async (path: string, encoding: BufferEncoding) =>
      done('readFile', path, actual.readFile(path, encoding)),
    rename: async (from: string, to: string) => done('rename', from, actual.rename(from, to)),
    rm: async (...args: Parameters<typeof actual.rm>) => {
      const failure = hooks.rmError;
      if (failure && String(args[0]).endsWith('.lock')) {
        hooks.rmError = undefined;
        throw failure;
      }
      return done('rm', args[0], actual.rm(...args));
    },
  };
});

const { acquireProjectLock, ProjectLockBusyError } = await import('./project-lock.js');

const BUSY = 'Another command is running.';
const DEAD_PID = 2 ** 22 + 12345;
const directories: string[] = [];

async function lockPath(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'promptscript-project-lock-'));
  directories.push(directory);
  return join(directory, 'project.lock');
}

const metadata = (pid: number, acquiredAt: number, token: string): string =>
  JSON.stringify({ acquiredAt, pid, token });

/** Run `act` once, right after the breaker has read the stale lock. */
function afterStaleRead(path: string, act: () => Promise<void>): void {
  hooks.after = async (operation, target) => {
    if (operation !== 'readFile' || target !== path) return;
    hooks.after = undefined;
    await act();
  };
}

afterEach(async () => {
  hooks.after = undefined;
  hooks.rmError = undefined;
  hooks.breakOpenError = undefined;
  openHook.failOnce = undefined;
  for (const directory of directories.splice(0)) {
    await rm(directory, { recursive: true, force: true });
  }
});

describe('acquireProjectLock', () => {
  it('creates the lock and removes it on release', async () => {
    const path = await lockPath();

    const lock = await acquireProjectLock(path, BUSY);
    const held = JSON.parse(await readFile(path, 'utf8')) as { pid: number };
    await lock.release();

    expect(held.pid).toBe(process.pid);
    expect(existsSync(path)).toBe(false);
  });

  it('refuses a lock that a live process holds', async () => {
    const path = await lockPath();
    const lock = await acquireProjectLock(path, BUSY);

    await expect(acquireProjectLock(path, BUSY)).rejects.toThrow(
      expect.objectContaining({ name: 'ProjectLockBusyError', message: BUSY })
    );
    await lock.release();
  });

  it('breaks a lock whose process is gone', async () => {
    const path = await lockPath();
    // A random UUID can hold a short word of hex letters
    await writeFile(path, metadata(DEAD_PID, Date.now(), 'gone-process'));

    const lock = await acquireProjectLock(path, BUSY);

    expect(await readFile(path, 'utf8')).not.toContain('gone-process');
    await lock.release();
  });

  it('breaks a lock older than 30 minutes even when its process looks alive', async () => {
    const path = await lockPath();
    await writeFile(path, metadata(process.pid, Date.now() - 31 * 60 * 1000, 'old'));

    const lock = await acquireProjectLock(path, BUSY);

    expect(await readFile(path, 'utf8')).not.toContain('old');
    await lock.release();
  });

  it('judges a lock without metadata by its age', async () => {
    const path = await lockPath();
    await writeFile(path, 'not json');

    await expect(acquireProjectLock(path, BUSY)).rejects.toBeInstanceOf(ProjectLockBusyError);

    const old = new Date(Date.now() - 31 * 60 * 1000);
    await utimes(path, old, old);
    const lock = await acquireProjectLock(path, BUSY);
    await lock.release();
  });

  it('never gives the lock to a third process while a late breaker runs', async () => {
    const path = await lockPath();
    await writeFile(path, metadata(DEAD_PID, Date.now(), 'dead'));
    let holder: { release(): Promise<void> } | undefined;
    const intruders: unknown[] = [];
    // Process C tries to take the lock after every further step of breaker B.
    const probe = async (): Promise<void> => {
      hooks.after = undefined;
      try {
        intruders.push(await acquireProjectLock(path, BUSY));
      } catch (error) {
        expect(error).toBeInstanceOf(ProjectLockBusyError);
      }
      hooks.after = probe;
    };
    // Process A breaks the stale lock and holds it after B has read it.
    afterStaleRead(path, async () => {
      holder = await acquireProjectLock(path, BUSY);
      hooks.after = probe;
    });

    await expect(acquireProjectLock(path, BUSY)).rejects.toBeInstanceOf(ProjectLockBusyError);
    hooks.after = undefined;

    expect(intruders).toEqual([]);
    await holder?.release();
    expect(existsSync(path)).toBe(false);
  });

  it.each([
    ['with metadata', metadata(process.pid, Date.now(), 'fresh')],
    ['without metadata yet', ''],
  ])('never touches a fresh lock %s that replaced the stale one', async (_name, fresh) => {
    const path = await lockPath();
    await writeFile(path, metadata(DEAD_PID, Date.now(), 'dead'));
    afterStaleRead(path, () => writeFile(path, fresh));

    await expect(acquireProjectLock(path, BUSY)).rejects.toBeInstanceOf(ProjectLockBusyError);
    expect(await readFile(path, 'utf8')).toBe(fresh);
    expect(existsSync(`${path}.break`)).toBe(false);
  });

  it('keeps the stale lock when another process takes over the break file', async () => {
    const path = await lockPath();
    const stale = metadata(DEAD_PID, Date.now(), 'dead');
    const other = metadata(process.pid, Date.now(), 'other-breaker');
    await writeFile(path, stale);
    let reads = 0;
    // The second read of the lock happens while the break file is held.
    hooks.after = async (operation, target) => {
      if (operation !== 'readFile' || target !== path || ++reads !== 2) return;
      hooks.after = undefined;
      await writeFile(`${path}.break`, other);
    };

    await expect(acquireProjectLock(path, BUSY)).rejects.toBeInstanceOf(ProjectLockBusyError);
    expect(await readFile(path, 'utf8')).toBe(stale);
    expect(await readFile(`${path}.break`, 'utf8')).toBe(other);
  });

  it('passes through an error while creating the break file', async () => {
    const path = await lockPath();
    await writeFile(path, metadata(DEAD_PID, Date.now(), 'dead'));
    hooks.breakOpenError = Object.assign(new Error('denied'), { code: 'EACCES' });

    await expect(acquireProjectLock(path, BUSY)).rejects.toMatchObject({ code: 'EACCES' });
  });

  it('reports busy when another process recovers the break file first', async () => {
    const path = await lockPath();
    const stale = metadata(DEAD_PID, Date.now(), 'dead');
    const winner = metadata(process.pid, Date.now(), 'winner');
    await writeFile(path, stale);
    await writeFile(`${path}.break`, metadata(DEAD_PID, Date.now(), 'crashed'));
    hooks.after = async (operation, target) => {
      if (operation !== 'rm' || target !== `${path}.break`) return;
      hooks.after = undefined;
      await writeFile(target, winner);
    };

    await expect(acquireProjectLock(path, BUSY)).rejects.toBeInstanceOf(ProjectLockBusyError);
    expect(await readFile(path, 'utf8')).toBe(stale);
    expect(await readFile(`${path}.break`, 'utf8')).toBe(winner);
  });

  it('takes the lock when the stale one is released before the break', async () => {
    const path = await lockPath();
    await writeFile(path, metadata(DEAD_PID, Date.now(), 'dead'));
    afterStaleRead(path, () => rm(path));

    const lock = await acquireProjectLock(path, BUSY);

    await lock.release();
    expect(existsSync(`${path}.break`)).toBe(false);
  });

  it('leaves a stale lock alone while a live process is breaking it', async () => {
    const path = await lockPath();
    const stale = metadata(DEAD_PID, Date.now(), 'dead');
    const guard = metadata(process.pid, Date.now(), 'breaker');
    await writeFile(path, stale);
    await writeFile(`${path}.break`, guard);

    await expect(acquireProjectLock(path, BUSY)).rejects.toThrow(
      expect.objectContaining({ name: 'ProjectLockBusyError', message: BUSY })
    );
    expect(await readFile(path, 'utf8')).toBe(stale);
    expect(await readFile(`${path}.break`, 'utf8')).toBe(guard);
  });

  it.each([
    ['a process that is gone', metadata(DEAD_PID, Date.now(), 'crashed')],
    ['more than 30 minutes ago', metadata(process.pid, Date.now() - 31 * 60 * 1000, 'hung')],
  ])('recovers a break file left by %s', async (_name, guard) => {
    const path = await lockPath();
    await writeFile(path, metadata(DEAD_PID, Date.now(), 'dead'));
    await writeFile(`${path}.break`, guard);

    const lock = await acquireProjectLock(path, BUSY);

    expect(await readdir(dirname(path))).toEqual(['project.lock']);
    await lock.release();
  });

  it('gives a stale lock to exactly one of many parallel callers', async () => {
    const path = await lockPath();
    await writeFile(path, metadata(DEAD_PID, Date.now(), 'dead'));

    const results = await Promise.allSettled(
      Array.from({ length: 20 }, () => acquireProjectLock(path, BUSY))
    );

    const winners = results.filter((result) => result.status === 'fulfilled');
    expect(winners).toHaveLength(1);
    for (const result of results) {
      if (result.status === 'rejected') {
        expect(result.reason).toBeInstanceOf(ProjectLockBusyError);
      }
    }
    expect(await readdir(dirname(path))).toEqual(['project.lock']);
    // An open handle that is garbage collected fails the run on Node.js 25.
    await winners[0]?.value.release();
  });

  it('treats a lock that is gone right after the failed open as held', async () => {
    const path = await lockPath();
    openHook.failOnce = Object.assign(new Error('exists'), { code: 'EEXIST' });

    await expect(acquireProjectLock(path, BUSY)).rejects.toBeInstanceOf(ProjectLockBusyError);
  });

  it('passes through an error while removing a stale lock and drops the break file', async () => {
    const path = await lockPath();
    await writeFile(path, metadata(DEAD_PID, Date.now(), 'dead'));
    hooks.rmError = Object.assign(new Error('denied'), { code: 'EACCES' });

    await expect(acquireProjectLock(path, BUSY)).rejects.toMatchObject({ code: 'EACCES' });
    expect(existsSync(`${path}.break`)).toBe(false);
  });

  it('keeps a live lock whose time is a few seconds ahead after a clock step', async () => {
    const path = await lockPath();
    await writeFile(path, metadata(process.pid, Date.now() + 5000, 'ahead'));

    await expect(acquireProjectLock(path, BUSY)).rejects.toBeInstanceOf(ProjectLockBusyError);
    expect(await readFile(path, 'utf8')).toContain('ahead');
  });

  it('breaks a lock that claims to be taken far in the future', async () => {
    const path = await lockPath();
    await writeFile(path, metadata(process.pid, Date.now() + 24 * 60 * 60 * 1000, 'future'));

    const lock = await acquireProjectLock(path, BUSY);

    expect(await readFile(path, 'utf8')).not.toContain('future');
    await lock.release();
  });

  it('leaves a lock alone on release when another holder took it over', async () => {
    const path = await lockPath();
    const lock = await acquireProjectLock(path, BUSY);
    await writeFile(path, metadata(process.pid, Date.now(), 'other'));

    await lock.release();

    expect(await readFile(path, 'utf8')).toContain('other');
  });

  it('passes through errors other than an existing lock', async () => {
    const path = join(await lockPath(), 'missing-directory', 'project.lock');

    await expect(acquireProjectLock(path, BUSY)).rejects.toMatchObject({ code: 'ENOENT' });
  });
});
