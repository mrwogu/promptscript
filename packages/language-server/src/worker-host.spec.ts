import { EventEmitter } from 'node:events';
import { MessageChannel, Worker } from 'node:worker_threads';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { answerJobs, WorkerHost, type WorkerLike } from './worker-host.js';

/** A real worker. The text of a job says what it does. */
const SOURCE = `
  const { parentPort } = require('node:worker_threads');
  let jobs = 0;
  parentPort.on('message', async ({ id, job }) => {
    jobs++;
    if (job === 'loop') for (;;);
    if (job === 'regex') /^(a+)+$/.test('a'.repeat(60) + 'b');
    if (job === 'fill') { const all = []; for (;;) all.push(new Array(1000).fill({})); }
    if (job === 'exit') process.exit(1);
    if (job === 'crash') setImmediate(() => { throw new Error('crash'); });
    else if (job === 'throw') parentPort.postMessage({ id, error: 'wrong' });
    else if (job === 'slow') setTimeout(() => parentPort.postMessage({ id, result: jobs }), 100);
    else parentPort.postMessage({ id, result: jobs });
  });
`;

describe('the answers of the worker', () => {
  it.each([
    ['a result', async () => 1, { id: 7, result: 1 }],
    ['an error', () => Promise.reject(new Error('wrong')), { id: 7, error: 'wrong' }],
    ['another reason', () => Promise.reject('text'), { id: 7, error: 'text' }],
    [
      'a result which can not be sent',
      async () => () => 1,
      { id: 7, error: expect.stringContaining('could not be cloned') },
    ],
  ])('should tell the host about %s', async (_name, run: () => Promise<unknown>, expected) => {
    const { port1: host, port2: worker } = new MessageChannel();
    answerJobs(worker, run);

    const answer = new Promise((receive) => host.once('message', receive));
    host.postMessage({ id: 7, job: 'x' });

    expect(await answer).toEqual(expected);
    host.close();
  });
});

describe('the host of the worker', { timeout: 60_000 }, () => {
  const hosts: WorkerHost<string, number>[] = [];
  const start = vi.fn(
    (): WorkerLike =>
      new Worker(SOURCE, { eval: true, resourceLimits: { maxOldGenerationSizeMb: 32 } })
  );

  function hostWith(limitMs: number): WorkerHost<string, number> {
    const host = new WorkerHost<string, number>(start, limitMs);
    hosts.push(host);
    return host;
  }

  afterEach(() => {
    for (const host of hosts.splice(0)) host.close();
    start.mockClear();
  });

  it('should keep one worker for all jobs', async () => {
    const host = hostWith(30_000);

    expect(await host.run('a', 'count')).toEqual({ kind: 'done', result: 1 });
    expect(await host.run('b', 'count')).toEqual({ kind: 'done', result: 2 });
    expect(start).toHaveBeenCalledTimes(1);
  });

  it.each(['loop', 'regex'])('should stop a job which takes too long: %s', async (job) => {
    const host = hostWith(4_000);

    expect(await host.run('a', job)).toEqual({ kind: 'stopped', reason: 'time', hadNewer: false });
    expect(await host.run('a', 'count')).toEqual({ kind: 'done', result: 1 });
    expect(start).toHaveBeenCalledTimes(2);
  });

  it('should keep answering while a job runs', async () => {
    const host = hostWith(60_000);
    const job = host.run('a', 'loop');

    const first = await Promise.race([job, new Promise((done) => setTimeout(done, 20, 'timer'))]);

    expect(first).toBe('timer');
    host.close();
    expect(await job).toEqual({ kind: 'replaced' });
  });

  it.each([
    ['fill', 'memory'],
    ['exit', 'crash'],
    ['crash', 'crash'],
  ])('should start a new worker after: %s', async (job, reason) => {
    const host = hostWith(60_000);

    expect(await host.run('a', job)).toEqual({ kind: 'stopped', reason, hadNewer: false });
    expect(await host.run('a', 'count')).toEqual({ kind: 'done', result: 1 });
  });

  it('should keep the worker when a job throws', async () => {
    const host = hostWith(30_000);

    expect(await host.run('a', 'throw')).toEqual({ kind: 'failed', message: 'wrong' });
    expect(await host.run('a', 'count')).toEqual({ kind: 'done', result: 2 });
  });

  it('should give only the newest job of a key a result', async () => {
    const host = hostWith(30_000);

    const outcomes = await Promise.all([
      host.run('a', 'slow'),
      host.run('a', 'count'),
      host.run('b', 'count'),
      host.run('a', 'count'),
    ]);

    // The first one ran, but a newer text was waiting. The second one never ran
    expect(outcomes.map(({ kind }) => kind)).toEqual(['replaced', 'replaced', 'done', 'done']);
    expect(outcomes[2]).toEqual({ kind: 'done', result: 3 });
    expect(outcomes[3]).toEqual({ kind: 'done', result: 2 });
  });

  it('should go on with the next key after a stop', async () => {
    const host = hostWith(4_000);

    const outcomes = await Promise.all([host.run('a', 'loop'), host.run('b', 'count')]);

    expect(outcomes).toEqual([
      { kind: 'stopped', reason: 'time', hadNewer: false },
      { kind: 'done', result: 1 },
    ]);
  });

  it('should not run the next job of a key after a stop', async () => {
    const host = hostWith(4_000);

    const outcomes = await Promise.all([
      host.run('a', 'loop'),
      host.run('a', 'count'),
      host.run('b', 'count'),
    ]);

    expect(outcomes).toEqual([
      { kind: 'stopped', reason: 'time', hadNewer: true },
      { kind: 'replaced' },
      { kind: 'done', result: 1 },
    ]);
  });

  it('should be a crash when no worker starts', async () => {
    const host = hostWith(30_000);
    start.mockImplementationOnce(() => {
      throw new Error('no worker');
    });

    expect(await host.run('a', 'count')).toEqual({
      kind: 'stopped',
      reason: 'crash',
      hadNewer: false,
    });
    expect(await host.run('a', 'count')).toEqual({ kind: 'done', result: 1 });
  });

  it('should hear only the answer for the running job, and only from its own worker', async () => {
    const workers: EventEmitter[] = [];
    const host = new WorkerHost<string, number>(() => {
      const worker = new EventEmitter();
      workers.push(worker);
      return Object.assign(worker, {
        postMessage: () => undefined,
        terminate: () => Promise.reject(new Error('gone')),
      });
    }, 60_000);
    hosts.push(host);

    const first = host.run('a', 'count');
    workers[0]!.emit('exit');
    await first;
    const second = host.run('a', 'count');
    for (const event of ['error', 'exit']) workers[0]!.emit(event, new Error('late'));
    workers[0]!.emit('message', { id: 2, result: 7 });
    workers[1]!.emit('message', { id: 1, result: 8 });
    workers[1]!.emit('message', { id: 2, result: 9 });

    expect(await first).toEqual({ kind: 'stopped', reason: 'crash', hadNewer: false });
    expect(await second).toEqual({ kind: 'done', result: 9 });
  });

  it('should run nothing after it was closed', async () => {
    const host = hostWith(30_000);
    const open = Promise.all([host.run('a', 'slow'), host.run('b', 'count')]);

    host.close();

    expect(await open).toEqual([{ kind: 'replaced' }, { kind: 'replaced' }]);
    expect(await host.run('a', 'count')).toEqual({ kind: 'replaced' });
    expect(start).toHaveBeenCalledTimes(1);
  });
});
