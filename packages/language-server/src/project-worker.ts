import { parentPort } from 'node:worker_threads';
import { readProjectSettings } from './project-settings.js';
import { resolveProject, type ProjectJob } from './resolve-project.js';
import { answerJobs } from './worker-host.js';

// The entry of the bundle dist/project-worker.js
if (parentPort) {
  answerJobs(parentPort, (job: ProjectJob) => resolveProject(job, readProjectSettings));
}
