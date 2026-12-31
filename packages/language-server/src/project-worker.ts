import { parentPort } from 'node:worker_threads';
import { readProjectSettings } from './project-settings.js';
import { resolveProject, type ProjectJob, type ProjectResult } from './resolve-project.js';
import type { JobAnswer, JobMessage } from './worker-host.js';

// The entry of the bundle dist/project-worker.js. The host sends one job at a time
parentPort?.on('message', ({ id, job }: JobMessage<ProjectJob>) => {
  resolveProject(job, readProjectSettings)
    .then((result): JobAnswer<ProjectResult> => ({ id, result }))
    .catch((error: unknown): JobAnswer<ProjectResult> => ({
      id,
      error: error instanceof Error ? error.message : String(error),
    }))
    .then((answer) => parentPort?.postMessage(answer));
});
