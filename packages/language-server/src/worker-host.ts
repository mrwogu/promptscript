/** The part of a `Worker` of `node:worker_threads` which the host uses. */
export interface WorkerLike {
  postMessage(message: unknown): void;
  on(event: 'message', listener: (message: unknown) => void): unknown;
  on(event: 'error', listener: (error: Error) => void): unknown;
  on(event: 'exit', listener: () => void): unknown;
  terminate(): Promise<unknown>;
}

/** Why a worker was stopped in the middle of a job. */
export type StopReason = 'time' | 'memory' | 'crash';

/** How a job ended. */
export type Outcome<Result> =
  | { readonly kind: 'done'; readonly result: Result }
  /** The job threw. The worker still runs */
  | { readonly kind: 'failed'; readonly message: string }
  /** A newer job with the same key came, or the host was closed */
  | { readonly kind: 'replaced' }
  | {
      readonly kind: 'stopped';
      readonly reason: StopReason;
      /** A newer job with the same key was waiting. It does not run */
      readonly hadNewer: boolean;
    };

/** What the host sends to the worker. */
export interface JobMessage<Job> {
  readonly id: number;
  readonly job: Job;
}

/** What the worker answers. */
export type JobAnswer<Result> =
  | { readonly id: number; readonly result: Result }
  | { readonly id: number; readonly error: string };

/** The part of the port to the host which a worker uses. */
export interface HostPort {
  postMessage(message: unknown): void;
  on(event: 'message', listener: (message: unknown) => void): unknown;
}

/** Answer each job of the host. This runs in the worker. */
export function answerJobs<Job, Result>(port: HostPort, run: (job: Job) => Promise<Result>): void {
  port.on('message', (message) => {
    const { id, job } = message as JobMessage<Job>;
    run(job)
      .then((result) => port.postMessage({ id, result } satisfies JobAnswer<Result>))
      // Also for a result which can not be sent, so the host never waits for an answer
      .catch((error: unknown) => {
        const reason = error instanceof Error ? error.message : String(error);
        port.postMessage({ id, error: reason } satisfies JobAnswer<Result>);
      });
  });
}

interface Entry<Job, Result> {
  readonly id: number;
  readonly key: string;
  readonly job: Job;
  readonly settle: (outcome: Outcome<Result>) => void;
}

/**
 * Runs jobs in a worker, one at a time, so that a project which takes too long or too much memory
 * never holds up the server. A worker over its limits is stopped, and the next job gets a new one.
 * For each key only the newest job counts. It does not run when the one before it was stopped.
 */
export class WorkerHost<Job, Result> {
  private worker: WorkerLike | undefined;
  private running: (Entry<Job, Result> & { readonly timer: NodeJS.Timeout }) | undefined;
  private readonly waiting = new Map<string, Entry<Job, Result>>();
  private lastId = 0;
  private isClosed = false;

  /**
   * @param start - Starts a new worker
   * @param limitMs - The most time which one job may take
   */
  constructor(
    private readonly start: () => WorkerLike,
    private readonly limitMs: number
  ) {}

  /** Run a job after the others. It takes the place of a waiting one with the same key. */
  run(key: string, job: Job): Promise<Outcome<Result>> {
    return new Promise((settle) => {
      if (this.isClosed) {
        settle({ kind: 'replaced' });
        return;
      }
      this.waiting.get(key)?.settle({ kind: 'replaced' });
      this.waiting.set(key, { id: ++this.lastId, key, job, settle });
      this.next();
    });
  }

  /** Stop the worker. Jobs from now on do not run. */
  close(): void {
    this.isClosed = true;
    for (const { settle } of this.waiting.values()) settle({ kind: 'replaced' });
    this.waiting.clear();
    this.dropWorker();
    this.finish({ kind: 'replaced' });
  }

  private next(): void {
    const [entry] = this.waiting.values();
    if (this.running || !entry) return;
    this.waiting.delete(entry.key);
    const timer = setTimeout(() => this.stop('time'), this.limitMs);
    this.running = { ...entry, timer };
    try {
      this.worker ??= this.startWorker();
      this.worker.postMessage({ id: entry.id, job: entry.job } satisfies JobMessage<Job>);
    } catch {
      this.stop('crash');
    }
  }

  private startWorker(): WorkerLike {
    const worker = this.start();
    // A stopped worker can still have something to say
    const isCurrent = (): boolean => this.worker === worker;
    worker.on('message', (message) => {
      if (isCurrent()) this.receive(message as JobAnswer<Result>);
    });
    worker.on('error', (error) => {
      const { code } = error as NodeJS.ErrnoException;
      if (isCurrent()) this.stop(code === 'ERR_WORKER_OUT_OF_MEMORY' ? 'memory' : 'crash');
    });
    worker.on('exit', () => {
      if (isCurrent()) this.stop('crash');
    });
    return worker;
  }

  private receive(answer: JobAnswer<Result>): void {
    if (answer.id !== this.running?.id) return;
    if (this.waiting.has(this.running.key)) this.finish({ kind: 'replaced' });
    else if ('error' in answer) this.finish({ kind: 'failed', message: answer.error });
    else this.finish({ kind: 'done', result: answer.result });
  }

  private stop(reason: StopReason): void {
    this.dropWorker();
    const newer = this.running && this.waiting.get(this.running.key);
    if (newer) {
      // It would most likely be stopped too, so the caller decides when to try again
      this.waiting.delete(newer.key);
      newer.settle({ kind: 'replaced' });
    }
    this.finish({ kind: 'stopped', reason, hadNewer: newer !== undefined });
  }

  private dropWorker(): void {
    const { worker } = this;
    this.worker = undefined;
    // Nothing waits for the end, so a worker which hangs in the system does not hold up the next
    worker?.terminate().catch(() => undefined);
  }

  private finish(outcome: Outcome<Result>): void {
    const { running } = this;
    this.running = undefined;
    if (running) {
      clearTimeout(running.timer);
      running.settle(outcome);
    }
    this.next();
  }
}
