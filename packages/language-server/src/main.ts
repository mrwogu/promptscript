import { join } from 'node:path';
import { createConnection, ProposedFeatures } from 'vscode-languageserver/node.js';
import { startServer } from './server.js';
import { startProjectWorker } from './start-project-worker.js';

// The transport comes from the arguments: --stdio or --node-ipc
startServer(createConnection(ProposedFeatures.all), () =>
  // The other bundle is next to this one
  startProjectWorker(join(__dirname, 'project-worker.js'))
);
