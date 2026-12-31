import { Worker } from 'node:worker_threads';
import type { WorkerLike } from './worker-host.js';

/** One file of 1 MB, the most which the resolver reads, can take 0.9 GB. */
const MEMORY_MB = 1024;

/**
 * Start the worker which resolves projects.
 *
 * @param file - The bundle of `project-worker.ts`
 */
export function startProjectWorker(file: string): WorkerLike {
  const worker = new Worker(file, {
    // A project must not see a value of the environment
    env: {},
    // Else the worker writes into the channel of a server with --stdio
    stdout: true,
    stderr: true,
    resourceLimits: { maxOldGenerationSizeMb: MEMORY_MB },
  });
  // Nobody reads it, so it would be kept in memory
  worker.stdout.resume();
  worker.stderr.resume();
  return worker;
}
