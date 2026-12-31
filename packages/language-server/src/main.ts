import { createConnection, ProposedFeatures } from 'vscode-languageserver/node.js';
import { startServer } from './server.js';

// The transport comes from the arguments: --stdio or --node-ipc
startServer(createConnection(ProposedFeatures.all));
